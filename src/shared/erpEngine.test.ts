import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDrawerDueCollection,
  applyShiftCorrectionsToSnapshot,
  calculateBanglaQrMdrSplit,
  calculateDsrRefillProfit,
  calculateDynamicCommission,
  calculateFlexiloadProfitBreakdown,
  calculateHeadWiseProfitSummary,
  calculateNetSalaryStructure,
  calculatePosCheckoutSummary,
  calculatePurchaseOrderTotals,
  computeMfsAccountingDeltas,
  computeWarrantyExpiryDate,
  computeWeightedAverageCost,
  detectFlexiloadOperatorByPhone,
  evaluateOperatorLimits,
  filterCategoriesByType,
  filterProductsForBranchScope,
  generateVariantMatrix,
  hasGranularPermission,
  hasSuperAdminPermission,
  resolveEffectiveTenantFeatures,
  resolveExpenseCreditAccount,
} from './commissionEngine';
import {
  buildReversalDraft,
  buildValidatedJournalVoucher,
  computeBalanceSheet,
  computeCustomerAging,
  computeCustomerNetBalance,
  computeProfitAndLoss,
  computeTrialBalance,
} from './accountingEngine';
import { ErpDatabase } from '../server/db/store';

test('Dynamic Commission Engine calculates flat_percent, flat_fee, combo, and slab accurately', () => {
  const pct = calculateDynamicCommission({
    amount: 1000,
    commissionMode: 'flat_percent',
    flatPercent: 2.75,
    flatFee: 0,
    feeDirection: 'earned_commission',
  });
  assert.equal(pct.earnedCommission, 27.5);
  assert.equal(pct.incurredCharge, 0);

  const flat = calculateDynamicCommission({
    amount: 3500,
    commissionMode: 'flat_fee',
    flatPercent: 0,
    flatFee: 15,
    feeDirection: 'earned_commission',
  });
  assert.equal(flat.earnedCommission, 15);

  const combo = calculateDynamicCommission({
    amount: 2000,
    commissionMode: 'combo',
    flatPercent: 0.35,
    flatFee: 2,
    feeDirection: 'earned_commission',
  });
  assert.equal(combo.earnedCommission, 9); // 2 + 7

  const slabSmall = calculateDynamicCommission({
    amount: 500,
    commissionMode: 'slab',
    flatPercent: 0.4,
    flatFee: 0,
    slabs: [
      { minAmount: 50, maxAmount: 999, mode: 'flat_fee', value: 4 },
      { minAmount: 1000, maxAmount: 5000, mode: 'flat_percent', value: 0.42 },
    ],
    feeDirection: 'earned_commission',
  });
  assert.equal(slabSmall.earnedCommission, 4);

  const slabMid = calculateDynamicCommission({
    amount: 4000,
    commissionMode: 'slab',
    flatPercent: 0.4,
    flatFee: 0,
    slabs: [
      { minAmount: 50, maxAmount: 999, mode: 'flat_fee', value: 4 },
      { minAmount: 1000, maxAmount: 5000, mode: 'flat_percent', value: 0.42 },
    ],
    feeDirection: 'earned_commission',
  });
  assert.equal(slabMid.earnedCommission, 16.8);

  const qrIncurred = calculateDynamicCommission({
    amount: 10000,
    commissionMode: 'flat_percent',
    flatPercent: 0.75,
    flatFee: 0,
    feeDirection: 'incurred_charge',
  });
  assert.equal(qrIncurred.earnedCommission, 0);
  assert.equal(qrIncurred.incurredCharge, 75);
});

test('Operator Limit Evaluator enforces warning and hard block thresholds', () => {
  const op = {
    dailyLimit: 100000,
    monthlyLimit: 1000000,
    todayVolume: 75000,
    monthVolume: 300000,
    warningThresholdPercent: 80,
  };

  assert.equal(evaluateOperatorLimits(op, 4000).status, 'ok');
  assert.equal(evaluateOperatorLimits(op, 10000).status, 'warning');
  assert.equal(evaluateOperatorLimits(op, 30000).status, 'blocked');
});

test('MFS Accounting Deltas separate Cash-In, Cash-Out, and Bangla QR impacts cleanly', () => {
  const earned = calculateDynamicCommission({
    amount: 2000,
    commissionMode: 'flat_percent',
    flatPercent: 0.4,
    flatFee: 0,
    feeDirection: 'earned_commission',
  });
  const cashIn = computeMfsAccountingDeltas('mfs_cash_in', 2000, earned);
  assert.equal(cashIn.cashDelta, 2000);
  assert.equal(cashIn.floatDelta, -1992); // -2000 + 8 commission

  const cashOut = computeMfsAccountingDeltas('mfs_cash_out', 2000, earned);
  assert.equal(cashOut.cashDelta, -2000);
  assert.equal(cashOut.floatDelta, 2008); // +2000 + 8 commission
});

test('Double-Entry Accounting enforces Debit === Credit, Fiscal Period Lock, Safe Reversal, and A = L + E', () => {
  const db = new ErpDatabase(null);
  const t1 = db.forTenant('ten_dhaka_hub');

  // 1. Verify seeded Trial Balance & Balance Sheet are mathematically balanced
  const tb = computeTrialBalance(t1.chartOfAccounts, t1.journalVouchers);
  assert.equal(tb.isBalanced, true);
  assert.equal(tb.totalDebit, tb.totalCredit);

  const bs = computeBalanceSheet(t1.chartOfAccounts, t1.journalVouchers);
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.totalAssets, bs.totalLiabilitiesAndEquity);

  const pnl = computeProfitAndLoss(t1.chartOfAccounts, t1.journalVouchers);
  assert.equal(pnl.totalIncome, 2963.75); // 2950 sales + 13.75 flexiload commission
  assert.equal(pnl.totalExpense, 2100); // COGS
  assert.equal(pnl.netProfit, 863.75);

  // 2. Reject imbalanced journal entry
  assert.throws(
    () =>
      buildValidatedJournalVoucher(
        {
          tenantId: 'ten_dhaka_hub',
          branchId: 'br_gulshan',
          voucherType: 'MANUAL',
          date: '2026-11-26',
          narration: 'Broken entry',
          createdBy: 'Tester',
          lines: [
            { accountCode: '1010', debit: 1000, credit: 0 },
            { accountCode: '4010', debit: 0, credit: 900 },
          ],
        },
        t1.chartOfAccounts,
        t1.tenant.lockedFiscalPeriods,
        'jv_bad',
        'JV-BAD'
      ),
    /Double-entry imbalance/
  );

  // 3. Reject entry into locked fiscal period 2026-09
  assert.throws(
    () =>
      buildValidatedJournalVoucher(
        {
          tenantId: 'ten_dhaka_hub',
          branchId: 'br_gulshan',
          voucherType: 'MANUAL',
          date: '2026-09-15',
          narration: 'Locked period test',
          createdBy: 'Tester',
          lines: [
            { accountCode: '1010', debit: 500, credit: 0 },
            { accountCode: '4010', debit: 0, credit: 500 },
          ],
        },
        t1.chartOfAccounts,
        t1.tenant.lockedFiscalPeriods,
        'jv_lock',
        'JV-LOCK'
      ),
    /Fiscal period 2026-09 is locked/
  );

  // 4. Safe reversal preserves immutability and cancels original voucher cleanly
  const saleVoucher = t1.journalVouchers.find((v) => v.voucherType === 'SALE')!;
  const revDraft = buildReversalDraft(saleVoucher, 'Customer returned item', 'Tariqul Islam', '2026-11-26');
  const revVoucher = buildValidatedJournalVoucher(
    revDraft,
    t1.chartOfAccounts,
    t1.tenant.lockedFiscalPeriods,
    'jv_rev_1',
    'JV-REV-1'
  );
  const pnlAfterReversal = computeProfitAndLoss(t1.chartOfAccounts, [...t1.journalVouchers, revVoucher]);
  assert.equal(pnlAfterReversal.netProfit, 0);
});

test('Multi-Tenant Isolation & ACID Transaction Rollback', () => {
  const db = new ErpDatabase(null);
  const t1 = db.forTenant('ten_dhaka_hub');
  const t2 = db.forTenant('ten_ctg_mart');

  // Strict tenant isolation: Tenant 1 records never contain Tenant 2 IDs
  assert.equal(t1.customers.some((c) => c.tenantId === 'ten_ctg_mart'), false);
  assert.equal(t2.customers.some((c) => c.tenantId === 'ten_dhaka_hub'), false);
  assert.equal(t2.products.length, 1);
  assert.equal(t1.products.length, 6);

  // ACID Rollback: partial mutation followed by thrown error must revert ALL changes
  const beforeCount = t1.products.length;
  assert.throws(() => {
    db.withTransaction((draft) => {
      draft.products[0].stockQty -= 5;
      draft.products.push({ ...draft.products[0], id: 'prd_should_rollback', sku: 'ROLLBACK' });
      throw new Error('Simulated mid-transaction failure');
    });
  }, /Simulated mid-transaction failure/);

  const afterT1 = db.forTenant('ten_dhaka_hub');
  assert.equal(afterT1.products.length, beforeCount);
  assert.equal(afterT1.products[0].stockQty, 24);
});

test('Customer Dena-Pawna Net Balance & Aging Buckets calculate accurately', () => {
  const db = new ErpDatabase(null);
  const t1 = db.forTenant('ten_dhaka_hub');

  const mahmud = t1.customers.find((c) => c.id === 'cus_mahmud')!;
  const sadia = t1.customers.find((c) => c.id === 'cus_sadia')!;
  assert.equal(computeCustomerNetBalance(mahmud), 18500); // Customer owes business (Dena)
  assert.equal(computeCustomerNetBalance(sadia), -6500); // Business owes customer (Pawna)

  const aging = computeCustomerAging(t1.customers, '2026-11-26');
  assert.equal(aging.days31to60, 18500); // 2026-10-12 -> 45 days
  assert.equal(aging.days61to90, 24000); // 2026-09-05 -> 82 days
  assert.equal(aging.total, 42500);
});

test('Bangla QR Receive-Only MDR Split calculates Customer Charge, Bank MDR, and Your Profit accurately', () => {
  // Exact user scenario: Receive 1,000 BDT -> Collect 10 BDT (1%), Bank deducts 8 BDT (0.8%) -> Your Profit = 2 BDT
  const split = calculateBanglaQrMdrSplit({
    receivedAmount: 1000,
    customerChargeMode: 'percent',
    customerChargeValue: 1.0,
    bankMdrMode: 'percent',
    bankMdrValue: 0.8,
  });
  assert.equal(split.receivedAmount, 1000);
  assert.equal(split.customerCharge, 10);
  assert.equal(split.bankMdr, 8);
  assert.equal(split.netProfit, 2);
  assert.equal(split.grossCollectedFromCustomer, 1010);
  assert.equal(split.netBankSettlement, 1002);

  // Flat fee mode check
  const flatSplit = calculateBanglaQrMdrSplit({
    receivedAmount: 2500,
    customerChargeMode: 'flat',
    customerChargeValue: 25,
    bankMdrMode: 'flat',
    bankMdrValue: 18,
  });
  assert.equal(flatSplit.netProfit, 7);
  assert.equal(flatSplit.netBankSettlement, 2507);
});

test('Drawer-Wise Dar / Due Collection updates target drawer head and handles advance overflow cleanly', () => {
  const res = applyDrawerDueCollection(
    { product_service: 15000, mfs: 2000, flexiload: 1500 },
    { product_service: 4000, mfs: 500, flexiload: 0 },
    'flexiload',
    500
  );
  assert.equal(res.appliedToDue, 500);
  assert.equal(res.overflowToAdvance, 0);
  assert.equal(res.nextDues.flexiload, 1000);
  assert.equal(res.nextCollected.flexiload, 500);
  assert.equal(res.nextDues.product_service, 15000); // untouched

  // Overflow beyond remaining due goes to advance
  const over = applyDrawerDueCollection(res.nextDues, res.nextCollected, 'flexiload', 1200);
  assert.equal(over.appliedToDue, 1000);
  assert.equal(over.overflowToAdvance, 200);
  assert.equal(over.nextDues.flexiload, 0);
  assert.equal(over.nextCollected.flexiload, 1500);
});

test('Branch Panel Scoping restricts products to assigned branch while Main Admin sees all branches', () => {
  const db = new ErpDatabase(null);
  const t1 = db.forTenant('ten_dhaka_hub');

  const allAdmin = filterProductsForBranchScope(t1.products, 'all_branches', 'br_mirpur');
  assert.equal(allAdmin.length, 6);

  const mirpurOnly = filterProductsForBranchScope(t1.products, 'branch', 'br_mirpur');
  assert.equal(mirpurOnly.length, 3);
  assert.equal(mirpurOnly.every((p) => p.assignedBranchIds?.includes('br_mirpur')), true);

  const gulshanOnly = filterProductsForBranchScope(t1.products, 'branch', 'br_gulshan');
  assert.equal(gulshanOnly.length, 6);
});

test('Custom RBAC Granular Permission Matrix evaluates module:action and wildcards properly', () => {
  const cashierPerms = ['pos:view', 'pos:create', 'drawers:view', 'customers:*'];
  assert.equal(hasGranularPermission(cashierPerms, 'pos', 'create'), true);
  assert.equal(hasGranularPermission(cashierPerms, 'pos', 'delete'), false);
  assert.equal(hasGranularPermission(cashierPerms, 'customers', 'edit'), true);
  assert.equal(hasGranularPermission(cashierPerms, 'accounting', 'view'), false);
  assert.equal(hasGranularPermission(['*'], 'accounting', 'approve'), true);
});

test('Auto-Prefix Flexiload Engine detects operator from 017/013/018/016/019/014/015 and +880 numbers', () => {
  const ops = [
    { id: 'gp', name: 'Grameenphone', active: true, category: 'flexiload', numberPrefixes: ['017', '013'] },
    { id: 'robi', name: 'Robi', active: true, category: 'flexiload', numberPrefixes: ['018'] },
    { id: 'airtel', name: 'Airtel', active: true, category: 'flexiload', numberPrefixes: ['016'] },
    { id: 'bl', name: 'Banglalink', active: true, category: 'flexiload', numberPrefixes: ['019', '014'] },
    { id: 'tt', name: 'Teletalk', active: true, category: 'flexiload', numberPrefixes: ['015'] },
  ];
  assert.equal(detectFlexiloadOperatorByPhone('01711-223344', ops)?.id, 'gp');
  assert.equal(detectFlexiloadOperatorByPhone('01300998877', ops)?.id, 'gp');
  assert.equal(detectFlexiloadOperatorByPhone('+8801812345678', ops)?.id, 'robi');
  assert.equal(detectFlexiloadOperatorByPhone('01612345678', ops)?.id, 'airtel');
  assert.equal(detectFlexiloadOperatorByPhone('01400112233', ops)?.id, 'bl');
  assert.equal(detectFlexiloadOperatorByPhone('01555112233', ops)?.id, 'tt');
  assert.equal(detectFlexiloadOperatorByPhone('01', ops), null);
});

test('DSR Refill Commission Engine calculates float addition and auto-profit accurately', () => {
  const pct = calculateDsrRefillProfit({ refillAmount: 10000, commissionType: 'percent', commissionRate: 2.7 });
  assert.equal(pct.dsrCommissionAmount, 270);
  assert.equal(pct.totalFloatAdded, 10270);
  assert.equal(pct.netCostPaid, 10000);

  const perK = calculateDsrRefillProfit({ refillAmount: 5000, commissionType: 'flat_per_1000', commissionRate: 28 });
  assert.equal(perK.dsrCommissionAmount, 140);
  assert.equal(perK.totalFloatAdded, 5140);
});

test('Fast POS Checkout Summary accurately computes Flat/Percent Discount, Due Amount, Full Paid, and Change Return', () => {
  // Paid < Payable -> Due Amount
  const dueCase = calculatePosCheckoutSummary({
    subtotal: 2000,
    discountMode: 'flat',
    discountValue: 100,
    vatRatePercent: 0,
    paidAmount: 1500,
  });
  assert.equal(dueCase.payableTotal, 1900);
  assert.equal(dueCase.dueAmount, 400);
  assert.equal(dueCase.changeReturn, 0);
  assert.equal(dueCase.paymentStatus, 'due');

  // Paid === Payable -> Full Paid
  const fullCase = calculatePosCheckoutSummary({
    subtotal: 1000,
    discountMode: 'percent',
    discountValue: 10,
    vatRatePercent: 5,
    paidAmount: 945,
  });
  assert.equal(fullCase.payableTotal, 945);
  assert.equal(fullCase.dueAmount, 0);
  assert.equal(fullCase.paymentStatus, 'full_paid');

  // Paid > Payable -> Change Return
  const changeCase = calculatePosCheckoutSummary({
    subtotal: 850,
    discountMode: 'flat',
    discountValue: 0,
    vatRatePercent: 0,
    paidAmount: 1000,
  });
  assert.equal(changeCase.dueAmount, 0);
  assert.equal(changeCase.changeReturn, 150);
  assert.equal(changeCase.paymentStatus, 'change');
});

test('Weighted Average Cost (WAC), Variant Matrix Generator, and Warranty Expiry compute accurately', () => {
  // 10 units @ 100 + 10 units @ 140 => 20 units @ 120
  assert.equal(computeWeightedAverageCost(10, 100, 10, 140), 120);

  const matrix = generateVariantMatrix({
    productSku: 'ANK-65W',
    sizes: [
      { name: 'Standard', shortCode: 'STD' },
      { name: 'Pro', shortCode: 'PRO' },
    ],
    colors: [
      { name: 'Black', shortCode: 'BLK', hexCode: '#111827' },
      { name: 'White', shortCode: 'WHT', hexCode: '#F8FAFC' },
    ],
    baseCost: 2200,
    baseRetail: 3150,
    baseWholesale: 2800,
  });
  assert.equal(matrix.length, 4);
  assert.equal(matrix[0].sku, 'ANK-65W-BLK-STD');
  assert.equal(new Set(matrix.map((m) => m.sku)).size, 4);

  assert.equal(computeWarrantyExpiryDate('2026-11-26', 12), '2027-11-26');
});

test('Dual-Type Categories strictly isolate PRODUCT vs SERVICE catalogs', () => {
  const db = new ErpDatabase(null);
  const t1 = db.forTenant('ten_dhaka_hub');

  const productCats = filterCategoriesByType(t1.productCategories, 'PRODUCT', true);
  const serviceCats = filterCategoriesByType(t1.productCategories, 'SERVICE', true);

  assert.equal(productCats.length >= 5, true);
  assert.equal(serviceCats.length >= 3, true);
  assert.equal(productCats.every((c) => c.type === 'PRODUCT'), true);
  assert.equal(serviceCats.every((c) => c.type === 'SERVICE'), true);
  assert.equal(productCats.some((c) => c.name === 'Hardware Repair'), false);
  assert.equal(serviceCats.some((c) => c.name === 'Power & Charging'), false);
});

test('Purchase Order Totals compute subtotal, discount, shipping, paid/due & payment status cleanly', () => {
  const partial = calculatePurchaseOrderTotals({
    items: [
      { qty: 10, unitCost: 2000 },
      { qty: 5, unitCost: 1200 },
    ],
    discountAmount: 1000,
    shippingCost: 500,
    paidAmount: 10000,
  });
  assert.equal(partial.subtotal, 26000);
  assert.equal(partial.grandTotal, 25500);
  assert.equal(partial.paidAmount, 10000);
  assert.equal(partial.dueAmount, 15500);
  assert.equal(partial.paymentStatus, 'partial');

  const paid = calculatePurchaseOrderTotals({
    items: [{ qty: 2, unitCost: 500 }],
    paidAmount: 1000,
  });
  assert.equal(paid.paymentStatus, 'paid');
  assert.equal(paid.dueAmount, 0);

  const due = calculatePurchaseOrderTotals({
    items: [{ qty: 3, unitCost: 400 }],
    paidAmount: 0,
  });
  assert.equal(due.paymentStatus, 'due');
  assert.equal(due.dueAmount, 1200);
});

test('Expense Payment Source Routing & Isolated Super Admin RBAC evaluate deterministically', () => {
  assert.equal(resolveExpenseCreditAccount('CASH_DRAWER').accountCode, '1010');
  assert.equal(resolveExpenseCreditAccount('BANK_ACCOUNT').accountCode, '1020');
  assert.equal(resolveExpenseCreditAccount('MFS_DRAWER').drawerHead, 'mfs');
  assert.equal(resolveExpenseCreditAccount('FLEXILOAD_DRAWER').drawerHead, 'flexiload');

  assert.equal(hasSuperAdminPermission(['tenants.view', 'tenants.impersonate'], 'tenants.impersonate'), true);
  assert.equal(hasSuperAdminPermission(['tenants.view', 'tenants.impersonate'], 'packages.manage'), false);
  assert.equal(hasSuperAdminPermission(['*'], 'super_roles.manage'), true);
});

test('Flexiload Extra Tip / Change and Campaign Bonus calculate exact profit (19 recharge, 21 paid => 2 extra)', () => {
  const res = calculateFlexiloadProfitBreakdown({
    rechargeAmount: 19,
    customerPaidAmount: 21,
    baseCommission: 0.52,
    campaignCommission: 5,
  });
  assert.equal(res.rechargeAmount, 19);
  assert.equal(res.extraTipAmount, 2);
  assert.equal(res.campaignCommissionAmount, 5);
  assert.equal(res.customerPaidAmount, 21);
  assert.equal(res.totalProfit, 7.52);
});

test('Effective Tenant Feature Resolution honors Inherit, Force Enable, and Force Disable overrides', () => {
  const pkgFlags = {
    unifiedPos: true,
    mfsFlexiloadQr: false,
    dynamicBanks: true,
    denaPawnaLedger: true,
    doubleEntryAccounting: false,
    multiBranch: false,
    apiWebhooks: false,
    whiteLabelBranding: false,
    products: true,
    services: true,
    flexiload: false,
    mfs: false,
    banglaQr: false,
    staffPayroll: true,
  };
  const effective = resolveEffectiveTenantFeatures(pkgFlags, {
    flexiload: true,
    services: false,
    multiBranch: true,
  });
  assert.equal(effective.flexiload, true);
  assert.equal(effective.mfsFlexiloadQr, true);
  assert.equal(effective.services, false);
  assert.equal(effective.multiBranch, true);
  assert.equal(effective.products, true);
});

test('POS Shift Carry-Forward applies Drawer and SIM Wallet Corrections accurately', () => {
  const adjusted = applyShiftCorrectionsToSnapshot(
    {
      cashDrawer: 50000,
      productServiceDrawer: 25000,
      mfsDrawer: 15000,
      flexiloadDrawer: 10000,
      simWallets: { mfs_gp: 12000, mfs_bkash: 48000 },
    },
    [
      { targetType: 'cashDrawer', targetKey: 'cashDrawer', correctedBalance: 49500 },
      { targetType: 'simWallet', targetKey: 'mfs_gp', correctedBalance: 12250 },
    ]
  );
  assert.equal(adjusted.cashDrawer, 49500);
  assert.equal(adjusted.simWallets.mfs_gp, 12250);
  assert.equal(adjusted.simWallets.mfs_bkash, 48000);
});

test('Dynamic Staff Salary Structure computes fixed + percent allowances, deductions, bonus, and net pay', () => {
  const res = calculateNetSalaryStructure({
    baseSalary: 20000,
    allowances: [
      { type: 'percent_of_base', value: 15 }, // 3000
      { type: 'fixed', value: 1500 }, // 1500
    ],
    deductions: [
      { type: 'fixed', value: 500 },
      { type: 'percent_of_base', value: 2 }, // 400
    ],
    bonus: 1000,
  });
  assert.equal(res.totalAllowances, 4500);
  assert.equal(res.totalDeductions, 900);
  assert.equal(res.grossPay, 25500);
  assert.equal(res.netPay, 24600);
});

test('Head-Wise Profit Summary separates Product, Service, Flexiload (Base/DSR/Tip/Campaign), MFS, and Bangla QR profits', () => {
  const summary = calculateHeadWiseProfitSummary({
    posSales: [
      {
        status: 'completed',
        lines: [
          { lineType: 'product', qty: 2, unitPrice: 1000, costPrice: 700 }, // +600 profit
          { lineType: 'service', qty: 1, unitPrice: 500, staffCommissionAmount: 100 }, // +400 net
          {
            lineType: 'flexiload',
            qty: 1,
            unitPrice: 19,
            commissionOrFee: 0.52,
            feeDirection: 'earned_commission',
            extraTipAmount: 2,
            campaignCommissionAmount: 5,
          },
          { lineType: 'mfs', qty: 1, unitPrice: 1000, commissionOrFee: 4, feeDirection: 'earned_commission' },
        ],
      },
    ],
    mfsTransactions: [
      {
        category: 'bangla_qr',
        status: 'completed',
        commissionOrFee: 8,
        feeDirection: 'incurred_charge',
        customerCharge: 10,
        bankMdr: 8,
        netProfit: 2,
      },
    ],
    flexiloadRefills: [{ dsrCommissionAmount: 270 }],
    expenses: [{ amount: 300 }],
  });

  assert.equal(summary.productProfit, 600);
  assert.equal(summary.serviceNetProfit, 400);
  assert.equal(summary.flexiloadBaseCommission, 0.52);
  assert.equal(summary.flexiloadDsrRefillCommission, 270);
  assert.equal(summary.flexiloadExtraTip, 2);
  assert.equal(summary.flexiloadCampaignBonus, 5);
  assert.equal(summary.flexiloadTotalProfit, 277.52);
  assert.equal(summary.mfsCommissionProfit, 4);
  assert.equal(summary.banglaQrNetProfit, 2);
  assert.equal(summary.grossCombinedProfit, 1283.52);
  assert.equal(summary.netBusinessProfit, 983.52);
});



