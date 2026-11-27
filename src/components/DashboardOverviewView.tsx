import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  FileBarChart2,
  QrCode,
  Receipt,
  ShoppingCart,
  Smartphone,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { ErpBootstrapPayload } from '../lib/api';
import type { ViewScopeMode } from './ErpShell';

interface DashboardOverviewViewProps {
  data: ErpBootstrapPayload;
  viewMode: ViewScopeMode;
  activeBranchId: string;
  onNavigate: (path: string) => void;
}

const fmt = (n: number) => `৳${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const DashboardOverviewView: React.FC<DashboardOverviewViewProps> = ({
  data,
  viewMode,
  activeBranchId,
  onNavigate,
}) => {
  const isBranchScope = viewMode === 'branch_view';
  const currentBranch = data.branches.find((b) => b.id === activeBranchId);

  const scopedSales = useMemo(
    () =>
      data.posSales.filter(
        (s) => s.status === 'completed' && (!isBranchScope || s.branchId === activeBranchId)
      ),
    [data.posSales, isBranchScope, activeBranchId]
  );

  const scopedDrawers = useMemo(
    () => data.categoryDrawers.filter((d) => !isBranchScope || d.branchId === activeBranchId),
    [data.categoryDrawers, isBranchScope, activeBranchId]
  );

  const scopedCustomers = useMemo(
    () => data.customers.filter((c) => !isBranchScope || c.branchId === activeBranchId),
    [data.customers, isBranchScope, activeBranchId]
  );

  const scopedRefills = useMemo(
    () => data.flexiloadRefills.filter((r) => !isBranchScope || r.branchId === activeBranchId),
    [data.flexiloadRefills, isBranchScope, activeBranchId]
  );

  const scopedTxns = useMemo(
    () => data.unifiedTransactions.filter((t) => !isBranchScope || t.branchId === activeBranchId).slice(0, 8),
    [data.unifiedTransactions, isBranchScope, activeBranchId]
  );

  const totalSales = scopedSales.reduce((sum, s) => sum + s.grandTotal, 0);
  const totalCustomerDue = scopedCustomers.reduce((sum, c) => sum + c.receivableDue, 0);
  const totalDrawerCash = scopedDrawers.reduce((sum, d) => sum + d.cashBalance, 0);
  const totalBankBalance = data.bankAccounts
    .filter((b) => b.status === 'active' && (!isBranchScope || b.branchId === activeBranchId))
    .reduce((sum, b) => sum + b.currentBalance, 0);
  const totalDsrProfit = scopedRefills.reduce((sum, r) => sum + r.dsrCommissionAmount, 0);

  const lowStockProducts = useMemo(() => {
    return data.products.filter((p) => {
      const qty = isBranchScope
        ? p.branchStocks?.[activeBranchId] ?? (p.branchId === activeBranchId ? p.stockQty : 9999)
        : p.stockQty;
      return p.active && qty <= p.reorderLevel;
    });
  }, [data.products, isBranchScope, activeBranchId]);

  const overdueCustomers = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return scopedCustomers
      .filter((c) => c.receivableDue > 0)
      .sort((a, b) => (a.promisedPaymentDate || '9999-12-31').localeCompare(b.promisedPaymentDate || '9999-12-31'))
      .map((c) => ({
        ...c,
        isOverdue: Boolean(c.promisedPaymentDate && c.promisedPaymentDate < today),
      }))
      .slice(0, 5);
  }, [scopedCustomers]);

  const aggregatedDrawers = useMemo(() => {
    const heads = [
      { head: 'product_service', label: 'Product & Service Drawer', accent: 'border-l-teal-600' },
      { head: 'mfs', label: 'MFS & Bangla QR Drawer', accent: 'border-l-indigo-600' },
      { head: 'flexiload', label: 'Flexiload Drawer', accent: 'border-l-amber-600' },
    ] as const;

    return heads.map((h) => {
      const matches = scopedDrawers.filter((d) => d.head === h.head);
      return {
        ...h,
        cashBalance: matches.reduce((s, d) => s + d.cashBalance, 0),
        digitalBalance: matches.reduce((s, d) => s + d.digitalBalance, 0),
        dueOutstanding: matches.reduce((s, d) => s + d.totalDueOutstanding, 0),
        dueCollected: matches.reduce((s, d) => s + d.totalDueCollected, 0),
      };
    });
  }, [scopedDrawers]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
            <Building2 className="w-4 h-4" />
            {isBranchScope ? `Branch View · ${currentBranch?.name || 'Active Branch'}` : `Admin Overview · All ${data.branches.length} Branches`}
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            {data.tenant.branding.businessName} — Daily Operations Hub
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time POS sales, Flexiload DSR profits, Bangla QR settlements, customer dues, and drawer cash balances.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onNavigate('/admin/pos')}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            <ShoppingCart className="w-4 h-4" />
            Open POS Screen
          </button>
          <button
            onClick={() => onNavigate('/admin/credit-due')}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            <CreditCard className="w-4 h-4" />
            Customer Credit &amp; Due
          </button>
          <button
            onClick={() => onNavigate('/admin/flexiload/refills')}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-sm font-semibold rounded-lg transition-colors"
          >
            <Smartphone className="w-4 h-4 text-amber-600" />
            Refill Stock (DSR)
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Sales &amp; Billing</span>
            <Receipt className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 font-mono">{fmt(totalSales)}</div>
          <div className="text-xs text-slate-500 mt-1">{scopedSales.length} completed invoice(s)</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Net Profit (Accounting)</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-2 font-mono">
            {fmt(data.reports.profitAndLoss.netProfit)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Includes {fmt(totalDsrProfit)} Flexiload DSR Commission
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Customer Credit / Due</span>
            <CreditCard className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold text-rose-700 mt-2 font-mono">{fmt(totalCustomerDue)}</div>
          <div className="text-xs text-slate-500 mt-1">
            {scopedCustomers.filter((c) => c.receivableDue > 0).length} customer(s) with balance due
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Cash Drawers + Bank Accounts</span>
            <Wallet className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 font-mono">
            {fmt(totalDrawerCash + totalBankBalance)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Cash {fmt(totalDrawerCash)} · Bank {fmt(totalBankBalance)}
          </div>
        </div>
      </div>

      {/* Category Drawers Row */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
            Category Cash &amp; Float Drawers
          </h2>
          <button
            onClick={() => onNavigate('/admin/drawers')}
            className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
          >
            Manage Drawers <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {aggregatedDrawers.map((d) => (
            <div key={d.head} className={`bg-white border border-slate-200 border-l-4 ${d.accent} rounded-xl p-4`}>
              <div className="text-sm font-bold text-slate-900">{d.label}</div>
              <div className="grid grid-cols-2 gap-3 mt-3 text-xs">
                <div>
                  <div className="text-slate-500">Cash in Drawer</div>
                  <div className="text-base font-bold font-mono text-slate-900 mt-0.5">{fmt(d.cashBalance)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Digital / Float</div>
                  <div className="text-base font-bold font-mono text-indigo-700 mt-0.5">{fmt(d.digitalBalance)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Outstanding Due</div>
                  <div className="font-semibold font-mono text-rose-700">{fmt(d.dueOutstanding)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Due Collected</div>
                  <div className="font-semibold font-mono text-emerald-700">{fmt(d.dueCollected)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Quick Launch + Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Transactions */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900">Recent Transactions</h2>
            <button
              onClick={() => onNavigate('/admin/transactions')}
              className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
            >
              View All Transactions <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                  <th className="pb-2">Reference</th>
                  <th className="pb-2">Summary</th>
                  <th className="pb-2">Destination</th>
                  <th className="pb-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scopedTxns.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400">
                      No transactions recorded yet in this view.
                    </td>
                  </tr>
                ) : (
                  scopedTxns.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                        {t.referenceNo}
                        <div className="text-[11px] font-sans font-normal text-slate-400">{t.date}</div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-800 max-w-xs truncate">{t.summary}</td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600 whitespace-nowrap">{t.paymentDestinationLabel}</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {fmt(t.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Actionable Alerts Panel */}
        <div className="space-y-4">
          {/* Credit Follow-ups */}
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900">Credit &amp; Due Follow-Ups</h3>
              <button
                onClick={() => onNavigate('/admin/credit-due/follow-ups')}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Open Hub
              </button>
            </div>
            <div className="space-y-2.5">
              {overdueCustomers.length === 0 ? (
                <p className="text-xs text-slate-500">All customer dues are settled.</p>
              ) : (
                overdueCustomers.map((c) => (
                  <div key={c.id} className="flex items-center justify-between text-xs border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                    <div className="min-w-0 pr-2">
                      <div className="font-semibold text-slate-800 truncate">{c.name}</div>
                      <div className="text-slate-500">
                        {c.phone} {c.promisedPaymentDate ? `· Promise: ${c.promisedPaymentDate}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-rose-700">{fmt(c.receivableDue)}</div>
                      {c.isOverdue && <span className="text-[10px] font-bold text-rose-600">OVERDUE</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Low Stock Alerts */}
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Low Stock Watch ({lowStockProducts.length})
              </div>
              <button
                onClick={() => onNavigate('/admin/reports/low-stock')}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Report
              </button>
            </div>
            {lowStockProducts.length === 0 ? (
              <p className="text-xs text-emerald-700">All stocked items are above reorder thresholds.</p>
            ) : (
              <div className="space-y-2">
                {lowStockProducts.slice(0, 4).map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 truncate pr-2">{p.name}</span>
                    <span className="font-mono font-bold text-amber-700 shrink-0">
                      {p.stockQty} {p.unit} left
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick Shortcuts */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => onNavigate('/admin/mfs-qr/channels')}
              className="flex items-center gap-2 p-3 bg-white border border-slate-200 hover:border-teal-400 rounded-xl text-left text-xs font-semibold text-slate-800"
            >
              <QrCode className="w-4 h-4 text-teal-600 shrink-0" />
              Bangla QR Channels
            </button>
            <button
              onClick={() => onNavigate('/admin/reports')}
              className="flex items-center gap-2 p-3 bg-white border border-slate-200 hover:border-teal-400 rounded-xl text-left text-xs font-semibold text-slate-800"
            >
              <FileBarChart2 className="w-4 h-4 text-indigo-600 shrink-0" />
              All 20 Reports
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
