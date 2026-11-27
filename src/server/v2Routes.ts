import type { Router, Response } from 'express';
import {
  requireAuth,
  requirePermission,
  requireTenantContext,
  type AuthedRequest,
} from './auth.ts';
import {
  erpDb,
  nextInvoiceNo,
  nextVoucherNo,
  todayIso,
  uid,
  type ErpDatabaseState,
} from './db/store.ts';
import {
  buildValidatedJournalVoucher,
  computeBalanceSheet,
  computeProfitAndLoss,
  type JournalDraft,
} from '../shared/accountingEngine.ts';
import {
  calculateDsrRefillProfit,
  computeWarrantyExpiryDate,
  generateVariantMatrix,
  roundMoney,
} from '../shared/commissionEngine.ts';
import type {
  BanglaQrMdrConfig,
  CategoryDrawer,
  DrawerCheckRecord,
  DrawerHead,
  DrawerTransfer,
  FlexiloadRefillRecord,
  PosSale,
  ProductSerialImei,
  Quotation,
  StockTransfer,
  UnifiedTransaction,
} from '../shared/types.ts';

function activeTenantId(req: AuthedRequest): string {
  const s = req.session!;
  return (s.impersonation ? s.impersonation.tenantId : s.tenantId)!;
}

function resolveBranchId(
  req: AuthedRequest,
  draft: ErpDatabaseState,
  tenantId: string,
  requestedBranchId?: string
): string {
  const headerBranch = typeof req.headers['x-branch-id'] === 'string' ? req.headers['x-branch-id'].trim() : undefined;
  const preferred = requestedBranchId || headerBranch || req.session?.branchId || undefined;
  const branch =
    draft.branches.find((b) => b.tenantId === tenantId && b.id === preferred) ||
    draft.branches.find((b) => b.tenantId === tenantId && b.isDefault) ||
    draft.branches.find((b) => b.tenantId === tenantId);
  if (!branch) throw new Error('No active branch found for workspace.');
  return branch.id;
}

function getOrCreateDrawer(
  draft: ErpDatabaseState,
  tenantId: string,
  branchId: string,
  head: DrawerHead
): CategoryDrawer {
  let drawer = draft.categoryDrawers.find(
    (d) => d.tenantId === tenantId && d.branchId === branchId && d.head === head
  );
  if (!drawer) {
    const labels: Record<DrawerHead, string> = {
      product_service: 'Product & Service Drawer',
      mfs: 'MFS & Bangla QR Drawer',
      flexiload: 'Flexiload Drawer',
    };
    drawer = {
      id: uid('drw'),
      tenantId,
      branchId,
      head,
      label: labels[head],
      cashBalance: 0,
      digitalBalance: 0,
      totalDueOutstanding: 0,
      totalDueCollected: 0,
      updatedAt: new Date().toISOString(),
    };
    draft.categoryDrawers.push(drawer);
  }
  return drawer;
}

function postJournal(draft: ErpDatabaseState, tenantId: string, journalDraft: JournalDraft) {
  const tenant = draft.tenants.find((t) => t.id === tenantId);
  if (!tenant) throw new Error('Tenant not found.');
  const tenantAccounts = draft.chartOfAccounts.filter((a) => a.tenantId === tenantId);
  const voucherNo = nextVoucherNo(draft, tenantId);
  const voucher = buildValidatedJournalVoucher(
    journalDraft,
    tenantAccounts,
    tenant.lockedFiscalPeriods,
    uid('jv'),
    voucherNo
  );
  draft.journalVouchers.unshift(voucher);
  return voucher;
}

function recordAudit(
  draft: ErpDatabaseState,
  req: AuthedRequest,
  tenantId: string,
  branchId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  summary: string
): void {
  draft.auditLogs.unshift({
    id: uid('aud'),
    tenantId,
    branchId,
    actorName: req.session?.name || 'System',
    actorRole: req.session?.roleName || 'System',
    impersonatedBy: req.session?.impersonation?.superAdminEmail,
    action,
    entityType,
    entityId,
    summary,
    createdAt: new Date().toISOString(),
  });
}

function getIdempotencyKey(req: AuthedRequest): string | null {
  const raw = req.headers['idempotency-key'];
  if (typeof raw === 'string' && raw.trim().length >= 6) {
    return raw.trim().slice(0, 120);
  }
  return null;
}

function sendV1Success(res: Response, message: string, data: unknown, meta?: Record<string, unknown>, statusCode = 200): void {
  res.status(statusCode).json({
    success: true,
    message,
    data,
    meta: meta || { timestamp: new Date().toISOString(), version: 'v1' },
    error: null,
  });
}

function sendV1Error(res: Response, err: unknown, statusCode = 400): void {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(statusCode).json({
    success: false,
    message,
    data: null,
    meta: { timestamp: new Date().toISOString(), version: 'v1' },
    error: { code: statusCode === 403 ? 'FORBIDDEN' : 'BAD_REQUEST', detail: message },
  });
}

function handleError(res: Response, err: unknown): void {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(400).json({ error: message });
}

export function registerV2Routes(router: Router): void {
  // =========================================================================
  // 1. FLEXILOAD OPERATOR STOCK REFILL & DSR COMMISSION AUTO-PROFIT
  // =========================================================================

  const executeFlexiloadRefill = (req: AuthedRequest) => {
    const tId = activeTenantId(req);
    const b = req.body || {};
    const operatorId = String(b.operatorId || '').trim();
    const refillAmount = roundMoney(Number(b.refillAmount || 0));
    const paymentSource = b.paymentSource === 'bank_account' ? 'bank_account' : 'cash_drawer';
    const bankAccountId = b.bankAccountId ? String(b.bankAccountId) : undefined;
    const dsrName = String(b.dsrName || 'Official Operator DSR').trim();
    const referenceNo = String(b.referenceNo || `RFL-${Date.now().toString().slice(-6)}`).trim();
    const note = String(b.note || 'Flexiload SIM balance refill').trim();
    const idemKey = getIdempotencyKey(req);

    if (!operatorId) throw new Error('Select a Flexiload operator to refill.');
    if (refillAmount <= 0) throw new Error('Refill amount must be greater than zero.');

    return erpDb.withTransaction((draft) => {
      if (idemKey) {
        const cached = draft.idempotencyRecords.find(
          (r) => r.tenantId === tId && r.key === idemKey && r.path === 'flexiload_refill'
        );
        if (cached) return cached.responseBody as Record<string, unknown>;
      }

      const op = draft.mfsOperators.find(
        (o) => o.tenantId === tId && o.id === operatorId && o.category === 'flexiload'
      );
      if (!op) throw new Error('Flexiload operator not found.');

      const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : op.branchId);
      const branch = draft.branches.find((br) => br.id === branchId)!;

      const commissionType: 'percent' | 'flat_per_1000' =
        b.commissionType === 'flat_per_1000' || b.commissionType === 'percent'
          ? b.commissionType
          : op.defaultDsrCommissionType || 'percent';
      const commissionRate =
        b.commissionRate !== undefined && b.commissionRate !== ''
          ? Math.max(0, Number(b.commissionRate))
          : op.defaultDsrCommissionRate ?? op.flatPercent ?? 2.7;

      const calc = calculateDsrRefillProfit({
        refillAmount,
        commissionType,
        commissionRate,
      });

      const bank =
        paymentSource === 'bank_account'
          ? draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId) ||
            draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.status === 'active')
          : undefined;

      if (paymentSource === 'bank_account' && !bank) {
        throw new Error('Select a valid active Bank Account for this refill.');
      }

      const now = new Date().toISOString();
      const date = todayIso();

      // Update operator float by Total Float Added (Refill Principal + DSR Commission Bonus)
      op.floatBalance = roundMoney(op.floatBalance + calc.totalFloatAdded);
      op.updatedAt = now;

      // Update Flexiload Drawer
      const flxDrawer = getOrCreateDrawer(draft, tId, branchId, 'flexiload');
      flxDrawer.digitalBalance = roundMoney(flxDrawer.digitalBalance + calc.totalFloatAdded);
      if (paymentSource === 'cash_drawer') {
        flxDrawer.cashBalance = roundMoney(flxDrawer.cashBalance - calc.refillAmount);
      }
      flxDrawer.updatedAt = now;

      if (bank) {
        bank.currentBalance = roundMoney(bank.currentBalance - calc.refillAmount);
      }

      // Post Balanced Double-Entry Journal:
      // Dr 1030 Flexiload Float (refillAmount + dsrCommission)
      // Cr 1010 Cash or 1020 Bank (refillAmount)
      // Cr 4030 Commission Income (dsrCommission)
      const creditAcc = paymentSource === 'bank_account' ? bank!.coaAccountCode || '1020' : '1010';
      const sourceLabel = bank ? `${bank.bankName} (${bank.accountNumber.slice(-4)})` : 'Cash Drawer';
      const jvLines: JournalDraft['lines'] = [
        {
          accountCode: op.coaAccountCode || '1030',
          debit: calc.totalFloatAdded,
          credit: 0,
          memo: `${op.name} stock refill (Principal ৳${calc.refillAmount} + DSR Commission ৳${calc.dsrCommissionAmount})`,
        },
        {
          accountCode: creditAcc,
          debit: 0,
          credit: calc.refillAmount,
          memo: `Paid to ${dsrName} from ${sourceLabel}`,
        },
      ];
      if (calc.dsrCommissionAmount > 0) {
        jvLines.push({
          accountCode: '4030',
          debit: 0,
          credit: calc.dsrCommissionAmount,
          memo: `DSR Commission Net Profit (${op.operatorCode || op.name} @ ${commissionRate}${commissionType === 'percent' ? '%' : ' /1k'})`,
        });
      }

      const voucher = postJournal(draft, tId, {
        tenantId: tId,
        branchId,
        voucherType: 'MFS_FLEXILOAD',
        date,
        referenceNo,
        narration: `Flexiload Stock Refill (${op.name}): Paid ৳${calc.refillAmount} via ${sourceLabel} → Float +৳${calc.totalFloatAdded} (DSR Commission Profit ৳${calc.dsrCommissionAmount})`,
        createdBy: req.session!.name,
        lines: jvLines,
      });

      if (bank) {
        draft.bankTransactions.unshift({
          id: uid('btxn'),
          tenantId: tId,
          branchId,
          bankAccountId: bank.id,
          type: 'withdrawal',
          amount: calc.refillAmount,
          bankCharge: 0,
          referenceNo,
          note: `Flexiload Stock Refill (${op.name} via ${dsrName})`,
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: now,
        });
      }

      const record: FlexiloadRefillRecord = {
        id: uid('rfl'),
        tenantId: tId,
        branchId,
        operatorId: op.id,
        operatorName: op.name,
        operatorCode: op.operatorCode || op.name.slice(0, 4).toUpperCase(),
        refillAmount: calc.refillAmount,
        dsrCommissionType: commissionType,
        dsrCommissionRate: commissionRate,
        dsrCommissionAmount: calc.dsrCommissionAmount,
        totalFloatAdded: calc.totalFloatAdded,
        paymentSource,
        bankAccountId: bank?.id,
        bankLabel: bank?.bankName,
        dsrName,
        referenceNo,
        journalVoucherId: voucher.id,
        createdBy: req.session!.name,
        createdAt: now,
      };
      draft.flexiloadRefills.unshift(record);

      const utxn: UnifiedTransaction = {
        id: uid('utxn'),
        tenantId: tId,
        branchId,
        branchName: branch.name,
        date,
        createdAt: now,
        referenceNo,
        type: 'flexiload_refill',
        drawerHead: 'flexiload',
        summary: `Refill Stock (${op.name}) · Paid ৳${calc.refillAmount} → Float +৳${calc.totalFloatAdded} · DSR Profit ৳${calc.dsrCommissionAmount}${note ? ` · ${note}` : ''}`,
        amount: calc.refillAmount,
        netProfit: calc.dsrCommissionAmount,
        paymentDestinationType: paymentSource,
        paymentDestinationLabel: sourceLabel,
        bankAccountId: bank?.id,
        partyType: 'internal',
        partyName: dsrName,
        status: 'completed',
        journalVoucherId: voucher.id,
        createdBy: req.session!.name,
      };
      draft.unifiedTransactions.unshift(utxn);

      recordAudit(
        draft,
        req,
        tId,
        branchId,
        'FLEXILOAD_STOCK_REFILLED',
        'FlexiloadRefillRecord',
        record.id,
        `Refilled ${op.name} with ৳${calc.refillAmount} (+৳${calc.dsrCommissionAmount} DSR Commission Profit = ৳${calc.totalFloatAdded} float) from ${sourceLabel}.`
      );

      const payload = { refill: record, operator: op, voucher };
      if (idemKey) {
        draft.idempotencyRecords.push({
          key: idemKey,
          tenantId: tId,
          method: 'POST',
          path: 'flexiload_refill',
          statusCode: 201,
          responseBody: payload,
          createdAt: now,
        });
      }
      return payload;
    });
  };

  router.post(
    '/erp/flexiload/refills',
    requireAuth,
    requireTenantContext,
    requirePermission('flexiload:create'),
    (req: AuthedRequest, res) => {
      try {
        const result = executeFlexiloadRefill(req);
        res.status(201).json(result);
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // =========================================================================
  // 2. MULTI-CHANNEL BANGLA QR SETUP (CREATE / EDIT NAMED CHANNELS)
  // =========================================================================

  router.post(
    '/erp/bangla-qr/channels',
    requireAuth,
    requireTenantContext,
    requirePermission('mfs_qr:create'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const channelName = String(b.channelName || b.label || '').trim();
        if (!channelName) throw new Error('Bangla QR channel name is required (e.g. City Bank Bangla QR).');
        const settlementBankAccountId = String(b.settlementBankAccountId || '');

        const channel = erpDb.withTransaction((draft) => {
          const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === settlementBankAccountId);
          if (!bank) throw new Error('Select a valid Settlement Bank Account.');

          const created: BanglaQrMdrConfig = {
            id: uid('bqr'),
            tenantId: tId,
            branchId,
            channelName,
            label: String(b.label || `${channelName} (Receive Only)`).trim(),
            merchantTerminalId: String(b.merchantTerminalId || `BQR-${Date.now().toString().slice(-5)}`).trim(),
            receiveOnly: true,
            customerChargeMode: b.customerChargeMode === 'flat' ? 'flat' : 'percent',
            customerChargeValue: Math.max(0, Number(b.customerChargeValue ?? 1.0)),
            bankMdrMode: b.bankMdrMode === 'flat' ? 'flat' : 'percent',
            bankMdrValue: Math.max(0, Number(b.bankMdrValue ?? 0.8)),
            settlementBankAccountId: bank.id,
            autoSettleToBank: b.autoSettleToBank !== false,
            active: true,
            updatedAt: new Date().toISOString(),
          };
          draft.banglaQrMdrConfigs.push(created);

          recordAudit(
            draft,
            req,
            tId,
            branchId,
            'BANGLA_QR_CHANNEL_CREATED',
            'BanglaQrMdrConfig',
            created.id,
            `Created Bangla QR channel "${created.channelName}" pre-linked to ${bank.bankName}.`
          );
          return created;
        });

        res.status(201).json({ channel });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.put(
    '/erp/bangla-qr/channels/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('mfs_qr:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const channelId = String(req.params.id);
        const b = req.body || {};

        const channel = erpDb.withTransaction((draft) => {
          const existing = draft.banglaQrMdrConfigs.find((c) => c.tenantId === tId && c.id === channelId);
          if (!existing) throw new Error('Bangla QR channel not found.');

          if (b.settlementBankAccountId) {
            const bank = draft.bankAccounts.find(
              (bk) => bk.tenantId === tId && bk.id === String(b.settlementBankAccountId)
            );
            if (!bank) throw new Error('Selected Settlement Bank Account not found.');
            existing.settlementBankAccountId = bank.id;
          }
          if (b.channelName !== undefined) existing.channelName = String(b.channelName).trim() || existing.channelName;
          if (b.label !== undefined) existing.label = String(b.label).trim() || existing.label;
          if (b.merchantTerminalId !== undefined) existing.merchantTerminalId = String(b.merchantTerminalId).trim();
          if (b.customerChargeMode) existing.customerChargeMode = b.customerChargeMode === 'flat' ? 'flat' : 'percent';
          if (b.customerChargeValue !== undefined) existing.customerChargeValue = Math.max(0, Number(b.customerChargeValue));
          if (b.bankMdrMode) existing.bankMdrMode = b.bankMdrMode === 'flat' ? 'flat' : 'percent';
          if (b.bankMdrValue !== undefined) existing.bankMdrValue = Math.max(0, Number(b.bankMdrValue));
          if (b.autoSettleToBank !== undefined) existing.autoSettleToBank = Boolean(b.autoSettleToBank);
          if (b.active !== undefined) existing.active = Boolean(b.active);
          existing.updatedAt = new Date().toISOString();

          recordAudit(
            draft,
            req,
            tId,
            existing.branchId,
            'BANGLA_QR_CHANNEL_UPDATED',
            'BanglaQrMdrConfig',
            existing.id,
            `Updated Bangla QR channel "${existing.channelName || existing.label}".`
          );
          return existing;
        });

        res.json({ channel });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // =========================================================================
  // 3. CATALOG MASTERS (CATEGORIES, BRANDS, UNITS, SIZES, COLORS, ATTRIBUTES, VARIANTS, SERIALS)
  // =========================================================================

  router.post('/erp/catalog/categories', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      const catType: 'PRODUCT' | 'SERVICE' = String(b.type || 'PRODUCT').toUpperCase() === 'SERVICE' ? 'SERVICE' : 'PRODUCT';
      if (!name) throw new Error('Category name is required.');
      const item = erpDb.withTransaction((draft) => {
        const parentId = b.parentId ? String(b.parentId) : undefined;
        const parent = parentId ? draft.productCategories.find((c) => c.tenantId === tId && c.id === parentId) : undefined;
        if (parent && (parent.type || 'PRODUCT') !== catType) {
          throw new Error(`Parent category must match type ${catType}.`);
        }
        const created = {
          id: uid('cat'),
          tenantId: tId,
          name,
          slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || uid('slug'),
          type: catType,
          parentId: parent?.id,
          description: b.description ? String(b.description).trim() : undefined,
          isActive: true,
          active: true,
        };
        draft.productCategories.push(created);
        return created;
      });
      res.status(201).json({ category: item });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/catalog/brands', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const name = String(req.body?.name || '').trim();
      if (!name) throw new Error('Brand name is required.');
      const item = erpDb.withTransaction((draft) => {
        const created = {
          id: uid('brd'),
          tenantId: tId,
          name,
          originCountry: req.body?.originCountry ? String(req.body.originCountry).trim() : undefined,
          active: true,
        };
        draft.brands.push(created);
        return created;
      });
      res.status(201).json({ brand: item });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/catalog/units', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const name = String(req.body?.name || '').trim();
      const shortCode = String(req.body?.shortCode || req.body?.shortName || name.slice(0, 4)).trim();
      if (!name) throw new Error('Unit name is required.');
      const item = erpDb.withTransaction((draft) => {
        const created = {
          id: uid('unt'),
          tenantId: tId,
          name,
          shortCode,
          active: true,
        };
        draft.units.push(created);
        return created;
      });
      res.status(201).json({ unit: item });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/catalog/sizes', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const name = String(req.body?.name || '').trim();
      const shortCode = String(req.body?.shortCode || req.body?.code || name.toUpperCase()).trim().toUpperCase();
      if (!name) throw new Error('Size label is required.');
      const item = erpDb.withTransaction((draft) => {
        const created = {
          id: uid('sz'),
          tenantId: tId,
          name,
          shortCode,
          sortOrder: draft.productSizes.filter((s) => s.tenantId === tId).length + 1,
          active: true,
        };
        draft.productSizes.push(created);
        return created;
      });
      res.status(201).json({ size: item });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/catalog/colors', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const name = String(req.body?.name || '').trim();
      const hexCode = String(req.body?.hexCode || '#0f766e').trim();
      const shortCode = String(req.body?.shortCode || name.slice(0, 3)).trim().toUpperCase();
      if (!name) throw new Error('Color name is required.');
      const item = erpDb.withTransaction((draft) => {
        const created = { id: uid('clr'), tenantId: tId, name, shortCode, hexCode, active: true };
        draft.productColors.push(created);
        return created;
      });
      res.status(201).json({ color: item });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/catalog/attributes', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const name = String(req.body?.name || '').trim();
      const rawValues = Array.isArray(req.body?.values)
        ? req.body.values
        : String(req.body?.values || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!name || rawValues.length === 0) throw new Error('Attribute name and at least one value are required.');
      const item = erpDb.withTransaction((draft) => {
        const created = {
          id: uid('att'),
          tenantId: tId,
          name,
          values: rawValues.map((v: unknown) => String(v).trim()).filter(Boolean),
          active: true,
        };
        draft.productAttributes.push(created);
        return created;
      });
      res.status(201).json({ attribute: item });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/catalog/variants/generate', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const productId = String(b.productId || '').trim();
      const sizeNames = Array.isArray(b.sizeNames) ? b.sizeNames.map(String) : [];
      const colorNames = Array.isArray(b.colorNames) ? b.colorNames.map(String) : [];
      const stockPerVariant = Math.max(0, Number(b.stockPerVariant ?? 5));

      const createdList = erpDb.withTransaction((draft) => {
        const product = draft.products.find((p) => p.tenantId === tId && p.id === productId);
        if (!product) throw new Error('Select a valid parent product.');
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : product.branchId);
        const sizeObjs = sizeNames.map((n: string) => {
          const found = draft.productSizes.find((s) => s.tenantId === tId && s.name === n);
          return { name: n, shortCode: found?.shortCode || n.slice(0, 4).toUpperCase() };
        });
        const colorObjs = colorNames.map((n: string) => {
          const found = draft.productColors.find((c) => c.tenantId === tId && c.name === n);
          return { name: n, shortCode: found?.shortCode || n.slice(0, 3).toUpperCase(), hexCode: found?.hexCode || '#0f766e' };
        });
        const baseRetail = Number(b.sellingPrice || product.sellingPrice);
        const generated = generateVariantMatrix({
          productSku: product.sku,
          baseCost: Number(b.costPrice || product.costPrice),
          baseRetail,
          baseWholesale: Number(b.wholesalePrice || roundMoney(baseRetail * 0.92)),
          sizes: sizeObjs,
          colors: colorObjs,
        });

        const added = [];
        for (const v of generated) {
          const exists = draft.productVariants.some((ev) => ev.tenantId === tId && ev.sku === v.sku);
          if (exists) continue;
          const variant = {
            id: uid('var'),
            tenantId: tId,
            productId: product.id,
            productName: product.name,
            sku: v.sku,
            barcode: v.barcode,
            sizeName: v.sizeName,
            colorName: v.colorName,
            colorHex: v.colorHex,
            costPrice: v.costPrice,
            retailPrice: v.retailPrice,
            wholesalePrice: v.wholesalePrice,
            stockQty: stockPerVariant,
            branchStocks: { [branchId]: stockPerVariant },
            active: true,
          };
          draft.productVariants.unshift(variant);
          added.push(variant);
        }
        recordAudit(
          draft,
          req,
          tId,
          branchId,
          'VARIANTS_GENERATED',
          'Product',
          product.id,
          `Generated ${added.length} product variant(s) for ${product.name}.`
        );
        return added;
      });

      res.status(201).json({ variants: createdList, count: createdList.length });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/catalog/serials', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const productId = String(b.productId || '').trim();
      const serialOrImei = String(b.serialOrImei || '').trim();
      const warrantyMonths = Math.max(0, Number(b.warrantyMonths ?? 12));
      if (!productId || !serialOrImei) throw new Error('Product and Serial / IMEI number are required.');

      const serial = erpDb.withTransaction((draft) => {
        const product = draft.products.find((p) => p.tenantId === tId && p.id === productId);
        if (!product) throw new Error('Product not found.');
        if (draft.productSerialImeis.some((s) => s.tenantId === tId && s.serialOrImei.toLowerCase() === serialOrImei.toLowerCase())) {
          throw new Error(`Serial/IMEI "${serialOrImei}" is already registered.`);
        }
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : product.branchId);
        const soldDate = b.status === 'sold' ? todayIso() : undefined;
        const created: ProductSerialImei = {
          id: uid('ser'),
          tenantId: tId,
          branchId,
          productId: product.id,
          productName: product.name,
          serialOrImei,
          status: b.status === 'sold' ? 'sold' : 'in_stock',
          warrantyMonths,
          customerName: b.customerName ? String(b.customerName).trim() : undefined,
          soldDate,
          warrantyExpiryDate: soldDate ? computeWarrantyExpiryDate(soldDate, warrantyMonths) : undefined,
          createdAt: new Date().toISOString(),
        };
        draft.productSerialImeis.unshift(created);
        return created;
      });
      res.status(201).json({ serial });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/erp/catalog/serials/:id', requireAuth, requireTenantContext, requirePermission('products:edit'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const id = String(req.params.id);
      const b = req.body || {};
      const status = String(b.status || '') as ProductSerialImei['status'];
      if (!['in_stock', 'sold', 'under_warranty', 'returned'].includes(status)) {
        throw new Error('Invalid serial status.');
      }
      const serial = erpDb.withTransaction((draft) => {
        const s = draft.productSerialImeis.find((item) => item.tenantId === tId && item.id === id);
        if (!s) throw new Error('Serial record not found.');
        s.status = status;
        if (b.customerName !== undefined) s.customerName = String(b.customerName).trim();
        if (status === 'sold' && !s.soldDate) {
          s.soldDate = todayIso();
          s.warrantyExpiryDate = computeWarrantyExpiryDate(s.soldDate, s.warrantyMonths);
        }
        return s;
      });
      res.json({ serial });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 4. CUSTOMER GROUPS & QUOTATIONS (WITH 1-CLICK CONVERT TO LIVE POS SALE)
  // =========================================================================

  router.post('/erp/customer-groups', requireAuth, requireTenantContext, requirePermission('customers:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      if (!name) throw new Error('Customer group name is required.');
      const group = erpDb.withTransaction((draft) => {
        const created = {
          id: uid('cgrp'),
          tenantId: tId,
          name,
          discountPercent: Math.max(0, Math.min(50, Number(b.discountPercent || 0))),
          defaultCreditLimit: Math.max(0, roundMoney(Number(b.defaultCreditLimit || 25000))),
          description: String(b.description || '').trim(),
        };
        draft.customerGroups.push(created);
        return created;
      });
      res.status(201).json({ group });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/quotations', requireAuth, requireTenantContext, requirePermission('pos:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const rawLines = Array.isArray(b.lines) ? b.lines : [];
      if (rawLines.length === 0) throw new Error('Add at least one item to the quotation.');

      const quotation = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const customer = b.customerId
          ? draft.customers.find((c) => c.tenantId === tId && c.id === String(b.customerId))
          : undefined;
        const lines: Quotation['lines'] = rawLines.map((l: Record<string, unknown>) => {
          const qty = Math.max(1, Number(l.qty || 1));
          const unitPrice = roundMoney(Math.max(0, Number(l.unitPrice || 0)));
          return {
            lineType: l.itemType === 'service' || l.lineType === 'service' ? 'service' : 'product',
            itemId: String(l.itemId || uid('itm')),
            label: String(l.label || 'Item').trim(),
            qty,
            unitPrice,
          };
        });
        const subtotal = roundMoney(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0));
        const discountAmount = roundMoney(Math.min(subtotal, Math.max(0, Number(b.discountAmount || 0))));
        const grandTotal = roundMoney(subtotal - discountAmount);
        const count = draft.quotations.filter((q) => q.tenantId === tId).length + 1;
        const created: Quotation = {
          id: uid('qt'),
          tenantId: tId,
          branchId,
          quoteNo: `QT-2611-${String(count).padStart(3, '0')}`,
          customerId: customer?.id,
          customerName: customer?.name || String(b.customerName || 'Walk-in Customer').trim(),
          validUntil: String(b.validUntil || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)),
          lines,
          subtotal,
          discountAmount,
          vatAmount: 0,
          grandTotal,
          status: 'open',
          notes: String(b.notes || '').trim(),
          createdBy: req.session!.name,
          createdAt: new Date().toISOString(),
        };
        draft.quotations.unshift(created);
        recordAudit(draft, req, tId, branchId, 'QUOTATION_CREATED', 'Quotation', created.id, `Created quotation ${created.quoteNo} for ${created.customerName} (৳${created.grandTotal}).`);
        return created;
      });
      res.status(201).json({ quotation });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/quotations/:id/convert', requireAuth, requireTenantContext, requirePermission('pos:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const id = String(req.params.id);
      const paymentChannel = req.body?.paymentChannel === 'bank_account' ? 'bank_account' : 'cash_drawer';
      const bankAccountId = req.body?.bankAccountId ? String(req.body.bankAccountId) : undefined;

      const result = erpDb.withTransaction((draft) => {
        const qt = draft.quotations.find((q) => q.tenantId === tId && q.id === id);
        if (!qt) throw new Error('Quotation not found.');
        if (qt.status === 'converted') throw new Error('Quotation is already converted to a sale.');

        const branchId = qt.branchId;
        const branch = draft.branches.find((br) => br.id === branchId)!;
        const invoiceNo = nextInvoiceNo(draft, tId);
        const now = new Date().toISOString();
        const date = todayIso();

        let productRev = 0;
        let serviceRev = 0;
        let totalCogs = 0;

        for (const line of qt.lines) {
          const lineTotal = roundMoney(line.qty * line.unitPrice);
          if (line.lineType === 'product') {
            const product = draft.products.find((p) => p.tenantId === tId && p.id === line.itemId);
            if (product) {
              if (product.stockQty < line.qty) {
                throw new Error(`Insufficient stock for ${product.name} (Available: ${product.stockQty}).`);
              }
              product.stockQty = roundMoney(product.stockQty - line.qty);
              if (product.branchStocks && product.branchStocks[branchId] !== undefined) {
                product.branchStocks[branchId] = Math.max(0, roundMoney(product.branchStocks[branchId] - line.qty));
              }
              totalCogs = roundMoney(totalCogs + product.costPrice * line.qty);
              draft.stockMovements.unshift({
                id: uid('smv'),
                tenantId: tId,
                branchId,
                productId: product.id,
                productName: product.name,
                type: 'sale',
                qtyDelta: -line.qty,
                unitCost: product.costPrice,
                referenceNo: invoiceNo,
                note: `Converted from ${qt.quoteNo}`,
                createdBy: req.session!.name,
                createdAt: now,
              });
            }
            productRev = roundMoney(productRev + lineTotal);
          } else {
            serviceRev = roundMoney(serviceRev + lineTotal);
          }
        }

        const bank =
          paymentChannel === 'bank_account'
            ? draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId) ||
              draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.status === 'active')
            : undefined;
        if (paymentChannel === 'bank_account' && !bank) {
          throw new Error('Select a valid Bank Account.');
        }

        const netProductRev = roundMoney(Math.max(0, productRev - qt.discountAmount));
        const netServiceRev = roundMoney(serviceRev - Math.max(0, qt.discountAmount - productRev));
        const jvLines: JournalDraft['lines'] = [
          {
            accountCode: bank ? bank.coaAccountCode || '1020' : '1010',
            debit: qt.grandTotal,
            credit: 0,
            memo: `Sale receipt from ${qt.quoteNo} (${invoiceNo})`,
          },
        ];
        if (netProductRev > 0) jvLines.push({ accountCode: '4010', debit: 0, credit: netProductRev, memo: `Product sales (${invoiceNo})` });
        if (netServiceRev > 0) jvLines.push({ accountCode: '4020', debit: 0, credit: netServiceRev, memo: `Service sales (${invoiceNo})` });
        if (totalCogs > 0) {
          jvLines.push({ accountCode: '5010', debit: totalCogs, credit: 0, memo: `COGS (${invoiceNo})` });
          jvLines.push({ accountCode: '1200', debit: 0, credit: totalCogs, memo: `Inventory reduction (${invoiceNo})` });
        }

        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'SALE',
          date,
          referenceNo: invoiceNo,
          narration: `Quotation ${qt.quoteNo} converted to Sale ${invoiceNo} (${qt.customerName})`,
          createdBy: req.session!.name,
          lines: jvLines,
        });

        if (bank) {
          bank.currentBalance = roundMoney(bank.currentBalance + qt.grandTotal);
        } else {
          const drawer = getOrCreateDrawer(draft, tId, branchId, 'product_service');
          drawer.cashBalance = roundMoney(drawer.cashBalance + qt.grandTotal);
          drawer.updatedAt = now;
        }

        const sale: PosSale = {
          id: uid('sale'),
          tenantId: tId,
          branchId,
          invoiceNo,
          customerId: qt.customerId,
          customerName: qt.customerName,
          lines: qt.lines.map((l) => ({
            lineType: l.lineType,
            itemId: l.itemId,
            label: l.label,
            qty: l.qty,
            unitPrice: l.unitPrice,
          })),
          subtotal: qt.subtotal,
          discountAmount: qt.discountAmount,
          vatAmount: 0,
          commissionEarned: 0,
          chargesIncurred: 0,
          grandTotal: qt.grandTotal,
          payment: {
            cash: bank ? 0 : qt.grandTotal,
            bankAmount: bank ? qt.grandTotal : 0,
            bankAccountId: bank?.id,
            mfsQrAmount: 0,
            dueAmount: 0,
            advanceUsed: 0,
          },
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: now,
        };
        draft.posSales.unshift(sale);

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch.name,
          date,
          createdAt: now,
          referenceNo: invoiceNo,
          type: 'product_sale',
          drawerHead: 'product_service',
          summary: `Converted ${qt.quoteNo} for ${qt.customerName}`,
          amount: qt.grandTotal,
          paymentDestinationType: bank ? 'bank_account' : 'cash_drawer',
          paymentDestinationLabel: bank ? `${bank.bankName} (${bank.accountNumber.slice(-4)})` : 'Cash Drawer',
          bankAccountId: bank?.id,
          partyType: 'customer',
          partyId: qt.customerId,
          partyName: qt.customerName,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        qt.status = 'converted';
        qt.convertedInvoiceNo = invoiceNo;
        recordAudit(draft, req, tId, branchId, 'QUOTATION_CONVERTED', 'Quotation', qt.id, `Converted ${qt.quoteNo} to Sale ${invoiceNo}.`);
        return { quotation: qt, sale, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 5. BRANCH STOCK TRANSFERS, DRAWER TRANSFERS & DRAWER CHECKS
  // =========================================================================

  router.post('/erp/stock-transfers', requireAuth, requireTenantContext, requirePermission('products:edit'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const fromBranchId = String(b.fromBranchId || '');
      const toBranchId = String(b.toBranchId || '');
      const productId = String(b.productId || '');
      const qty = Math.max(0, Number(b.qty || 0));
      if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) {
        throw new Error('Select two different branches for stock transfer.');
      }
      if (!productId || qty <= 0) throw new Error('Select a product and positive transfer quantity.');

      const transfer = erpDb.withTransaction((draft) => {
        const fromBr = draft.branches.find((br) => br.tenantId === tId && br.id === fromBranchId);
        const toBr = draft.branches.find((br) => br.tenantId === tId && br.id === toBranchId);
        const product = draft.products.find((p) => p.tenantId === tId && p.id === productId);
        if (!fromBr || !toBr || !product) throw new Error('Invalid branch or product selected.');

        const stocks = { ...(product.branchStocks || { [product.branchId]: product.stockQty }) };
        const available = stocks[fromBranchId] ?? 0;
        if (available < qty) {
          throw new Error(`Insufficient stock in ${fromBr.name} (Available: ${available}).`);
        }

        stocks[fromBranchId] = roundMoney(available - qty);
        stocks[toBranchId] = roundMoney((stocks[toBranchId] ?? 0) + qty);
        product.branchStocks = stocks;
        const assigned = new Set(product.assignedBranchIds || [product.branchId]);
        assigned.add(toBranchId);
        product.assignedBranchIds = Array.from(assigned);

        const now = new Date().toISOString();
        const refNo = `STR-${Date.now().toString().slice(-6)}`;
        const record: StockTransfer = {
          id: uid('str'),
          tenantId: tId,
          transferNo: refNo,
          fromBranchId,
          fromBranchName: fromBr.name,
          toBranchId,
          toBranchName: toBr.name,
          productId: product.id,
          productName: product.name,
          qty,
          status: 'completed',
          note: String(b.note || '').trim(),
          createdBy: req.session!.name,
          createdAt: now,
        };
        draft.stockTransfers.unshift(record);

        draft.stockMovements.unshift({
          id: uid('smv'),
          tenantId: tId,
          branchId: fromBranchId,
          productId: product.id,
          productName: product.name,
          type: 'adjustment',
          qtyDelta: -qty,
          unitCost: product.costPrice,
          referenceNo: refNo,
          note: `Stock transfer to ${toBr.name}`,
          createdBy: req.session!.name,
          createdAt: now,
        });

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId: fromBranchId,
          branchName: fromBr.name,
          date: todayIso(),
          createdAt: now,
          referenceNo: refNo,
          type: 'stock_transfer',
          summary: `Stock Transfer: ${product.name} (x${qty}) ${fromBr.name} → ${toBr.name}`,
          amount: roundMoney(qty * product.costPrice),
          paymentDestinationType: 'cash_drawer',
          paymentDestinationLabel: `${fromBr.name} → ${toBr.name}`,
          partyType: 'internal',
          partyName: toBr.name,
          status: 'completed',
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, fromBranchId, 'STOCK_TRANSFERRED', 'StockTransfer', record.id, `Transferred ${qty} x ${product.name} from ${fromBr.name} to ${toBr.name}.`);
        return record;
      });
      res.status(201).json({ transfer });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/drawers/transfer', requireAuth, requireTenantContext, requirePermission('drawers:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const fromHead = (b.fromHead || 'product_service') as DrawerHead;
      const toType = b.toType === 'bank_account' ? 'bank_account' : 'drawer';
      const toHead = b.toHead ? (String(b.toHead) as DrawerHead) : undefined;
      const toBankAccountId = b.toBankAccountId ? String(b.toBankAccountId) : undefined;
      const amount = roundMoney(Number(b.amount || 0));
      const note = String(b.note || 'Drawer cash transfer').trim();

      if (amount <= 0) throw new Error('Transfer amount must be positive.');
      if (toType === 'drawer' && (!toHead || toHead === fromHead)) {
        throw new Error('Select a different target drawer.');
      }

      const result = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const branch = draft.branches.find((br) => br.id === branchId)!;
        const sourceDrawer = getOrCreateDrawer(draft, tId, branchId, fromHead);
        const now = new Date().toISOString();
        const refNo = `DTR-${Date.now().toString().slice(-6)}`;

        sourceDrawer.cashBalance = roundMoney(sourceDrawer.cashBalance - amount);
        sourceDrawer.updatedAt = now;

        let targetLabel = '';
        let voucherId: string | undefined;

        if (toType === 'bank_account') {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === toBankAccountId);
          if (!bank) throw new Error('Select a valid target Bank Account.');
          bank.currentBalance = roundMoney(bank.currentBalance + amount);
          targetLabel = `${bank.bankName} (${bank.accountNumber.slice(-4)})`;

          const voucher = postJournal(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: 'BANK',
            date: todayIso(),
            referenceNo: refNo,
            narration: `Drawer transfer from ${sourceDrawer.label} to ${targetLabel}: ৳${amount}`,
            createdBy: req.session!.name,
            lines: [
              { accountCode: bank.coaAccountCode || '1020', debit: amount, credit: 0, memo: `Deposit from ${sourceDrawer.label}` },
              { accountCode: '1010', debit: 0, credit: amount, memo: `Cash withdrawn from ${sourceDrawer.label}` },
            ],
          });
          voucherId = voucher.id;

          draft.bankTransactions.unshift({
            id: uid('btxn'),
            tenantId: tId,
            branchId,
            bankAccountId: bank.id,
            type: 'deposit',
            amount,
            bankCharge: 0,
            referenceNo: refNo,
            note: `Transfer from ${sourceDrawer.label} — ${note}`,
            journalVoucherId: voucher.id,
            createdBy: req.session!.name,
            createdAt: now,
          });
        } else {
          const targetDrawer = getOrCreateDrawer(draft, tId, branchId, toHead!);
          targetDrawer.cashBalance = roundMoney(targetDrawer.cashBalance + amount);
          targetDrawer.updatedAt = now;
          targetLabel = targetDrawer.label;
        }

        const transfer: DrawerTransfer = {
          id: uid('dtr'),
          tenantId: tId,
          branchId,
          referenceNo: refNo,
          fromHead,
          toHead: toType === 'bank_account' ? 'bank_account' : toHead!,
          bankAccountId: toBankAccountId,
          amount,
          note: note || targetLabel,
          journalVoucherId: voucherId,
          createdBy: req.session!.name,
          createdAt: now,
        };
        draft.drawerTransfers.unshift(transfer);

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch.name,
          date: todayIso(),
          createdAt: now,
          referenceNo: refNo,
          type: 'drawer_transfer',
          drawerHead: fromHead,
          summary: `Drawer Transfer: ${sourceDrawer.label} → ${targetLabel} (${note})`,
          amount,
          paymentDestinationType: toType === 'bank_account' ? 'bank_account' : 'cash_drawer',
          paymentDestinationLabel: targetLabel,
          bankAccountId: toBankAccountId,
          partyType: 'internal',
          partyName: targetLabel,
          status: 'completed',
          journalVoucherId: voucherId,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'DRAWER_TRANSFERRED', 'DrawerTransfer', transfer.id, `Transferred ৳${amount} from ${sourceDrawer.label} to ${targetLabel}.`);
        return { transfer };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/drawers/check', requireAuth, requireTenantContext, requirePermission('drawers:edit'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const drawerHead = (b.drawerHead || 'product_service') as DrawerHead;
      const checkType = b.checkType === 'opening' ? 'opening' : 'closing';
      const actualCash = roundMoney(Math.max(0, Number(b.actualCash ?? 0)));
      const note = String(b.note || '').trim();

      const record = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const drawer = getOrCreateDrawer(draft, tId, branchId, drawerHead);
        const expectedCash = drawer.cashBalance;
        const variance = roundMoney(actualCash - expectedCash);

        const created: DrawerCheckRecord = {
          id: uid('dchk'),
          tenantId: tId,
          branchId,
          drawerHead,
          checkType,
          expectedBalance: expectedCash,
          actualBalance: actualCash,
          variance,
          note,
          checkedBy: req.session!.name,
          createdAt: new Date().toISOString(),
        };
        draft.drawerChecks.unshift(created);
        recordAudit(
          draft,
          req,
          tId,
          branchId,
          'DRAWER_CHECK_LOGGED',
          'DrawerCheckRecord',
          created.id,
          `${checkType.toUpperCase()} drawer check on ${drawer.label}: Expected ৳${expectedCash}, Counted ৳${actualCash}, Variance ৳${variance}.`
        );
        return created;
      });
      res.status(201).json({ check: record });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 6. DEDICATED ASSIGN ROLE TO CREATED USERS ENDPOINT
  // =========================================================================

  const executeAssignRole = (req: AuthedRequest) => {
    const tId = activeTenantId(req);
    const b = req.body || {};
    const userId = String(b.userId || '').trim();
    const roleId = String(b.roleId || '').trim();
    const branchId = b.branchId ? String(b.branchId).trim() : undefined;
    if (!userId || !roleId) throw new Error('Select both a user and a role to assign.');

    return erpDb.withTransaction((draft) => {
      const user = draft.users.find((u) => u.tenantId === tId && u.id === userId);
      if (!user) throw new Error('Selected user not found in your workspace.');
      const role = draft.roles.find((r) => r.tenantId === tId && r.id === roleId);
      if (!role) throw new Error('Selected role not found in your workspace.');

      user.roleId = role.id;
      if (branchId) {
        user.branchId = resolveBranchId(req, draft, tId, branchId);
      }

      recordAudit(
        draft,
        req,
        tId,
        user.branchId,
        'ROLE_ASSIGNED',
        'UserAccount',
        user.id,
        `Assigned role "${role.name}" to user ${user.name} (${user.email}).`
      );

      const { passwordHash: _ph, passwordSalt: _ps, cashierPinHash: _ch, cashierPinSalt: _cs, ...safeUser } = user;
      return { user: safeUser, role };
    });
  };

  router.post(
    '/erp/roles/assign',
    requireAuth,
    requireTenantContext,
    requirePermission('staff_roles:edit'),
    (req: AuthedRequest, res) => {
      try {
        const result = executeAssignRole(req);
        res.json(result);
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // =========================================================================
  // 7. MOBILE-READY /api/v1/* STANDARDIZED REST ENVELOPE ENDPOINTS
  // =========================================================================

  router.get('/v1/bootstrap', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const scoped = erpDb.forTenant(tId);
      const pnl = computeProfitAndLoss(scoped.chartOfAccounts, scoped.journalVouchers);
      const bs = computeBalanceSheet(scoped.chartOfAccounts, scoped.journalVouchers);
      sendV1Success(res, 'Workspace data fetched successfully.', {
        tenant: scoped.tenant,
        branches: scoped.branches,
        products: scoped.products,
        services: scoped.services,
        customers: scoped.customers,
        mfsOperators: scoped.mfsOperators,
        banglaQrMdrConfigs: scoped.banglaQrMdrConfigs,
        categoryDrawers: scoped.categoryDrawers,
        bankAccounts: scoped.bankAccounts,
        summary: {
          netProfit: pnl.netProfit,
          totalAssets: bs.totalAssets,
          balanced: bs.isBalanced,
        },
      });
    } catch (err) {
      sendV1Error(res, err);
    }
  });

  router.get('/v1/reports/summary', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const scoped = erpDb.forTenant(tId);
      const pnl = computeProfitAndLoss(scoped.chartOfAccounts, scoped.journalVouchers);
      const bs = computeBalanceSheet(scoped.chartOfAccounts, scoped.journalVouchers);
      const totalSales = roundMoney(scoped.posSales.filter((s) => s.status === 'completed').reduce((sum, s) => sum + s.grandTotal, 0));
      const totalCustomerDue = roundMoney(scoped.customers.reduce((sum, c) => sum + c.receivableDue, 0));
      const totalSupplierDue = roundMoney(scoped.suppliers.reduce((sum, s) => sum + s.payableBalance, 0));
      const totalDsrProfit = roundMoney(scoped.flexiloadRefills.reduce((sum, r) => sum + r.dsrCommissionAmount, 0));
      sendV1Success(res, 'Financial report summary generated.', {
        totalSales,
        totalCustomerDue,
        totalSupplierDue,
        totalDsrProfit,
        netProfit: pnl.netProfit,
        totalAssets: bs.totalAssets,
        totalLiabilitiesAndEquity: bs.totalLiabilitiesAndEquity,
        balanced: bs.isBalanced,
      });
    } catch (err) {
      sendV1Error(res, err);
    }
  });

  router.post(
    '/v1/flexiload/refills',
    requireAuth,
    requireTenantContext,
    requirePermission('flexiload:create'),
    (req: AuthedRequest, res) => {
      try {
        const result = executeFlexiloadRefill(req);
        sendV1Success(res, 'Flexiload stock refilled and DSR commission posted.', result, undefined, 201);
      } catch (err) {
        sendV1Error(res, err);
      }
    }
  );

  router.post(
    '/v1/roles/assign',
    requireAuth,
    requireTenantContext,
    requirePermission('staff_roles:edit'),
    (req: AuthedRequest, res) => {
      try {
        const result = executeAssignRole(req);
        sendV1Success(res, 'Role assigned to user successfully.', result);
      } catch (err) {
        sendV1Error(res, err);
      }
    }
  );
}
