import type { Router, Response } from 'express';
import {
  hashSecret,
  requireAuth,
  requirePermission,
  requireTenantContext,
  type AuthedRequest,
} from './auth.ts';
import {
  erpDb,
  nextVoucherNo,
  todayIso,
  uid,
  type ErpDatabaseState,
} from './db/store.ts';
import {
  buildValidatedJournalVoucher,
  computeCustomerNetBalance,
  type JournalDraft,
} from '../shared/accountingEngine.ts';
import {
  applyDrawerDueCollection,
  calculateBanglaQrMdrSplit,
  normalizeDrawerDues,
  roundMoney,
} from '../shared/commissionEngine.ts';
import type {
  BanglaQrMdrConfig,
  Branch,
  CategoryDrawer,
  CommissionMode,
  CommissionSlab,
  DrawerHead,
  MfsOperator,
  MfsTransaction,
  UnifiedTransaction,
  UnifiedTxnType,
  UserAccount,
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
  const preferred = requestedBranchId || req.session?.branchId || undefined;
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
  summary: string,
  before?: Record<string, unknown>,
  after?: Record<string, unknown>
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
    before,
    after,
    createdAt: new Date().toISOString(),
  });
}

function handleError(res: Response, err: unknown): void {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(400).json({ error: message });
}

export function registerExtendedRoutes(router: Router): void {
  // =========================================================================
  // 1. FLEXILOAD OPERATOR SETUP & LIVE API-LINKED OPERATOR COMMISSIONS
  // =========================================================================

  router.get('/erp/flexiload/operators', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const state = erpDb.getReadOnlyState();
      const operators = state.mfsOperators.filter(
        (o) => o.tenantId === tId && o.category === 'flexiload'
      );
      res.json({ operators });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post(
    '/erp/flexiload/operators',
    requireAuth,
    requireTenantContext,
    requirePermission('flexiload:create'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const name = String(b.name || '').trim();
        const operatorCode = String(b.operatorCode || '').trim().toUpperCase();
        if (!name) throw new Error('Operator name is required.');
        if (!operatorCode) throw new Error('Operator code is required (e.g. GP, ROBI, SKT).');

        const prefixesRaw = Array.isArray(b.numberPrefixes)
          ? b.numberPrefixes
          : String(b.numberPrefixes || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);

        const created = erpDb.withTransaction((draft) => {
          const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
          const duplicate = draft.mfsOperators.find(
            (o) =>
              o.tenantId === tId &&
              o.category === 'flexiload' &&
              (o.operatorCode?.toUpperCase() === operatorCode || o.name.toLowerCase() === name.toLowerCase())
          );
          if (duplicate) {
            throw new Error(`Flexiload operator "${name}" (${operatorCode}) already exists.`);
          }

          const now = new Date().toISOString();
          const op: MfsOperator = {
            id: uid('flx'),
            tenantId: tId,
            branchId,
            name,
            operatorCode,
            numberPrefixes: prefixesRaw,
            category: 'flexiload',
            simOrWalletNumber: String(b.simOrWalletNumber || '01700-000000').trim(),
            deviceLabel: String(b.deviceLabel || `${name} Counter SIM`).trim(),
            floatBalance: roundMoney(Math.max(0, Number(b.floatBalance || 0))),
            commissionMode: (b.commissionMode || 'flat_percent') as CommissionMode,
            flatPercent: Number(b.flatPercent ?? 2.75),
            flatFee: Number(b.flatFee ?? 0),
            slabs: Array.isArray(b.slabs) ? (b.slabs as CommissionSlab[]) : [],
            defaultDsrCommissionType: b.defaultDsrCommissionType === 'flat_per_1000' ? 'flat_per_1000' : 'percent',
            defaultDsrCommissionRate: Math.max(0, Number(b.defaultDsrCommissionRate ?? b.flatPercent ?? 2.75)),
            feeDirection: 'earned_commission',
            dailyLimit: Math.max(0, Number(b.dailyLimit || 100000)),
            monthlyLimit: Math.max(0, Number(b.monthlyLimit || 1500000)),
            warningThresholdPercent: Math.min(100, Math.max(50, Number(b.warningThresholdPercent || 80))),
            todayVolume: 0,
            monthVolume: 0,
            active: b.active !== false,
            coaAccountCode: '1030',
            updatedAt: now,
          };

          draft.mfsOperators.push(op);

          if (op.floatBalance > 0) {
            const drawer = getOrCreateDrawer(draft, tId, branchId, 'flexiload');
            drawer.digitalBalance = roundMoney(drawer.digitalBalance + op.floatBalance);
            drawer.updatedAt = now;
            postJournal(draft, tId, {
              tenantId: tId,
              branchId,
              voucherType: 'MFS_FLEXILOAD',
              date: todayIso(),
              referenceNo: `FLX-OPEN-${operatorCode}`,
              narration: `Opening Flexiload float for ${op.name} (${operatorCode})`,
              createdBy: req.session!.name,
              lines: [
                { accountCode: '1030', debit: op.floatBalance, credit: 0, memo: `${op.name} opening float` },
                { accountCode: '1010', debit: 0, credit: op.floatBalance, memo: 'Cash allocated to Flexiload SIM' },
              ],
            });
          }

          recordAudit(
            draft,
            req,
            tId,
            branchId,
            'FLEXILOAD_OPERATOR_CREATED',
            'MfsOperator',
            op.id,
            `Created Flexiload operator ${op.name} (${operatorCode}) with prefixes [${prefixesRaw.join(', ')}].`,
            undefined,
            { name: op.name, operatorCode, numberPrefixes: prefixesRaw }
          );
          return op;
        });

        res.status(201).json({ operator: created });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.put(
    '/erp/flexiload/operators/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('flexiload:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const opId = String(req.params.id);
        const b = req.body || {};

        const updated = erpDb.withTransaction((draft) => {
          const op = draft.mfsOperators.find(
            (o) => o.tenantId === tId && o.id === opId && o.category === 'flexiload'
          );
          if (!op) throw new Error('Flexiload operator not found.');
          const before = {
            name: op.name,
            operatorCode: op.operatorCode,
            numberPrefixes: op.numberPrefixes,
            active: op.active,
          };

          if (b.name !== undefined) op.name = String(b.name).trim() || op.name;
          if (b.operatorCode !== undefined) op.operatorCode = String(b.operatorCode).trim().toUpperCase() || op.operatorCode;
          if (b.numberPrefixes !== undefined) {
            op.numberPrefixes = Array.isArray(b.numberPrefixes)
              ? b.numberPrefixes.map((p: unknown) => String(p).trim()).filter(Boolean)
              : String(b.numberPrefixes)
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
          }
          if (b.simOrWalletNumber !== undefined) op.simOrWalletNumber = String(b.simOrWalletNumber).trim();
          if (b.deviceLabel !== undefined) op.deviceLabel = String(b.deviceLabel).trim();
          if (b.dailyLimit !== undefined) op.dailyLimit = Math.max(0, Number(b.dailyLimit) || 0);
          if (b.monthlyLimit !== undefined) op.monthlyLimit = Math.max(0, Number(b.monthlyLimit) || 0);
          if (b.defaultDsrCommissionType === 'flat' || b.defaultDsrCommissionType === 'percent') {
            op.defaultDsrCommissionType = b.defaultDsrCommissionType;
          }
          if (b.defaultDsrCommissionRate !== undefined) {
            op.defaultDsrCommissionRate = Math.max(0, Number(b.defaultDsrCommissionRate) || 0);
          }
          if (b.branchId !== undefined) op.branchId = resolveBranchId(req, draft, tId, String(b.branchId));
          if (b.active !== undefined) op.active = Boolean(b.active);
          op.updatedAt = new Date().toISOString();

          recordAudit(
            draft,
            req,
            tId,
            op.branchId,
            'FLEXILOAD_OPERATOR_UPDATED',
            'MfsOperator',
            op.id,
            `Updated Flexiload operator ${op.name} (${op.operatorCode}) — status: ${op.active ? 'Enabled' : 'Disabled'}.`,
            before,
            { name: op.name, operatorCode: op.operatorCode, numberPrefixes: op.numberPrefixes, active: op.active }
          );
          return op;
        });

        res.json({ operator: updated });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // Live API-linked Commission endpoint: always reads directly from live operators collection
  router.get('/erp/flexiload/commissions', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const state = erpDb.getReadOnlyState();
      const commissions = state.mfsOperators
        .filter((o) => o.tenantId === tId && o.category === 'flexiload')
        .map((o) => ({
          operatorId: o.id,
          operatorName: o.name,
          operatorCode: o.operatorCode || o.name.slice(0, 4).toUpperCase(),
          numberPrefixes: o.numberPrefixes || [],
          branchId: o.branchId,
          active: o.active,
          floatBalance: o.floatBalance,
          commissionMode: o.commissionMode,
          flatPercent: o.flatPercent,
          flatFee: o.flatFee,
          slabs: o.slabs || [],
          updatedAt: o.updatedAt || new Date().toISOString(),
        }));
      res.json({ commissions });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.put(
    '/erp/flexiload/commissions/:operatorId',
    requireAuth,
    requireTenantContext,
    requirePermission('flexiload:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const operatorId = String(req.params.operatorId);
        const b = req.body || {};

        const updated = erpDb.withTransaction((draft) => {
          const op = draft.mfsOperators.find(
            (o) => o.tenantId === tId && o.id === operatorId && o.category === 'flexiload'
          );
          if (!op) throw new Error('Flexiload operator not found.');

          const before = {
            commissionMode: op.commissionMode,
            flatPercent: op.flatPercent,
            flatFee: op.flatFee,
            slabs: op.slabs,
          };

          const mode = (b.commissionMode || op.commissionMode) as CommissionMode;
          if (!['flat_percent', 'flat_fee', 'combo', 'slab'].includes(mode)) {
            throw new Error('Invalid commission calculation mode.');
          }
          op.commissionMode = mode;
          op.flatPercent = Math.max(0, Number(b.flatPercent ?? op.flatPercent));
          op.flatFee = Math.max(0, Number(b.flatFee ?? op.flatFee));
          if (Array.isArray(b.slabs)) {
            op.slabs = (b.slabs as CommissionSlab[]).map((s) => ({
              minAmount: Math.max(0, Number(s.minAmount || 0)),
              maxAmount: Math.max(0, Number(s.maxAmount || 0)),
              mode: s.mode === 'flat_fee' ? 'flat_fee' : 'flat_percent',
              value: Math.max(0, Number(s.value || 0)),
            }));
          }
          op.updatedAt = new Date().toISOString();

          recordAudit(
            draft,
            req,
            tId,
            op.branchId,
            'FLEXILOAD_COMMISSION_UPDATED',
            'MfsOperator',
            op.id,
            `Updated commission rule for ${op.name} (${op.operatorCode}): ${op.commissionMode} (${op.flatPercent}% / ৳${op.flatFee}).`,
            before,
            { commissionMode: op.commissionMode, flatPercent: op.flatPercent, flatFee: op.flatFee, slabs: op.slabs }
          );
          return op;
        });

        res.json({ operator: updated });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // =========================================================================
  // 2. BANGLA QR (RECEIVE-ONLY) MDR SETUP & RECEIVE SETTLEMENT POSTING
  // =========================================================================

  router.get('/erp/bangla-qr/mdr-config', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const state = erpDb.getReadOnlyState();
      const configs = state.banglaQrMdrConfigs.filter((c) => c.tenantId === tId);
      res.json({ configs });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.put(
    '/erp/bangla-qr/mdr-config',
    requireAuth,
    requireTenantContext,
    requirePermission('mfs_qr:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const customerChargeMode = b.customerChargeMode === 'flat' ? 'flat' : 'percent';
        const bankMdrMode = b.bankMdrMode === 'flat' ? 'flat' : 'percent';
        const customerChargeValue = Math.max(0, Number(b.customerChargeValue ?? 1.0));
        const bankMdrValue = Math.max(0, Number(b.bankMdrValue ?? 0.8));
        const settlementBankAccountId = String(b.settlementBankAccountId || '');
        const label = String(b.label || 'Bangla QR Receive (Merchant MDR)').trim();

        const config = erpDb.withTransaction((draft) => {
          const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === settlementBankAccountId);
          if (!bank) throw new Error('Select a valid Bank Account for Bangla QR settlements.');

          const now = new Date().toISOString();
          let existing = draft.banglaQrMdrConfigs.find((c) => c.tenantId === tId);
          if (!existing) {
            existing = {
              id: uid('bqr'),
              tenantId: tId,
              branchId,
              label,
              receiveOnly: true,
              customerChargeMode,
              customerChargeValue,
              bankMdrMode,
              bankMdrValue,
              settlementBankAccountId: bank.id,
              active: true,
              updatedAt: now,
            };
            draft.banglaQrMdrConfigs.push(existing);
          } else {
            existing.label = label;
            existing.customerChargeMode = customerChargeMode;
            existing.customerChargeValue = customerChargeValue;
            existing.bankMdrMode = bankMdrMode;
            existing.bankMdrValue = bankMdrValue;
            existing.settlementBankAccountId = bank.id;
            existing.active = b.active !== false;
            existing.updatedAt = now;
          }

          // Also keep the Bangla QR operator MDR rate synced for unified display
          const qrOp = draft.mfsOperators.find((o) => o.tenantId === tId && o.category === 'bangla_qr');
          if (qrOp) {
            qrOp.flatPercent = bankMdrMode === 'percent' ? bankMdrValue : qrOp.flatPercent;
            qrOp.flatFee = bankMdrMode === 'flat' ? bankMdrValue : 0;
            qrOp.updatedAt = now;
          }

          recordAudit(
            draft,
            req,
            tId,
            branchId,
            'BANGLA_QR_MDR_UPDATED',
            'BanglaQrMdrConfig',
            existing.id,
            `Updated Bangla QR MDR rule: Customer Charge ${customerChargeValue}${customerChargeMode === 'percent' ? '%' : ' BDT'}, Bank MDR ${bankMdrValue}${bankMdrMode === 'percent' ? '%' : ' BDT'}, Bank: ${bank.bankName}.`
          );
          return existing;
        });

        res.json({ config });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.post(
    '/erp/bangla-qr/receive',
    requireAuth,
    requireTenantContext,
    requirePermission('mfs_qr:create'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const receivedAmount = roundMoney(Number(b.receivedAmount || 0));
        if (receivedAmount <= 0) throw new Error('Enter a valid amount received via Bangla QR.');
        const customerName = String(b.customerName || 'Walk-in Customer').trim();
        const customerPhone = String(b.customerPhone || '').trim();
        const referenceId = String(b.referenceId || `BQR-${Date.now().toString().slice(-6)}`).trim();
        const settlementMode = b.settlementMode === 'cash_payout' ? 'cash_payout' : 'merchant_receive';

        const result = erpDb.withTransaction((draft) => {
          const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
          const branch = draft.branches.find((br) => br.id === branchId)!;
          const requestedChannelId = b.channelId ? String(b.channelId) : '';
          const cfg: BanglaQrMdrConfig | undefined =
            (requestedChannelId
              ? draft.banglaQrMdrConfigs.find((c) => c.tenantId === tId && c.id === requestedChannelId)
              : undefined) || draft.banglaQrMdrConfigs.find((c) => c.tenantId === tId);
          const bankId = String(b.bankAccountId || cfg?.settlementBankAccountId || '');
          const bank =
            draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankId) ||
            draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.status === 'active');
          if (!bank) throw new Error('No active Bank Account found for Bangla QR settlement.');

          const split = calculateBanglaQrMdrSplit({
            receivedAmount,
            customerChargeMode: cfg?.customerChargeMode || 'percent',
            customerChargeValue: cfg?.customerChargeValue ?? 1.0,
            bankMdrMode: cfg?.bankMdrMode || 'percent',
            bankMdrValue: cfg?.bankMdrValue ?? 0.8,
          });

          const now = new Date().toISOString();
          const date = todayIso();

          // Update Bank Account balance with net settlement (Gross Collected - Bank MDR)
          bank.currentBalance = roundMoney(bank.currentBalance + split.netBankSettlement);

          // Update MFS & Bangla QR Drawer
          const mfsDrawer = getOrCreateDrawer(draft, tId, branchId, 'mfs');
          if (settlementMode === 'cash_payout') {
            mfsDrawer.cashBalance = roundMoney(mfsDrawer.cashBalance - receivedAmount);
          }
          mfsDrawer.digitalBalance = roundMoney(mfsDrawer.digitalBalance + split.netBankSettlement);
          mfsDrawer.updatedAt = now;

          // Update Bangla QR operator stats if present
          const qrOp = draft.mfsOperators.find((o) => o.tenantId === tId && o.category === 'bangla_qr');
          if (qrOp) {
            qrOp.todayVolume = roundMoney(qrOp.todayVolume + receivedAmount);
            qrOp.monthVolume = roundMoney(qrOp.monthVolume + receivedAmount);
            qrOp.updatedAt = now;
          }

          // Post balanced Double-Entry Journal Voucher
          const jvLines: JournalDraft['lines'] = [
            {
              accountCode: '1020',
              debit: split.netBankSettlement,
              credit: 0,
              memo: `Net Bangla QR settlement into ${bank.bankName}`,
            },
          ];
          if (split.bankMdr > 0) {
            jvLines.push({
              accountCode: '5050',
              debit: split.bankMdr,
              credit: 0,
              memo: 'Bank MDR deducted on Bangla QR receive',
            });
          }
          jvLines.push({
            accountCode: settlementMode === 'cash_payout' ? '1010' : '4010',
            debit: 0,
            credit: split.receivedAmount,
            memo:
              settlementMode === 'cash_payout'
                ? 'Cash paid to customer against Bangla QR receive'
                : 'Received via Bangla QR (Merchant Payment)',
          });
          if (split.customerCharge > 0) {
            jvLines.push({
              accountCode: '4030',
              debit: 0,
              credit: split.customerCharge,
              memo: 'Customer Charge collected on Bangla QR',
            });
          }

          const voucher = postJournal(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: 'BANGLA_QR',
            date,
            referenceNo: referenceId,
            narration: `Received via Bangla QR ${referenceId}: ৳${split.receivedAmount} + Charge ৳${split.customerCharge} − Bank MDR ৳${split.bankMdr} = Your Profit ৳${split.netProfit} (${bank.bankName})`,
            createdBy: req.session!.name,
            lines: jvLines,
          });

          const mfsTxn: MfsTransaction = {
            id: uid('mtxn'),
            tenantId: tId,
            branchId,
            operatorId: qrOp?.id || 'bangla_qr',
            operatorName: 'Bangla QR (Receive Only)',
            category: 'bangla_qr',
            targetNumber: customerPhone || customerName,
            amount: split.receivedAmount,
            commissionOrFee: split.netProfit,
            customerCharge: split.customerCharge,
            bankMdr: split.bankMdr,
            netProfit: split.netProfit,
            settlementBankAccountId: bank.id,
            feeDirection: split.netProfit >= 0 ? 'earned_commission' : 'incurred_charge',
            netCashImpact: settlementMode === 'cash_payout' ? -split.receivedAmount : 0,
            status: 'completed',
            referenceId,
            journalVoucherId: voucher.id,
            createdBy: req.session!.name,
            createdAt: now,
          };
          draft.mfsTransactions.unshift(mfsTxn);

          draft.bankTransactions.unshift({
            id: uid('btxn'),
            tenantId: tId,
            branchId,
            bankAccountId: bank.id,
            type: 'settlement',
            amount: split.netBankSettlement,
            bankCharge: split.bankMdr,
            referenceNo: referenceId,
            note: `Received via Bangla QR (${customerName}) · Charge ৳${split.customerCharge} · MDR ৳${split.bankMdr} · Profit ৳${split.netProfit}`,
            journalVoucherId: voucher.id,
            createdBy: req.session!.name,
            createdAt: now,
          });

          const utxn: UnifiedTransaction = {
            id: uid('utxn'),
            tenantId: tId,
            branchId,
            branchName: branch.name,
            date,
            createdAt: now,
            referenceNo: referenceId,
            type: 'bangla_qr_receive',
            drawerHead: 'mfs',
            summary: `Received via Bangla QR (${customerName}) · Charge ৳${split.customerCharge} − MDR ৳${split.bankMdr} = Profit ৳${split.netProfit}`,
            amount: split.receivedAmount,
            customerCharge: split.customerCharge,
            bankMdr: split.bankMdr,
            netProfit: split.netProfit,
            paymentDestinationType: 'bank_account',
            paymentDestinationLabel: `${bank.bankName} (${bank.accountNumber.slice(-4)})`,
            bankAccountId: bank.id,
            partyType: 'customer',
            partyName: customerName,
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
            'BANGLA_QR_RECEIVED',
            'MfsTransaction',
            mfsTxn.id,
            `Received ৳${split.receivedAmount} via Bangla QR into ${bank.bankName} (Charge ৳${split.customerCharge}, MDR ৳${split.bankMdr}, Profit ৳${split.netProfit}).`
          );

          return { transaction: mfsTxn, split, voucher, bank };
        });

        res.status(201).json(result);
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // =========================================================================
  // 3. DIRECT CUSTOMER DAR / DUE ENTRY FROM POS & DRAWER-WISE DUE COLLECTION
  // =========================================================================

  router.post(
    '/erp/pos/direct-due',
    requireAuth,
    requireTenantContext,
    requirePermission('pos:create'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const customerId = String(b.customerId || '');
        const amount = roundMoney(Number(b.amount || 0));
        const drawerHead = (b.drawerHead || 'product_service') as DrawerHead;
        const note = String(b.note || 'Direct Dar / Due recorded at POS').trim();

        if (!customerId) throw new Error('Select a customer to record Dar / Due.');
        if (amount <= 0) throw new Error('Enter a valid Dar / Due amount.');
        if (!['product_service', 'mfs', 'flexiload'].includes(drawerHead)) {
          throw new Error('Select a valid drawer head (Product & Service, MFS, or Flexiload).');
        }

        const result = erpDb.withTransaction((draft) => {
          const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
          const branch = draft.branches.find((br) => br.id === branchId)!;
          const customer = draft.customers.find((c) => c.tenantId === tId && c.id === customerId);
          if (!customer) throw new Error('Customer not found.');

          const now = new Date().toISOString();
          const date = todayIso();
          const refNo = `DAR-${Date.now().toString().slice(-6)}`;

          const currentDues = normalizeDrawerDues(customer.drawerDues, customer.receivableDue);
          const currentCollected = normalizeDrawerDues(customer.drawerCollected, 0);
          currentDues[drawerHead] = roundMoney(currentDues[drawerHead] + amount);
          customer.drawerDues = currentDues;
          customer.drawerCollected = currentCollected;
          customer.receivableDue = roundMoney(customer.receivableDue + amount);
          if (b.promisedPaymentDate) {
            customer.promisedPaymentDate = String(b.promisedPaymentDate).trim();
          }

          const drawer = getOrCreateDrawer(draft, tId, branchId, drawerHead);
          drawer.totalDueOutstanding = roundMoney(drawer.totalDueOutstanding + amount);
          drawer.updatedAt = now;

          const creditAccount = drawerHead === 'product_service' ? '4010' : '1030';
          const voucher = postJournal(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: 'DENA_PAWNA',
            date,
            referenceNo: refNo,
            narration: `Direct Dar / Due (${drawer.label}) for ${customer.name}: ৳${amount} — ${note}`,
            createdBy: req.session!.name,
            lines: [
              { accountCode: '1100', debit: amount, credit: 0, memo: `Dar / Due added (${drawer.label})` },
              {
                accountCode: creditAccount,
                debit: 0,
                credit: amount,
                memo: drawerHead === 'product_service' ? 'Credit product/service billing' : `${drawer.label} credit disbursement`,
              },
            ],
          });

          customer.ledger.unshift({
            id: uid('cled'),
            date,
            type: 'direct_due',
            drawerHead,
            paymentDestination: 'Dar / Due Credit',
            referenceNo: refNo,
            note: `[${drawer.label}] ${note}`,
            receivableDelta: amount,
            payableDelta: 0,
            resultingNetBalance: computeCustomerNetBalance(customer),
            journalVoucherId: voucher.id,
          });

          const utxn: UnifiedTransaction = {
            id: uid('utxn'),
            tenantId: tId,
            branchId,
            branchName: branch.name,
            date,
            createdAt: now,
            referenceNo: refNo,
            type: 'dar_due',
            drawerHead,
            summary: `Direct Dar / Due (${drawer.label}) — ${note}`,
            amount,
            paymentDestinationType: 'due_credit',
            paymentDestinationLabel: `${drawer.label} (Dar / Due)`,
            partyType: 'customer',
            partyId: customer.id,
            partyName: customer.name,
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
            'DIRECT_DAR_DUE_RECORDED',
            'Customer',
            customer.id,
            `Recorded ৳${amount} Dar / Due for ${customer.name} under ${drawer.label}.`
          );

          return { customer, drawer, voucher, transaction: utxn };
        });

        res.status(201).json(result);
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.post(
    '/erp/drawers/due-collection',
    requireAuth,
    requireTenantContext,
    requirePermission('drawers:create'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const customerId = String(b.customerId || '');
        const drawerHead = (b.drawerHead || 'product_service') as DrawerHead;
        const amount = roundMoney(Number(b.amount || 0));
        const destinationType = b.destinationType === 'bank_account' ? 'bank_account' : 'cash_drawer';
        const bankAccountId = b.bankAccountId ? String(b.bankAccountId) : undefined;
        const note = String(b.note || 'Customer Due Collection').trim();

        if (!customerId) throw new Error('Select a customer.');
        if (amount <= 0) throw new Error('Enter a valid collection amount.');
        if (!['product_service', 'mfs', 'flexiload'].includes(drawerHead)) {
          throw new Error('Select a valid drawer head.');
        }

        const result = erpDb.withTransaction((draft) => {
          const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
          const branch = draft.branches.find((br) => br.id === branchId)!;
          const customer = draft.customers.find((c) => c.tenantId === tId && c.id === customerId);
          if (!customer) throw new Error('Customer not found.');

          const bank =
            destinationType === 'bank_account'
              ? draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId) ||
                draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.status === 'active')
              : undefined;
          if (destinationType === 'bank_account' && !bank) {
            throw new Error('Select an active Bank Account for this Due Collection.');
          }

          const now = new Date().toISOString();
          const date = todayIso();
          const refNo = `COL-${Date.now().toString().slice(-6)}`;

          const currentDues = normalizeDrawerDues(customer.drawerDues, customer.receivableDue);
          const currentCollected = normalizeDrawerDues(customer.drawerCollected, 0);
          const allocation = applyDrawerDueCollection(currentDues, currentCollected, drawerHead, amount);

          customer.drawerDues = allocation.nextDues;
          customer.drawerCollected = allocation.nextCollected;
          customer.receivableDue = roundMoney(
            allocation.nextDues.product_service + allocation.nextDues.mfs + allocation.nextDues.flexiload
          );
          if (allocation.overflowToAdvance > 0) {
            customer.payableAdvance = roundMoney(customer.payableAdvance + allocation.overflowToAdvance);
          }

          const drawer = getOrCreateDrawer(draft, tId, branchId, drawerHead);
          drawer.totalDueOutstanding = roundMoney(Math.max(0, drawer.totalDueOutstanding - allocation.appliedToDue));
          drawer.totalDueCollected = roundMoney(drawer.totalDueCollected + allocation.appliedToDue);
          if (destinationType === 'cash_drawer') {
            drawer.cashBalance = roundMoney(drawer.cashBalance + amount);
          }
          drawer.updatedAt = now;

          if (bank) {
            bank.currentBalance = roundMoney(bank.currentBalance + amount);
          }

          const debitAcc = destinationType === 'bank_account' ? '1020' : '1010';
          const destLabel = bank ? `${bank.bankName} (${bank.accountNumber.slice(-4)})` : 'Cash Drawer';
          const jvLines: JournalDraft['lines'] = [
            { accountCode: debitAcc, debit: amount, credit: 0, memo: `Due Collection into ${destLabel}` },
          ];
          if (allocation.appliedToDue > 0) {
            jvLines.push({
              accountCode: '1100',
              debit: 0,
              credit: allocation.appliedToDue,
              memo: `Settled ${drawer.label} Dar / Due`,
            });
          }
          if (allocation.overflowToAdvance > 0) {
            jvLines.push({
              accountCode: '2020',
              debit: 0,
              credit: allocation.overflowToAdvance,
              memo: 'Excess collection credited as Customer Advance (Pawna)',
            });
          }

          const voucher = postJournal(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: 'DENA_PAWNA',
            date,
            referenceNo: refNo,
            narration: `Due Collection (${drawer.label}) from ${customer.name}: ৳${amount} into ${destLabel}`,
            createdBy: req.session!.name,
            lines: jvLines,
          });

          if (bank) {
            draft.bankTransactions.unshift({
              id: uid('btxn'),
              tenantId: tId,
              branchId,
              bankAccountId: bank.id,
              type: 'settlement',
              amount,
              bankCharge: 0,
              referenceNo: refNo,
              note: `Due Collection (${drawer.label}) from ${customer.name}`,
              journalVoucherId: voucher.id,
              createdBy: req.session!.name,
              createdAt: now,
            });
          }

          customer.ledger.unshift({
            id: uid('cled'),
            date,
            type: 'due_collection',
            drawerHead,
            paymentDestination: destLabel,
            bankAccountId: bank?.id,
            referenceNo: refNo,
            note: `[${drawer.label}] Due Collection via ${destLabel} — ${note}`,
            receivableDelta: -allocation.appliedToDue,
            payableDelta: allocation.overflowToAdvance,
            resultingNetBalance: computeCustomerNetBalance(customer),
            journalVoucherId: voucher.id,
          });

          const utxn: UnifiedTransaction = {
            id: uid('utxn'),
            tenantId: tId,
            branchId,
            branchName: branch.name,
            date,
            createdAt: now,
            referenceNo: refNo,
            type: 'due_collection',
            drawerHead,
            summary: `Due Collection (${drawer.label}) from ${customer.name} — ${note}`,
            amount,
            paymentDestinationType: destinationType,
            paymentDestinationLabel: destLabel,
            bankAccountId: bank?.id,
            partyType: 'customer',
            partyId: customer.id,
            partyName: customer.name,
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
            'DRAWER_DUE_COLLECTED',
            'Customer',
            customer.id,
            `Collected ৳${amount} against ${drawer.label} from ${customer.name} into ${destLabel}.`
          );

          return { customer, drawer, voucher, transaction: utxn };
        });

        res.status(201).json(result);
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // =========================================================================
  // 4. UNIFIED TRANSACTIONS SEARCH & FILTER API
  // =========================================================================

  router.get('/erp/transactions', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const tenantData = erpDb.forTenant(tId);
      const branchById = new Map(tenantData.branches.map((b) => [b.id, b.name]));
      const bankById = new Map(tenantData.bankAccounts.map((b) => [b.id, `${b.bankName} (${b.accountNumber.slice(-4)})`]));

      // Merge explicit unifiedTransactions with any POS sales / bank txns / expenses / supplier entries not yet logged
      const existingRefs = new Set(tenantData.unifiedTransactions.map((t) => `${t.type}:${t.referenceNo}`));
      const combined: UnifiedTransaction[] = [...tenantData.unifiedTransactions];

      for (const sale of tenantData.posSales) {
        const hasService = sale.lines.some((l) => l.lineType === 'service');
        const hasProduct = sale.lines.some((l) => l.lineType === 'product');
        const inferredType: UnifiedTxnType = hasProduct ? 'product_sale' : hasService ? 'service_bill' : 'mfs';
        const key = `${inferredType}:${sale.invoiceNo}`;
        if (!existingRefs.has(key) && !existingRefs.has(`product_sale:${sale.invoiceNo}`)) {
          const isBank = sale.payment.bankAmount > 0 && sale.payment.cash === 0;
          const isDue = sale.payment.dueAmount > 0 && sale.payment.cash === 0 && sale.payment.bankAmount === 0;
          combined.push({
            id: `utxn_sale_${sale.id}`,
            tenantId: tId,
            branchId: sale.branchId,
            branchName: branchById.get(sale.branchId) || 'Main Branch',
            date: sale.createdAt.slice(0, 10),
            createdAt: sale.createdAt,
            referenceNo: sale.invoiceNo,
            type: inferredType,
            drawerHead: 'product_service',
            summary: sale.lines.map((l) => `${l.label} x${l.qty}`).join(', '),
            amount: sale.grandTotal,
            paymentDestinationType: isBank ? 'bank_account' : isDue ? 'due_credit' : 'cash_drawer',
            paymentDestinationLabel: isBank
              ? bankById.get(sale.payment.bankAccountId || '') || 'Bank Account'
              : isDue
              ? 'Customer Dar / Due'
              : sale.payment.bankAmount > 0
              ? `Split (Cash + ${bankById.get(sale.payment.bankAccountId || '') || 'Bank'})`
              : 'Cash Drawer',
            bankAccountId: sale.payment.bankAccountId,
            partyType: 'customer',
            partyId: sale.customerId,
            partyName: sale.customerName,
            status: sale.status === 'returned' ? 'returned' : 'completed',
            journalVoucherId: sale.journalVoucherId,
            createdBy: sale.createdBy,
          });
        }
      }

      for (const bt of tenantData.bankTransactions) {
        if (bt.type === 'settlement') continue;
        const key = `bank_cash_transfer:${bt.referenceNo}`;
        if (!existingRefs.has(key)) {
          combined.push({
            id: `utxn_bnk_${bt.id}`,
            tenantId: tId,
            branchId: bt.branchId,
            branchName: branchById.get(bt.branchId) || 'Main Branch',
            date: bt.createdAt.slice(0, 10),
            createdAt: bt.createdAt,
            referenceNo: bt.referenceNo,
            type: 'bank_cash_transfer',
            summary: `${bt.type.toUpperCase()} — ${bt.note}`,
            amount: bt.amount,
            paymentDestinationType: 'bank_account',
            paymentDestinationLabel: bankById.get(bt.bankAccountId) || 'Bank Account',
            bankAccountId: bt.bankAccountId,
            partyType: 'internal',
            partyName: bankById.get(bt.bankAccountId) || 'Bank Account',
            status: 'completed',
            journalVoucherId: bt.journalVoucherId,
            createdBy: bt.createdBy,
          });
        }
      }

      for (const exp of tenantData.expenses) {
        const key = `expense:${exp.id}`;
        if (!existingRefs.has(key)) {
          combined.push({
            id: `utxn_exp_${exp.id}`,
            tenantId: tId,
            branchId: exp.branchId,
            branchName: branchById.get(exp.branchId) || 'Main Branch',
            date: exp.date,
            createdAt: exp.createdAt,
            referenceNo: exp.id.toUpperCase(),
            type: 'expense',
            summary: `${exp.category} — ${exp.note}`,
            amount: exp.amount,
            paymentDestinationType: exp.paymentMethod === 'bank' ? 'bank_account' : 'cash_drawer',
            paymentDestinationLabel:
              exp.paymentMethod === 'bank'
                ? bankById.get(exp.bankAccountId || '') || 'Bank Account'
                : 'Cash Drawer',
            bankAccountId: exp.bankAccountId,
            partyType: 'internal',
            partyName: exp.category,
            status: 'completed',
            journalVoucherId: exp.journalVoucherId,
            createdBy: exp.createdBy,
          });
        }
      }

      // Apply live filters
      const q = String(req.query.search || '').trim().toLowerCase();
      const dateFrom = String(req.query.dateFrom || '').trim();
      const dateTo = String(req.query.dateTo || '').trim();
      const branchId = String(req.query.branchId || '').trim();
      const type = String(req.query.type || '').trim();
      const destination = String(req.query.destination || '').trim();
      const partyId = String(req.query.partyId || '').trim();
      const status = String(req.query.status || '').trim();

      const filtered = combined
        .filter((t) => {
          if (dateFrom && t.date < dateFrom) return false;
          if (dateTo && t.date > dateTo) return false;
          if (branchId && branchId !== 'all' && t.branchId !== branchId) return false;
          if (type && type !== 'all' && t.type !== type) return false;
          if (status && status !== 'all' && t.status !== status) return false;
          if (partyId && partyId !== 'all' && t.partyId !== partyId) return false;
          if (destination && destination !== 'all') {
            if (destination === 'cash_drawer' && t.paymentDestinationType !== 'cash_drawer') return false;
            if (destination !== 'cash_drawer' && t.bankAccountId !== destination) return false;
          }
          if (q) {
            const hay = `${t.referenceNo} ${t.summary} ${t.partyName || ''} ${t.paymentDestinationLabel} ${t.branchName}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      res.json({ transactions: filtered, totalCount: filtered.length });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 5. EDIT PRODUCTS (WITH BRANCH ASSIGNMENTS), SERVICES, CUSTOMERS & SUPPLIERS
  // =========================================================================

  router.put(
    '/erp/products/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('products:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const prodId = String(req.params.id);
        const b = req.body || {};

        const product = erpDb.withTransaction((draft) => {
          const p = draft.products.find((item) => item.tenantId === tId && item.id === prodId);
          if (!p) throw new Error('Product not found.');

          if (b.name !== undefined) p.name = String(b.name).trim() || p.name;
          if (b.sku !== undefined) p.sku = String(b.sku).trim() || p.sku;
          if (b.barcode !== undefined) p.barcode = String(b.barcode).trim() || p.barcode;
          if (b.category !== undefined) p.category = String(b.category).trim() || p.category;
          if (b.unit !== undefined) p.unit = String(b.unit).trim() || p.unit;
          if (b.costPrice !== undefined) p.costPrice = roundMoney(Math.max(0, Number(b.costPrice) || 0));
          if (b.sellingPrice !== undefined) p.sellingPrice = roundMoney(Math.max(0, Number(b.sellingPrice) || 0));
          if (b.reorderLevel !== undefined) p.reorderLevel = Math.max(0, Number(b.reorderLevel) || 0);
          if (b.active !== undefined) p.active = Boolean(b.active);

          if (Array.isArray(b.assignedBranchIds)) {
            const validBranchIds = b.assignedBranchIds
              .map((id: unknown) => String(id))
              .filter((id: string) => draft.branches.some((br) => br.tenantId === tId && br.id === id));
            const nextBranchIds = validBranchIds.length > 0 ? validBranchIds : [p.branchId];
            p.assignedBranchIds = nextBranchIds;
            if (nextBranchIds.length > 0 && !nextBranchIds.includes(p.branchId)) {
              p.branchId = nextBranchIds[0];
            }
          }

          if (b.branchStocks && typeof b.branchStocks === 'object') {
            const cleaned: Record<string, number> = {};
            let total = 0;
            for (const [brId, qty] of Object.entries(b.branchStocks as Record<string, unknown>)) {
              if (draft.branches.some((br) => br.tenantId === tId && br.id === brId)) {
                const n = Math.max(0, Number(qty) || 0);
                cleaned[brId] = n;
                total += n;
              }
            }
            p.branchStocks = cleaned;
            p.stockQty = total;
          }

          recordAudit(
            draft,
            req,
            tId,
            p.branchId,
            'PRODUCT_UPDATED',
            'Product',
            p.id,
            `Updated product ${p.name} (${p.sku}) — Sell ৳${p.sellingPrice}, assigned to ${(p.assignedBranchIds || [p.branchId]).length} branch(es).`
          );
          return p;
        });

        res.json({ product });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.put(
    '/erp/services/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('services:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const svcId = String(req.params.id);
        const b = req.body || {};

        const service = erpDb.withTransaction((draft) => {
          const s = draft.services.find((item) => item.tenantId === tId && item.id === svcId);
          if (!s) throw new Error('Service not found.');
          if (b.name !== undefined) s.name = String(b.name).trim() || s.name;
          if (b.category !== undefined) s.category = String(b.category).trim() || s.category;
          if (b.description !== undefined) s.description = String(b.description).trim();
          if (b.price !== undefined) s.price = roundMoney(Math.max(0, Number(b.price) || 0));
          if (b.staffCommissionPercent !== undefined) {
            s.staffCommissionPercent = Math.min(100, Math.max(0, Number(b.staffCommissionPercent) || 0));
          }
          if (b.active !== undefined) s.active = Boolean(b.active);

          recordAudit(draft, req, tId, null, 'SERVICE_UPDATED', 'ServiceItem', s.id, `Updated service ${s.name} (৳${s.price}).`);
          return s;
        });

        res.json({ service });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.put(
    '/erp/customers/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('customers:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const custId = String(req.params.id);
        const b = req.body || {};

        const customer = erpDb.withTransaction((draft) => {
          const c = draft.customers.find((item) => item.tenantId === tId && item.id === custId);
          if (!c) throw new Error('Customer not found.');
          if (b.name !== undefined) c.name = String(b.name).trim() || c.name;
          if (b.phone !== undefined) c.phone = String(b.phone).trim() || c.phone;
          if (b.email !== undefined) c.email = String(b.email).trim();
          if (b.address !== undefined) c.address = String(b.address).trim();
          if (b.nidOrKyc !== undefined) c.nidOrKyc = String(b.nidOrKyc).trim();
          if (b.creditLimit !== undefined) c.creditLimit = roundMoney(Math.max(0, Number(b.creditLimit) || 0));
          if (b.promisedPaymentDate !== undefined) c.promisedPaymentDate = String(b.promisedPaymentDate).trim() || undefined;
          if (b.groupId !== undefined) {
            const grp = draft.customerGroups.find((g) => g.tenantId === tId && g.id === String(b.groupId));
            c.groupId = grp?.id;
            c.groupName = grp?.name;
          }
          recordAudit(draft, req, tId, c.branchId, 'CUSTOMER_UPDATED', 'Customer', c.id, `Updated customer profile ${c.name}.`);
          return c;
        });

        res.json({ customer });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.put(
    '/erp/suppliers/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('suppliers:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const supId = String(req.params.id);
        const b = req.body || {};

        const supplier = erpDb.withTransaction((draft) => {
          const s = draft.suppliers.find((item) => item.tenantId === tId && item.id === supId);
          if (!s) throw new Error('Supplier not found.');
          if (b.name !== undefined) s.name = String(b.name).trim() || s.name;
          if (b.company !== undefined) s.company = String(b.company).trim() || s.company;
          if (b.phone !== undefined) s.phone = String(b.phone).trim() || s.phone;
          if (b.email !== undefined) s.email = String(b.email).trim();
          if (b.address !== undefined) s.address = String(b.address).trim();
          recordAudit(draft, req, tId, s.branchId, 'SUPPLIER_UPDATED', 'Supplier', s.id, `Updated supplier profile ${s.company}.`);
          return s;
        });

        res.json({ supplier });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // =========================================================================
  // 6. BRANCH MANAGEMENT (CREATE/EDIT + AUTO-SEED 3 CATEGORY DRAWERS)
  // =========================================================================

  router.post(
    '/erp/branches',
    requireAuth,
    requireTenantContext,
    requirePermission('branches:create'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const name = String(b.name || '').trim();
        const code = String(b.code || '').trim().toUpperCase();
        if (!name || !code) throw new Error('Branch name and branch code are required.');

        const branch = erpDb.withTransaction((draft) => {
          const tenant = draft.tenants.find((t) => t.id === tId);
          const pkg = draft.packages.find((p) => p.id === tenant?.packageId);
          const existingCount = draft.branches.filter((br) => br.tenantId === tId).length;
          if (pkg && existingCount >= pkg.quotas.maxBranches) {
            throw new Error(`Your plan allows up to ${pkg.quotas.maxBranches} branch(es). Upgrade plan to add more.`);
          }

          const managerUser = b.managerUserId
            ? draft.users.find((u) => u.tenantId === tId && u.id === String(b.managerUserId))
            : undefined;
          const newBranch: Branch = {
            id: uid('br'),
            tenantId: tId,
            name,
            code,
            address: String(b.address || '').trim(),
            phone: String(b.phone || '').trim(),
            managerUserId: managerUser?.id,
            managerName: managerUser?.name,
            isDefault: false,
            status: 'active',
          };
          draft.branches.push(newBranch);

          // Auto-create the 3 dedicated drawers for this branch
          getOrCreateDrawer(draft, tId, newBranch.id, 'product_service');
          getOrCreateDrawer(draft, tId, newBranch.id, 'mfs');
          getOrCreateDrawer(draft, tId, newBranch.id, 'flexiload');

          recordAudit(
            draft,
            req,
            tId,
            newBranch.id,
            'BRANCH_CREATED',
            'Branch',
            newBranch.id,
            `Created branch ${newBranch.name} (${newBranch.code}) with dedicated MFS, Flexiload & Product/Service drawers.`
          );
          return newBranch;
        });

        res.status(201).json({ branch });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.put(
    '/erp/branches/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('branches:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const branchId = String(req.params.id);
        const b = req.body || {};

        const branch = erpDb.withTransaction((draft) => {
          const br = draft.branches.find((item) => item.tenantId === tId && item.id === branchId);
          if (!br) throw new Error('Branch not found.');
          if (b.name !== undefined) br.name = String(b.name).trim() || br.name;
          if (b.code !== undefined) br.code = String(b.code).trim().toUpperCase() || br.code;
          if (b.address !== undefined) br.address = String(b.address).trim();
          if (b.phone !== undefined) br.phone = String(b.phone).trim();
          if (b.managerUserId !== undefined) {
            const managerUser = draft.users.find((u) => u.tenantId === tId && u.id === String(b.managerUserId));
            br.managerUserId = managerUser?.id;
            br.managerName = managerUser?.name;
          }
          if (b.status === 'active' || b.status === 'inactive') br.status = b.status;

          recordAudit(draft, req, tId, br.id, 'BRANCH_UPDATED', 'Branch', br.id, `Updated branch ${br.name} (${br.code}).`);
          return br;
        });

        res.json({ branch });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // =========================================================================
  // 7. CUSTOM ROLES (CREATE/EDIT/UPDATE/DELETE) & STAFF MANAGEMENT (ADD/EDIT/STATUS)
  // =========================================================================

  router.post(
    '/erp/roles',
    requireAuth,
    requireTenantContext,
    requirePermission('staff_roles:create'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const name = String(b.name || '').trim();
        if (!name) return res.status(400).json({ error: 'Role name is required.' });
        const permissions = Array.isArray(b.permissions)
          ? b.permissions.map((p: unknown) => String(p).trim()).filter(Boolean)
          : ['pos:view'];

        const role = erpDb.withTransaction((draft) => {
          const duplicate = draft.roles.find(
            (item) => item.tenantId === tId && item.name.toLowerCase() === name.toLowerCase()
          );
          if (duplicate) throw new Error('A role with this name already exists.');

          const created = {
            id: uid('role'),
            tenantId: tId,
            name,
            permissions,
            isSystem: false,
          };
          draft.roles.push(created);

          recordAudit(
            draft,
            req,
            tId,
            null,
            'CUSTOM_ROLE_CREATED',
            'RbacRole',
            created.id,
            `Created custom role ${created.name} with ${created.permissions.length} permissions`,
            undefined,
            { name: created.name, permissions: created.permissions }
          );
          return created;
        });

        res.status(201).json({ role });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.put(
    '/erp/roles/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('staff_roles:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const roleId = String(req.params.id);
        const b = req.body || {};

        const role = erpDb.withTransaction((draft) => {
          const r = draft.roles.find((item) => item.tenantId === tId && item.id === roleId);
          if (!r) throw new Error('Role not found.');
          if (r.isSystem) throw new Error('System owner role cannot be modified.');

          const before = { name: r.name, permissions: [...r.permissions] };
          if (b.name !== undefined) r.name = String(b.name).trim() || r.name;
          if (Array.isArray(b.permissions)) {
            r.permissions = b.permissions.map((p: unknown) => String(p).trim()).filter(Boolean);
          }

          recordAudit(
            draft,
            req,
            tId,
            null,
            'CUSTOM_ROLE_UPDATED',
            'RbacRole',
            r.id,
            `Updated custom role ${r.name} (${r.permissions.length} permissions).`,
            before,
            { name: r.name, permissions: r.permissions }
          );
          return r;
        });

        res.json({ role });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.delete(
    '/erp/roles/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('staff_roles:delete'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const roleId = String(req.params.id);

        erpDb.withTransaction((draft) => {
          const idx = draft.roles.findIndex((item) => item.tenantId === tId && item.id === roleId);
          if (idx === -1) throw new Error('Role not found.');
          const role = draft.roles[idx];
          if (role.isSystem) throw new Error('System owner role cannot be deleted.');

          const assignedStaff = draft.users.filter((u) => u.tenantId === tId && u.roleId === roleId);
          if (assignedStaff.length > 0) {
            throw new Error(`Cannot delete "${role.name}" while ${assignedStaff.length} staff member(s) are assigned to it.`);
          }

          draft.roles.splice(idx, 1);
          recordAudit(draft, req, tId, null, 'CUSTOM_ROLE_DELETED', 'RbacRole', role.id, `Deleted custom role ${role.name}.`);
        });

        res.json({ deleted: true });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.post(
    '/erp/staff',
    requireAuth,
    requireTenantContext,
    requirePermission('staff_roles:create'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const b = req.body || {};
        const name = String(b.name || '').trim();
        const email = String(b.email || '').trim().toLowerCase();
        const password = String(b.password || 'Staff@2026');
        const cashierPin = String(b.cashierPin || '1234');
        const roleId = String(b.roleId || '');
        const branchId = String(b.branchId || '');

        if (!name) throw new Error('Staff full name is required.');
        if (!email || !email.includes('@')) throw new Error('A valid staff email address is required.');
        if (password.length < 6) throw new Error('Staff password must be at least 6 characters.');

        const created = erpDb.withTransaction((draft) => {
          const tenant = draft.tenants.find((t) => t.id === tId);
          const pkg = draft.packages.find((p) => p.id === tenant?.packageId);
          const existingStaffCount = draft.users.filter((u) => u.tenantId === tId).length;
          if (pkg && existingStaffCount >= pkg.quotas.maxUsers) {
            throw new Error(`Your plan allows up to ${pkg.quotas.maxUsers} staff account(s).`);
          }
          if (draft.users.some((u) => u.email.toLowerCase() === email)) {
            throw new Error('A user with this email already exists.');
          }
          const role = draft.roles.find((r) => r.tenantId === tId && r.id === roleId);
          if (!role) throw new Error('Select a valid custom role for this staff member.');
          const resolvedBranch = resolveBranchId(req, draft, tId, branchId || undefined);

          const passHash = hashSecret(password);
          const pinHash = hashSecret(cashierPin);

          const user: UserAccount = {
            id: uid('usr'),
            tenantId: tId,
            branchId: resolvedBranch,
            name,
            email,
            phone: b.phone ? String(b.phone).trim() : undefined,
            roleId: role.id,
            isSuperAdmin: false,
            passwordSalt: passHash.salt,
            passwordHash: passHash.hash,
            cashierPinSalt: pinHash.salt,
            cashierPinHash: pinHash.hash,
            status: 'active',
          };
          draft.users.push(user);

          recordAudit(
            draft,
            req,
            tId,
            resolvedBranch,
            'STAFF_CREATED',
            'UserAccount',
            user.id,
            `Added staff member ${user.name} (${user.email}) with role ${role.name}.`
          );

          const { passwordHash: _ph, passwordSalt: _ps, cashierPinHash: _ch, cashierPinSalt: _cs, ...safe } = user;
          return safe;
        });

        res.status(201).json({ staff: created });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  router.put(
    '/erp/staff/:id',
    requireAuth,
    requireTenantContext,
    requirePermission('staff_roles:edit'),
    (req: AuthedRequest, res) => {
      try {
        const tId = activeTenantId(req);
        const staffId = String(req.params.id);
        const b = req.body || {};

        const updated = erpDb.withTransaction((draft) => {
          const user = draft.users.find((u) => u.tenantId === tId && u.id === staffId);
          if (!user) throw new Error('Staff member not found.');

          const before = { name: user.name, branchId: user.branchId, roleId: user.roleId, status: user.status };
          if (b.name !== undefined) user.name = String(b.name).trim() || user.name;
          if (b.phone !== undefined) user.phone = String(b.phone).trim() || undefined;
          if (b.branchId !== undefined) {
            user.branchId = resolveBranchId(req, draft, tId, String(b.branchId));
          }
          if (b.roleId !== undefined) {
            const role = draft.roles.find((r) => r.tenantId === tId && r.id === String(b.roleId));
            if (!role) throw new Error('Selected role does not exist.');
            user.roleId = role.id;
          }
          if (b.status === 'active' || b.status === 'disabled') {
            if (user.id === req.session?.userId && b.status === 'disabled') {
              throw new Error('You cannot deactivate your own active account.');
            }
            user.status = b.status;
          }

          recordAudit(
            draft,
            req,
            tId,
            user.branchId,
            'STAFF_UPDATED',
            'UserAccount',
            user.id,
            `Updated staff member ${user.name} (Status: ${user.status}).`,
            before,
            { name: user.name, branchId: user.branchId, roleId: user.roleId, status: user.status }
          );

          const { passwordHash: _ph, passwordSalt: _ps, cashierPinHash: _ch, cashierPinSalt: _cs, ...safe } = user;
          return safe;
        });

        res.json({ staff: updated });
      } catch (err) {
        handleError(res, err);
      }
    }
  );
}
