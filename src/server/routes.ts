import crypto from 'node:crypto';
import express, { type Router, type Response } from 'express';
import {
  createSession,
  destroySession,
  hashSecret,
  isSafeWebhookUrl,
  requireAuth,
  requirePermission,
  requireSuperAdmin,
  requireTenantContext,
  sanitizePayload,
  toPublicSessionInfo,
  verifySecret,
  type AuthedRequest,
} from './auth.ts';
import {
  erpDb,
  nextInvoiceNo,
  nextVoucherNo,
  seedChartOfAccountsForTenant,
  todayIso,
  uid,
  type ErpDatabaseState,
} from './db/store.ts';
import { ERP_MONGOOSE_SCHEMA_BLUEPRINTS } from './db/schemas.ts';
import {
  buildReversalDraft,
  buildValidatedJournalVoucher,
  computeBalanceSheet,
  computeCashFlowSummary,
  computeCustomerAging,
  computeCustomerNetBalance,
  computeProfitAndLoss,
  computeSupplierAging,
  computeTrialBalance,
  type JournalDraft,
} from '../shared/accountingEngine.ts';
import {
  calculateDynamicCommission,
  computeMfsAccountingDeltas,
  evaluateOperatorLimits,
  normalizeDrawerDues,
  roundMoney,
} from '../shared/commissionEngine.ts';
import { registerExtendedRoutes } from './extendedRoutes.ts';
import { registerV2Routes } from './v2Routes.ts';
import { registerV3Routes } from './v3Routes.ts';
import type {
  BankAccount,
  BankTransaction,
  BillingCycle,
  ChartOfAccount,
  CouponCode,
  Customer,
  ExpenseRecord,
  MfsOperator,
  MfsTransaction,
  PosCartLine,
  PosPaymentSplit,
  PosSale,
  Product,
  ServiceItem,
  ServiceJob,
  SubscriptionPackage,
  Supplier,
  Tenant,
  TenantStatus,
} from '../shared/types.ts';

function activeTenantId(req: AuthedRequest): string {
  const s = req.session!;
  return (s.impersonation ? s.impersonation.tenantId : s.tenantId)!;
}

function activeBranchId(req: AuthedRequest, draft: ErpDatabaseState, tenantId: string): string {
  const requested = req.session?.branchId;
  const branch =
    draft.branches.find((b) => b.tenantId === tenantId && b.id === requested) ||
    draft.branches.find((b) => b.tenantId === tenantId && b.isDefault) ||
    draft.branches.find((b) => b.tenantId === tenantId);
  if (!branch) throw new Error('No active branch configured for tenant.');
  return branch.id;
}

function recordAudit(
  draft: ErpDatabaseState,
  req: AuthedRequest | null,
  tenantId: string | null,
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
    actorName: req?.session?.name || 'System',
    actorRole: req?.session?.roleName || 'System',
    impersonatedBy: req?.session?.impersonation?.superAdminEmail,
    action,
    entityType,
    entityId,
    summary,
    before,
    after,
    createdAt: new Date().toISOString(),
  });
}

function postJournalInTx(
  draft: ErpDatabaseState,
  tenantId: string,
  journalDraft: JournalDraft
) {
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

function handleError(res: Response, err: unknown): void {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(400).json({ error: message });
}

export function createApiRouter(): Router {
  const router = express.Router();

  // Sanitize all JSON request bodies against NoSQL operator / prototype injection
  router.use((req, _res, next) => {
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizePayload(req.body);
    }
    next();
  });

  // =========================================================================
  // 1. PUBLIC SAAS LANDING, DYNAMIC PACKAGES, COUPONS & TENANT ONBOARDING
  // =========================================================================

  router.get('/public/packages', (_req, res) => {
    const state = erpDb.getReadOnlyState();
    const packages = state.packages
      .filter((p) => p.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const activePromos = state.coupons
      .filter((c) => c.active)
      .map((c) => ({
        code: c.code,
        type: c.type,
        value: c.value,
        minAmount: c.minAmount,
        referralPartner: c.referralPartner,
      }));
    res.json({ packages, activePromos });
  });

  router.post('/public/validate-coupon', (req, res) => {
    try {
      const code = String(req.body?.code || '').trim().toUpperCase();
      const amount = Number(req.body?.amount || 0);
      if (!code) throw new Error('Enter a promo or referral code.');
      const state = erpDb.getReadOnlyState();
      const coupon = state.coupons.find((c) => c.code.toUpperCase() === code && c.active);
      if (!coupon) throw new Error(`Promo code "${code}" is invalid or expired.`);
      if (coupon.usedCount >= coupon.maxUses) throw new Error('This promo code has reached its redemption limit.');
      if (new Date(coupon.expiresAt).getTime() < Date.now()) throw new Error('This promo code has expired.');
      if (amount > 0 && amount < coupon.minAmount) {
        throw new Error(`Minimum plan value of ৳${coupon.minAmount.toLocaleString()} required for ${coupon.code}.`);
      }
      const discount =
        coupon.type === 'percent'
          ? roundMoney((amount * coupon.value) / 100)
          : Math.min(amount, coupon.value);
      res.json({
        valid: true,
        coupon: {
          code: coupon.code,
          type: coupon.type,
          value: coupon.value,
          referralPartner: coupon.referralPartner,
        },
        discountAmount: discount,
        finalAmount: roundMoney(Math.max(0, amount - discount)),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/public/onboard', (req, res) => {
    try {
      const b = req.body || {};
      const businessName = String(b.businessName || '').trim();
      const ownerName = String(b.ownerName || '').trim();
      const email = String(b.email || '').trim().toLowerCase();
      const password = String(b.password || '');
      const phone = String(b.phone || '').trim();
      const address = String(b.address || 'Dhaka, Bangladesh').trim();
      const packageId = String(b.packageId || 'pkg_growth');
      const billingCycle = (b.billingCycle || 'trial') as BillingCycle;
      const couponCode = String(b.couponCode || '').trim().toUpperCase();
      const referralCode = String(b.referralCode || '').trim();

      if (!businessName || businessName.length < 2) throw new Error('Business name is required.');
      if (!ownerName || ownerName.length < 2) throw new Error('Owner full name is required.');
      if (!email || !email.includes('@')) throw new Error('A valid owner email address is required.');
      if (password.length < 6) throw new Error('Password must be at least 6 characters.');

      const openingCash = Math.max(0, Number(b.openingCash || 0));
      const openingBank = Math.max(0, Number(b.openingBank || 0));
      const bankName = String(b.bankName || 'The City Bank PLC').trim();
      const openingMfsFloat = Math.max(0, Number(b.openingMfsFloat || 0));
      const openingCustomerName = String(b.openingCustomerName || '').trim();
      const openingCustomerDena = Math.max(0, Number(b.openingCustomerDena || 0));
      const openingSupplierName = String(b.openingSupplierName || '').trim();
      const openingSupplierPayable = Math.max(0, Number(b.openingSupplierPayable || 0));
      const initialProductName = String(b.initialProductName || '').trim();
      const initialProductQty = Math.max(0, Number(b.initialProductQty || 0));
      const initialProductCost = Math.max(0, Number(b.initialProductCost || 0));
      const initialProductSell = Math.max(0, Number(b.initialProductSell || 0));

      const result = erpDb.withTransaction((draft) => {
        if (draft.users.some((u) => u.email.toLowerCase() === email)) {
          throw new Error('An account with this email already exists.');
        }
        const pkg = draft.packages.find((p) => p.id === packageId && p.status === 'active');
        if (!pkg) throw new Error('Selected subscription package is unavailable.');

        const tenantId = uid('ten');
        const branchId = uid('br');
        const roleId = uid('role');
        const userId = uid('usr');
        const slug = `${businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}-${crypto.randomBytes(2).toString('hex')}`;
        const now = new Date().toISOString();
        const today = todayIso();

        let grossAmount = 0;
        let discountAmount = 0;
        if (billingCycle !== 'trial') {
          grossAmount = pkg.prices[billingCycle];
          if (couponCode) {
            const cpn = draft.coupons.find((c) => c.code.toUpperCase() === couponCode && c.active);
            if (cpn && cpn.usedCount < cpn.maxUses && grossAmount >= cpn.minAmount) {
              discountAmount =
                cpn.type === 'percent' ? roundMoney((grossAmount * cpn.value) / 100) : Math.min(grossAmount, cpn.value);
              cpn.usedCount += 1;
            }
          }
        }

        const tenant: Tenant = {
          id: tenantId,
          name: businessName,
          slug,
          status: billingCycle === 'trial' ? 'trial' : 'active',
          packageId: pkg.id,
          billingCycle,
          trialEndsAt:
            billingCycle === 'trial'
              ? new Date(Date.now() + pkg.trialDays * 86400000).toISOString().slice(0, 10)
              : undefined,
          couponCodeUsed: couponCode || undefined,
          referralCodeUsed: referralCode || undefined,
          branding: {
            businessName,
            workspaceSlug: slug,
            tagline: 'Powered by KhataLedger ERP',
            phone: phone || '+880 1700-000000',
            address,
            currency: 'BDT',
            currencySymbol: '৳',
            printTemplate: 'thermal_80mm',
            vatRatePercent: 0,
            receiptFooter: `Thank you for transacting with ${businessName}.`,
          },
          lockedFiscalPeriods: [],
          approvalThresholds: {
            maxDiscountPercent: 15,
            highExpenseAmount: 10000,
            requireApprovalForVoid: true,
            requireApprovalForCreditOverride: true,
          },
          createdAt: now,
          updatedAt: now,
        };
        draft.tenants.push(tenant);

        draft.branches.push({
          id: branchId,
          tenantId,
          name: 'Main Counter',
          code: 'HQ-01',
          address,
          phone: phone || '+880 1700-000000',
          isDefault: true,
          status: 'active',
        });

        draft.roles.push({
          id: roleId,
          tenantId,
          name: 'Owner & Financial Controller',
          permissions: ['*'],
          isSystem: true,
        });

        const pw = hashSecret(password);
        const pin = hashSecret('1234');
        const user = {
          id: userId,
          tenantId,
          branchId,
          name: ownerName,
          email,
          roleId,
          isSuperAdmin: false,
          passwordSalt: pw.salt,
          passwordHash: pw.hash,
          cashierPinSalt: pin.salt,
          cashierPinHash: pin.hash,
          status: 'active' as const,
          lastLoginAt: now,
        };
        draft.users.push(user);

        draft.billingInvoices.push({
          id: uid('binv'),
          tenantId,
          packageName: pkg.name,
          billingCycle,
          grossAmount,
          discountAmount,
          netAmount: roundMoney(Math.max(0, grossAmount - discountAmount)),
          couponCode: couponCode || undefined,
          status: billingCycle === 'trial' ? 'trial' : 'paid',
          issuedAt: today,
        });

        // Auto-seed full hierarchical Chart of Accounts
        const seededCoa = seedChartOfAccountsForTenant(tenantId);
        draft.chartOfAccounts.push(...seededCoa);

        // Seed default MFS & Flexiload operators
        draft.mfsOperators.push(
          {
            id: uid('mfs'),
            tenantId,
            branchId,
            name: 'bKash Agent Cash-In',
            category: 'mfs_cash_in',
            simOrWalletNumber: phone || '01700-000001',
            floatBalance: openingMfsFloat,
            commissionMode: 'flat_percent',
            flatPercent: 0.42,
            flatFee: 0,
            slabs: [],
            feeDirection: 'earned_commission',
            dailyLimit: 200000,
            monthlyLimit: 3500000,
            warningThresholdPercent: 80,
            todayVolume: 0,
            monthVolume: 0,
            active: true,
            coaAccountCode: '1030',
          },
          {
            id: uid('mfs'),
            tenantId,
            branchId,
            name: 'Grameenphone Flexiload',
            category: 'flexiload',
            simOrWalletNumber: phone || '01700-000002',
            floatBalance: 0,
            commissionMode: 'flat_percent',
            flatPercent: 2.75,
            flatFee: 0,
            slabs: [],
            feeDirection: 'earned_commission',
            dailyLimit: 100000,
            monthlyLimit: 1500000,
            warningThresholdPercent: 80,
            todayVolume: 0,
            monthVolume: 0,
            active: true,
            coaAccountCode: '1030',
          },
          {
            id: uid('mfs'),
            tenantId,
            branchId,
            name: 'Bangla QR Merchant',
            category: 'bangla_qr',
            simOrWalletNumber: `BQR-${slug.slice(0, 8).toUpperCase()}`,
            floatBalance: 0,
            commissionMode: 'flat_percent',
            flatPercent: 0.75,
            flatFee: 0,
            slabs: [],
            feeDirection: 'incurred_charge',
            dailyLimit: 250000,
            monthlyLimit: 4000000,
            warningThresholdPercent: 85,
            todayVolume: 0,
            monthVolume: 0,
            active: true,
            coaAccountCode: '1035',
          }
        );

        // Opening Bank Account
        if (openingBank > 0 || bankName) {
          draft.bankAccounts.push({
            id: uid('bnk'),
            tenantId,
            branchId,
            bankName,
            branchName: 'Main Branch',
            accountTitle: businessName,
            accountNumber: `AC-${Math.floor(1000000000 + Math.random() * 9000000000)}`,
            openingBalance: openingBank,
            currentBalance: openingBank,
            transferFeeFlat: 10,
            status: 'active',
            coaAccountCode: '1020',
            createdAt: now,
          });
        }

        // Opening Customer Dena
        if (openingCustomerName && openingCustomerDena > 0) {
          draft.customers.push({
            id: uid('cus'),
            tenantId,
            branchId,
            name: openingCustomerName,
            phone: '01700-112233',
            creditLimit: Math.max(25000, openingCustomerDena * 2),
            receivableDue: openingCustomerDena,
            payableAdvance: 0,
            ledger: [
              {
                id: uid('cled'),
                date: today,
                type: 'opening',
                referenceNo: 'OPEN-AR',
                note: 'Migrated opening customer Dena (receivable)',
                receivableDelta: openingCustomerDena,
                payableDelta: 0,
                resultingNetBalance: openingCustomerDena,
              },
            ],
            reminders: [],
            createdAt: now,
          });
        }

        // Opening Supplier Payable
        if (openingSupplierName && openingSupplierPayable > 0) {
          draft.suppliers.push({
            id: uid('sup'),
            tenantId,
            branchId,
            name: openingSupplierName,
            company: openingSupplierName,
            phone: '01800-445566',
            payableBalance: openingSupplierPayable,
            advanceBalance: 0,
            ledger: [
              {
                id: uid('sled'),
                date: today,
                type: 'opening',
                referenceNo: 'OPEN-AP',
                note: 'Migrated opening supplier payable',
                payableDelta: openingSupplierPayable,
                advanceDelta: 0,
                resultingPayable: openingSupplierPayable,
              },
            ],
            createdAt: now,
          });
        }

        // Initial Product Catalog Item
        let openingInventoryValue = 0;
        if (initialProductName && initialProductQty > 0 && initialProductCost > 0) {
          openingInventoryValue = roundMoney(initialProductQty * initialProductCost);
          draft.products.push({
            id: uid('prd'),
            tenantId,
            branchId,
            sku: `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
            barcode: `880${Math.floor(100000000 + Math.random() * 899999999)}`,
            name: initialProductName,
            category: 'General Retail',
            unit: 'pcs',
            costPrice: initialProductCost,
            sellingPrice: initialProductSell > 0 ? initialProductSell : roundMoney(initialProductCost * 1.25),
            stockQty: initialProductQty,
            reorderLevel: Math.max(2, Math.floor(initialProductQty * 0.25)),
            isFavorite: true,
            active: true,
          });
        }

        // Balanced Opening Balance Journal Voucher (Dr Assets = Cr Liabilities + Cr Opening Equity)
        const lines: JournalDraft['lines'] = [];
        const totalAssets = roundMoney(
          openingCash + openingBank + openingMfsFloat + openingCustomerDena + openingInventoryValue
        );
        const totalLiabilities = roundMoney(openingSupplierPayable);
        if (openingCash > 0) lines.push({ accountCode: '1010', debit: openingCash, credit: 0, memo: 'Opening Cash' });
        if (openingBank > 0) lines.push({ accountCode: '1020', debit: openingBank, credit: 0, memo: `Opening Bank (${bankName})` });
        if (openingMfsFloat > 0) lines.push({ accountCode: '1030', debit: openingMfsFloat, credit: 0, memo: 'Opening MFS Float' });
        if (openingCustomerDena > 0) lines.push({ accountCode: '1100', debit: openingCustomerDena, credit: 0, memo: 'Opening Customer Dena' });
        if (openingInventoryValue > 0) lines.push({ accountCode: '1200', debit: openingInventoryValue, credit: 0, memo: 'Opening Inventory Valuation' });
        if (openingSupplierPayable > 0) lines.push({ accountCode: '2010', debit: 0, credit: openingSupplierPayable, memo: 'Opening Supplier Payable' });

        const netEquity = roundMoney(totalAssets - totalLiabilities);
        if (netEquity > 0) {
          lines.push({ accountCode: '3010', debit: 0, credit: netEquity, memo: 'Owner Opening Equity Capital' });
        } else if (netEquity < 0) {
          lines.push({ accountCode: '3010', debit: Math.abs(netEquity), credit: 0, memo: 'Opening Equity Deficit' });
        }

        if (lines.length >= 2) {
          postJournalInTx(draft, tenantId, {
            tenantId,
            branchId,
            voucherType: 'OPENING',
            date: today,
            referenceNo: 'ONBOARD-OPEN',
            narration: `Opening balance migration for ${businessName}`,
            lines,
            createdBy: ownerName,
          });
        }

        recordAudit(
          draft,
          null,
          tenantId,
          branchId,
          'TENANT_ONBOARDED',
          'Tenant',
          tenantId,
          `Self-service onboarding completed for ${businessName} on ${pkg.name} (${billingCycle}).`
        );

        return { user, roleName: 'Owner & Financial Controller', permissions: ['*'] };
      });

      const session = createSession(result.user, result.roleName, result.permissions);
      res.status(201).json({ session: toPublicSessionInfo(session) });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 2. AUTHENTICATION, DEMO SESSIONS, BRANCH SWITCH & CASHIER PIN LOCK
  // =========================================================================

  router.post('/auth/login', (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!email || !password) throw new Error('Email and password are required.');

      const state = erpDb.getReadOnlyState();

      // Check isolated Platform Super Admin users first
      const superUser = state.superAdminUsers.find((u) => u.email.toLowerCase() === email && u.status === 'active');
      if (superUser) {
        const envSuperPass = process.env.SUPER_ADMIN_PASSCODE?.trim();
        let superOk = false;
        if (envSuperPass) {
          const a = Buffer.from(password);
          const b = Buffer.from(envSuperPass);
          superOk = a.length === b.length && crypto.timingSafeEqual(a, b);
        } else {
          superOk = verifySecret(password, superUser.passwordSalt, superUser.passwordHash);
        }
        if (!superOk) {
          res.status(401).json({ error: 'Invalid email or password.' });
          return;
        }
        const sRole = state.superAdminRoles.find((r) => r.id === superUser.superRoleId);
        const session = createSession(
          {
            id: superUser.id,
            tenantId: null,
            branchId: null,
            name: superUser.name,
            email: superUser.email,
            phone: superUser.phone,
            roleId: superUser.superRoleId,
            isSuperAdmin: true,
            passwordSalt: '',
            passwordHash: '',
            cashierPinHash: '',
            cashierPinSalt: '',
            status: 'active',
          },
          sRole?.name || 'Platform Admin',
          sRole?.permissions || ['tenants.view']
        );
        res.json({ session: toPublicSessionInfo(session) });
        return;
      }

      const user = state.users.find((u) => u.email.toLowerCase() === email && u.status === 'active');
      let passwordOk = false;
      if (user) {
        const envSuperPass = process.env.SUPER_ADMIN_PASSCODE?.trim();
        if (user.isSuperAdmin && envSuperPass) {
          const a = Buffer.from(password);
          const b = Buffer.from(envSuperPass);
          passwordOk = a.length === b.length && crypto.timingSafeEqual(a, b);
        } else {
          passwordOk = verifySecret(password, user.passwordSalt, user.passwordHash);
        }
      }
      if (!user || !passwordOk) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      if (user.tenantId) {
        const tenant = state.tenants.find((t) => t.id === user.tenantId);
        if (tenant && tenant.status === 'suspended') {
          res.status(403).json({ error: 'Workspace is suspended. Contact platform administrator.' });
          return;
        }
      }

      const role = state.roles.find((r) => r.id === user.roleId);
      const session = createSession(user, role?.name || 'Member', role?.permissions || []);
      res.json({ session: toPublicSessionInfo(session) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/auth/demo-session', (req, res) => {
    try {
      const preset = String(req.body?.preset || 'dhaka_owner');
      const state = erpDb.getReadOnlyState();
      const map: Record<string, string> = {
        dhaka_owner: 'owner@dhakahub.bd',
        dhaka_cashier: 'cashier@dhakahub.bd',
        ctg_owner: 'owner@ctgmart.bd',
        super_admin: 'admin@khataledger.io',
      };
      const email = map[preset];
      if (!email) throw new Error('Unknown workspace preset.');
      const user = state.users.find((u) => u.email === email);
      if (!user) throw new Error('Demo account unavailable.');
      const role = state.roles.find((r) => r.id === user.roleId);
      const session = createSession(user, role?.name || 'Member', role?.permissions || []);
      res.json({ session: toPublicSessionInfo(session) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ session: toPublicSessionInfo(req.session!) });
  });

  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    destroySession(req.session!.token);
    res.json({ ok: true });
  });

  router.post('/auth/switch-branch', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const branchId = String(req.body?.branchId || '');
      const state = erpDb.getReadOnlyState();
      const branch = state.branches.find((b) => b.tenantId === tId && b.id === branchId && b.status === 'active');
      if (!branch) throw new Error('Branch not found in this tenant workspace.');
      req.session!.branchId = branch.id;
      res.json({ session: toPublicSessionInfo(req.session!) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/auth/verify-pin', requireAuth, (req: AuthedRequest, res) => {
    const pin = String(req.body?.pin || '').trim();
    const state = erpDb.getReadOnlyState();
    const user = state.users.find((u) => u.id === req.session!.userId);
    if (!user || !verifySecret(pin, user.cashierPinSalt, user.cashierPinHash)) {
      res.status(401).json({ error: 'Incorrect cashier PIN. (Demo PIN: 1234)' });
      return;
    }
    res.json({ unlocked: true });
  });

  // =========================================================================
  // 3. TENANT BOOTSTRAP & REAL-TIME FINANCIAL REPORTS
  // =========================================================================

  router.get('/erp/bootstrap', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const scoped = erpDb.forTenant(tId);
      const trialBalance = computeTrialBalance(scoped.chartOfAccounts, scoped.journalVouchers);
      const profitAndLoss = computeProfitAndLoss(scoped.chartOfAccounts, scoped.journalVouchers);
      const balanceSheet = computeBalanceSheet(scoped.chartOfAccounts, scoped.journalVouchers);
      const cashFlow = computeCashFlowSummary(scoped.journalVouchers);
      const customerAging = computeCustomerAging(scoped.customers);
      const supplierAging = computeSupplierAging(scoped.suppliers);

      res.json({
        ...scoped,
        reports: {
          trialBalance,
          profitAndLoss,
          balanceSheet,
          cashFlow,
          customerAging,
          supplierAging,
        },
        schemaBlueprints: ERP_MONGOOSE_SCHEMA_BLUEPRINTS,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 4. UNIFIED SINGLE-SCREEN POS (MULTI-MODE ACID CHECKOUT + RETURN + HOLD)
  // =========================================================================

  router.post('/erp/pos/checkout', requireAuth, requireTenantContext, requirePermission('pos:sell'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const lines = (Array.isArray(b.lines) ? b.lines : []) as PosCartLine[];
      if (lines.length === 0) throw new Error('Cart is empty. Add at least one item or transaction.');
      const discountType = b.discountType === 'flat' ? 'flat' : 'percent';
      const discountValue = Math.max(0, Number(b.discountValue ?? b.discountPercent ?? 0));
      const discountPercent = discountType === 'percent' ? Math.min(100, discountValue) : 0;
      const customerId = b.customerId ? String(b.customerId) : undefined;
      const payment = (b.payment || {}) as PosPaymentSplit;
      const date = todayIso();

      const result = erpDb.withTransaction((draft) => {
        const tenant = draft.tenants.find((t) => t.id === tId);
        if (!tenant) throw new Error('Tenant not found.');
        const branchId = activeBranchId(req, draft, tId);
        const pkg = draft.packages.find((p) => p.id === tenant.packageId);

        // Enforce monthly transaction quota
        const currentMonthSales = draft.posSales.filter((s) => s.tenantId === tId).length;
        if (pkg && currentMonthSales >= pkg.quotas.maxMonthlyTransactions) {
          throw new Error(`Monthly transaction quota (${pkg.quotas.maxMonthlyTransactions}) reached. Upgrade plan to continue.`);
        }

        const customer = customerId
          ? draft.customers.find((c) => c.tenantId === tId && c.id === customerId)
          : undefined;
        if (customerId && !customer) throw new Error('Selected customer not found in tenant.');

        // Compute line totals, commissions, COGS, VAT
        let productRevenue = 0;
        let serviceRevenue = 0;
        let totalCogs = 0;
        let totalStaffCommission = 0;
        let totalCommissionEarned = 0;
        let totalExtraTipEarned = 0;
        let totalCampaignBonusEarned = 0;
        let totalChargesIncurred = 0;
        let customerPayableTotal = 0; // What customer pays/receives net at checkout

        const processedLines: PosCartLine[] = [];
        const journalLines: JournalDraft['lines'] = [];
        const createdMfsTxns: MfsTransaction[] = [];
        const invoiceNo = nextInvoiceNo(draft, tId);

        for (const rawLine of lines) {
          const qty = Number(rawLine.qty || 1);
          if (!Number.isFinite(qty) || qty <= 0) throw new Error('Line quantity must be positive.');

          if (rawLine.lineType === 'product') {
            const product = draft.products.find((p) => p.tenantId === tId && p.id === rawLine.itemId);
            if (!product) throw new Error(`Product "${rawLine.label}" not found.`);
            if (product.stockQty < qty) {
              throw new Error(`Insufficient stock for ${product.name} (Available: ${product.stockQty}).`);
            }
            const lineTotal = roundMoney(product.sellingPrice * qty);
            const lineCost = roundMoney(product.costPrice * qty);
            product.stockQty = roundMoney(product.stockQty - qty);
            productRevenue = roundMoney(productRevenue + lineTotal);
            totalCogs = roundMoney(totalCogs + lineCost);
            customerPayableTotal = roundMoney(customerPayableTotal + lineTotal);

            draft.stockMovements.unshift({
              id: uid('smv'),
              tenantId: tId,
              branchId,
              productId: product.id,
              productName: product.name,
              type: 'sale',
              qtyDelta: -qty,
              unitCost: product.costPrice,
              referenceNo: invoiceNo,
              note: 'Unified POS Sale',
              createdBy: req.session!.name,
              createdAt: new Date().toISOString(),
            });

            if (product.stockQty <= product.reorderLevel) {
              draft.notifications.unshift({
                id: uid('ntf'),
                tenantId: tId,
                severity: 'warning',
                category: 'low_stock',
                title: `Low stock alert: ${product.name}`,
                message: `Remaining quantity (${product.stockQty} ${product.unit}) reached reorder threshold (${product.reorderLevel}).`,
                read: false,
                createdAt: new Date().toISOString(),
              });
            }

            processedLines.push({
              ...rawLine,
              label: product.name,
              unitPrice: product.sellingPrice,
              costPrice: product.costPrice,
            });
          } else if (rawLine.lineType === 'service') {
            const svc = draft.services.find((s) => s.tenantId === tId && s.id === rawLine.itemId);
            if (!svc) throw new Error(`Service "${rawLine.label}" not found.`);
            const unitPrice = Number(rawLine.unitPrice || svc.price);
            const lineTotal = roundMoney(unitPrice * qty);
            const staffComm = roundMoney((lineTotal * svc.staffCommissionPercent) / 100);
            serviceRevenue = roundMoney(serviceRevenue + lineTotal);
            totalStaffCommission = roundMoney(totalStaffCommission + staffComm);
            customerPayableTotal = roundMoney(customerPayableTotal + lineTotal);

            processedLines.push({
              ...rawLine,
              label: svc.name,
              unitPrice,
              staffCommissionAmount: staffComm,
            });
          } else {
            // Flexiload, MFS (Cash-In, Cash-Out, Send Money), or Bangla QR
            const opId = rawLine.operatorId || rawLine.itemId;
            const op = draft.mfsOperators.find((o) => o.tenantId === tId && o.id === opId && o.active);
            if (!op) throw new Error(`MFS/QR operator "${rawLine.label}" not found or inactive.`);
            const amount = roundMoney(Number(rawLine.unitPrice || 0) * qty);
            if (amount <= 0) throw new Error(`Amount for ${op.name} must be positive.`);

            const limitCheck = evaluateOperatorLimits(op, amount);
            if (limitCheck.status === 'blocked') {
              throw new Error(`${op.name}: ${limitCheck.reason}`);
            }

            const calc = calculateDynamicCommission({
              amount,
              commissionMode: op.commissionMode,
              flatPercent: op.flatPercent,
              flatFee: op.flatFee,
              slabs: op.slabs,
              feeDirection: op.feeDirection,
            });

            const deltas = computeMfsAccountingDeltas(op.category, amount, calc);

            // Check agent float sufficiency when disbursing digital float
            if (deltas.floatDelta < 0 && op.floatBalance + deltas.floatDelta < 0) {
              throw new Error(
                `Insufficient float balance on ${op.name} (Available: ৳${op.floatBalance.toLocaleString()}, Needed: ৳${amount.toLocaleString()}).`
              );
            }

            const extraTip = op.category === 'flexiload' ? roundMoney(Math.max(0, Number(rawLine.extraTipAmount || 0))) : 0;
            const campaignBonus = op.category === 'flexiload' ? roundMoney(Math.max(0, Number(rawLine.campaignCommissionAmount || 0))) : 0;

            op.floatBalance = roundMoney(op.floatBalance + deltas.floatDelta + campaignBonus);
            op.todayVolume = roundMoney(op.todayVolume + amount);
            op.monthVolume = roundMoney(op.monthVolume + amount);
            totalCommissionEarned = roundMoney(totalCommissionEarned + calc.earnedCommission);
            totalExtraTipEarned = roundMoney(totalExtraTipEarned + extraTip);
            totalCampaignBonusEarned = roundMoney(totalCampaignBonusEarned + campaignBonus);
            totalChargesIncurred = roundMoney(totalChargesIncurred + calc.incurredCharge);

            // Journal lines for MFS/Flexiload/QR leg
            const floatAcc = op.coaAccountCode || (op.category === 'bangla_qr' ? '1035' : '1030');
            if (op.category === 'flexiload' || op.category === 'mfs_cash_in' || op.category === 'mfs_send_money') {
              // Customer pays `amount + extraTip` (included in POS settlement); Float reduces by `amount`
              customerPayableTotal = roundMoney(customerPayableTotal + amount + extraTip);
              journalLines.push({
                accountCode: floatAcc,
                debit: 0,
                credit: amount,
                memo: `${op.name} float disbursed to ${rawLine.targetNumber || 'customer'}`,
              });
              if (extraTip > 0) {
                journalLines.push({
                  accountCode: '4030',
                  debit: 0,
                  credit: extraTip,
                  memo: `${op.name} Extra Tip / Change profit`,
                });
              }
              if (campaignBonus > 0) {
                journalLines.push({
                  accountCode: floatAcc,
                  debit: campaignBonus,
                  credit: 0,
                  memo: `${op.name} Company Campaign Bonus credited to float`,
                });
                journalLines.push({
                  accountCode: '4030',
                  debit: 0,
                  credit: campaignBonus,
                  memo: `${op.name} Campaign Bonus income`,
                });
              }
              if (calc.earnedCommission > 0) {
                journalLines.push({
                  accountCode: floatAcc,
                  debit: calc.earnedCommission,
                  credit: 0,
                  memo: `${op.name} earned commission (${calc.matchedRuleDescription})`,
                });
                journalLines.push({
                  accountCode: '4030',
                  debit: 0,
                  credit: calc.earnedCommission,
                  memo: `${op.name} commission income`,
                });
              }
              if (calc.incurredCharge > 0) {
                journalLines.push({
                  accountCode: '5020',
                  debit: calc.incurredCharge,
                  credit: 0,
                  memo: `${op.name} fee charge incurred`,
                });
                journalLines.push({
                  accountCode: floatAcc,
                  debit: 0,
                  credit: calc.incurredCharge,
                  memo: `${op.name} charge deducted from float`,
                });
              }
            } else if (op.category === 'mfs_cash_out') {
              // Customer sends digital money to Agent Wallet (+amount); Agent pays Cash from drawer (-amount)
              // Treat Cash-Out directly as Dr Float / Cr Cash so it never distorts retail customer due
              journalLines.push({
                accountCode: floatAcc,
                debit: amount,
                credit: 0,
                memo: `${op.name} Cash-Out received from ${rawLine.targetNumber || 'customer'}`,
              });
              journalLines.push({
                accountCode: '1010',
                debit: 0,
                credit: amount,
                memo: `${op.name} Cash-Out disbursed from cash drawer`,
              });
              if (calc.earnedCommission > 0) {
                journalLines.push({
                  accountCode: floatAcc,
                  debit: calc.earnedCommission,
                  credit: 0,
                  memo: `${op.name} Cash-Out commission earned`,
                });
                journalLines.push({
                  accountCode: '4030',
                  debit: 0,
                  credit: calc.earnedCommission,
                  memo: `${op.name} Cash-Out commission income`,
                });
              }
            } else if (op.category === 'bangla_qr') {
              // Bangla QR merchant stand-alone charge/payment record
              journalLines.push({
                accountCode: floatAcc,
                debit: roundMoney(amount - calc.incurredCharge),
                credit: 0,
                memo: `Bangla QR settlement received (${rawLine.targetNumber || invoiceNo})`,
              });
              if (calc.incurredCharge > 0) {
                journalLines.push({
                  accountCode: '5020',
                  debit: calc.incurredCharge,
                  credit: 0,
                  memo: `Bangla QR MDR charge (${calc.matchedRuleDescription})`,
                });
              }
              journalLines.push({
                accountCode: '4010',
                debit: 0,
                credit: amount,
                memo: `Bangla QR retail billing`,
              });
            }

            const mTxn: MfsTransaction = {
              id: uid('mtxn'),
              tenantId: tId,
              branchId,
              operatorId: op.id,
              operatorName: op.name,
              category: op.category,
              targetNumber: rawLine.targetNumber || 'Counter',
              amount,
              commissionOrFee: calc.commissionOrFee,
              feeDirection: op.feeDirection,
              netCashImpact: deltas.cashDelta,
              status: 'completed',
              referenceId: `${op.category.slice(0, 3).toUpperCase()}-${Math.floor(10000 + Math.random() * 89999)}`,
              createdBy: req.session!.name,
              createdAt: new Date().toISOString(),
            };
            createdMfsTxns.push(mTxn);

            processedLines.push({
              ...rawLine,
              label: `${op.name}${rawLine.targetNumber ? ` (${rawLine.targetNumber})` : ''}`,
              operatorId: op.id,
              mfsCategory: op.category,
              commissionOrFee: calc.commissionOrFee,
              feeDirection: op.feeDirection,
              customerPaidAmount: roundMoney(amount + extraTip),
              extraTipAmount: extraTip > 0 ? extraTip : undefined,
              campaignCommissionAmount: campaignBonus > 0 ? campaignBonus : undefined,
            });
          }
        }

        // Discount applies strictly to Product + Service revenue (not MFS/Flexiload principal)
        const taxableBase = roundMoney(productRevenue + serviceRevenue);
        const discountAmount =
          discountType === 'flat'
            ? roundMoney(Math.min(taxableBase, discountValue))
            : roundMoney((taxableBase * discountPercent) / 100);
        const effectiveDiscountPercent = taxableBase > 0 ? roundMoney((discountAmount / taxableBase) * 100) : 0;
        const netProductAndService = roundMoney(taxableBase - discountAmount);
        const vatAmount = roundMoney((netProductAndService * (tenant.branding.vatRatePercent || 0)) / 100);
        const grandTotal = roundMoney(customerPayableTotal - discountAmount + vatAmount);

        // High-discount approval flag
        if (effectiveDiscountPercent > tenant.approvalThresholds.maxDiscountPercent) {
          draft.approvalRequests.unshift({
            id: uid('apr'),
            tenantId: tId,
            branchId,
            actionType: 'large_discount',
            summary: `POS ${invoiceNo} applied ${effectiveDiscountPercent}% discount (threshold ${tenant.approvalThresholds.maxDiscountPercent}%)`,
            amount: discountAmount,
            requestedBy: req.session!.name,
            status: 'pending',
            createdAt: new Date().toISOString(),
          });
        }

        // Validate split payment against grandTotal (only when customerPayableTotal > 0)
        const cashPaid = roundMoney(Math.max(0, Number(payment.cash || 0)));
        const bankPaid = roundMoney(Math.max(0, Number(payment.bankAmount || 0)));
        const mfsQrPaid = roundMoney(Math.max(0, Number(payment.mfsQrAmount || 0)));
        const dueAmount = roundMoney(Math.max(0, Number(payment.dueAmount || 0)));
        const advanceUsed = roundMoney(Math.max(0, Number(payment.advanceUsed || 0)));

        const totalTendered = roundMoney(cashPaid + bankPaid + mfsQrPaid + dueAmount + advanceUsed);
        if (grandTotal > 0 && Math.abs(totalTendered - grandTotal) > 0.05) {
          throw new Error(
            `Split payment total (৳${totalTendered.toFixed(2)}) must equal Net Payable (৳${grandTotal.toFixed(2)}).`
          );
        }

        // Validate Customer Dena/Pawna rules
        if ((dueAmount > 0 || advanceUsed > 0) && !customer) {
          throw new Error('Select a Customer profile to post Due (Dena) or apply Advance (Pawna).');
        }
        if (customer && advanceUsed > customer.payableAdvance) {
          throw new Error(`Customer advance (Pawna) available is only ৳${customer.payableAdvance.toLocaleString()}.`);
        }
        if (customer && dueAmount > 0) {
          const projectedDue = roundMoney(customer.receivableDue + dueAmount);
          if (customer.creditLimit > 0 && projectedDue > customer.creditLimit) {
            if (!b.overrideCreditLimit) {
              throw new Error(
                `Credit limit exceeded for ${customer.name} (Limit: ৳${customer.creditLimit.toLocaleString()}, Projected Dena: ৳${projectedDue.toLocaleString()}). Enable override to queue approval.`
              );
            }
            draft.approvalRequests.unshift({
              id: uid('apr'),
              tenantId: tId,
              branchId,
              actionType: 'credit_override',
              summary: `POS ${invoiceNo}: Credit limit override for ${customer.name} (Projected Dena ৳${projectedDue.toLocaleString()})`,
              amount: dueAmount,
              requestedBy: req.session!.name,
              status: 'pending',
              createdAt: new Date().toISOString(),
            });
          }
        }

        // Apply Payment Settlement Journal Debits
        if (cashPaid > 0) {
          journalLines.push({ accountCode: '1010', debit: cashPaid, credit: 0, memo: `Cash received (${invoiceNo})` });
        }
        if (bankPaid > 0) {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === payment.bankAccountId) ||
            draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.status === 'active');
          if (!bank) throw new Error('Select a valid active bank account for bank split payment.');
          bank.currentBalance = roundMoney(bank.currentBalance + bankPaid);
          journalLines.push({ accountCode: bank.coaAccountCode || '1020', debit: bankPaid, credit: 0, memo: `Bank receipt (${bank.bankName})` });
        }
        if (mfsQrPaid > 0) {
          const qrOp = draft.mfsOperators.find((o) => o.tenantId === tId && o.id === payment.mfsOperatorId) ||
            draft.mfsOperators.find((o) => o.tenantId === tId && o.category === 'bangla_qr');
          const qrAcc = qrOp?.coaAccountCode || '1035';
          let qrCharge = 0;
          if (qrOp) {
            const qrCalc = calculateDynamicCommission({
              amount: mfsQrPaid,
              commissionMode: qrOp.commissionMode,
              flatPercent: qrOp.flatPercent,
              flatFee: qrOp.flatFee,
              slabs: qrOp.slabs,
              feeDirection: qrOp.feeDirection,
            });
            qrCharge = qrCalc.incurredCharge;
            qrOp.floatBalance = roundMoney(qrOp.floatBalance + mfsQrPaid - qrCharge);
            qrOp.todayVolume = roundMoney(qrOp.todayVolume + mfsQrPaid);
            qrOp.monthVolume = roundMoney(qrOp.monthVolume + mfsQrPaid);
            totalChargesIncurred = roundMoney(totalChargesIncurred + qrCharge);
          }
          journalLines.push({
            accountCode: qrAcc,
            debit: roundMoney(mfsQrPaid - qrCharge),
            credit: 0,
            memo: `MFS/Bangla QR payment received (${invoiceNo})`,
          });
          if (qrCharge > 0) {
            journalLines.push({
              accountCode: '5020',
              debit: qrCharge,
              credit: 0,
              memo: `Bangla QR/MFS merchant charge (${invoiceNo})`,
            });
          }
        }
        if (dueAmount > 0 && customer) {
          customer.receivableDue = roundMoney(customer.receivableDue + dueAmount);
          journalLines.push({ accountCode: '1100', debit: dueAmount, credit: 0, memo: `Customer Dena (${customer.name})` });
        }
        if (advanceUsed > 0 && customer) {
          customer.payableAdvance = roundMoney(customer.payableAdvance - advanceUsed);
          journalLines.push({ accountCode: '2020', debit: advanceUsed, credit: 0, memo: `Applied Customer Pawna (${customer.name})` });
        }

        // Product & Service Revenue Credits (allocated net of discount)
        if (taxableBase > 0) {
          const productShare = productRevenue > 0 ? roundMoney(productRevenue - (discountAmount * (productRevenue / taxableBase))) : 0;
          const serviceShare = roundMoney(netProductAndService - productShare);
          if (productShare > 0) {
            journalLines.push({ accountCode: '4010', debit: 0, credit: productShare, memo: `Product sales (${invoiceNo})` });
          }
          if (serviceShare > 0) {
            journalLines.push({ accountCode: '4020', debit: 0, credit: serviceShare, memo: `Service billing (${invoiceNo})` });
          }
        }
        if (vatAmount > 0) {
          journalLines.push({ accountCode: '2100', debit: 0, credit: vatAmount, memo: `Output VAT (${tenant.branding.vatRatePercent}%)` });
        }
        if (totalCogs > 0) {
          journalLines.push({ accountCode: '5010', debit: totalCogs, credit: 0, memo: `COGS (${invoiceNo})` });
          journalLines.push({ accountCode: '1200', debit: 0, credit: totalCogs, memo: `Inventory reduction (${invoiceNo})` });
        }
        if (totalStaffCommission > 0) {
          journalLines.push({ accountCode: '5040', debit: totalStaffCommission, credit: 0, memo: `Technician commission expense (${invoiceNo})` });
          journalLines.push({ accountCode: '2200', debit: 0, credit: totalStaffCommission, memo: `Technician commission payable (${invoiceNo})` });
        }

        // Post balanced Double-Entry Journal Voucher
        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'SALE',
          date,
          referenceNo: invoiceNo,
          narration: `Unified POS Checkout ${invoiceNo} (${customer ? customer.name : 'Walk-in'})`,
          lines: journalLines,
          createdBy: req.session!.name,
        });

        // Attach journalVoucherId to bank/customer/MFS sub-ledgers
        const saleId = uid('sale');
        for (const mTxn of createdMfsTxns) {
          mTxn.posSaleId = saleId;
          mTxn.journalVoucherId = voucher.id;
          draft.mfsTransactions.unshift(mTxn);
        }

        if (bankPaid > 0) {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === payment.bankAccountId) ||
            draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.status === 'active');
          if (bank) {
            draft.bankTransactions.unshift({
              id: uid('btxn'),
              tenantId: tId,
              branchId,
              bankAccountId: bank.id,
              type: 'pos_receipt',
              amount: bankPaid,
              bankCharge: 0,
              referenceNo: invoiceNo,
              note: `POS split payment from ${customer ? customer.name : 'Walk-in'}`,
              journalVoucherId: voucher.id,
              createdBy: req.session!.name,
              createdAt: new Date().toISOString(),
            });
          }
        }

        // Sync Drawer-wise Due & Category Drawers
        const primaryHead = processedLines.some((l) => l.lineType === 'product' || l.lineType === 'service')
          ? 'product_service'
          : processedLines.some((l) => l.lineType === 'flexiload')
          ? 'flexiload'
          : 'mfs';

        const activeDrawer = draft.categoryDrawers.find(
          (d) => d.tenantId === tId && d.branchId === branchId && d.head === primaryHead
        );
        if (activeDrawer) {
          activeDrawer.cashBalance = roundMoney(activeDrawer.cashBalance + cashPaid);
          activeDrawer.totalDueOutstanding = roundMoney(activeDrawer.totalDueOutstanding + dueAmount);
          activeDrawer.updatedAt = new Date().toISOString();
        }

        if (customer && (dueAmount > 0 || advanceUsed > 0)) {
          const dues = normalizeDrawerDues(customer.drawerDues, Math.max(0, customer.receivableDue - dueAmount));
          if (dueAmount > 0) {
            dues[primaryHead] = roundMoney(dues[primaryHead] + dueAmount);
          }
          customer.drawerDues = dues;
          customer.ledger.unshift({
            id: uid('cled'),
            date,
            type: dueAmount > 0 ? 'pos_due' : 'advance_applied',
            drawerHead: primaryHead,
            referenceNo: invoiceNo,
            note: `Unified POS ${invoiceNo}${dueAmount > 0 ? ` — Dar / Due ৳${dueAmount}` : ''}${advanceUsed > 0 ? ` — Advance Applied ৳${advanceUsed}` : ''}`,
            receivableDelta: dueAmount,
            payableDelta: -advanceUsed,
            resultingNetBalance: computeCustomerNetBalance(customer),
            journalVoucherId: voucher.id,
          });
        }

        const branchObj = draft.branches.find((br) => br.id === branchId);
        const bankObj = bankPaid > 0 ? draft.bankAccounts.find((bk) => bk.id === payment.bankAccountId) : undefined;
        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branchObj?.name || 'Main Branch',
          date,
          createdAt: new Date().toISOString(),
          referenceNo: invoiceNo,
          type: processedLines.some((l) => l.lineType === 'product')
            ? 'product_sale'
            : processedLines.some((l) => l.lineType === 'service')
            ? 'service_bill'
            : processedLines.some((l) => l.lineType === 'flexiload')
            ? 'flexiload'
            : processedLines.some((l) => l.lineType === 'bangla_qr')
            ? 'bangla_qr_receive'
            : 'mfs',
          drawerHead: primaryHead,
          summary: processedLines.map((l) => `${l.label} x${l.qty}`).join(', '),
          amount: grandTotal,
          paymentDestinationType: bankPaid > 0 && cashPaid === 0 ? 'bank_account' : dueAmount > 0 && cashPaid === 0 && bankPaid === 0 ? 'due_credit' : 'cash_drawer',
          paymentDestinationLabel:
            bankObj && cashPaid === 0
              ? `${bankObj.bankName} (${bankObj.accountNumber.slice(-4)})`
              : bankObj
              ? `Cash Drawer + ${bankObj.bankName}`
              : dueAmount > 0 && cashPaid === 0
              ? 'Customer Dar / Due'
              : 'Cash Drawer',
          bankAccountId: bankObj?.id,
          partyType: 'customer',
          partyId: customer?.id,
          partyName: customer?.name || 'Walk-in Counter Customer',
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        const sale: PosSale = {
          id: saleId,
          tenantId: tId,
          branchId,
          invoiceNo,
          customerId: customer?.id,
          customerName: customer?.name || 'Walk-in Counter Customer',
          lines: processedLines,
          subtotal: roundMoney(customerPayableTotal),
          discountAmount,
          vatAmount,
          commissionEarned: totalCommissionEarned,
          extraTipEarned: totalExtraTipEarned > 0 ? totalExtraTipEarned : undefined,
          campaignBonusEarned: totalCampaignBonusEarned > 0 ? totalCampaignBonusEarned : undefined,
          chargesIncurred: totalChargesIncurred,
          grandTotal,
          payment: {
            cash: cashPaid,
            bankAmount: bankPaid,
            bankAccountId: payment.bankAccountId,
            mfsQrAmount: mfsQrPaid,
            mfsOperatorId: payment.mfsOperatorId,
            dueAmount,
            advanceUsed,
          },
          status: 'completed',
          journalVoucherId: voucher.id,
          cashierUserId: req.session!.userId,
          cashierName: req.session!.name,
          createdBy: req.session!.name,
          createdAt: new Date().toISOString(),
        };

        draft.posSales.unshift(sale);

        recordAudit(
          draft,
          req,
          tId,
          branchId,
          'POS_CHECKOUT',
          'PosSale',
          sale.id,
          `Completed POS ${invoiceNo} for ৳${grandTotal.toLocaleString()} (Voucher ${voucher.voucherNo}).`
        );

        return { sale, voucher };
      });

      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/pos/return', requireAuth, requireTenantContext, requirePermission('pos:sell'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const saleId = String(req.body?.saleId || '');
      const refundAmount = roundMoney(Number(req.body?.refundAmount || 0));
      const reason = String(req.body?.reason || 'Customer sales return').trim();
      if (!saleId || refundAmount <= 0) throw new Error('Valid sale ID and positive refund amount required.');

      const result = erpDb.withTransaction((draft) => {
        const sale = draft.posSales.find((s) => s.tenantId === tId && s.id === saleId);
        if (!sale) throw new Error('Sale invoice not found.');
        if (sale.status === 'returned') throw new Error('Invoice has already been fully returned.');
        if (refundAmount > sale.grandTotal) throw new Error('Refund amount cannot exceed invoice grand total.');

        const branchId = activeBranchId(req, draft, tId);
        const isFull = Math.abs(refundAmount - sale.grandTotal) < 0.05;
        const lines: JournalDraft['lines'] = [
          { accountCode: '4040', debit: refundAmount, credit: 0, memo: `Sales return on ${sale.invoiceNo}: ${reason}` },
        ];

        // Credit Cash or reduce Customer Dena
        const customer = sale.customerId
          ? draft.customers.find((c) => c.tenantId === tId && c.id === sale.customerId)
          : undefined;
        if (customer && customer.receivableDue >= refundAmount) {
          customer.receivableDue = roundMoney(customer.receivableDue - refundAmount);
          lines.push({ accountCode: '1100', debit: 0, credit: refundAmount, memo: `Credited customer Dena (${customer.name})` });
        } else {
          lines.push({ accountCode: '1010', debit: 0, credit: refundAmount, memo: `Cash refund paid (${sale.invoiceNo})` });
        }

        // On full return, restore product inventory and reverse COGS
        if (isFull) {
          let restoredCogs = 0;
          for (const line of sale.lines) {
            if (line.lineType === 'product') {
              const prod = draft.products.find((p) => p.tenantId === tId && p.id === line.itemId);
              if (prod) {
                prod.stockQty = roundMoney(prod.stockQty + line.qty);
                const cost = roundMoney((line.costPrice || prod.costPrice) * line.qty);
                restoredCogs = roundMoney(restoredCogs + cost);
                draft.stockMovements.unshift({
                  id: uid('smv'),
                  tenantId: tId,
                  branchId,
                  productId: prod.id,
                  productName: prod.name,
                  type: 'sales_return',
                  qtyDelta: line.qty,
                  unitCost: line.costPrice || prod.costPrice,
                  referenceNo: `RET-${sale.invoiceNo}`,
                  note: reason,
                  createdBy: req.session!.name,
                  createdAt: new Date().toISOString(),
                });
              }
            }
          }
          if (restoredCogs > 0) {
            lines.push({ accountCode: '1200', debit: restoredCogs, credit: 0, memo: `Inventory restored (${sale.invoiceNo})` });
            lines.push({ accountCode: '5010', debit: 0, credit: restoredCogs, memo: `COGS reversed (${sale.invoiceNo})` });
          }
        }

        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'SALES_RETURN',
          date: todayIso(),
          referenceNo: `RET-${sale.invoiceNo}`,
          narration: `Sales return/refund on ${sale.invoiceNo}: ${reason}`,
          lines,
          createdBy: req.session!.name,
        });

        if (customer && customer.receivableDue >= 0) {
          customer.ledger.unshift({
            id: uid('cled'),
            date: todayIso(),
            type: 'sales_return',
            referenceNo: `RET-${sale.invoiceNo}`,
            note: `Sales return credit (${reason})`,
            receivableDelta: -refundAmount,
            payableDelta: 0,
            resultingNetBalance: computeCustomerNetBalance(customer),
            journalVoucherId: voucher.id,
          });
        }

        sale.status = isFull ? 'returned' : 'partial_return';
        recordAudit(draft, req, tId, branchId, 'POS_SALES_RETURN', 'PosSale', sale.id, `Processed ${isFull ? 'full' : 'partial'} refund of ৳${refundAmount} on ${sale.invoiceNo}.`);
        return { sale, voucher };
      });

      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/pos/hold', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const held = erpDb.withTransaction((draft) => {
        const branchId = activeBranchId(req, draft, tId);
        const record = {
          id: uid('hold'),
          tenantId: tId,
          branchId,
          label: String(req.body?.label || `Held Order ${new Date().toLocaleTimeString()}`).trim(),
          customerId: req.body?.customerId ? String(req.body.customerId) : undefined,
          lines: Array.isArray(req.body?.lines) ? req.body.lines : [],
          discountPercent: Number(req.body?.discountPercent || 0),
          createdAt: new Date().toISOString(),
        };
        if (record.lines.length === 0) throw new Error('Cannot hold an empty cart.');
        draft.heldCarts.unshift(record);
        return record;
      });
      res.status(201).json({ held });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete('/erp/pos/hold/:id', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    const tId = activeTenantId(req);
    erpDb.withTransaction((draft) => {
      draft.heldCarts = draft.heldCarts.filter((h) => !(h.tenantId === tId && h.id === req.params.id));
    });
    res.json({ ok: true });
  });

  // =========================================================================
  // 5. DYNAMIC MFS, FLEXILOAD & BANGLA QR ENGINE
  // =========================================================================

  router.post('/erp/mfs/operators', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      if (!name) throw new Error('Operator or service name is required.');

      const op = erpDb.withTransaction((draft) => {
        const branchId = activeBranchId(req, draft, tId);
        const category = b.category || 'mfs_cash_in';
        const operator: MfsOperator = {
          id: uid('mfs'),
          tenantId: tId,
          branchId,
          name,
          category,
          simOrWalletNumber: String(b.simOrWalletNumber || '').trim() || 'N/A',
          deviceLabel: String(b.deviceLabel || '').trim() || undefined,
          floatBalance: Math.max(0, Number(b.floatBalance || 0)),
          commissionMode: b.commissionMode || 'flat_percent',
          flatPercent: Math.max(0, Number(b.flatPercent || 0)),
          flatFee: Math.max(0, Number(b.flatFee || 0)),
          slabs: Array.isArray(b.slabs) ? b.slabs : [],
          feeDirection: b.feeDirection || 'earned_commission',
          dailyLimit: Math.max(0, Number(b.dailyLimit || 150000)),
          monthlyLimit: Math.max(0, Number(b.monthlyLimit || 2500000)),
          warningThresholdPercent: Math.min(99, Math.max(50, Number(b.warningThresholdPercent || 80))),
          todayVolume: 0,
          monthVolume: 0,
          active: true,
          coaAccountCode: category === 'bangla_qr' ? '1035' : '1030',
        };
        draft.mfsOperators.push(operator);

        // If funded from cash on creation, post balanced transfer Dr Float / Cr Cash
        if (operator.floatBalance > 0) {
          postJournalInTx(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: 'MFS_FLEXILOAD',
            date: todayIso(),
            referenceNo: `FLT-${operator.id.slice(-4).toUpperCase()}`,
            narration: `Initial float funding for ${operator.name}`,
            lines: [
              { accountCode: operator.coaAccountCode, debit: operator.floatBalance, credit: 0, memo: `${operator.name} float loaded` },
              { accountCode: '1010', debit: 0, credit: operator.floatBalance, memo: 'Cash used to fund MFS float' },
            ],
            createdBy: req.session!.name,
          });
        }

        recordAudit(draft, req, tId, branchId, 'MFS_OPERATOR_CREATED', 'MfsOperator', operator.id, `Created dynamic operator ${operator.name} (${operator.commissionMode}).`);
        return operator;
      });
      res.status(201).json({ operator: op });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/mfs/operators/:id/topup', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const amount = roundMoney(Number(req.body?.amount || 0));
      const source = String(req.body?.source || 'cash');
      const bankAccountId = req.body?.bankAccountId ? String(req.body.bankAccountId) : undefined;
      if (amount <= 0) throw new Error('Top-up amount must be positive.');

      const result = erpDb.withTransaction((draft) => {
        const op = draft.mfsOperators.find((o) => o.tenantId === tId && o.id === req.params.id);
        if (!op) throw new Error('Operator not found.');
        const branchId = activeBranchId(req, draft, tId);

        let creditAcc = '1010';
        if (source === 'bank') {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId) ||
            draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.status === 'active');
          if (!bank) throw new Error('Active bank account required for bank top-up.');
          bank.currentBalance = roundMoney(bank.currentBalance - amount);
          creditAcc = bank.coaAccountCode || '1020';
        }
        op.floatBalance = roundMoney(op.floatBalance + amount);

        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'MFS_FLEXILOAD',
          date: todayIso(),
          referenceNo: `TOPUP-${Date.now().toString().slice(-5)}`,
          narration: `Float top-up for ${op.name} from ${source === 'bank' ? 'Bank' : 'Cash Drawer'}`,
          lines: [
            { accountCode: op.coaAccountCode, debit: amount, credit: 0, memo: `${op.name} float replenishment` },
            { accountCode: creditAcc, debit: 0, credit: amount, memo: `Source: ${source}` },
          ],
          createdBy: req.session!.name,
        });

        return { operator: op, voucher };
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/erp/mfs/transactions/:id/status', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const nextStatus = String(req.body?.status || '') as MfsTransaction['status'];
      if (!['pending', 'completed', 'failed', 'disputed'].includes(nextStatus)) {
        throw new Error('Invalid MFS transaction status.');
      }

      const result = erpDb.withTransaction((draft) => {
        const txn = draft.mfsTransactions.find((t) => t.tenantId === tId && t.id === req.params.id);
        if (!txn) throw new Error('MFS transaction not found.');
        const prevStatus = txn.status;
        if (prevStatus === nextStatus) return { transaction: txn };

        const op = draft.mfsOperators.find((o) => o.tenantId === tId && o.id === txn.operatorId);
        const branchId = activeBranchId(req, draft, tId);

        // If transitioning from pending -> completed, post double-entry journal & adjust float
        if (prevStatus === 'pending' && nextStatus === 'completed' && op) {
          const calc = calculateDynamicCommission({
            amount: txn.amount,
            commissionMode: op.commissionMode,
            flatPercent: op.flatPercent,
            flatFee: op.flatFee,
            slabs: op.slabs,
            feeDirection: op.feeDirection,
          });
          const deltas = computeMfsAccountingDeltas(op.category, txn.amount, calc);
          op.floatBalance = roundMoney(op.floatBalance + deltas.floatDelta);
          op.todayVolume = roundMoney(op.todayVolume + txn.amount);
          op.monthVolume = roundMoney(op.monthVolume + txn.amount);

          const floatAcc = op.coaAccountCode || '1030';
          const jLines: JournalDraft['lines'] = [];
          if (deltas.cashDelta > 0) {
            jLines.push({ accountCode: '1010', debit: deltas.cashDelta, credit: 0, memo: `${op.name} cash received` });
            jLines.push({ accountCode: floatAcc, debit: 0, credit: txn.amount, memo: `${op.name} float sent` });
          } else if (deltas.cashDelta < 0) {
            jLines.push({ accountCode: floatAcc, debit: txn.amount, credit: 0, memo: `${op.name} cash-out received` });
            jLines.push({ accountCode: '1010', debit: 0, credit: Math.abs(deltas.cashDelta), memo: `${op.name} cash disbursed` });
          } else {
            jLines.push({ accountCode: floatAcc, debit: roundMoney(txn.amount - calc.incurredCharge), credit: 0, memo: `${op.name} QR settlement` });
            jLines.push({ accountCode: '4010', debit: 0, credit: txn.amount, memo: `${op.name} QR revenue` });
          }
          if (calc.earnedCommission > 0) {
            jLines.push({ accountCode: floatAcc, debit: calc.earnedCommission, credit: 0, memo: 'Commission earned' });
            jLines.push({ accountCode: '4030', debit: 0, credit: calc.earnedCommission, memo: 'MFS commission income' });
          }
          if (calc.incurredCharge > 0) {
            jLines.push({ accountCode: '5020', debit: calc.incurredCharge, credit: 0, memo: 'MFS/QR charge incurred' });
            if (deltas.cashDelta !== 0) {
              jLines.push({ accountCode: floatAcc, debit: 0, credit: calc.incurredCharge, memo: 'Charge deducted' });
            }
          }

          const voucher = postJournalInTx(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: op.category === 'bangla_qr' ? 'BANGLA_QR' : 'MFS_FLEXILOAD',
            date: todayIso(),
            referenceNo: txn.referenceId,
            narration: `Completed ${op.name} (${txn.targetNumber})`,
            lines: jLines,
            createdBy: req.session!.name,
          });
          txn.journalVoucherId = voucher.id;
        }

        // If reversing a previously completed transaction to failed/disputed, post safe reversal
        if (prevStatus === 'completed' && (nextStatus === 'failed' || nextStatus === 'disputed') && txn.journalVoucherId) {
          const origVoucher = draft.journalVouchers.find((v) => v.tenantId === tId && v.id === txn.journalVoucherId);
          if (origVoucher && origVoucher.status === 'posted') {
            const revDraft = buildReversalDraft(origVoucher, `MFS transaction marked ${nextStatus}`, req.session!.name, todayIso());
            const revVoucher = postJournalInTx(draft, tId, revDraft);
            origVoucher.status = 'reversed';
            origVoucher.reversedByVoucherId = revVoucher.id;
          }
        }

        txn.status = nextStatus;
        recordAudit(draft, req, tId, branchId, 'MFS_TXN_STATUS_CHANGED', 'MfsTransaction', txn.id, `Changed MFS ${txn.referenceId} from ${prevStatus} to ${nextStatus}.`);
        return { transaction: txn };
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 6. DYNAMIC BANK ACCOUNT MANAGEMENT
  // =========================================================================

  router.post('/erp/banks', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const bankName = String(b.bankName || '').trim();
      const accountTitle = String(b.accountTitle || '').trim();
      const accountNumber = String(b.accountNumber || '').trim();
      if (!bankName || !accountTitle || !accountNumber) {
        throw new Error('Bank name, account title, and account number are required.');
      }
      const openingBalance = Math.max(0, roundMoney(Number(b.openingBalance || 0)));

      const bank = erpDb.withTransaction((draft) => {
        const branchId = activeBranchId(req, draft, tId);
        const created: BankAccount = {
          id: uid('bnk'),
          tenantId: tId,
          branchId,
          bankName,
          accountType: String(b.accountType || 'Current Account').trim(),
          branchName: String(b.branchName || 'Main Branch').trim(),
          routingNumber: b.routingNumber ? String(b.routingNumber).trim() : undefined,
          accountTitle,
          accountNumber,
          openingBalance,
          currentBalance: openingBalance,
          transferFeeFlat: Math.max(0, Number(b.transferFeeFlat || 0)),
          status: b.status === 'inactive' ? 'inactive' : 'active',
          coaAccountCode: '1020',
          createdAt: new Date().toISOString(),
        };
        draft.bankAccounts.push(created);

        if (openingBalance > 0) {
          postJournalInTx(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: 'BANK',
            date: todayIso(),
            referenceNo: `BNK-OPEN-${accountNumber.slice(-4)}`,
            narration: `Opening balance for ${bankName} (${accountNumber})`,
            lines: [
              { accountCode: '1020', debit: openingBalance, credit: 0, memo: `${bankName} opening balance` },
              { accountCode: '3010', debit: 0, credit: openingBalance, memo: 'Owner equity contribution' },
            ],
            createdBy: req.session!.name,
          });
        }
        recordAudit(draft, req, tId, branchId, 'BANK_CREATED', 'BankAccount', created.id, `Added dynamic bank account ${bankName} (${accountNumber}).`);
        return created;
      });
      res.status(201).json({ bank });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/banks/transaction', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const type = String(b.type || 'deposit') as 'deposit' | 'withdrawal' | 'transfer' | 'charge';
      const bankAccountId = String(b.bankAccountId || '');
      const targetBankAccountId = b.targetBankAccountId ? String(b.targetBankAccountId) : undefined;
      const amount = roundMoney(Number(b.amount || 0));
      const bankCharge = roundMoney(Math.max(0, Number(b.bankCharge || 0)));
      const note = String(b.note || '').trim() || `Bank ${type}`;
      if (!bankAccountId || amount <= 0) throw new Error('Select a bank account and positive amount.');

      const result = erpDb.withTransaction((draft) => {
        const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId);
        if (!bank) throw new Error('Source bank account not found.');
        const branchId = activeBranchId(req, draft, tId);
        const refNo = `BNK-${Date.now().toString().slice(-6)}`;
        const lines: JournalDraft['lines'] = [];

        if (type === 'deposit') {
          bank.currentBalance = roundMoney(bank.currentBalance + amount - bankCharge);
          lines.push({ accountCode: '1020', debit: roundMoney(amount - bankCharge), credit: 0, memo: `Deposit to ${bank.bankName}` });
          if (bankCharge > 0) lines.push({ accountCode: '5030', debit: bankCharge, credit: 0, memo: 'Deposit bank charge' });
          lines.push({ accountCode: '1010', debit: 0, credit: amount, memo: 'Cash deposited to bank' });
        } else if (type === 'withdrawal') {
          if (bank.currentBalance < amount + bankCharge) throw new Error('Insufficient bank balance.');
          bank.currentBalance = roundMoney(bank.currentBalance - amount - bankCharge);
          lines.push({ accountCode: '1010', debit: amount, credit: 0, memo: `Cash withdrawn from ${bank.bankName}` });
          if (bankCharge > 0) lines.push({ accountCode: '5030', debit: bankCharge, credit: 0, memo: 'Withdrawal bank charge' });
          lines.push({ accountCode: '1020', debit: 0, credit: roundMoney(amount + bankCharge), memo: `Debited ${bank.bankName}` });
        } else if (type === 'transfer') {
          const target = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === targetBankAccountId);
          if (!target || target.id === bank.id) throw new Error('Select a distinct destination bank account.');
          const fee = bankCharge || bank.transferFeeFlat;
          if (bank.currentBalance < amount + fee) throw new Error('Insufficient balance for inter-bank transfer.');
          bank.currentBalance = roundMoney(bank.currentBalance - amount - fee);
          target.currentBalance = roundMoney(target.currentBalance + amount);
          lines.push({ accountCode: '1020', debit: amount, credit: 0, memo: `Inter-bank transfer in (${target.bankName})` });
          if (fee > 0) lines.push({ accountCode: '5030', debit: fee, credit: 0, memo: `Inter-bank transfer charge (${bank.bankName})` });
          lines.push({ accountCode: '1020', debit: 0, credit: roundMoney(amount + fee), memo: `Inter-bank transfer out (${bank.bankName})` });
        } else if (type === 'charge') {
          bank.currentBalance = roundMoney(bank.currentBalance - amount);
          lines.push({ accountCode: '5030', debit: amount, credit: 0, memo: `Bank service charge (${bank.bankName})` });
          lines.push({ accountCode: '1020', debit: 0, credit: amount, memo: `Deducted from ${bank.bankName}` });
        }

        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'BANK',
          date: todayIso(),
          referenceNo: refNo,
          narration: `${note} (${bank.bankName})`,
          lines,
          createdBy: req.session!.name,
        });

        const txn: BankTransaction = {
          id: uid('btxn'),
          tenantId: tId,
          branchId,
          bankAccountId: bank.id,
          targetBankAccountId,
          type,
          amount,
          bankCharge: type === 'transfer' ? (bankCharge || bank.transferFeeFlat) : bankCharge,
          referenceNo: refNo,
          note,
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: new Date().toISOString(),
        };
        draft.bankTransactions.unshift(txn);
        recordAudit(draft, req, tId, branchId, `BANK_${type.toUpperCase()}`, 'BankTransaction', txn.id, `${type} of ৳${amount.toLocaleString()} on ${bank.bankName}.`);
        return { transaction: txn, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 7. CUSTOMER 360 & EXPLICIT DENA-PAWNA LEDGER
  // =========================================================================

  router.post('/erp/customers', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      const phone = String(b.phone || '').trim();
      if (!name || !phone) throw new Error('Customer name and phone are required.');

      const customer = erpDb.withTransaction((draft) => {
        const branchId = activeBranchId(req, draft, tId);
        const created: Customer = {
          id: uid('cus'),
          tenantId: tId,
          branchId,
          name,
          phone,
          email: b.email ? String(b.email).trim() : undefined,
          address: b.address ? String(b.address).trim() : undefined,
          nidOrKyc: b.nidOrKyc ? String(b.nidOrKyc).trim() : undefined,
          creditLimit: Math.max(0, Number(b.creditLimit || 25000)),
          receivableDue: 0,
          payableAdvance: 0,
          ledger: [],
          reminders: [],
          createdAt: new Date().toISOString(),
        };
        draft.customers.unshift(created);
        recordAudit(draft, req, tId, branchId, 'CUSTOMER_CREATED', 'Customer', created.id, `Added customer ${name} (Credit limit ৳${created.creditLimit.toLocaleString()}).`);
        return created;
      });
      res.status(201).json({ customer });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/customers/:id/settlement', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const mode = String(b.mode || 'collect_due') as 'collect_due' | 'receive_advance' | 'refund_advance';
      const amount = roundMoney(Number(b.amount || 0));
      const channel = String(b.channel || 'cash') as 'cash' | 'bank';
      const bankAccountId = b.bankAccountId ? String(b.bankAccountId) : undefined;
      const note = String(b.note || '').trim();
      if (amount <= 0) throw new Error('Settlement amount must be positive.');

      const result = erpDb.withTransaction((draft) => {
        const customer = draft.customers.find((c) => c.tenantId === tId && c.id === req.params.id);
        if (!customer) throw new Error('Customer not found.');
        const branchId = activeBranchId(req, draft, tId);
        const refNo = `DP-${Date.now().toString().slice(-6)}`;
        const today = todayIso();

        let liquidAcc = '1010';
        let bank: BankAccount | undefined;
        if (channel === 'bank') {
          bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId) ||
            draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.status === 'active');
          if (!bank) throw new Error('Select a valid active bank account.');
          liquidAcc = bank.coaAccountCode || '1020';
        }

        const lines: JournalDraft['lines'] = [];
        let receivableDelta = 0;
        let payableDelta = 0;
        let entryType: Customer['ledger'][0]['type'] = 'due_collection';

        if (mode === 'collect_due') {
          // If customer pays more than receivableDue, excess automatically becomes Customer Advance (Pawna)!
          const appliedToDue = Math.min(amount, customer.receivableDue);
          const excessAdvance = roundMoney(amount - appliedToDue);
          customer.receivableDue = roundMoney(customer.receivableDue - appliedToDue);
          customer.payableAdvance = roundMoney(customer.payableAdvance + excessAdvance);
          receivableDelta = -appliedToDue;
          payableDelta = excessAdvance;
          entryType = 'due_collection';

          if (bank) bank.currentBalance = roundMoney(bank.currentBalance + amount);
          lines.push({ accountCode: liquidAcc, debit: amount, credit: 0, memo: `Dena collection from ${customer.name}` });
          if (appliedToDue > 0) {
            lines.push({ accountCode: '1100', debit: 0, credit: appliedToDue, memo: `Receivable Dena settled (${customer.name})` });
          }
          if (excessAdvance > 0) {
            lines.push({ accountCode: '2020', debit: 0, credit: excessAdvance, memo: `Excess recorded as Customer Pawna (${customer.name})` });
          }
        } else if (mode === 'receive_advance') {
          customer.payableAdvance = roundMoney(customer.payableAdvance + amount);
          payableDelta = amount;
          entryType = 'advance_received';
          if (bank) bank.currentBalance = roundMoney(bank.currentBalance + amount);
          lines.push({ accountCode: liquidAcc, debit: amount, credit: 0, memo: `Advance received from ${customer.name}` });
          lines.push({ accountCode: '2020', debit: 0, credit: amount, memo: `Customer Pawna / Advance Liability (${customer.name})` });
        } else if (mode === 'refund_advance') {
          if (amount > customer.payableAdvance) {
            throw new Error(`Refund exceeds available Customer Pawna (৳${customer.payableAdvance.toLocaleString()}).`);
          }
          customer.payableAdvance = roundMoney(customer.payableAdvance - amount);
          payableDelta = -amount;
          entryType = 'advance_refund';
          if (bank) bank.currentBalance = roundMoney(bank.currentBalance - amount);
          lines.push({ accountCode: '2020', debit: amount, credit: 0, memo: `Customer Pawna refunded (${customer.name})` });
          lines.push({ accountCode: liquidAcc, debit: 0, credit: amount, memo: `Refund disbursed to ${customer.name}` });
        }

        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'DENA_PAWNA',
          date: today,
          referenceNo: refNo,
          narration: note || `Dena-Pawna ${mode.replace('_', ' ')} — ${customer.name}`,
          lines,
          createdBy: req.session!.name,
        });

        customer.ledger.unshift({
          id: uid('cled'),
          date: today,
          type: entryType,
          referenceNo: refNo,
          note: note || `${mode.replace('_', ' ')} via ${channel}`,
          receivableDelta,
          payableDelta,
          resultingNetBalance: computeCustomerNetBalance(customer),
          journalVoucherId: voucher.id,
        });

        recordAudit(draft, req, tId, branchId, 'DENA_PAWNA_SETTLEMENT', 'Customer', customer.id, `${mode} of ৳${amount.toLocaleString()} for ${customer.name} (${voucher.voucherNo}).`);
        return { customer, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/customers/:id/reminder', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const channel = (req.body?.channel || 'WhatsApp') as 'SMS' | 'WhatsApp' | 'Phone Call';
      const message = String(req.body?.message || '').trim();
      if (!message) throw new Error('Reminder message is required.');

      const customer = erpDb.withTransaction((draft) => {
        const c = draft.customers.find((x) => x.tenantId === tId && x.id === req.params.id);
        if (!c) throw new Error('Customer not found.');
        c.reminders.unshift({
          id: uid('rem'),
          date: todayIso(),
          channel,
          message,
          createdBy: req.session!.name,
        });
        return c;
      });
      res.status(201).json({ customer });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 8. SUPPLIERS, INVENTORY PRODUCTS, STOCK ADJUSTMENT & SERVICE JOBS
  // =========================================================================

  router.post('/erp/products', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      if (!name) throw new Error('Product name is required.');
      const costPrice = Math.max(0, roundMoney(Number(b.costPrice || 0)));
      const sellingPrice = Math.max(0, roundMoney(Number(b.sellingPrice || 0)));
      const stockQty = Math.max(0, roundMoney(Number(b.stockQty || 0)));

      const product = erpDb.withTransaction((draft) => {
        const tenant = draft.tenants.find((t) => t.id === tId);
        const pkg = draft.packages.find((p) => p.id === tenant?.packageId);
        const currentCount = draft.products.filter((p) => p.tenantId === tId).length;
        if (pkg && currentCount >= pkg.quotas.maxProducts) {
          throw new Error(`Product quota (${pkg.quotas.maxProducts}) reached.`);
        }
        const branchId = activeBranchId(req, draft, tId);
        const sku = String(b.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`).trim();
        const barcode = String(b.barcode || `880${Math.floor(100000000 + Math.random() * 899999999)}`).trim();
        const created: Product = {
          id: uid('prd'),
          tenantId: tId,
          branchId,
          sku,
          barcode,
          name,
          brand: b.brand ? String(b.brand).trim() : undefined,
          category: String(b.category || 'Retail Hardware').trim(),
          unit: String(b.unit || 'pcs').trim(),
          size: b.size ? String(b.size).trim() : undefined,
          color: b.color ? String(b.color).trim() : undefined,
          costPrice,
          sellingPrice,
          stockQty,
          reorderLevel: Math.max(0, Number(b.reorderLevel || 5)),
          isFavorite: Boolean(b.isFavorite),
          active: true,
        };
        draft.products.unshift(created);

        if (stockQty > 0 && costPrice > 0) {
          const val = roundMoney(stockQty * costPrice);
          draft.stockMovements.unshift({
            id: uid('smv'),
            tenantId: tId,
            branchId,
            productId: created.id,
            productName: created.name,
            type: 'opening',
            qtyDelta: stockQty,
            unitCost: costPrice,
            referenceNo: `INIT-${sku}`,
            note: 'Initial product stock capitalization',
            createdBy: req.session!.name,
            createdAt: new Date().toISOString(),
          });
          postJournalInTx(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: 'OPENING',
            date: todayIso(),
            referenceNo: `INIT-${sku}`,
            narration: `Initial inventory added: ${name} (${stockQty} ${created.unit})`,
            lines: [
              { accountCode: '1200', debit: val, credit: 0, memo: `Inventory capitalization: ${name}` },
              { accountCode: '3010', debit: 0, credit: val, memo: 'Owner inventory contribution' },
            ],
            createdBy: req.session!.name,
          });
        }
        return created;
      });
      res.status(201).json({ product });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/products/adjustment', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const productId = String(req.body?.productId || '');
      const type = String(req.body?.type || 'damage') as 'damage' | 'wastage' | 'adjustment';
      const qtyDelta = Number(req.body?.qtyDelta || 0);
      const note = String(req.body?.note || 'Stock count adjustment').trim();
      if (!productId || !Number.isFinite(qtyDelta) || qtyDelta === 0) {
        throw new Error('Select a product and non-zero quantity adjustment.');
      }

      const result = erpDb.withTransaction((draft) => {
        const prod = draft.products.find((p) => p.tenantId === tId && p.id === productId);
        if (!prod) throw new Error('Product not found.');
        const actualDelta = type === 'damage' || type === 'wastage' ? -Math.abs(qtyDelta) : qtyDelta;
        if (prod.stockQty + actualDelta < 0) throw new Error('Adjustment would cause negative stock.');
        const branchId = activeBranchId(req, draft, tId);

        prod.stockQty = roundMoney(prod.stockQty + actualDelta);
        const value = roundMoney(Math.abs(actualDelta) * prod.costPrice);
        const refNo = `ADJ-${Date.now().toString().slice(-5)}`;

        draft.stockMovements.unshift({
          id: uid('smv'),
          tenantId: tId,
          branchId,
          productId: prod.id,
          productName: prod.name,
          type,
          qtyDelta: actualDelta,
          unitCost: prod.costPrice,
          referenceNo: refNo,
          note,
          createdBy: req.session!.name,
          createdAt: new Date().toISOString(),
        });

        const lines: JournalDraft['lines'] =
          actualDelta < 0
            ? [
                { accountCode: '5050', debit: value, credit: 0, memo: `${type}: ${prod.name} (${Math.abs(actualDelta)} ${prod.unit})` },
                { accountCode: '1200', debit: 0, credit: value, memo: `Inventory write-down: ${prod.name}` },
              ]
            : [
                { accountCode: '1200', debit: value, credit: 0, memo: `Positive stock gain: ${prod.name}` },
                { accountCode: '5050', debit: 0, credit: value, memo: `Inventory adjustment reversal` },
              ];

        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'STOCK_ADJUSTMENT',
          date: todayIso(),
          referenceNo: refNo,
          narration: `Stock ${type} for ${prod.name}: ${note}`,
          lines,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'STOCK_ADJUSTMENT', 'Product', prod.id, `${type} (${actualDelta} ${prod.unit}) on ${prod.name} — ৳${value}.`);
        return { product: prod, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/services', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      const price = roundMoney(Number(b.price || 0));
      if (!name || price <= 0) throw new Error('Service name and positive price are required.');

      const service = erpDb.withTransaction((draft) => {
        const created: ServiceItem = {
          id: uid('srv'),
          tenantId: tId,
          name,
          category: String(b.category || 'Technical Service').trim(),
          description: b.description ? String(b.description).trim() : undefined,
          price,
          staffCommissionPercent: Math.max(0, Math.min(80, Number(b.staffCommissionPercent || 15))),
          isFavorite: Boolean(b.isFavorite),
          active: b.active !== false,
        };
        draft.services.unshift(created);
        return created;
      });
      res.status(201).json({ service });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/erp/services/:id', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const service = erpDb.withTransaction((draft) => {
        const s = draft.services.find((x) => x.tenantId === tId && x.id === req.params.id);
        if (!s) throw new Error('Service not found.');
        if (b.name !== undefined) s.name = String(b.name).trim() || s.name;
        if (b.category !== undefined) s.category = String(b.category).trim() || s.category;
        if (b.description !== undefined) s.description = String(b.description).trim() || undefined;
        if (b.price !== undefined) s.price = roundMoney(Math.max(1, Number(b.price)));
        if (b.staffCommissionPercent !== undefined) {
          s.staffCommissionPercent = Math.max(0, Math.min(80, Number(b.staffCommissionPercent)));
        }
        if (b.active !== undefined) s.active = Boolean(b.active);
        return s;
      });
      res.json({ service });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/services/jobs', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const serviceId = String(b.serviceId || '');
      const technicianName = String(b.technicianName || '').trim();
      if (!serviceId || !technicianName) throw new Error('Select a service and assign a technician.');

      const job = erpDb.withTransaction((draft) => {
        const svc = draft.services.find((s) => s.tenantId === tId && s.id === serviceId);
        if (!svc) throw new Error('Service catalog item not found.');
        const branchId = activeBranchId(req, draft, tId);
        const customer = b.customerId
          ? draft.customers.find((c) => c.tenantId === tId && c.id === String(b.customerId))
          : undefined;
        const fee = roundMoney(Number(b.fee || svc.price));
        const comm = roundMoney((fee * svc.staffCommissionPercent) / 100);

        const partsUsed: ServiceJob['partsUsed'] = [];
        if (b.spareProductId && Number(b.spareQty || 0) > 0) {
          const prod = draft.products.find((p) => p.tenantId === tId && p.id === String(b.spareProductId));
          const sqty = Number(b.spareQty);
          if (prod && prod.stockQty >= sqty) {
            prod.stockQty = roundMoney(prod.stockQty - sqty);
            const partCost = roundMoney(prod.costPrice * sqty);
            partsUsed.push({ productId: prod.id, productName: prod.name, qty: sqty, unitCost: prod.costPrice });
            draft.stockMovements.unshift({
              id: uid('smv'),
              tenantId: tId,
              branchId,
              productId: prod.id,
              productName: prod.name,
              type: 'service_part',
              qtyDelta: -sqty,
              unitCost: prod.costPrice,
              referenceNo: `JOB-${Date.now().toString().slice(-4)}`,
              note: `Spare part consumed for ${svc.name}`,
              createdBy: req.session!.name,
              createdAt: new Date().toISOString(),
            });
            postJournalInTx(draft, tId, {
              tenantId: tId,
              branchId,
              voucherType: 'SERVICE',
              date: todayIso(),
              narration: `Spare part consumption: ${prod.name} (x${sqty}) for ${svc.name}`,
              lines: [
                { accountCode: '5010', debit: partCost, credit: 0, memo: 'Service spare parts cost' },
                { accountCode: '1200', debit: 0, credit: partCost, memo: 'Inventory deducted for service job' },
              ],
              createdBy: req.session!.name,
            });
          }
        }

        const created: ServiceJob = {
          id: uid('job'),
          tenantId: tId,
          branchId,
          jobNo: `SRV-2611-${String(draft.serviceJobs.filter((j) => j.tenantId === tId).length + 1).padStart(2, '0')}`,
          serviceId: svc.id,
          serviceName: svc.name,
          customerId: customer?.id,
          customerName: customer?.name || String(b.customerName || 'Walk-in Client'),
          technicianName,
          status: 'queued',
          fee,
          partsUsed,
          staffCommissionAmount: comm,
          notes: String(b.notes || '').trim(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        draft.serviceJobs.unshift(created);
        return created;
      });
      res.status(201).json({ job });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/erp/services/jobs/:id', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const nextStatus = String(req.body?.status || '') as ServiceJob['status'];
      if (!['queued', 'in_progress', 'completed', 'billed'].includes(nextStatus)) {
        throw new Error('Invalid service job status.');
      }
      const job = erpDb.withTransaction((draft) => {
        const j = draft.serviceJobs.find((x) => x.tenantId === tId && x.id === req.params.id);
        if (!j) throw new Error('Service job not found.');
        j.status = nextStatus;
        j.updatedAt = new Date().toISOString();
        return j;
      });
      res.json({ job });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/suppliers', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      const company = String(b.company || name).trim();
      const phone = String(b.phone || '').trim();
      if (!name || !phone) throw new Error('Supplier contact name and phone are required.');

      const supplier = erpDb.withTransaction((draft) => {
        const branchId = activeBranchId(req, draft, tId);
        const created: Supplier = {
          id: uid('sup'),
          tenantId: tId,
          branchId,
          name,
          company,
          phone,
          email: b.email ? String(b.email).trim() : undefined,
          address: b.address ? String(b.address).trim() : undefined,
          payableBalance: 0,
          advanceBalance: 0,
          ledger: [],
          createdAt: new Date().toISOString(),
        };
        draft.suppliers.unshift(created);
        return created;
      });
      res.status(201).json({ supplier });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/suppliers/purchase', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const supplierId = String(b.supplierId || '');
      const productId = String(b.productId || '');
      const qty = roundMoney(Number(b.qty || 0));
      const unitCost = roundMoney(Number(b.unitCost || 0));
      const paidNow = roundMoney(Math.max(0, Number(b.paidNow || 0)));
      const paymentChannel = String(b.paymentChannel || 'cash') as 'cash' | 'bank';
      const bankAccountId = b.bankAccountId ? String(b.bankAccountId) : undefined;
      if (!supplierId || !productId || qty <= 0 || unitCost <= 0) {
        throw new Error('Supplier, product, positive quantity, and unit cost are required.');
      }

      const result = erpDb.withTransaction((draft) => {
        const supplier = draft.suppliers.find((s) => s.tenantId === tId && s.id === supplierId);
        const product = draft.products.find((p) => p.tenantId === tId && p.id === productId);
        if (!supplier || !product) throw new Error('Supplier or product not found.');
        const branchId = activeBranchId(req, draft, tId);

        const totalBill = roundMoney(qty * unitCost);
        const creditPortion = roundMoney(Math.max(0, totalBill - paidNow));
        const refNo = `PO-${Date.now().toString().slice(-6)}`;

        // Weighted average cost update
        const existingValue = roundMoney(product.stockQty * product.costPrice);
        const nextQty = roundMoney(product.stockQty + qty);
        product.costPrice = roundMoney((existingValue + totalBill) / nextQty);
        product.stockQty = nextQty;
        if (product.branchStocks) {
          product.branchStocks[branchId] = roundMoney((product.branchStocks[branchId] ?? 0) + qty);
        }

        draft.stockMovements.unshift({
          id: uid('smv'),
          tenantId: tId,
          branchId,
          productId: product.id,
          productName: product.name,
          type: 'purchase',
          qtyDelta: qty,
          unitCost,
          referenceNo: refNo,
          note: `Purchased from ${supplier.company}`,
          createdBy: req.session!.name,
          createdAt: new Date().toISOString(),
        });

        const lines: JournalDraft['lines'] = [
          { accountCode: '1200', debit: totalBill, credit: 0, memo: `Purchase ${product.name} (x${qty})` },
        ];
        if (paidNow > 0) {
          let payAcc = '1010';
          if (paymentChannel === 'bank') {
            const bk = draft.bankAccounts.find((x) => x.tenantId === tId && x.id === bankAccountId) ||
              draft.bankAccounts.find((x) => x.tenantId === tId && x.status === 'active');
            if (!bk) throw new Error('Select a valid bank account.');
            bk.currentBalance = roundMoney(bk.currentBalance - paidNow);
            payAcc = bk.coaAccountCode || '1020';
          }
          lines.push({ accountCode: payAcc, debit: 0, credit: paidNow, memo: `Paid on purchase (${supplier.company})` });
        }
        if (creditPortion > 0) {
          supplier.payableBalance = roundMoney(supplier.payableBalance + creditPortion);
          lines.push({ accountCode: '2010', debit: 0, credit: creditPortion, memo: `Supplier AP (${supplier.company})` });
        }

        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'PURCHASE',
          date: todayIso(),
          referenceNo: refNo,
          narration: `Purchase bill ${refNo} from ${supplier.company} (${product.name} x${qty})`,
          lines,
          createdBy: req.session!.name,
        });

        supplier.ledger.unshift({
          id: uid('sled'),
          date: todayIso(),
          type: 'purchase',
          referenceNo: refNo,
          note: `${product.name} x${qty} @ ৳${unitCost} (Paid ৳${paidNow})`,
          payableDelta: creditPortion,
          advanceDelta: 0,
          resultingPayable: supplier.payableBalance,
          journalVoucherId: voucher.id,
        });

        return { supplier, product, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/suppliers/:id/payment', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const amount = roundMoney(Number(req.body?.amount || 0));
      const channel = String(req.body?.channel || 'cash') as 'cash' | 'bank';
      const bankAccountId = req.body?.bankAccountId ? String(req.body.bankAccountId) : undefined;
      const note = String(req.body?.note || 'Supplier payable settlement').trim();
      if (amount <= 0) throw new Error('Payment amount must be positive.');

      const result = erpDb.withTransaction((draft) => {
        const supplier = draft.suppliers.find((s) => s.tenantId === tId && s.id === req.params.id);
        if (!supplier) throw new Error('Supplier not found.');
        const branchId = activeBranchId(req, draft, tId);
        const refNo = `SPAY-${Date.now().toString().slice(-6)}`;

        const settleAp = Math.min(amount, supplier.payableBalance);
        const advancePart = roundMoney(amount - settleAp);
        supplier.payableBalance = roundMoney(supplier.payableBalance - settleAp);
        supplier.advanceBalance = roundMoney(supplier.advanceBalance + advancePart);

        let payAcc = '1010';
        if (channel === 'bank') {
          const bk = draft.bankAccounts.find((x) => x.tenantId === tId && x.id === bankAccountId) ||
            draft.bankAccounts.find((x) => x.tenantId === tId && x.status === 'active');
          if (!bk) throw new Error('Select a valid bank account.');
          bk.currentBalance = roundMoney(bk.currentBalance - amount);
          payAcc = bk.coaAccountCode || '1020';
        }

        const lines: JournalDraft['lines'] = [];
        if (settleAp > 0) lines.push({ accountCode: '2010', debit: settleAp, credit: 0, memo: `AP settled (${supplier.company})` });
        if (advancePart > 0) lines.push({ accountCode: '1300', debit: advancePart, credit: 0, memo: `Advance to supplier (${supplier.company})` });
        lines.push({ accountCode: payAcc, debit: 0, credit: amount, memo: `Paid via ${channel}` });

        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'PURCHASE',
          date: todayIso(),
          referenceNo: refNo,
          narration: `${note} — ${supplier.company}`,
          lines,
          createdBy: req.session!.name,
        });

        supplier.ledger.unshift({
          id: uid('sled'),
          date: todayIso(),
          type: 'payment',
          referenceNo: refNo,
          note: `${note} via ${channel}`,
          payableDelta: -settleAp,
          advanceDelta: advancePart,
          resultingPayable: supplier.payableBalance,
          journalVoucherId: voucher.id,
        });

        return { supplier, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 9. FULL ACCOUNTING MANAGER (COA, MANUAL JOURNAL, SAFE REVERSAL, PERIOD LOCK)
  // =========================================================================

  router.post('/erp/accounting/accounts', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const code = String(b.code || '').trim();
      const name = String(b.name || '').trim();
      const type = String(b.type || 'expense') as ChartOfAccount['type'];
      if (!code || !name) throw new Error('Account code and name are required.');

      const account = erpDb.withTransaction((draft) => {
        if (draft.chartOfAccounts.some((a) => a.tenantId === tId && a.code === code)) {
          throw new Error(`Account code ${code} already exists in this tenant.`);
        }
        const created: ChartOfAccount = {
          id: uid('coa'),
          tenantId: tId,
          code,
          name,
          type,
          isSystem: false,
          active: true,
        };
        draft.chartOfAccounts.push(created);
        return created;
      });
      res.status(201).json({ account });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/accounting/journal', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const narration = String(b.narration || '').trim();
      const date = String(b.date || todayIso()).slice(0, 10);
      const lines = Array.isArray(b.lines) ? b.lines : [];
      if (!narration) throw new Error('Journal voucher narration is required.');

      const voucher = erpDb.withTransaction((draft) => {
        const branchId = activeBranchId(req, draft, tId);
        const v = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'MANUAL',
          date,
          referenceNo: b.referenceNo ? String(b.referenceNo).trim() : undefined,
          narration,
          lines,
          createdBy: req.session!.name,
        });
        recordAudit(draft, req, tId, branchId, 'JOURNAL_POSTED', 'JournalVoucher', v.id, `Posted manual voucher ${v.voucherNo} (৳${v.totalDebit.toLocaleString()}).`);
        return v;
      });
      res.status(201).json({ voucher });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/accounting/journal/:id/reverse', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const reason = String(req.body?.reason || 'Correction / Safe Reversal').trim();

      const result = erpDb.withTransaction((draft) => {
        const orig = draft.journalVouchers.find((v) => v.tenantId === tId && v.id === req.params.id);
        if (!orig) throw new Error('Journal voucher not found.');
        const branchId = activeBranchId(req, draft, tId);

        const revDraft = buildReversalDraft(orig, reason, req.session!.name, todayIso());
        const revVoucher = postJournalInTx(draft, tId, revDraft);
        orig.status = 'reversed';
        orig.reversedByVoucherId = revVoucher.id;

        recordAudit(
          draft,
          req,
          tId,
          branchId,
          'JOURNAL_REVERSED',
          'JournalVoucher',
          orig.id,
          `Reversed ${orig.voucherNo} via ${revVoucher.voucherNo}: ${reason}`,
          { status: 'posted' },
          { status: 'reversed', reversedByVoucherId: revVoucher.id }
        );
        return { original: orig, reversal: revVoucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/accounting/lock-period', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const period = String(req.body?.period || '').trim();
      if (!/^\d{4}-\d{2}$/.test(period)) throw new Error('Enter a valid fiscal period in YYYY-MM format.');

      const lockedPeriods = erpDb.withTransaction((draft) => {
        const tenant = draft.tenants.find((t) => t.id === tId);
        if (!tenant) throw new Error('Tenant not found.');
        const before = [...tenant.lockedFiscalPeriods];
        if (tenant.lockedFiscalPeriods.includes(period)) {
          tenant.lockedFiscalPeriods = tenant.lockedFiscalPeriods.filter((p) => p !== period);
        } else {
          tenant.lockedFiscalPeriods.push(period);
          tenant.lockedFiscalPeriods.sort();
        }
        recordAudit(
          draft,
          req,
          tId,
          req.session!.branchId,
          'FISCAL_PERIOD_TOGGLED',
          'Tenant',
          tId,
          `Toggled fiscal lock for period ${period}.`,
          { lockedFiscalPeriods: before },
          { lockedFiscalPeriods: tenant.lockedFiscalPeriods }
        );
        return tenant.lockedFiscalPeriods;
      });
      res.json({ lockedFiscalPeriods: lockedPeriods });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 10. EXPENSES, APPROVALS, Z-REPORT, SETTINGS, RBAC, API KEYS & DATA EXPORT
  // =========================================================================

  router.post('/erp/expenses', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const category = String(b.category || 'Operating Expense').trim();
      const accountCode = String(b.accountCode || '5110').trim();
      const amount = roundMoney(Number(b.amount || 0));
      const paymentMethod = String(b.paymentMethod || 'cash') as 'cash' | 'bank';
      const bankAccountId = b.bankAccountId ? String(b.bankAccountId) : undefined;
      const note = String(b.note || category).trim();
      if (amount <= 0) throw new Error('Expense amount must be positive.');

      const result = erpDb.withTransaction((draft) => {
        const tenant = draft.tenants.find((t) => t.id === tId)!;
        const branchId = activeBranchId(req, draft, tId);

        let payAcc = '1010';
        if (paymentMethod === 'bank') {
          const bk = draft.bankAccounts.find((x) => x.tenantId === tId && x.id === bankAccountId) ||
            draft.bankAccounts.find((x) => x.tenantId === tId && x.status === 'active');
          if (!bk) throw new Error('Select a valid bank account.');
          bk.currentBalance = roundMoney(bk.currentBalance - amount);
          payAcc = bk.coaAccountCode || '1020';
        }

        const voucher = postJournalInTx(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'EXPENSE',
          date: todayIso(),
          referenceNo: `EXP-${Date.now().toString().slice(-5)}`,
          narration: `${category}: ${note}`,
          lines: [
            { accountCode, debit: amount, credit: 0, memo: note },
            { accountCode: payAcc, debit: 0, credit: amount, memo: `Paid via ${paymentMethod}` },
          ],
          createdBy: req.session!.name,
        });

        const record: ExpenseRecord = {
          id: uid('exp'),
          tenantId: tId,
          branchId,
          category,
          accountCode,
          amount,
          paymentMethod,
          bankAccountId,
          note,
          date: todayIso(),
          isRecurring: Boolean(b.isRecurring),
          recurringFrequency: b.isRecurring ? (b.recurringFrequency || 'monthly') : undefined,
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: new Date().toISOString(),
        };
        draft.expenses.unshift(record);

        if (amount >= tenant.approvalThresholds.highExpenseAmount) {
          draft.approvalRequests.unshift({
            id: uid('apr'),
            tenantId: tId,
            branchId,
            actionType: 'high_expense',
            summary: `High-value expense posted: ${category} (৳${amount.toLocaleString()})`,
            amount,
            requestedBy: req.session!.name,
            status: 'pending',
            createdAt: new Date().toISOString(),
          });
        }

        return { expense: record, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/approvals/:id/resolve', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const decision = String(req.body?.status || '') as 'approved' | 'rejected';
      if (decision !== 'approved' && decision !== 'rejected') throw new Error('Decision must be approved or rejected.');

      const approval = erpDb.withTransaction((draft) => {
        const reqItem = draft.approvalRequests.find((a) => a.tenantId === tId && a.id === req.params.id);
        if (!reqItem) throw new Error('Approval request not found.');
        reqItem.status = decision;
        reqItem.resolvedBy = req.session!.name;
        reqItem.resolvedAt = new Date().toISOString();
        recordAudit(draft, req, tId, reqItem.branchId, `APPROVAL_${decision.toUpperCase()}`, 'ApprovalRequest', reqItem.id, `${decision} ${reqItem.actionType}: ${reqItem.summary}`);
        return reqItem;
      });
      res.json({ approval });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/shift/close', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const actualCash = roundMoney(Math.max(0, Number(req.body?.actualCash || 0)));
      const actualBankTotal = roundMoney(Math.max(0, Number(req.body?.actualBankTotal || 0)));
      const actualMfsFloatTotal = roundMoney(Math.max(0, Number(req.body?.actualMfsFloatTotal || 0)));
      const notes = String(req.body?.notes || 'Daily cash drawer & float Z-Report closing').trim();

      const report = erpDb.withTransaction((draft) => {
        const branchId = activeBranchId(req, draft, tId);
        const tAccounts = draft.chartOfAccounts.filter((a) => a.tenantId === tId);
        const tVouchers = draft.journalVouchers.filter((v) => v.tenantId === tId);
        const tb = computeTrialBalance(tAccounts, tVouchers);
        const expectedCash = tb.rows.find((r) => r.accountCode === '1010')?.netBalance || 0;
        const expectedBankTotal = roundMoney(
          draft.bankAccounts.filter((b) => b.tenantId === tId && b.status === 'active').reduce((s, b) => s + b.currentBalance, 0)
        );
        const expectedMfsFloatTotal = roundMoney(
          draft.mfsOperators.filter((m) => m.tenantId === tId && m.active).reduce((s, m) => s + m.floatBalance, 0)
        );
        const cashVariance = roundMoney(actualCash - expectedCash);

        // If cash drawer has a variance, post automatic balanced reconciliation entry!
        if (Math.abs(cashVariance) >= 0.01) {
          const absVar = Math.abs(cashVariance);
          postJournalInTx(draft, tId, {
            tenantId: tId,
            branchId,
            voucherType: 'MANUAL',
            date: todayIso(),
            referenceNo: `ZREP-${Date.now().toString().slice(-5)}`,
            narration: `Shift Z-Report cash drawer variance (${cashVariance < 0 ? 'Shortage' : 'Overage'})`,
            lines:
              cashVariance < 0
                ? [
                    { accountCode: '5120', debit: absVar, credit: 0, memo: 'Cash drawer shortage' },
                    { accountCode: '1010', debit: 0, credit: absVar, memo: 'Cash adjusted to physical count' },
                  ]
                : [
                    { accountCode: '1010', debit: absVar, credit: 0, memo: 'Cash drawer overage' },
                    { accountCode: '5120', debit: 0, credit: absVar, memo: 'Cash variance credit' },
                  ],
            createdBy: req.session!.name,
          });
        }

        const tSales = draft.posSales.filter((s) => s.tenantId === tId);
        const zReport = {
          id: uid('zrep'),
          tenantId: tId,
          branchId,
          closedAt: new Date().toISOString(),
          closedBy: req.session!.name,
          expectedCash,
          actualCash,
          cashVariance,
          expectedBankTotal,
          actualBankTotal,
          expectedMfsFloatTotal,
          actualMfsFloatTotal,
          totalSalesCount: tSales.length,
          totalSalesValue: roundMoney(tSales.reduce((s, x) => s + x.grandTotal, 0)),
          notes,
        };
        draft.shiftZReports.unshift(zReport);
        recordAudit(draft, req, tId, branchId, 'SHIFT_ZREPORT_CLOSED', 'ShiftZReport', zReport.id, `Closed shift Z-report (Variance: ৳${cashVariance}).`);
        return zReport;
      });
      res.status(201).json({ report });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/settings/branding', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const tenant = erpDb.withTransaction((draft) => {
        const t = draft.tenants.find((x) => x.id === tId);
        if (!t) throw new Error('Tenant not found.');
        t.branding = {
          ...t.branding,
          businessName: String(b.businessName || t.branding.businessName).trim(),
          tagline: String(b.tagline || t.branding.tagline).trim(),
          phone: String(b.phone || t.branding.phone).trim(),
          address: String(b.address || t.branding.address).trim(),
          printTemplate: b.printTemplate || t.branding.printTemplate,
          vatRatePercent: Math.max(0, Math.min(30, Number(b.vatRatePercent ?? t.branding.vatRatePercent))),
          receiptFooter: String(b.receiptFooter || t.branding.receiptFooter).trim(),
        };
        t.name = t.branding.businessName;
        t.updatedAt = new Date().toISOString();
        return t;
      });
      res.json({ tenant });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/settings/roles', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const name = String(req.body?.name || '').trim();
      const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions.map(String) : [];
      if (!name || permissions.length === 0) throw new Error('Role name and at least one permission are required.');

      const role = erpDb.withTransaction((draft) => {
        const created = { id: uid('role'), tenantId: tId, name, permissions, isSystem: false };
        draft.roles.push(created);
        return created;
      });
      res.status(201).json({ role });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/settings/api-keys', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const label = String(req.body?.label || '').trim();
      const webhookUrl = req.body?.webhookUrl ? String(req.body.webhookUrl).trim() : undefined;
      if (!label) throw new Error('API key label is required.');
      if (webhookUrl && !isSafeWebhookUrl(webhookUrl)) {
        throw new Error('Webhook URL must be a valid public http/https URL (private/loopback hosts are blocked).');
      }

      const rawKey = `kl_live_${crypto.randomBytes(16).toString('hex')}`;
      const record = erpDb.withTransaction((draft) => {
        const created = {
          id: uid('key'),
          tenantId: tId,
          label,
          keyPrefix: `${rawKey.slice(0, 12)}••••`,
          webhookUrl,
          events: ['pos.sale.completed', 'journal.posted', 'dena_pawna.settled'],
          active: true,
          createdAt: new Date().toISOString(),
        };
        draft.apiKeys.unshift(created);
        return created;
      });
      res.status(201).json({ apiKey: record, plainSecretOnce: rawKey });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/erp/notifications/read-all', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    const tId = activeTenantId(req);
    erpDb.withTransaction((draft) => {
      draft.notifications.forEach((n) => {
        if (n.tenantId === tId) n.read = true;
      });
    });
    res.json({ ok: true });
  });

  router.get('/erp/export', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const format = String(req.query.format || 'json');
      const scoped = erpDb.forTenant(tId);
      if (format === 'csv') {
        const headers = ['VoucherNo', 'Date', 'Type', 'Reference', 'AccountCode', 'AccountName', 'Debit', 'Credit', 'Status'];
        const rows = [headers.join(',')];
        for (const v of scoped.journalVouchers) {
          for (const l of v.lines) {
            rows.push(
              [
                v.voucherNo,
                v.date,
                v.voucherType,
                `"${(v.referenceNo || '').replace(/"/g, '""')}"`,
                l.accountCode,
                `"${l.accountName.replace(/"/g, '""')}"`,
                l.debit.toFixed(2),
                l.credit.toFixed(2),
                v.status,
              ].join(',')
            );
          }
        }
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${scoped.tenant.slug}-ledger.csv"`);
        res.send(rows.join('\n'));
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${scoped.tenant.slug}-backup.json"`);
      res.send(JSON.stringify(scoped, null, 2));
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 11. SAAS SUPER ADMIN CONTROL PLANE (DYNAMIC PACKAGES, COUPONS, TENANTS, IMPERSONATION)
  // =========================================================================

  router.get('/admin/overview', requireAuth, requireSuperAdmin, (_req, res) => {
    const state = erpDb.getReadOnlyState();
    const tenantSummaries = state.tenants.map((t) => {
      const pkg = state.packages.find((p) => p.id === t.packageId) || state.packages[0];
      return {
        ...t,
        packageName: pkg?.name || 'Custom',
        packageQuotas: pkg?.quotas || { maxUsers: 5, maxBranches: 1, maxMonthlyTransactions: 1000, maxProducts: 500 },
        branchCount: state.branches.filter((b) => b.tenantId === t.id).length,
        userCount: state.users.filter((u) => u.tenantId === t.id).length,
        productCount: state.products.filter((p) => p.tenantId === t.id).length,
        salesCount: state.posSales.filter((s) => s.tenantId === t.id).length,
        voucherCount: state.journalVouchers.filter((v) => v.tenantId === t.id).length,
      };
    });
    const safeSuperUsers = state.superAdminUsers.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone,
      superRoleId: u.superRoleId,
      superRoleName: state.superAdminRoles.find((r) => r.id === u.superRoleId)?.name || 'Unassigned',
      status: u.status,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
    }));
    res.json({
      packages: [...state.packages].sort((a, b) => a.sortOrder - b.sortOrder),
      coupons: state.coupons,
      superAdminRoles: state.superAdminRoles,
      superAdminUsers: safeSuperUsers,
      tenants: tenantSummaries,
      billingInvoices: state.billingInvoices,
      platformAccountingEntries: state.platformAccountingEntries || [],
      auditLogs: state.auditLogs.slice(0, 60),
    });
  });

  router.post('/admin/packages', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const name = String(b.name || '').trim();
      if (!name) throw new Error('Package name is required.');

      const pkg = erpDb.withTransaction((draft) => {
        const now = new Date().toISOString();
        const created: SubscriptionPackage = {
          id: uid('pkg'),
          name,
          slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          audience: String(b.audience || 'For growing retail businesses').trim(),
          description: String(b.description || 'Full multi-tenant ERP suite.').trim(),
          sortOrder: Number(b.sortOrder || draft.packages.length + 1),
          status: b.status || 'active',
          trialDays: Math.max(0, Number(b.trialDays ?? 14)),
          prices: {
            monthly: Math.max(0, Number(b.monthlyPrice || 2490)),
            quarterly: Math.max(0, Number(b.quarterlyPrice || 6990)),
            yearly: Math.max(0, Number(b.yearlyPrice || 24900)),
          },
          quotas: {
            maxUsers: Math.max(1, Number(b.maxUsers || 10)),
            maxBranches: Math.max(1, Number(b.maxBranches || 3)),
            maxMonthlyTransactions: Math.max(100, Number(b.maxMonthlyTransactions || 10000)),
            maxProducts: Math.max(50, Number(b.maxProducts || 5000)),
          },
          features: {
            unifiedPos: true,
            mfsFlexiloadQr: b.mfsFlexiloadQr !== false,
            dynamicBanks: b.dynamicBanks !== false,
            denaPawnaLedger: b.denaPawnaLedger !== false,
            doubleEntryAccounting: true,
            multiBranch: Boolean(b.multiBranch),
            apiWebhooks: Boolean(b.apiWebhooks),
            whiteLabelBranding: Boolean(b.whiteLabelBranding),
          },
          createdAt: now,
          updatedAt: now,
        };
        draft.packages.push(created);
        recordAudit(draft, req, null, null, 'PACKAGE_CREATED', 'SubscriptionPackage', created.id, `Created dynamic SaaS package ${created.name} (৳${created.prices.monthly}/mo).`);
        return created;
      });
      res.status(201).json({ package: pkg });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/admin/packages/:id', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const pkg = erpDb.withTransaction((draft) => {
        const found = draft.packages.find((p) => p.id === req.params.id);
        if (!found) throw new Error('Package not found.');
        if (b.name !== undefined) found.name = String(b.name).trim();
        if (b.status !== undefined) found.status = b.status;
        if (b.sortOrder !== undefined) found.sortOrder = Number(b.sortOrder);
        if (b.monthlyPrice !== undefined) found.prices.monthly = Math.max(0, Number(b.monthlyPrice));
        if (b.quarterlyPrice !== undefined) found.prices.quarterly = Math.max(0, Number(b.quarterlyPrice));
        if (b.yearlyPrice !== undefined) found.prices.yearly = Math.max(0, Number(b.yearlyPrice));
        found.updatedAt = new Date().toISOString();
        recordAudit(draft, req, null, null, 'PACKAGE_UPDATED', 'SubscriptionPackage', found.id, `Updated package ${found.name} (status: ${found.status}, ৳${found.prices.monthly}/mo).`);
        return found;
      });
      res.json({ package: pkg });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/coupons', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const code = String(b.code || '').trim().toUpperCase();
      if (!code || code.length < 3) throw new Error('Coupon code must be at least 3 characters.');

      const coupon = erpDb.withTransaction((draft) => {
        if (draft.coupons.some((c) => c.code.toUpperCase() === code)) {
          throw new Error(`Coupon ${code} already exists.`);
        }
        const created: CouponCode = {
          id: uid('cpn'),
          code,
          type: b.type === 'flat' ? 'flat' : 'percent',
          value: Math.max(1, Number(b.value || 10)),
          minAmount: Math.max(0, Number(b.minAmount || 0)),
          maxUses: Math.max(1, Number(b.maxUses || 100)),
          usedCount: 0,
          active: true,
          expiresAt: String(b.expiresAt || '2027-12-31'),
          referralPartner: b.referralPartner ? String(b.referralPartner).trim() : undefined,
        };
        draft.coupons.unshift(created);
        return created;
      });
      res.status(201).json({ coupon });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/admin/tenants/:id/status', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
    try {
      const status = String(req.body?.status || '') as TenantStatus;
      if (!['active', 'trial', 'grace', 'suspended'].includes(status)) throw new Error('Invalid tenant status.');
      const tenant = erpDb.withTransaction((draft) => {
        const t = draft.tenants.find((x) => x.id === req.params.id);
        if (!t) throw new Error('Tenant not found.');
        const before = t.status;
        t.status = status;
        t.updatedAt = new Date().toISOString();
        recordAudit(draft, req, t.id, null, 'TENANT_STATUS_CHANGED', 'Tenant', t.id, `Super Admin changed tenant ${t.name} status from ${before} to ${status}.`, { status: before }, { status });
        return t;
      });
      res.json({ tenant });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/impersonate', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
    try {
      const tenantId = String(req.body?.tenantId || '');
      const state = erpDb.getReadOnlyState();
      const tenant = state.tenants.find((t) => t.id === tenantId);
      if (!tenant) throw new Error('Tenant not found.');
      const defaultBranch = state.branches.find((b) => b.tenantId === tenant.id && b.isDefault) ||
        state.branches.find((b) => b.tenantId === tenant.id);

      req.session!.impersonation = {
        superAdminId: req.session!.userId,
        superAdminEmail: req.session!.email,
        tenantId: tenant.id,
        tenantName: tenant.name,
        startedAt: new Date().toISOString(),
      };
      req.session!.branchId = defaultBranch?.id || null;

      erpDb.withTransaction((draft) => {
        recordAudit(
          draft,
          req,
          tenant.id,
          defaultBranch?.id || null,
          'ADMIN_IMPERSONATION_STARTED',
          'Tenant',
          tenant.id,
          `Super Admin ${req.session!.email} started audited support impersonation for ${tenant.name}.`
        );
      });

      res.json({ session: toPublicSessionInfo(req.session!) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/admin/stop-impersonation', requireAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
    const prev = req.session!.impersonation;
    if (prev) {
      erpDb.withTransaction((draft) => {
        recordAudit(
          draft,
          req,
          prev.tenantId,
          null,
          'ADMIN_IMPERSONATION_ENDED',
          'Tenant',
          prev.tenantId,
          `Super Admin ${prev.superAdminEmail} ended support impersonation for ${prev.tenantName}.`
        );
      });
      req.session!.impersonation = undefined;
      req.session!.branchId = null;
    }
    res.json({ session: toPublicSessionInfo(req.session!) });
  });

  registerExtendedRoutes(router);
  registerV2Routes(router);
  registerV3Routes(router);

  return router;
}
