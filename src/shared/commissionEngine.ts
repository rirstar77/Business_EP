import type { CommissionMode, CommissionSlab, FeeDirection, MfsOperator } from './types.ts';

export interface CommissionCalculationInput {
  amount: number;
  commissionMode: CommissionMode;
  flatPercent: number;
  flatFee: number;
  slabs?: CommissionSlab[];
  feeDirection: FeeDirection;
}

export interface CommissionCalculationResult {
  amount: number;
  commissionOrFee: number;
  feeDirection: FeeDirection;
  earnedCommission: number;
  incurredCharge: number;
  matchedRuleDescription: string;
}

export interface LimitCheckResult {
  status: 'ok' | 'warning' | 'blocked';
  dailyUtilizationPercent: number;
  monthlyUtilizationPercent: number;
  reason?: string;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Pure dynamic commission & fee slab engine supporting:
 * - flat_percent: amount * (flatPercent / 100)
 * - flat_fee: fixed flatFee per transaction
 * - combo: flatFee + amount * (flatPercent / 100)
 * - slab: matches inclusive amount range [minAmount, maxAmount], falling back to flat_percent if out of range
 */
export function calculateDynamicCommission(
  input: CommissionCalculationInput
): CommissionCalculationResult {
  const amount = roundMoney(Math.max(0, input.amount));
  if (amount <= 0) {
    return {
      amount: 0,
      commissionOrFee: 0,
      feeDirection: input.feeDirection,
      earnedCommission: 0,
      incurredCharge: 0,
      matchedRuleDescription: 'Zero amount',
    };
  }

  let computed = 0;
  let matchedRuleDescription = '';

  switch (input.commissionMode) {
    case 'flat_percent': {
      computed = roundMoney((amount * input.flatPercent) / 100);
      matchedRuleDescription = `Flat ${input.flatPercent}%`;
      break;
    }
    case 'flat_fee': {
      computed = roundMoney(input.flatFee);
      matchedRuleDescription = `Flat ৳${input.flatFee}`;
      break;
    }
    case 'combo': {
      computed = roundMoney(input.flatFee + (amount * input.flatPercent) / 100);
      matchedRuleDescription = `Combo ৳${input.flatFee} + ${input.flatPercent}%`;
      break;
    }
    case 'slab': {
      const slabs = input.slabs ?? [];
      const matched = slabs.find((s) => amount >= s.minAmount && amount <= s.maxAmount);
      if (matched) {
        if (matched.mode === 'flat_fee') {
          computed = roundMoney(matched.value);
          matchedRuleDescription = `Slab ৳${matched.minAmount}–৳${matched.maxAmount}: Flat ৳${matched.value}`;
        } else {
          computed = roundMoney((amount * matched.value) / 100);
          matchedRuleDescription = `Slab ৳${matched.minAmount}–৳${matched.maxAmount}: ${matched.value}%`;
        }
      } else {
        computed = roundMoney((amount * input.flatPercent) / 100);
        matchedRuleDescription = `Fallback ${input.flatPercent}%`;
      }
      break;
    }
  }

  const earnedCommission = input.feeDirection === 'earned_commission' ? computed : 0;
  const incurredCharge = input.feeDirection === 'incurred_charge' ? computed : 0;

  return {
    amount,
    commissionOrFee: computed,
    feeDirection: input.feeDirection,
    earnedCommission,
    incurredCharge,
    matchedRuleDescription,
  };
}

/**
 * Enforces daily & monthly operator limits with configurable warning/block thresholds.
 */
export function evaluateOperatorLimits(
  operator: Pick<
    MfsOperator,
    'dailyLimit' | 'monthlyLimit' | 'todayVolume' | 'monthVolume' | 'warningThresholdPercent'
  >,
  proposedAmount: number
): LimitCheckResult {
  const nextDaily = roundMoney(operator.todayVolume + proposedAmount);
  const nextMonthly = roundMoney(operator.monthVolume + proposedAmount);
  const dailyUtil = operator.dailyLimit > 0 ? roundMoney((nextDaily / operator.dailyLimit) * 100) : 0;
  const monthlyUtil =
    operator.monthlyLimit > 0 ? roundMoney((nextMonthly / operator.monthlyLimit) * 100) : 0;

  if (operator.dailyLimit > 0 && nextDaily > operator.dailyLimit) {
    return {
      status: 'blocked',
      dailyUtilizationPercent: dailyUtil,
      monthlyUtilizationPercent: monthlyUtil,
      reason: `Exceeds daily limit of ৳${operator.dailyLimit.toLocaleString()} (projected ৳${nextDaily.toLocaleString()}).`,
    };
  }

  if (operator.monthlyLimit > 0 && nextMonthly > operator.monthlyLimit) {
    return {
      status: 'blocked',
      dailyUtilizationPercent: dailyUtil,
      monthlyUtilizationPercent: monthlyUtil,
      reason: `Exceeds monthly limit of ৳${operator.monthlyLimit.toLocaleString()} (projected ৳${nextMonthly.toLocaleString()}).`,
    };
  }

  const warnPct = operator.warningThresholdPercent || 80;
  if (dailyUtil >= warnPct || monthlyUtil >= warnPct) {
    return {
      status: 'warning',
      dailyUtilizationPercent: dailyUtil,
      monthlyUtilizationPercent: monthlyUtil,
      reason: `Approaching operator threshold (${Math.max(dailyUtil, monthlyUtil)}% utilized).`,
    };
  }

  return {
    status: 'ok',
    dailyUtilizationPercent: dailyUtil,
    monthlyUtilizationPercent: monthlyUtil,
  };
}

/**
 * Computes net cash-drawer impact and operator float impact for MFS/Flexiload/Bangla QR events.
 * - Flexiload / MFS Cash-In / Send Money: Agent sends digital float (-amount), collects cash (+amount + earned commission if customer pays fee, or operator rebates commission into float).
 *   In standard Bangladesh agent operations:
 *   - Flexiload: Float decreases by (amount - commission) OR float decreases by amount and commission is credited to MFS Commission Receivable/Float; to keep float reconciliation crystal-clear:
 *     Float decreases by `amount` and increases by `earnedCommission` (net float delta = -amount + earnedCommission); Cash drawer increases by `amount`.
 *   - MFS Cash-In: Customer gives Cash (+amount); Agent wallet float decreases by `amount`, agent earns commission (+earnedCommission to float/commission).
 *   - MFS Cash-Out: Customer sends digital money to Agent wallet (+amount + earnedCommission); Agent pays Cash from drawer (-amount).
 *   - Bangla QR Merchant Payment: Customer scans QR (+amount to QR/Bank settlement float, minus MDR charge incurred).
 */
export function computeMfsAccountingDeltas(
  category: MfsOperator['category'],
  amount: number,
  commission: CommissionCalculationResult
): {
  cashDelta: number;
  floatDelta: number;
  commissionIncome: number;
  chargeExpense: number;
} {
  const amt = roundMoney(amount);
  const earned = commission.earnedCommission;
  const incurred = commission.incurredCharge;

  switch (category) {
    case 'flexiload':
    case 'mfs_cash_in':
    case 'mfs_send_money':
      return {
        cashDelta: amt,
        floatDelta: roundMoney(-amt + earned - incurred),
        commissionIncome: earned,
        chargeExpense: incurred,
      };
    case 'mfs_cash_out':
      return {
        cashDelta: -amt,
        floatDelta: roundMoney(amt + earned - incurred),
        commissionIncome: earned,
        chargeExpense: incurred,
      };
    case 'bangla_qr':
      return {
        cashDelta: 0,
        floatDelta: roundMoney(amt - incurred),
        commissionIncome: earned,
        chargeExpense: incurred,
      };
  }
}

export interface BanglaQrMdrCalculation {
  receivedAmount: number;
  customerCharge: number;
  bankMdr: number;
  netProfit: number;
  grossCollectedFromCustomer: number;
  netBankSettlement: number;
}

/**
 * Computes Receive-Only Bangla QR MDR profit split:
 * Example: Receive 1,000 BDT, Customer Charge 1% (10 BDT), Bank MDR 0.8% (8 BDT)
 * -> Gross Collected = 1,010 BDT, Bank Deducts 8 BDT MDR, Net Bank Settlement = 1,002 BDT, Your Profit = 2 BDT.
 */
export function calculateBanglaQrMdrSplit(input: {
  receivedAmount: number;
  customerChargeMode: 'percent' | 'flat';
  customerChargeValue: number;
  bankMdrMode: 'percent' | 'flat';
  bankMdrValue: number;
}): BanglaQrMdrCalculation {
  const receivedAmount = roundMoney(Math.max(0, input.receivedAmount));
  if (receivedAmount <= 0) {
    return {
      receivedAmount: 0,
      customerCharge: 0,
      bankMdr: 0,
      netProfit: 0,
      grossCollectedFromCustomer: 0,
      netBankSettlement: 0,
    };
  }

  const customerCharge =
    input.customerChargeMode === 'percent'
      ? roundMoney((receivedAmount * Math.max(0, input.customerChargeValue)) / 100)
      : roundMoney(Math.max(0, input.customerChargeValue));

  const bankMdr =
    input.bankMdrMode === 'percent'
      ? roundMoney((receivedAmount * Math.max(0, input.bankMdrValue)) / 100)
      : roundMoney(Math.max(0, input.bankMdrValue));

  const netProfit = roundMoney(customerCharge - bankMdr);
  const grossCollectedFromCustomer = roundMoney(receivedAmount + customerCharge);
  const netBankSettlement = roundMoney(grossCollectedFromCustomer - bankMdr);

  return {
    receivedAmount,
    customerCharge,
    bankMdr,
    netProfit,
    grossCollectedFromCustomer,
    netBankSettlement,
  };
}

export interface DrawerDueMap {
  product_service: number;
  mfs: number;
  flexiload: number;
}

export function normalizeDrawerDues(
  dues: Partial<DrawerDueMap> | undefined,
  fallbackTotal = 0
): DrawerDueMap {
  if (dues) {
    return {
      product_service: roundMoney(Math.max(0, Number(dues.product_service || 0))),
      mfs: roundMoney(Math.max(0, Number(dues.mfs || 0))),
      flexiload: roundMoney(Math.max(0, Number(dues.flexiload || 0))),
    };
  }
  return {
    product_service: roundMoney(Math.max(0, fallbackTotal)),
    mfs: 0,
    flexiload: 0,
  };
}

export function applyDrawerDueCollection(
  currentDues: DrawerDueMap,
  currentCollected: DrawerDueMap,
  head: keyof DrawerDueMap,
  amount: number
): { nextDues: DrawerDueMap; nextCollected: DrawerDueMap; appliedToDue: number; overflowToAdvance: number } {
  const amt = roundMoney(Math.max(0, amount));
  const headDue = currentDues[head] || 0;
  const appliedToDue = roundMoney(Math.min(amt, headDue));
  const overflowToAdvance = roundMoney(Math.max(0, amt - appliedToDue));
  return {
    nextDues: {
      ...currentDues,
      [head]: roundMoney(Math.max(0, headDue - appliedToDue)),
    },
    nextCollected: {
      ...currentCollected,
      [head]: roundMoney((currentCollected[head] || 0) + appliedToDue),
    },
    appliedToDue,
    overflowToAdvance,
  };
}

export function filterProductsForBranchScope<T extends { branchId: string; assignedBranchIds?: string[] }>(
  products: T[],
  scopeMode: 'all_branches' | 'branch',
  activeBranchId: string | null
): T[] {
  if (scopeMode === 'all_branches' || !activeBranchId) {
    return products;
  }
  return products.filter((p) => {
    if (Array.isArray(p.assignedBranchIds) && p.assignedBranchIds.length > 0) {
      return p.assignedBranchIds.includes(activeBranchId);
    }
    return p.branchId === activeBranchId;
  });
}

export function hasGranularPermission(
  permissions: string[],
  moduleKey: string,
  action: 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export'
): boolean {
  if (permissions.includes('*')) return true;
  if (permissions.includes(`${moduleKey}:*`)) return true;
  if (permissions.includes(`${moduleKey}:${action}`)) return true;
  if (action === 'view' && permissions.includes(moduleKey)) return true;
  return false;
}

/**
 * Zero-click Auto-Prefix Flexiload Operator Detection:
 * Normalizes digits (+880 / 880 / spaces / dashes) and matches configured operator prefixes
 * (e.g., 017 & 013 -> GP, 018 -> Robi, 016 -> Airtel, 019 & 014 -> Banglalink, 015 -> Teletalk).
 */
export function detectFlexiloadOperatorByPhone<
  T extends { id: string; name: string; active: boolean; category?: string; numberPrefixes?: string[] }
>(phoneInput: string, operators: T[]): T | null {
  const digits = phoneInput.replace(/\D/g, '');
  let normalized = digits;
  if (normalized.startsWith('880') && normalized.length >= 6) {
    normalized = '0' + normalized.slice(3);
  }
  if (normalized.length < 3) return null;

  const candidates = operators.filter(
    (o) => o.active && (!o.category || o.category === 'flexiload') && Array.isArray(o.numberPrefixes) && o.numberPrefixes.length > 0
  );

  let bestMatch: T | null = null;
  let bestPrefixLen = 0;

  for (const op of candidates) {
    for (const rawPrefix of op.numberPrefixes || []) {
      const prefix = rawPrefix.replace(/\D/g, '');
      if (!prefix) continue;
      if (normalized.startsWith(prefix) && prefix.length > bestPrefixLen) {
        bestMatch = op;
        bestPrefixLen = prefix.length;
      }
    }
  }
  return bestMatch;
}

export interface DsrRefillCalculation {
  refillAmount: number;
  dsrCommissionAmount: number;
  totalFloatAdded: number;
  netCostPaid: number;
}

/**
 * Calculates Flexiload Operator Stock Refill from DSR / Distributor:
 * Example: 10,000 BDT refill at 2.7% DSR commission -> 270 BDT commission profit,
 * 10,270 BDT added to operator float, 10,000 BDT paid from Cash/Bank.
 */
export function calculateDsrRefillProfit(input: {
  refillAmount: number;
  commissionType: 'percent' | 'flat_per_1000';
  commissionRate: number;
}): DsrRefillCalculation {
  const refillAmount = roundMoney(Math.max(0, input.refillAmount));
  const rate = Math.max(0, input.commissionRate);
  if (refillAmount <= 0) {
    return { refillAmount: 0, dsrCommissionAmount: 0, totalFloatAdded: 0, netCostPaid: 0 };
  }
  const dsrCommissionAmount =
    input.commissionType === 'flat_per_1000'
      ? roundMoney((refillAmount / 1000) * rate)
      : roundMoney((refillAmount * rate) / 100);
  return {
    refillAmount,
    dsrCommissionAmount,
    totalFloatAdded: roundMoney(refillAmount + dsrCommissionAmount),
    netCostPaid: refillAmount,
  };
}

export interface FastPosCheckoutSummary {
  subtotal: number;
  discountAmount: number;
  vatAmount: number;
  payableTotal: number;
  paidAmount: number;
  dueAmount: number;
  changeReturn: number;
  paymentStatus: 'full_paid' | 'due' | 'change';
}

export function calculatePosCheckoutSummary(input: {
  subtotal: number;
  taxableSubtotal?: number;
  discountMode: 'flat' | 'percent';
  discountValue: number;
  vatRatePercent: number;
  paidAmount: number;
}): FastPosCheckoutSummary {
  const subtotal = roundMoney(Math.max(0, input.subtotal));
  const taxableBase = roundMoney(Math.max(0, input.taxableSubtotal ?? subtotal));
  const rawDisc = Math.max(0, input.discountValue || 0);
  const discountAmount =
    input.discountMode === 'percent'
      ? roundMoney((taxableBase * Math.min(100, rawDisc)) / 100)
      : roundMoney(Math.min(subtotal, rawDisc));
  const vatAmount = roundMoney((Math.max(0, taxableBase - discountAmount) * Math.max(0, input.vatRatePercent)) / 100);
  const payableTotal = roundMoney(Math.max(0, subtotal - discountAmount + vatAmount));
  const paidAmount = roundMoney(Math.max(0, input.paidAmount));
  const diff = roundMoney(paidAmount - payableTotal);

  if (Math.abs(diff) <= 0.01) {
    return {
      subtotal,
      discountAmount,
      vatAmount,
      payableTotal,
      paidAmount: payableTotal,
      dueAmount: 0,
      changeReturn: 0,
      paymentStatus: 'full_paid',
    };
  }
  if (diff < 0) {
    return {
      subtotal,
      discountAmount,
      vatAmount,
      payableTotal,
      paidAmount,
      dueAmount: roundMoney(Math.abs(diff)),
      changeReturn: 0,
      paymentStatus: 'due',
    };
  }
  return {
    subtotal,
    discountAmount,
    vatAmount,
    payableTotal,
    paidAmount,
    dueAmount: 0,
    changeReturn: diff,
    paymentStatus: 'change',
  };
}

/**
 * Weighted Average Cost (WAC) recalculation on Purchase Order stock-in.
 */
export function computeWeightedAverageCost(
  currentQty: number,
  currentUnitCost: number,
  incomingQty: number,
  incomingUnitCost: number
): number {
  const curQ = Math.max(0, currentQty);
  const incQ = Math.max(0, incomingQty);
  const totalQty = curQ + incQ;
  if (totalQty <= 0) return roundMoney(Math.max(0, incomingUnitCost));
  const totalValue = curQ * Math.max(0, currentUnitCost) + incQ * Math.max(0, incomingUnitCost);
  return roundMoney(totalValue / totalQty);
}

export interface GeneratedVariantSeed {
  sku: string;
  barcode: string;
  sizeName?: string;
  colorName?: string;
  colorHex?: string;
  costPrice: number;
  retailPrice: number;
  wholesalePrice: number;
}

export function generateVariantMatrix(input: {
  productSku: string;
  sizes: Array<{ name: string; shortCode: string }>;
  colors: Array<{ name: string; shortCode: string; hexCode: string }>;
  baseCost: number;
  baseRetail: number;
  baseWholesale: number;
}): GeneratedVariantSeed[] {
  const sizes = input.sizes.length > 0 ? input.sizes : [{ name: '', shortCode: '' }];
  const colors = input.colors.length > 0 ? input.colors : [{ name: '', shortCode: '', hexCode: '' }];
  const rows: GeneratedVariantSeed[] = [];
  let idx = 1;

  for (const s of sizes) {
    for (const c of colors) {
      const codeParts = [input.productSku.toUpperCase(), c.shortCode, s.shortCode].filter(Boolean);
      const sku = codeParts.join('-');
      const barcode = `894${String(idx).padStart(3, '0')}${Math.abs(
        sku.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 1000000, 17)
      )
        .toString()
        .padStart(6, '0')}`;
      rows.push({
        sku,
        barcode,
        sizeName: s.name || undefined,
        colorName: c.name || undefined,
        colorHex: c.hexCode || undefined,
        costPrice: roundMoney(input.baseCost),
        retailPrice: roundMoney(input.baseRetail),
        wholesalePrice: roundMoney(input.baseWholesale),
      });
      idx += 1;
    }
  }
  return rows;
}

export function computeWarrantyExpiryDate(soldDateIso: string, warrantyMonths: number): string {
  const base = new Date(`${soldDateIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime()) || warrantyMonths <= 0) return soldDateIso.slice(0, 10);
  base.setUTCMonth(base.getUTCMonth() + Math.floor(warrantyMonths));
  return base.toISOString().slice(0, 10);
}

export function filterCategoriesByType<T extends { type?: 'PRODUCT' | 'SERVICE'; isActive?: boolean; active?: boolean }>(
  categories: T[],
  type: 'PRODUCT' | 'SERVICE' | 'ALL',
  onlyActive = false
): T[] {
  return categories.filter((c) => {
    if (onlyActive && (c.isActive === false || c.active === false)) return false;
    if (type === 'ALL') return true;
    return (c.type || 'PRODUCT') === type;
  });
}

export interface PurchaseOrderTotals {
  subtotal: number;
  discountAmount: number;
  shippingCost: number;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: 'paid' | 'partial' | 'due';
}

export function calculatePurchaseOrderTotals(input: {
  items: Array<{ qty: number; unitCost: number }>;
  discountAmount?: number;
  shippingCost?: number;
  paidAmount?: number;
}): PurchaseOrderTotals {
  const subtotal = roundMoney(
    input.items.reduce((sum, item) => sum + Math.max(0, Number(item.qty || 0)) * Math.max(0, Number(item.unitCost || 0)), 0)
  );
  const discountAmount = roundMoney(Math.min(subtotal, Math.max(0, Number(input.discountAmount || 0))));
  const shippingCost = roundMoney(Math.max(0, Number(input.shippingCost || 0)));
  const grandTotal = roundMoney(Math.max(0, subtotal - discountAmount + shippingCost));
  const paidAmount = roundMoney(Math.min(grandTotal, Math.max(0, Number(input.paidAmount || 0))));
  const dueAmount = roundMoney(Math.max(0, grandTotal - paidAmount));
  const paymentStatus: 'paid' | 'partial' | 'due' =
    dueAmount <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'due';

  return { subtotal, discountAmount, shippingCost, grandTotal, paidAmount, dueAmount, paymentStatus };
}

export function resolveExpenseCreditAccount(
  paymentSource: 'CASH_DRAWER' | 'BANK_ACCOUNT' | 'PRODUCT_DRAWER' | 'MFS_DRAWER' | 'FLEXILOAD_DRAWER'
): { accountCode: string; label: string; drawerHead?: 'product_service' | 'mfs' | 'flexiload' } {
  switch (paymentSource) {
    case 'BANK_ACCOUNT':
      return { accountCode: '1020', label: 'Bank Account' };
    case 'PRODUCT_DRAWER':
      return { accountCode: '1010', label: 'Product & Service Drawer', drawerHead: 'product_service' };
    case 'MFS_DRAWER':
      return { accountCode: '1010', label: 'MFS & Bangla QR Drawer', drawerHead: 'mfs' };
    case 'FLEXILOAD_DRAWER':
      return { accountCode: '1010', label: 'Flexiload Drawer', drawerHead: 'flexiload' };
    case 'CASH_DRAWER':
    default:
      return { accountCode: '1010', label: 'Cash Drawer', drawerHead: 'product_service' };
  }
}

export function hasSuperAdminPermission(permissions: string[], required: string): boolean {
  if (!Array.isArray(permissions)) return false;
  return permissions.includes('*') || permissions.includes(required);
}

export interface FlexiloadProfitBreakdown {
  rechargeAmount: number;
  customerPaidAmount: number;
  baseCommission: number;
  extraTipAmount: number;
  campaignCommissionAmount: number;
  totalProfit: number;
}

/**
 * Pure Flexiload profit engine supporting:
 * - Base operator commission
 * - Extra Tip / Change left by customer (e.g., ৳19 recharge, customer gives ৳21 -> ৳2 extra profit)
 * - Manual Company Campaign Bonus (e.g., GP/Robi powerload bonus)
 */
export function calculateFlexiloadProfitBreakdown(input: {
  rechargeAmount: number;
  customerPaidAmount?: number;
  baseCommission: number;
  manualExtraTip?: number;
  campaignCommission?: number;
}): FlexiloadProfitBreakdown {
  const rechargeAmount = roundMoney(Math.max(0, Number(input.rechargeAmount || 0)));
  const baseCommission = roundMoney(Math.max(0, Number(input.baseCommission || 0)));
  const campaignCommissionAmount = roundMoney(Math.max(0, Number(input.campaignCommission || 0)));
  const paidRaw =
    input.customerPaidAmount !== undefined && input.customerPaidAmount > 0
      ? roundMoney(Number(input.customerPaidAmount))
      : rechargeAmount;
  const impliedTip = roundMoney(Math.max(0, paidRaw - rechargeAmount));
  const extraTipAmount =
    input.manualExtraTip !== undefined && input.manualExtraTip >= 0
      ? roundMoney(Number(input.manualExtraTip))
      : impliedTip;
  const customerPaidAmount = roundMoney(rechargeAmount + extraTipAmount);
  const totalProfit = roundMoney(baseCommission + extraTipAmount + campaignCommissionAmount);

  return {
    rechargeAmount,
    customerPaidAmount,
    baseCommission,
    extraTipAmount,
    campaignCommissionAmount,
    totalProfit,
  };
}

export interface EffectiveTenantFeatures {
  unifiedPos: boolean;
  products: boolean;
  services: boolean;
  flexiload: boolean;
  mfs: boolean;
  banglaQr: boolean;
  mfsFlexiloadQr: boolean;
  dynamicBanks: boolean;
  denaPawnaLedger: boolean;
  doubleEntryAccounting: boolean;
  multiBranch: boolean;
  staffPayroll: boolean;
  apiWebhooks: boolean;
  whiteLabelBranding: boolean;
}

export function resolveEffectiveTenantFeatures(
  pkgFeatures: {
    unifiedPos: boolean;
    mfsFlexiloadQr: boolean;
    dynamicBanks: boolean;
    denaPawnaLedger: boolean;
    doubleEntryAccounting: boolean;
    multiBranch: boolean;
    apiWebhooks: boolean;
    whiteLabelBranding: boolean;
    products?: boolean;
    services?: boolean;
    flexiload?: boolean;
    mfs?: boolean;
    banglaQr?: boolean;
    staffPayroll?: boolean;
  },
  overrides?: Partial<Record<keyof EffectiveTenantFeatures, boolean>>
): EffectiveTenantFeatures {
  const base: EffectiveTenantFeatures = {
    unifiedPos: Boolean(pkgFeatures.unifiedPos),
    products: pkgFeatures.products ?? true,
    services: pkgFeatures.services ?? true,
    flexiload: pkgFeatures.flexiload ?? Boolean(pkgFeatures.mfsFlexiloadQr),
    mfs: pkgFeatures.mfs ?? Boolean(pkgFeatures.mfsFlexiloadQr),
    banglaQr: pkgFeatures.banglaQr ?? Boolean(pkgFeatures.mfsFlexiloadQr),
    mfsFlexiloadQr: Boolean(pkgFeatures.mfsFlexiloadQr),
    dynamicBanks: Boolean(pkgFeatures.dynamicBanks),
    denaPawnaLedger: Boolean(pkgFeatures.denaPawnaLedger),
    doubleEntryAccounting: Boolean(pkgFeatures.doubleEntryAccounting),
    multiBranch: Boolean(pkgFeatures.multiBranch),
    staffPayroll: pkgFeatures.staffPayroll ?? true,
    apiWebhooks: Boolean(pkgFeatures.apiWebhooks),
    whiteLabelBranding: Boolean(pkgFeatures.whiteLabelBranding),
  };

  if (!overrides) return base;
  const merged = { ...base };
  for (const key of Object.keys(merged) as Array<keyof EffectiveTenantFeatures>) {
    if (typeof overrides[key] === 'boolean') {
      merged[key] = overrides[key] as boolean;
    }
  }
  // Keep aggregate mfsFlexiloadQr in sync if any granular telecom/MFS module is enabled
  merged.mfsFlexiloadQr = merged.flexiload || merged.mfs || merged.banglaQr;
  return merged;
}

export interface ShiftSnapshotLike {
  cashDrawer: number;
  productServiceDrawer: number;
  mfsDrawer: number;
  flexiloadDrawer: number;
  simWallets: Record<string, number>;
}

export function applyShiftCorrectionsToSnapshot(
  base: ShiftSnapshotLike,
  corrections: Array<{
    targetType: 'cashDrawer' | 'productServiceDrawer' | 'mfsDrawer' | 'flexiloadDrawer' | 'simWallet';
    targetKey: string;
    correctedBalance: number;
  }>
): ShiftSnapshotLike {
  const next: ShiftSnapshotLike = {
    cashDrawer: roundMoney(base.cashDrawer),
    productServiceDrawer: roundMoney(base.productServiceDrawer),
    mfsDrawer: roundMoney(base.mfsDrawer),
    flexiloadDrawer: roundMoney(base.flexiloadDrawer),
    simWallets: { ...base.simWallets },
  };
  for (const c of corrections) {
    const val = roundMoney(Math.max(0, Number(c.correctedBalance || 0)));
    if (c.targetType === 'simWallet') {
      next.simWallets[c.targetKey] = val;
    } else {
      next[c.targetType] = val;
    }
  }
  return next;
}

export interface NetSalaryCalculation {
  baseSalary: number;
  totalAllowances: number;
  totalDeductions: number;
  bonus: number;
  grossPay: number;
  netPay: number;
}

export function calculateNetSalaryStructure(input: {
  baseSalary: number;
  allowances: Array<{ type: 'fixed' | 'percent_of_base'; value: number }>;
  deductions: Array<{ type: 'fixed' | 'percent_of_base'; value: number }>;
  bonus?: number;
}): NetSalaryCalculation {
  const baseSalary = roundMoney(Math.max(0, Number(input.baseSalary || 0)));
  const totalAllowances = roundMoney(
    (input.allowances || []).reduce((sum, item) => {
      const v = Math.max(0, Number(item.value || 0));
      return sum + (item.type === 'percent_of_base' ? (baseSalary * v) / 100 : v);
    }, 0)
  );
  const totalDeductions = roundMoney(
    (input.deductions || []).reduce((sum, item) => {
      const v = Math.max(0, Number(item.value || 0));
      return sum + (item.type === 'percent_of_base' ? (baseSalary * v) / 100 : v);
    }, 0)
  );
  const bonus = roundMoney(Math.max(0, Number(input.bonus || 0)));
  const grossPay = roundMoney(baseSalary + totalAllowances + bonus);
  const netPay = roundMoney(Math.max(0, grossPay - totalDeductions));
  return { baseSalary, totalAllowances, totalDeductions, bonus, grossPay, netPay };
}

export interface HeadWiseProfitSummary {
  productSalesRevenue: number;
  productCostOfGoods: number;
  productProfit: number;
  serviceRevenue: number;
  serviceStaffCommission: number;
  serviceNetProfit: number;
  flexiloadBaseCommission: number;
  flexiloadDsrRefillCommission: number;
  flexiloadExtraTip: number;
  flexiloadCampaignBonus: number;
  flexiloadTotalProfit: number;
  mfsCommissionProfit: number;
  banglaQrCustomerCharges: number;
  banglaQrBankMdr: number;
  banglaQrNetProfit: number;
  grossCombinedProfit: number;
  operatingExpenses: number;
  netBusinessProfit: number;
}

export function calculateHeadWiseProfitSummary(input: {
  posSales: Array<{
    status: string;
    lines: Array<{
      lineType: string;
      qty: number;
      unitPrice: number;
      costPrice?: number;
      commissionOrFee?: number;
      feeDirection?: string;
      staffCommissionAmount?: number;
      extraTipAmount?: number;
      campaignCommissionAmount?: number;
    }>;
  }>;
  mfsTransactions: Array<{
    category: string;
    status: string;
    posSaleId?: string;
    commissionOrFee: number;
    feeDirection: string;
    customerCharge?: number;
    bankMdr?: number;
    netProfit?: number;
  }>;
  flexiloadRefills: Array<{ dsrCommissionAmount: number }>;
  expenses: Array<{ amount: number }>;
}): HeadWiseProfitSummary {
  let productSalesRevenue = 0;
  let productCostOfGoods = 0;
  let serviceRevenue = 0;
  let serviceStaffCommission = 0;
  let flexiloadBaseCommission = 0;
  let flexiloadExtraTip = 0;
  let flexiloadCampaignBonus = 0;
  let mfsCommissionProfit = 0;
  let banglaQrCustomerCharges = 0;
  let banglaQrBankMdr = 0;

  for (const sale of input.posSales || []) {
    if (sale.status === 'returned') continue;
    for (const line of sale.lines || []) {
      const qty = Math.max(0, Number(line.qty || 1));
      const rev = roundMoney(qty * Number(line.unitPrice || 0));
      if (line.lineType === 'product') {
        productSalesRevenue += rev;
        productCostOfGoods += roundMoney(qty * Number(line.costPrice || 0));
      } else if (line.lineType === 'service') {
        serviceRevenue += rev;
        serviceStaffCommission += roundMoney(Number(line.staffCommissionAmount || 0));
      } else if (line.lineType === 'flexiload') {
        if (line.feeDirection !== 'incurred_charge') {
          flexiloadBaseCommission += roundMoney(Number(line.commissionOrFee || 0));
        }
        flexiloadExtraTip += roundMoney(Number(line.extraTipAmount || 0));
        flexiloadCampaignBonus += roundMoney(Number(line.campaignCommissionAmount || 0));
      } else if (line.lineType === 'mfs') {
        if (line.feeDirection !== 'incurred_charge') {
          mfsCommissionProfit += roundMoney(Number(line.commissionOrFee || 0));
        }
      }
    }
  }

  for (const tx of input.mfsTransactions || []) {
    if (tx.status !== 'completed') continue;
    if (tx.category === 'bangla_qr') {
      banglaQrCustomerCharges += roundMoney(Number(tx.customerCharge || 0));
      banglaQrBankMdr += roundMoney(Number(tx.bankMdr || (tx.feeDirection === 'incurred_charge' ? tx.commissionOrFee : 0)));
      continue;
    }
    // Avoid double-counting MFS/Flexiload transactions already embedded in a POS sale
    if (tx.posSaleId) continue;
    if (tx.category === 'flexiload' && tx.feeDirection === 'earned_commission') {
      flexiloadBaseCommission += roundMoney(Number(tx.commissionOrFee || 0));
    } else if (tx.feeDirection === 'earned_commission') {
      mfsCommissionProfit += roundMoney(Number(tx.commissionOrFee || 0));
    }
  }

  const flexiloadDsrRefillCommission = roundMoney(
    (input.flexiloadRefills || []).reduce((s, r) => s + Number(r.dsrCommissionAmount || 0), 0)
  );
  const operatingExpenses = roundMoney(
    (input.expenses || []).reduce((s, e) => s + Number(e.amount || 0), 0)
  );

  productSalesRevenue = roundMoney(productSalesRevenue);
  productCostOfGoods = roundMoney(productCostOfGoods);
  const productProfit = roundMoney(productSalesRevenue - productCostOfGoods);
  serviceRevenue = roundMoney(serviceRevenue);
  serviceStaffCommission = roundMoney(serviceStaffCommission);
  const serviceNetProfit = roundMoney(serviceRevenue - serviceStaffCommission);
  flexiloadBaseCommission = roundMoney(flexiloadBaseCommission);
  flexiloadExtraTip = roundMoney(flexiloadExtraTip);
  flexiloadCampaignBonus = roundMoney(flexiloadCampaignBonus);
  const flexiloadTotalProfit = roundMoney(
    flexiloadBaseCommission + flexiloadDsrRefillCommission + flexiloadExtraTip + flexiloadCampaignBonus
  );
  mfsCommissionProfit = roundMoney(mfsCommissionProfit);
  banglaQrCustomerCharges = roundMoney(banglaQrCustomerCharges);
  banglaQrBankMdr = roundMoney(banglaQrBankMdr);
  const banglaQrNetProfit = roundMoney(banglaQrCustomerCharges - banglaQrBankMdr);

  const grossCombinedProfit = roundMoney(
    productProfit + serviceNetProfit + flexiloadTotalProfit + mfsCommissionProfit + banglaQrNetProfit
  );
  const netBusinessProfit = roundMoney(grossCombinedProfit - operatingExpenses);

  return {
    productSalesRevenue,
    productCostOfGoods,
    productProfit,
    serviceRevenue,
    serviceStaffCommission,
    serviceNetProfit,
    flexiloadBaseCommission,
    flexiloadDsrRefillCommission,
    flexiloadExtraTip,
    flexiloadCampaignBonus,
    flexiloadTotalProfit,
    mfsCommissionProfit,
    banglaQrCustomerCharges,
    banglaQrBankMdr,
    banglaQrNetProfit,
    grossCombinedProfit,
    operatingExpenses,
    netBusinessProfit,
  };
}



