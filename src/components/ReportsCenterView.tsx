import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileBarChart2,
  Printer,
} from 'lucide-react';
import type { ErpBootstrapPayload } from '../lib/api';
import { calculateHeadWiseProfitSummary } from '../shared/commissionEngine';

interface ReportsCenterViewProps {
  data: ErpBootstrapPayload;
  activePath: string;
  onNavigate: (path: string) => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const fmt = (n: number) => `৳${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Neutralize spreadsheet formula injection characters (=, +, -, @, tab, CR) */
function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface ReportDef {
  slug: string;
  title: string;
  group: string;
  description: string;
}

const ALL_REPORTS: ReportDef[] = [
  { slug: 'daily-summary', title: 'Daily Summary Report', group: 'Sales & Profit', description: 'Day-by-day sales, collections, expenses, and net cash position.' },
  { slug: 'sales', title: 'Sales Report', group: 'Sales & Profit', description: 'Invoice-wise POS sales with discount, VAT, and payment channel breakdown.' },
  { slug: 'profit', title: 'Profit Report', group: 'Sales & Profit', description: 'Gross margin, Flexiload DSR commissions, Bangla QR profits, and operating net profit.' },
  { slug: 'due', title: 'Customer Due Report', group: 'Credit & Due', description: 'All customers with outstanding balances and promised payment dates.' },
  { slug: 'due-collection', title: 'Due Collection Report', group: 'Credit & Due', description: 'Head-wise due collection history routed to Cash Drawer or Bank Account.' },
  { slug: 'purchases', title: 'Purchase Report', group: 'Inventory & Purchases', description: 'Supplier stock purchases with weighted average cost impact.' },
  { slug: 'supplier-due', title: 'Supplier Due Report', group: 'Inventory & Purchases', description: 'Outstanding payables and advances across all suppliers.' },
  { slug: 'stock', title: 'Stock Valuation Report', group: 'Inventory & Purchases', description: 'Current inventory quantities, cost prices, selling prices, and total stock value.' },
  { slug: 'low-stock', title: 'Low Stock Alert Report', group: 'Inventory & Purchases', description: 'Products at or below reorder threshold requiring immediate replenishment.' },
  { slug: 'flexiload', title: 'Flexiload & DSR Profit Report', group: 'Flexiload, MFS & Drawers', description: 'Operator-wise refill volume, DSR commission net profit, and live float balances.' },
  { slug: 'mfs-qr', title: 'MFS & Bangla QR Report', group: 'Flexiload, MFS & Drawers', description: 'bKash/Nagad/Rocket activity plus Bangla QR Charge vs Bank MDR profit splits.' },
  { slug: 'cash-bank', title: 'Cash & Bank Report', group: 'Flexiload, MFS & Drawers', description: 'All bank account balances, deposits, withdrawals, and Bangla QR settlements.' },
  { slug: 'drawer', title: 'Drawer Summary Report', group: 'Flexiload, MFS & Drawers', description: 'Branch & category-wise drawer cash, digital float, dues, and check variances.' },
  { slug: 'expense', title: 'Expense Report', group: 'Operations', description: 'Operating expenses by category, payment channel, and date.' },
  { slug: 'staff', title: 'Staff & User Activity Report', group: 'Operations', description: 'Staff directory, assigned branch/roles, and sales recorded per user.' },
  { slug: 'profit-loss', title: 'Profit & Loss Statement', group: 'Financial Statements', description: 'Accrual income statement compiled from balanced Double-Entry Journals.' },
  { slug: 'balance-sheet', title: 'Balance Sheet', group: 'Financial Statements', description: 'Assets vs Liabilities + Equity verification from the live Chart of Accounts.' },
  { slug: 'trial-balance', title: 'Trial Balance', group: 'Financial Statements', description: 'Complete account-wise Debit & Credit totals verifying accounting equilibrium.' },
  { slug: 'day-book', title: 'Day Book (Journal Register)', group: 'Financial Statements', description: 'Chronological double-entry journal vouchers with narrations.' },
  { slug: 'tax', title: 'Tax / VAT Report', group: 'Financial Statements', description: 'Collected output VAT on retail/service invoices.' },
];

export const ReportsCenterView: React.FC<ReportsCenterViewProps> = ({
  data,
  activePath,
  onNavigate,
  onToast,
}) => {
  const [branchFilter, setBranchFilter] = useState('all');
  const [datePreset, setDatePreset] = useState<'all' | 'today' | 'month'>('all');

  const slug = activePath === '/admin/reports' ? '' : activePath.replace('/admin/reports/', '');
  const activeReport = ALL_REPORTS.find((r) => r.slug === slug);

  const today = new Date().toISOString().slice(0, 10);
  const monthPrefix = today.slice(0, 7);

  const matchDate = (d: string) => {
    if (datePreset === 'today') return d.slice(0, 10) === today;
    if (datePreset === 'month') return d.slice(0, 7) === monthPrefix;
    return true;
  };
  const matchBranch = (bId?: string) => branchFilter === 'all' || !bId || bId === branchFilter;

  const headWiseProfit = useMemo(() => {
    return calculateHeadWiseProfitSummary({
      posSales: data.posSales.filter((s) => matchDate(s.createdAt) && matchBranch(s.branchId)),
      mfsTransactions: data.mfsTransactions.filter((m) => matchDate(m.createdAt) && matchBranch(m.branchId)),
      flexiloadRefills: data.flexiloadRefills.filter((r) => matchDate(r.createdAt) && matchBranch(r.branchId)),
      expenses: data.expenses.filter((e) => matchDate(e.date) && matchBranch(e.branchId)),
    });
  }, [data.posSales, data.mfsTransactions, data.flexiloadRefills, data.expenses, branchFilter, datePreset]);

  const reportPayload = useMemo(() => {
    if (!activeReport) return null;

    const branchName = (id: string) => data.branches.find((b) => b.id === id)?.name || 'Main Branch';

    switch (activeReport.slug) {
      case 'daily-summary': {
        const txns = data.unifiedTransactions.filter((t) => matchDate(t.date) && matchBranch(t.branchId));
        const byDate = new Map<string, { sales: number; dueAdded: number; collected: number; expenses: number; dsrProfit: number }>();
        for (const t of txns) {
          const entry = byDate.get(t.date) || { sales: 0, dueAdded: 0, collected: 0, expenses: 0, dsrProfit: 0 };
          if (t.type === 'product_sale' || t.type === 'service_bill' || t.type === 'bangla_qr_receive') entry.sales += t.amount;
          if (t.type === 'dar_due') entry.dueAdded += t.amount;
          if (t.type === 'due_collection') entry.collected += t.amount;
          if (t.type === 'expense') entry.expenses += t.amount;
          if (t.type === 'flexiload_refill') entry.dsrProfit += t.netProfit || 0;
          byDate.set(t.date, entry);
        }
        const rows = Array.from(byDate.entries()).map(([date, v]) => [
          date,
          fmt(v.sales),
          fmt(v.collected),
          fmt(v.dueAdded),
          fmt(v.dsrProfit),
          fmt(v.expenses),
        ]);
        return {
          kpis: [
            { label: 'Transactions Analyzed', value: String(txns.length) },
            { label: 'Total Sales & QR', value: fmt(Array.from(byDate.values()).reduce((s, x) => s + x.sales, 0)) },
            { label: 'Total Due Collected', value: fmt(Array.from(byDate.values()).reduce((s, x) => s + x.collected, 0)) },
            { label: 'DSR Commission Profit', value: fmt(Array.from(byDate.values()).reduce((s, x) => s + x.dsrProfit, 0)) },
          ],
          headers: ['Date', 'Sales & QR', 'Due Collected', 'Credit Added', 'DSR Profit', 'Expenses'],
          rows,
        };
      }
      case 'sales': {
        const sales = data.posSales.filter((s) => matchDate(s.createdAt) && matchBranch(s.branchId));
        return {
          kpis: [
            { label: 'Total Invoices', value: String(sales.length) },
            { label: 'Gross Sales', value: fmt(sales.reduce((sum, s) => sum + s.grandTotal, 0)) },
            { label: 'Total Discounts', value: fmt(sales.reduce((sum, s) => sum + s.discountAmount, 0)) },
            { label: 'Cash Collected', value: fmt(sales.reduce((sum, s) => sum + s.payment.cash, 0)) },
          ],
          headers: ['Invoice #', 'Date', 'Branch', 'Customer', 'Discount', 'Grand Total', 'Status'],
          rows: sales.map((s) => [s.invoiceNo, s.createdAt.slice(0, 10), branchName(s.branchId), s.customerName, fmt(s.discountAmount), fmt(s.grandTotal), s.status]),
        };
      }
      case 'profit': {
        const pnl = data.reports.profitAndLoss;
        return {
          kpis: [
            { label: 'Gross Profit (All Heads)', value: fmt(headWiseProfit.grossCombinedProfit) },
            { label: 'Flexiload Tip + Campaign Bonus', value: fmt(headWiseProfit.flexiloadExtraTip + headWiseProfit.flexiloadCampaignBonus) },
            { label: 'Operating Expenses', value: fmt(headWiseProfit.operatingExpenses) },
            { label: 'Net Business Profit', value: fmt(headWiseProfit.netBusinessProfit) },
          ],
          headers: ['Account Code', 'Income / Expense Head', 'Type', 'Amount'],
          rows: [
            ...pnl.incomeRows.map((l) => [l.accountCode, l.accountName, 'Income', fmt(l.amount)]),
            ...pnl.expenseRows.map((l) => [l.accountCode, l.accountName, 'Expense', fmt(l.amount)]),
          ],
        };
      }
      case 'due': {
        const list = data.customers.filter((c) => c.receivableDue > 0 && matchBranch(c.branchId));
        return {
          kpis: [
            { label: 'Customers with Due', value: String(list.length) },
            { label: 'Total Outstanding Due', value: fmt(list.reduce((s, c) => s + c.receivableDue, 0)) },
            { label: 'Credit Limit Exposure', value: fmt(list.reduce((s, c) => s + c.creditLimit, 0)) },
            { label: 'Advance (Pawna)', value: fmt(data.customers.reduce((s, c) => s + c.payableAdvance, 0)) },
          ],
          headers: ['Customer', 'Phone', 'Group', 'Promised Date', 'Credit Limit', 'Total Due'],
          rows: list.map((c) => [c.name, c.phone, c.groupName || 'Standard', c.promisedPaymentDate || '—', fmt(c.creditLimit), fmt(c.receivableDue)]),
        };
      }
      case 'due-collection': {
        const list = data.unifiedTransactions.filter((t) => t.type === 'due_collection' && matchDate(t.date) && matchBranch(t.branchId));
        return {
          kpis: [
            { label: 'Collections Logged', value: String(list.length) },
            { label: 'Total Collected', value: fmt(list.reduce((s, t) => s + t.amount, 0)) },
            { label: 'Cash Drawer', value: fmt(list.filter((t) => t.paymentDestinationType === 'cash_drawer').reduce((s, t) => s + t.amount, 0)) },
            { label: 'Bank Account', value: fmt(list.filter((t) => t.paymentDestinationType === 'bank_account').reduce((s, t) => s + t.amount, 0)) },
          ],
          headers: ['Date', 'Ref #', 'Customer', 'Drawer Head', 'Destination', 'Amount'],
          rows: list.map((t) => [t.date, t.referenceNo, t.partyName || '—', t.drawerHead || 'product_service', t.paymentDestinationLabel, fmt(t.amount)]),
        };
      }
      case 'purchases': {
        const moves = data.stockMovements.filter((m) => m.type === 'purchase' && matchDate(m.createdAt) && matchBranch(m.branchId));
        return {
          kpis: [
            { label: 'Purchase Entries', value: String(moves.length) },
            { label: 'Units Purchased', value: String(moves.reduce((s, m) => s + m.qtyDelta, 0)) },
            { label: 'Total Cost Value', value: fmt(moves.reduce((s, m) => s + m.qtyDelta * m.unitCost, 0)) },
            { label: 'Active Suppliers', value: String(data.suppliers.length) },
          ],
          headers: ['Date', 'Ref #', 'Product', 'Qty', 'Unit Cost', 'Total Bill', 'Note'],
          rows: moves.map((m) => [m.createdAt.slice(0, 10), m.referenceNo, m.productName, m.qtyDelta, fmt(m.unitCost), fmt(m.qtyDelta * m.unitCost), m.note]),
        };
      }
      case 'supplier-due': {
        const list = data.suppliers.filter((s) => matchBranch(s.branchId));
        return {
          kpis: [
            { label: 'Total Suppliers', value: String(list.length) },
            { label: 'Total Supplier Due', value: fmt(list.reduce((s, x) => s + x.payableBalance, 0)) },
            { label: 'Supplier Advances', value: fmt(list.reduce((s, x) => s + x.advanceBalance, 0)) },
            { label: 'Net Payable', value: fmt(list.reduce((s, x) => s + x.payableBalance - x.advanceBalance, 0)) },
          ],
          headers: ['Supplier Company', 'Contact', 'Phone', 'Payable Due', 'Advance Paid'],
          rows: list.map((s) => [s.company, s.name, s.phone, fmt(s.payableBalance), fmt(s.advanceBalance)]),
        };
      }
      case 'stock': {
        const prods = data.products.filter((p) => matchBranch(p.branchId));
        const totalCostVal = prods.reduce((s, p) => s + p.stockQty * p.costPrice, 0);
        const totalRetailVal = prods.reduce((s, p) => s + p.stockQty * p.sellingPrice, 0);
        return {
          kpis: [
            { label: 'Total SKUs', value: String(prods.length) },
            { label: 'Total Units in Stock', value: String(prods.reduce((s, p) => s + p.stockQty, 0)) },
            { label: 'Stock Cost Value (WAC)', value: fmt(totalCostVal) },
            { label: 'Potential Retail Value', value: fmt(totalRetailVal) },
          ],
          headers: ['SKU', 'Product', 'Category', 'Qty', 'WAC Cost', 'Sell Price', 'Stock Value'],
          rows: prods.map((p) => [p.sku, p.name, p.category, `${p.stockQty} ${p.unit}`, fmt(p.costPrice), fmt(p.sellingPrice), fmt(p.stockQty * p.costPrice)]),
        };
      }
      case 'low-stock': {
        const prods = data.products.filter((p) => p.stockQty <= p.reorderLevel && matchBranch(p.branchId));
        return {
          kpis: [
            { label: 'Low Stock Items', value: String(prods.length) },
            { label: 'Out of Stock', value: String(prods.filter((p) => p.stockQty === 0).length) },
            { label: 'Restock Estimate', value: fmt(prods.reduce((s, p) => s + Math.max(5, p.reorderLevel * 2 - p.stockQty) * p.costPrice, 0)) },
            { label: 'Catalog Total', value: String(data.products.length) },
          ],
          headers: ['SKU', 'Product', 'Current Qty', 'Reorder Level', 'Unit Cost'],
          rows: prods.map((p) => [p.sku, p.name, `${p.stockQty} ${p.unit}`, p.reorderLevel, fmt(p.costPrice)]),
        };
      }
      case 'flexiload': {
        const ops = data.mfsOperators.filter((o) => o.category === 'flexiload' && matchBranch(o.branchId));
        const refills = data.flexiloadRefills.filter((r) => matchDate(r.createdAt) && matchBranch(r.branchId));
        const sales = data.posSales.filter((s) => matchDate(s.createdAt) && matchBranch(s.branchId));
        const summary = calculateHeadWiseProfitSummary({
          posSales: sales,
          mfsTransactions: [],
          flexiloadRefills: refills,
          expenses: [],
        });
        const totalFlexiProfit =
          summary.flexiloadBaseCommission +
          summary.flexiloadDsrRefillCommission +
          summary.flexiloadExtraTip +
          summary.flexiloadCampaignBonus;
        return {
          kpis: [
            { label: 'Base + DSR Commission', value: fmt(summary.flexiloadBaseCommission + summary.flexiloadDsrRefillCommission) },
            { label: 'Extra Tip / Change Profit', value: fmt(summary.flexiloadExtraTip) },
            { label: 'Campaign / Promo Bonus', value: fmt(summary.flexiloadCampaignBonus) },
            { label: 'Total Flexiload Net Profit', value: fmt(totalFlexiProfit) },
          ],
          headers: ['Date', 'Operator', 'Refill Paid', 'DSR Rate', 'DSR Net Profit', 'Total Float Added', 'Source'],
          rows: [
            ['SUMMARY', 'POS Base Operator Commission', '—', 'Auto', fmt(summary.flexiloadBaseCommission), '—', 'POS Flexiload'],
            ['SUMMARY', 'POS Customer Extra Tip / Change', '—', 'Rounding', fmt(summary.flexiloadExtraTip), '—', 'POS Flexiload'],
            ['SUMMARY', 'POS Company Campaign Bonus', '—', 'Promo', fmt(summary.flexiloadCampaignBonus), '—', 'POS Flexiload'],
            ...refills.map((r) => [
              r.createdAt.slice(0, 10),
              `${r.operatorName} (DSR Refill · Live Float ${fmt(ops.find((o) => o.id === r.operatorId)?.floatBalance || 0)})`,
              fmt(r.refillAmount),
              `${r.dsrCommissionRate}${r.dsrCommissionType === 'percent' ? '%' : ' /1k'}`,
              fmt(r.dsrCommissionAmount),
              fmt(r.totalFloatAdded),
              r.bankLabel || 'Cash Drawer',
            ]),
          ],
        };
      }
      case 'mfs-qr': {
        const txns = data.mfsTransactions.filter((m) => matchDate(m.createdAt) && matchBranch(m.branchId));
        return {
          kpis: [
            { label: 'MFS & QR Txns', value: String(txns.length) },
            { label: 'Total Volume', value: fmt(txns.reduce((s, m) => s + m.amount, 0)) },
            { label: 'Bangla QR Net Profit', value: fmt(txns.filter((m) => m.category === 'bangla_qr').reduce((s, m) => s + (m.netProfit || 0), 0)) },
            { label: 'Total Bank MDR', value: fmt(txns.reduce((s, m) => s + (m.bankMdr || 0), 0)) },
          ],
          headers: ['Ref #', 'Operator / Channel', 'Target', 'Amount', 'Customer Charge', 'Bank MDR', 'Net Profit'],
          rows: txns.map((m) => [m.referenceId, m.operatorName, m.targetNumber, fmt(m.amount), fmt(m.customerCharge || 0), fmt(m.bankMdr || 0), fmt(m.netProfit ?? m.commissionOrFee)]),
        };
      }
      case 'cash-bank': {
        const banks = data.bankAccounts.filter((b) => matchBranch(b.branchId));
        return {
          kpis: [
            { label: 'Bank Accounts', value: String(banks.length) },
            { label: 'Total Bank Balance', value: fmt(banks.reduce((s, b) => s + b.currentBalance, 0)) },
            { label: 'Total Drawer Cash', value: fmt(data.categoryDrawers.reduce((s, d) => s + d.cashBalance, 0)) },
            { label: 'Bank Transactions', value: String(data.bankTransactions.length) },
          ],
          headers: ['Bank Name', 'Account Title', 'Account Number', 'Opening Balance', 'Current Balance', 'Status'],
          rows: banks.map((b) => [b.bankName, b.accountTitle, b.accountNumber, fmt(b.openingBalance), fmt(b.currentBalance), b.status]),
        };
      }
      case 'drawer': {
        const drawers = data.categoryDrawers.filter((d) => matchBranch(d.branchId));
        return {
          kpis: [
            { label: 'Active Drawers', value: String(drawers.length) },
            { label: 'Total Cash Balance', value: fmt(drawers.reduce((s, d) => s + d.cashBalance, 0)) },
            { label: 'Total Digital Float', value: fmt(drawers.reduce((s, d) => s + d.digitalBalance, 0)) },
            { label: 'Outstanding Dues', value: fmt(drawers.reduce((s, d) => s + d.totalDueOutstanding, 0)) },
          ],
          headers: ['Branch', 'Drawer', 'Cash Balance', 'Digital / Float', 'Due Outstanding', 'Due Collected'],
          rows: drawers.map((d) => [branchName(d.branchId), d.label, fmt(d.cashBalance), fmt(d.digitalBalance), fmt(d.totalDueOutstanding), fmt(d.totalDueCollected)]),
        };
      }
      case 'expense': {
        const list = data.expenses.filter((e) => matchDate(e.date) && matchBranch(e.branchId));
        return {
          kpis: [
            { label: 'Expense Entries', value: String(list.length) },
            { label: 'Total Operating Expense', value: fmt(list.reduce((s, e) => s + e.amount, 0)) },
            { label: 'Paid via Cash', value: fmt(list.filter((e) => e.paymentMethod === 'cash').reduce((s, e) => s + e.amount, 0)) },
            { label: 'Paid via Bank', value: fmt(list.filter((e) => e.paymentMethod === 'bank').reduce((s, e) => s + e.amount, 0)) },
          ],
          headers: ['Date', 'Branch', 'Category', 'Payment Channel', 'Amount', 'Note'],
          rows: list.map((e) => [e.date, branchName(e.branchId), e.category, e.paymentMethod.toUpperCase(), fmt(e.amount), e.note]),
        };
      }
      case 'staff': {
        return {
          kpis: [
            { label: 'Total Users', value: String(data.users.length) },
            { label: 'Active Users', value: String(data.users.filter((s) => s.status === 'active').length) },
            { label: 'Custom Roles', value: String(data.roles.length) },
            { label: 'Branches Covered', value: String(data.branches.length) },
          ],
          headers: ['User Name', 'Email', 'Phone', 'Role', 'Branch', 'Status'],
          rows: data.users.map((u) => [
            u.name,
            u.email,
            u.phone || '—',
            data.roles.find((r) => r.id === u.roleId)?.name || 'Staff',
            u.branchId ? branchName(u.branchId) : 'All Branches',
            u.status,
          ]),
        };
      }
      case 'profit-loss': {
        const pnl = data.reports.profitAndLoss;
        return {
          kpis: [
            { label: 'Total Income', value: fmt(pnl.totalIncome) },
            { label: 'Total Expense', value: fmt(pnl.totalExpense) },
            { label: 'Net Profit / (Loss)', value: fmt(pnl.netProfit) },
            { label: 'Profit Margin', value: pnl.totalIncome > 0 ? `${((pnl.netProfit / pnl.totalIncome) * 100).toFixed(1)}%` : '0%' },
          ],
          headers: ['Code', 'Ledger Account', 'Section', 'Balance'],
          rows: [
            ...pnl.incomeRows.map((l) => [l.accountCode, l.accountName, 'Revenue / Income', fmt(l.amount)]),
            ...pnl.expenseRows.map((l) => [l.accountCode, l.accountName, 'COGS & Operating Expense', fmt(l.amount)]),
          ],
        };
      }
      case 'balance-sheet': {
        const bs = data.reports.balanceSheet;
        return {
          kpis: [
            { label: 'Total Assets', value: fmt(bs.totalAssets) },
            { label: 'Total Liabilities', value: fmt(bs.totalLiabilities) },
            { label: 'Total Equity + Retained', value: fmt(bs.totalEquity + bs.retainedEarnings) },
            { label: 'Status', value: bs.isBalanced ? 'BALANCED (Dr = Cr)' : 'OUT OF BALANCE' },
          ],
          headers: ['Code', 'Account', 'Category', 'Amount'],
          rows: [
            ...bs.assets.map((a) => [a.accountCode, a.accountName, 'Asset', fmt(a.amount)]),
            ...bs.liabilities.map((l) => [l.accountCode, l.accountName, 'Liability', fmt(l.amount)]),
            ...bs.equity.map((e) => [e.accountCode, e.accountName, 'Equity', fmt(e.amount)]),
            ['3999', 'Current Period Net Profit (Retained)', 'Equity', fmt(bs.retainedEarnings)],
          ],
        };
      }
      case 'trial-balance': {
        const tb = data.reports.trialBalance;
        return {
          kpis: [
            { label: 'Total Debit', value: fmt(tb.totalDebit) },
            { label: 'Total Credit', value: fmt(tb.totalCredit) },
            { label: 'Accounts Listed', value: String(tb.rows.length) },
            { label: 'Equilibrium', value: tb.isBalanced ? 'BALANCED' : 'VARIANCE' },
          ],
          headers: ['Code', 'Account Name', 'Type', 'Debit', 'Credit'],
          rows: tb.rows.map((r) => [r.accountCode, r.accountName, r.accountType, fmt(r.debitBalance), fmt(r.creditBalance)]),
        };
      }
      case 'day-book': {
        const vouchers = data.journalVouchers.filter((v) => matchDate(v.date) && matchBranch(v.branchId));
        return {
          kpis: [
            { label: 'Journal Vouchers', value: String(vouchers.length) },
            { label: 'Total Debit Volume', value: fmt(vouchers.reduce((s, v) => s + v.totalDebit, 0)) },
            { label: 'Total Credit Volume', value: fmt(vouchers.reduce((s, v) => s + v.totalCredit, 0)) },
            { label: 'Reversed Vouchers', value: String(vouchers.filter((v) => v.status === 'reversed').length) },
          ],
          headers: ['Voucher #', 'Date', 'Type', 'Narration', 'Debit', 'Credit', 'Status'],
          rows: vouchers.map((v) => [v.voucherNo, v.date, v.voucherType, v.narration, fmt(v.totalDebit), fmt(v.totalCredit), v.status]),
        };
      }
      case 'tax': {
        const sales = data.posSales.filter((s) => matchDate(s.createdAt) && matchBranch(s.branchId));
        return {
          kpis: [
            { label: 'Configured VAT Rate', value: `${data.tenant.branding.vatRatePercent || 0}%` },
            { label: 'Taxable Invoices', value: String(sales.length) },
            { label: 'Total Output VAT', value: fmt(sales.reduce((s, x) => s + x.vatAmount, 0)) },
            { label: 'Net Invoiced Sales', value: fmt(sales.reduce((s, x) => s + x.grandTotal, 0)) },
          ],
          headers: ['Invoice #', 'Date', 'Customer', 'Subtotal', 'VAT Amount', 'Grand Total'],
          rows: sales.map((s) => [s.invoiceNo, s.createdAt.slice(0, 10), s.customerName, fmt(s.subtotal), fmt(s.vatAmount), fmt(s.grandTotal)]),
        };
      }
      default:
        return null;
    }
  }, [activeReport, data, branchFilter, datePreset, headWiseProfit]);

  // Hub View (/admin/reports)
  if (!activeReport || !reportPayload) {
    const groups = Array.from(new Set(ALL_REPORTS.map((r) => r.group)));
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
            <FileBarChart2 className="w-4 h-4" />
            All-In-One Business &amp; Accounting Reports Center
          </div>
          <h1 className="text-xl font-bold text-slate-900 mt-1">20 Ready-to-Export Business &amp; Financial Reports</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Every report supports live date &amp; branch filters, direct printing, and CSV export.
          </p>
        </div>

        {groups.map((grp) => (
          <div key={grp} className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">{grp}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {ALL_REPORTS.filter((r) => r.group === grp).map((rep) => (
                <button
                  key={rep.slug}
                  onClick={() => onNavigate(`/admin/reports/${rep.slug}`)}
                  className="bg-white border border-slate-200 hover:border-teal-500 rounded-xl p-4 text-left transition-all group"
                >
                  <div className="text-sm font-bold text-slate-900 group-hover:text-teal-700">{rep.title}</div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{rep.description}</p>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  // Drill-down Report View
  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <button
              onClick={() => onNavigate('/admin/reports')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to All Reports
            </button>
            <h1 className="text-xl font-bold text-slate-900">{activeReport.title}</h1>
            <p className="text-xs text-slate-500 mt-0.5">{activeReport.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as 'all' | 'today' | 'month')}
              className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="month">This Month</option>
            </select>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Branches</option>
              {data.branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <button
              onClick={() => {
                downloadCsv(`${activeReport.slug}-report.csv`, reportPayload.headers, reportPayload.rows);
                onToast(`Exported ${activeReport.title} to CSV.`);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>
        </div>
      </div>

      {/* Report KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {reportPayload.kpis.map((k) => (
          <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500">{k.label}</div>
            <div className="text-lg font-bold font-mono text-slate-900 mt-1">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Head-Wise Profit Breakdown (Profit Report Only) */}
      {activeReport.slug === 'profit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Profit Breakdown by Head / Source
              </h2>
              <p className="text-xs text-slate-500">
                Clear everyday profit split across Retail Products, Services, Flexiload (Base + DSR + Extra Tip / Change + Campaign Bonus), MFS, and Bangla QR.
              </p>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500">Net Business Profit</div>
              <div className={`font-mono text-base font-bold ${headWiseProfit.netBusinessProfit >= 0 ? 'text-teal-800' : 'text-red-700'}`}>
                {fmt(headWiseProfit.netBusinessProfit)}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="pb-2 font-semibold">Profit Source / Head</th>
                  <th className="pb-2 font-semibold">Category</th>
                  <th className="pb-2 font-semibold text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  { label: 'Retail Products Gross Margin', cat: 'Product Sales', amount: headWiseProfit.productProfit, positive: true },
                  { label: 'Services Net Profit (after Technician Commission)', cat: 'Services', amount: headWiseProfit.serviceNetProfit, positive: true },
                  { label: 'Flexiload Base Recharge Commission', cat: 'Flexiload', amount: headWiseProfit.flexiloadBaseCommission, positive: true },
                  { label: 'Flexiload DSR Refill Commission', cat: 'Flexiload', amount: headWiseProfit.flexiloadDsrRefillCommission, positive: true },
                  { label: 'Flexiload Extra Tip / Change Profit', cat: 'Flexiload', amount: headWiseProfit.flexiloadExtraTip, positive: true },
                  { label: 'Flexiload Campaign Bonus Profit', cat: 'Flexiload', amount: headWiseProfit.flexiloadCampaignBonus, positive: true },
                  { label: 'MFS Agent Commission', cat: 'MFS', amount: headWiseProfit.mfsCommissionProfit, positive: true },
                  { label: 'Bangla QR Net Profit (Customer Charge − Bank MDR)', cat: 'Bangla QR', amount: headWiseProfit.banglaQrNetProfit, positive: true },
                  { label: 'Total Operating Expenses & Payroll', cat: 'Operating Expenses', amount: -headWiseProfit.operatingExpenses, positive: false },
                ].map((item) => (
                  <tr key={item.label} className="hover:bg-slate-50">
                    <td className="py-2 font-medium text-slate-900">{item.label}</td>
                    <td className="py-2 text-slate-500">{item.cat}</td>
                    <td className={`py-2 text-right font-mono font-semibold tabular-nums ${item.positive ? 'text-teal-800' : 'text-red-700'}`}>
                      {item.amount < 0 ? `-${fmt(Math.abs(item.amount))}` : fmt(item.amount)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-bold">
                  <td className="py-2.5 px-2 text-slate-900" colSpan={2}>
                    Net Business Profit (All Heads − Operating Expenses)
                  </td>
                  <td className={`py-2.5 px-2 text-right font-mono text-sm tabular-nums ${headWiseProfit.netBusinessProfit >= 0 ? 'text-teal-800' : 'text-red-700'}`}>
                    {fmt(headWiseProfit.netBusinessProfit)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Report Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                {reportPayload.headers.map((h) => (
                  <th key={h} className="pb-2.5 pr-4 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportPayload.rows.length === 0 ? (
                <tr>
                  <td colSpan={reportPayload.headers.length} className="py-8 text-center text-slate-400">
                    No records match the selected filter criteria.
                  </td>
                </tr>
              ) : (
                reportPayload.rows.map((row: Array<string | number>, idx: number) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {row.map((cell: string | number, ci: number) => (
                      <td key={ci} className="py-2.5 pr-4 text-slate-800 whitespace-nowrap">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
