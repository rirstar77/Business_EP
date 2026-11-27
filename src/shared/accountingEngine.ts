import type {
  AccountType,
  ChartOfAccount,
  Customer,
  JournalLine,
  JournalVoucher,
  Supplier,
} from './types.ts';
import { roundMoney } from './commissionEngine.ts';

export interface JournalDraft {
  tenantId: string;
  branchId: string;
  voucherType: JournalVoucher['voucherType'];
  date: string; // YYYY-MM-DD
  referenceNo?: string;
  narration: string;
  lines: Array<{
    accountCode: string;
    debit: number;
    credit: number;
    memo?: string;
  }>;
  createdBy: string;
  reversesVoucherId?: string;
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  debitTotal: number;
  creditTotal: number;
  netBalance: number; // positive = normal side
  debitBalance: number;
  creditBalance: number;
}

export interface TrialBalanceReport {
  rows: TrialBalanceRow[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
}

export interface ProfitAndLossReport {
  incomeRows: Array<{ accountCode: string; accountName: string; amount: number }>;
  expenseRows: Array<{ accountCode: string; accountName: string; amount: number }>;
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
}

export interface BalanceSheetReport {
  assets: Array<{ accountCode: string; accountName: string; amount: number }>;
  liabilities: Array<{ accountCode: string; accountName: string; amount: number }>;
  equity: Array<{ accountCode: string; accountName: string; amount: number }>;
  retainedEarnings: number;
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
}

export interface AgingBuckets {
  current0to30: number;
  days31to60: number;
  days61to90: number;
  days90Plus: number;
  total: number;
}

export const SYSTEM_COA_TEMPLATE: Array<Omit<ChartOfAccount, 'id' | 'tenantId'>> = [
  // ASSETS (1xxx)
  { code: '1010', name: 'Cash in Hand (POS Drawer)', type: 'asset', systemKey: 'CASH', isSystem: true, active: true },
  { code: '1020', name: 'Bank Accounts Control', type: 'asset', systemKey: 'BANK', isSystem: true, active: true },
  { code: '1030', name: 'MFS & Flexiload Agent Float', type: 'asset', systemKey: 'MFS_FLOAT', isSystem: true, active: true },
  { code: '1035', name: 'Bangla QR Merchant Settlement', type: 'asset', systemKey: 'BANGLA_QR', isSystem: true, active: true },
  { code: '1100', name: 'Accounts Receivable (Customer Dena)', type: 'asset', systemKey: 'AR_DENA', isSystem: true, active: true },
  { code: '1200', name: 'Merchandise Inventory', type: 'asset', systemKey: 'INVENTORY', isSystem: true, active: true },
  { code: '1300', name: 'Supplier Advances', type: 'asset', systemKey: 'SUPPLIER_ADVANCE', isSystem: true, active: true },

  // LIABILITIES (2xxx)
  { code: '2010', name: 'Accounts Payable (Suppliers)', type: 'liability', systemKey: 'AP_SUPPLIER', isSystem: true, active: true },
  { code: '2020', name: 'Customer Advance / Credit (Pawna)', type: 'liability', systemKey: 'CUSTOMER_PAWNA', isSystem: true, active: true },
  { code: '2100', name: 'VAT / Output Tax Payable', type: 'liability', systemKey: 'VAT_PAYABLE', isSystem: true, active: true },
  { code: '2200', name: 'Staff Commission Payable', type: 'liability', systemKey: 'STAFF_COMMISSION_PAYABLE', isSystem: true, active: true },

  // EQUITY (3xxx)
  { code: '3010', name: 'Owner Capital & Opening Equity', type: 'equity', systemKey: 'OPENING_EQUITY', isSystem: true, active: true },
  { code: '3020', name: 'Retained Earnings', type: 'equity', systemKey: 'RETAINED_EARNINGS', isSystem: true, active: true },

  // INCOME (4xxx)
  { code: '4010', name: 'Retail Product Sales Revenue', type: 'income', systemKey: 'PRODUCT_SALES', isSystem: true, active: true },
  { code: '4020', name: 'Service Billing Revenue', type: 'income', systemKey: 'SERVICE_REVENUE', isSystem: true, active: true },
  { code: '4030', name: 'MFS & Flexiload Commission Earned', type: 'income', systemKey: 'MFS_COMMISSION_INCOME', isSystem: true, active: true },
  { code: '4040', name: 'Sales Returns & Allowances (Contra)', type: 'income', systemKey: 'SALES_RETURN', isSystem: true, active: true },

  // EXPENSES (5xxx)
  { code: '5010', name: 'Cost of Goods Sold (COGS)', type: 'expense', systemKey: 'COGS', isSystem: true, active: true },
  { code: '5020', name: 'MFS & Bangla QR Charges Incurred', type: 'expense', systemKey: 'MFS_CHARGES_EXPENSE', isSystem: true, active: true },
  { code: '5030', name: 'Bank Fees & Transfer Charges', type: 'expense', systemKey: 'BANK_CHARGES', isSystem: true, active: true },
  { code: '5040', name: 'Staff Commission & Incentive Expense', type: 'expense', systemKey: 'STAFF_COMMISSION_EXPENSE', isSystem: true, active: true },
  { code: '5050', name: 'Inventory Damage & Wastage Loss', type: 'expense', systemKey: 'INVENTORY_LOSS', isSystem: true, active: true },
  { code: '5100', name: 'Shop Rent & Utilities', type: 'expense', systemKey: 'RENT_UTILITIES', isSystem: true, active: true },
  { code: '5110', name: 'Operating & Petty Cash Expenses', type: 'expense', systemKey: 'OPERATING_EXPENSE', isSystem: true, active: true },
  { code: '5120', name: 'Cash Drawer Variance Expense', type: 'expense', systemKey: 'CASH_VARIANCE', isSystem: true, active: true },
];

export function extractFiscalPeriod(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/**
 * Validates and constructs a strict double-entry JournalVoucher.
 * Enforces:
 * 1. Fiscal period is not locked
 * 2. At least 2 non-zero lines
 * 3. Every account exists and is active for the tenant
 * 4. Total Debit === Total Credit (within 0.01 rounding tolerance)
 */
export function buildValidatedJournalVoucher(
  draft: JournalDraft,
  accounts: ChartOfAccount[],
  lockedPeriods: string[],
  voucherId: string,
  voucherNo: string
): JournalVoucher {
  const fiscalPeriod = extractFiscalPeriod(draft.date);
  if (lockedPeriods.includes(fiscalPeriod)) {
    throw new Error(
      `Fiscal period ${fiscalPeriod} is locked. Unlock the period or post to an open period.`
    );
  }

  const accountByCode = new Map(
    accounts.filter((a) => a.tenantId === draft.tenantId).map((a) => [a.code, a])
  );

  const normalizedLines: JournalLine[] = [];
  for (const raw of draft.lines) {
    const debit = roundMoney(raw.debit || 0);
    const credit = roundMoney(raw.credit || 0);
    if (debit < 0 || credit < 0) {
      throw new Error('Journal line debit and credit amounts must be non-negative.');
    }
    if (debit === 0 && credit === 0) {
      continue;
    }
    if (debit > 0 && credit > 0) {
      throw new Error(`Journal line for ${raw.accountCode} cannot have both debit and credit.`);
    }
    const account = accountByCode.get(raw.accountCode);
    if (!account) {
      throw new Error(`Account code ${raw.accountCode} not found in tenant Chart of Accounts.`);
    }
    if (!account.active) {
      throw new Error(`Account ${account.code} (${account.name}) is inactive.`);
    }
    normalizedLines.push({
      accountId: account.id,
      accountCode: account.code,
      accountName: account.name,
      debit,
      credit,
      memo: raw.memo,
    });
  }

  if (normalizedLines.length < 2) {
    throw new Error('A double-entry journal voucher requires at least 2 non-zero lines.');
  }

  const totalDebit = roundMoney(normalizedLines.reduce((sum, l) => sum + l.debit, 0));
  const totalCredit = roundMoney(normalizedLines.reduce((sum, l) => sum + l.credit, 0));

  if (Math.abs(totalDebit - totalCredit) > 0.005) {
    throw new Error(
      `Double-entry imbalance: Total Debit (৳${totalDebit.toFixed(2)}) must equal Total Credit (৳${totalCredit.toFixed(2)}).`
    );
  }

  return {
    id: voucherId,
    tenantId: draft.tenantId,
    branchId: draft.branchId,
    voucherNo,
    voucherType: draft.voucherType,
    date: draft.date,
    fiscalPeriod,
    referenceNo: draft.referenceNo,
    narration: draft.narration,
    lines: normalizedLines,
    totalDebit,
    totalCredit,
    status: 'posted',
    reversesVoucherId: draft.reversesVoucherId,
    createdBy: draft.createdBy,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Generates an exact safe reversal voucher swapping every Debit and Credit.
 * Preserves full immutability—financial vouchers are never hard-deleted.
 */
export function buildReversalDraft(
  original: JournalVoucher,
  reason: string,
  actorName: string,
  reversalDate: string
): JournalDraft {
  if (original.status === 'reversed') {
    throw new Error(`Voucher ${original.voucherNo} has already been reversed.`);
  }
  return {
    tenantId: original.tenantId,
    branchId: original.branchId,
    voucherType: 'REVERSAL',
    date: reversalDate,
    referenceNo: `REV-${original.voucherNo}`,
    narration: `Reversal of ${original.voucherNo}: ${reason}`,
    reversesVoucherId: original.id,
    createdBy: actorName,
    lines: original.lines.map((line) => ({
      accountCode: line.accountCode,
      debit: line.credit,
      credit: line.debit,
      memo: `Reversal: ${line.memo || original.narration}`,
    })),
  };
}

export function isDebitNormal(type: AccountType): boolean {
  return type === 'asset' || type === 'expense';
}

export function computeTrialBalance(
  accounts: ChartOfAccount[],
  vouchers: JournalVoucher[]
): TrialBalanceReport {
  const accountMap = new Map(accounts.map((a) => [a.code, a]));
  const totals = new Map<string, { debit: number; credit: number }>();

  for (const v of vouchers) {
    for (const line of v.lines) {
      const current = totals.get(line.accountCode) ?? { debit: 0, credit: 0 };
      current.debit = roundMoney(current.debit + line.debit);
      current.credit = roundMoney(current.credit + line.credit);
      totals.set(line.accountCode, current);
    }
  }

  const rows: TrialBalanceRow[] = [];
  for (const [code, { debit, credit }] of totals.entries()) {
    const acc = accountMap.get(code);
    if (!acc) continue;
    const rawNet = roundMoney(debit - credit);
    const debitBalance = rawNet > 0 ? rawNet : 0;
    const creditBalance = rawNet < 0 ? Math.abs(rawNet) : 0;
    const netBalance = isDebitNormal(acc.type) ? rawNet : roundMoney(credit - debit);
    rows.push({
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debitTotal: debit,
      creditTotal: credit,
      netBalance,
      debitBalance,
      creditBalance,
    });
  }

  rows.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  const totalDebit = roundMoney(rows.reduce((s, r) => s + r.debitBalance, 0));
  const totalCredit = roundMoney(rows.reduce((s, r) => s + r.creditBalance, 0));

  return {
    rows,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(totalDebit - totalCredit) <= 0.01,
  };
}

export function computeProfitAndLoss(
  accounts: ChartOfAccount[],
  vouchers: JournalVoucher[]
): ProfitAndLossReport {
  const tb = computeTrialBalance(accounts, vouchers);
  const incomeRows = tb.rows
    .filter((r) => r.accountType === 'income')
    .map((r) => ({ accountCode: r.accountCode, accountName: r.accountName, amount: r.netBalance }));
  const expenseRows = tb.rows
    .filter((r) => r.accountType === 'expense')
    .map((r) => ({ accountCode: r.accountCode, accountName: r.accountName, amount: r.netBalance }));

  const totalIncome = roundMoney(incomeRows.reduce((s, r) => s + r.amount, 0));
  const totalExpense = roundMoney(expenseRows.reduce((s, r) => s + r.amount, 0));
  const netProfit = roundMoney(totalIncome - totalExpense);

  return { incomeRows, expenseRows, totalIncome, totalExpense, netProfit };
}

export function computeBalanceSheet(
  accounts: ChartOfAccount[],
  vouchers: JournalVoucher[]
): BalanceSheetReport {
  const tb = computeTrialBalance(accounts, vouchers);
  const pnl = computeProfitAndLoss(accounts, vouchers);

  const assets = tb.rows
    .filter((r) => r.accountType === 'asset')
    .map((r) => ({ accountCode: r.accountCode, accountName: r.accountName, amount: r.netBalance }));
  const liabilities = tb.rows
    .filter((r) => r.accountType === 'liability')
    .map((r) => ({ accountCode: r.accountCode, accountName: r.accountName, amount: r.netBalance }));
  const equity = tb.rows
    .filter((r) => r.accountType === 'equity')
    .map((r) => ({ accountCode: r.accountCode, accountName: r.accountName, amount: r.netBalance }));

  const totalAssets = roundMoney(assets.reduce((s, r) => s + r.amount, 0));
  const totalLiabilities = roundMoney(liabilities.reduce((s, r) => s + r.amount, 0));
  const baseEquity = roundMoney(equity.reduce((s, r) => s + r.amount, 0));
  const retainedEarnings = pnl.netProfit;
  const totalEquity = roundMoney(baseEquity + retainedEarnings);
  const totalLiabilitiesAndEquity = roundMoney(totalLiabilities + totalEquity);

  return {
    assets,
    liabilities,
    equity,
    retainedEarnings,
    totalAssets,
    totalLiabilities,
    totalEquity,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) <= 0.01,
  };
}

export function computeCashFlowSummary(vouchers: JournalVoucher[]) {
  let cashIn = 0;
  let cashOut = 0;
  let bankIn = 0;
  let bankOut = 0;
  let mfsIn = 0;
  let mfsOut = 0;

  for (const v of vouchers) {
    for (const line of v.lines) {
      if (line.accountCode === '1010') {
        cashIn = roundMoney(cashIn + line.debit);
        cashOut = roundMoney(cashOut + line.credit);
      } else if (line.accountCode === '1020') {
        bankIn = roundMoney(bankIn + line.debit);
        bankOut = roundMoney(bankOut + line.credit);
      } else if (line.accountCode === '1030' || line.accountCode === '1035') {
        mfsIn = roundMoney(mfsIn + line.debit);
        mfsOut = roundMoney(mfsOut + line.credit);
      }
    }
  }

  return {
    cashIn,
    cashOut,
    netCash: roundMoney(cashIn - cashOut),
    bankIn,
    bankOut,
    netBank: roundMoney(bankIn - bankOut),
    mfsIn,
    mfsOut,
    netMfs: roundMoney(mfsIn - mfsOut),
    totalLiquidNet: roundMoney(cashIn - cashOut + (bankIn - bankOut) + (mfsIn - mfsOut)),
  };
}

/**
 * Computes Customer Dena-Pawna net balance and aging buckets (0-30, 31-60, 61-90, 90+ days).
 * Net Balance > 0 means Customer owes Business (Dena / Receivable).
 * Net Balance < 0 means Business owes Customer (Pawna / Advance Credit).
 */
export function computeCustomerNetBalance(customer: Pick<Customer, 'receivableDue' | 'payableAdvance'>): number {
  return roundMoney((customer.receivableDue || 0) - (customer.payableAdvance || 0));
}

export function computeCustomerAging(
  customers: Customer[],
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): AgingBuckets {
  const refTime = new Date(referenceDateIso).getTime();
  const buckets: AgingBuckets = {
    current0to30: 0,
    days31to60: 0,
    days61to90: 0,
    days90Plus: 0,
    total: 0,
  };

  for (const c of customers) {
    const due = roundMoney(c.receivableDue);
    if (due <= 0) continue;
    // Determine oldest open receivable date from ledger or creation date
    const dueEntry = [...c.ledger]
      .reverse()
      .find((entry) => entry.receivableDelta > 0);
    const anchorDate = dueEntry?.date || c.createdAt.slice(0, 10);
    const days = Math.max(0, Math.floor((refTime - new Date(anchorDate).getTime()) / 86400000));

    if (days <= 30) buckets.current0to30 = roundMoney(buckets.current0to30 + due);
    else if (days <= 60) buckets.days31to60 = roundMoney(buckets.days31to60 + due);
    else if (days <= 90) buckets.days61to90 = roundMoney(buckets.days61to90 + due);
    else buckets.days90Plus = roundMoney(buckets.days90Plus + due);

    buckets.total = roundMoney(buckets.total + due);
  }

  return buckets;
}

export function computeSupplierAging(
  suppliers: Supplier[],
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): AgingBuckets {
  const refTime = new Date(referenceDateIso).getTime();
  const buckets: AgingBuckets = {
    current0to30: 0,
    days31to60: 0,
    days61to90: 0,
    days90Plus: 0,
    total: 0,
  };

  for (const s of suppliers) {
    const payable = roundMoney(s.payableBalance);
    if (payable <= 0) continue;
    const latestPurchase = [...s.ledger].reverse().find((e) => e.payableDelta > 0);
    const anchorDate = latestPurchase?.date || s.createdAt.slice(0, 10);
    const days = Math.max(0, Math.floor((refTime - new Date(anchorDate).getTime()) / 86400000));

    if (days <= 30) buckets.current0to30 = roundMoney(buckets.current0to30 + payable);
    else if (days <= 60) buckets.days31to60 = roundMoney(buckets.days31to60 + payable);
    else if (days <= 90) buckets.days61to90 = roundMoney(buckets.days61to90 + payable);
    else buckets.days90Plus = roundMoney(buckets.days90Plus + payable);

    buckets.total = roundMoney(buckets.total + payable);
  }

  return buckets;
}
