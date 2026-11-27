import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Filter, RefreshCw, Search } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import type { UnifiedTransaction, UnifiedTxnType } from '../shared/types';

interface TransactionsViewProps {
  data: ErpBootstrapPayload;
  panelScope: 'all_branches' | 'branch';
  activeBranchId: string;
}

const TXN_TYPE_LABELS: Record<UnifiedTxnType, string> = {
  product_sale: 'Product Sale',
  service_bill: 'Service Bill',
  flexiload: 'Flexiload',
  mfs: 'MFS',
  bangla_qr_receive: 'Received via Bangla QR',
  dar_due: 'Dar / Due',
  due_collection: 'Due Collection',
  bank_cash_transfer: 'Bank / Cash Transfer',
  drawer_transfer: 'Drawer Transfer',
  flexiload_refill: 'Flexiload Stock Refill',
  stock_transfer: 'Branch Stock Transfer',
  supplier_purchase: 'Supplier Purchase',
  supplier_payment: 'Supplier Payment',
  expense: 'Expense',
};

export function TransactionsView({ data, panelScope, activeBranchId }: TransactionsViewProps) {
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [branchFilter, setBranchFilter] = useState(panelScope === 'branch' ? activeBranchId : 'all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [destFilter, setDestFilter] = useState('all');
  const [partyFilter, setPartyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [rows, setRows] = useState<UnifiedTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBranchFilter(panelScope === 'branch' ? activeBranchId : 'all');
  }, [panelScope, activeBranchId]);

  const fetchTransactions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      if (branchFilter !== 'all') qs.set('branchId', branchFilter);
      if (typeFilter !== 'all') qs.set('type', typeFilter);
      if (destFilter !== 'all') qs.set('destination', destFilter);
      if (partyFilter !== 'all') qs.set('partyId', partyFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);

      const res = await apiRequest<{ transactions: UnifiedTransaction[] }>(`/api/erp/transactions?${qs.toString()}`);
      setRows(res.transactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load transactions.');
    } finally {
      setLoading(false);
    }
  }, [search, dateFrom, dateTo, branchFilter, typeFilter, destFilter, partyFilter, statusFilter]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  const summary = useMemo(() => {
    const totalAmount = rows.reduce((s, r) => s + r.amount, 0);
    const totalProfit = rows.reduce((s, r) => s + (r.netProfit || 0), 0);
    const cashCount = rows.filter((r) => r.paymentDestinationType === 'cash_drawer').length;
    const bankCount = rows.filter((r) => r.paymentDestinationType === 'bank_account').length;
    return { totalAmount, totalProfit, cashCount, bankCount };
  }, [rows]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Transaction History</h1>
          <p className="text-xs text-slate-600">
            Search and filter every Product Sale, Service Bill, Flexiload, MFS, Bangla QR Receive, Dar / Due, Due Collection, and Bank Transfer.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchTransactions}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh History
        </button>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Matching Transactions</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{rows.length}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Volume</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{formatBDT(summary.totalAmount)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Cash Drawer / Bank Account</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {summary.cashCount} / {summary.bankCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Commission & QR Profit</div>
          <div className="mt-1 font-mono text-lg font-bold text-teal-800 tabular-nums">{formatBDT(summary.totalProfit)}</div>
        </div>
      </div>

      {/* Comprehensive Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-slate-800">
          <Filter className="h-3.5 w-3.5 text-teal-700" />
          Search & Filters
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              aria-label="Search transactions"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search receipt, reference, customer..."
              className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2"
            />
          </div>

          <select
            aria-label="Filter by Transaction Type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="all">All Transaction Types</option>
            {Object.entries(TXN_TYPE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>{lbl}</option>
            ))}
          </select>

          <select
            aria-label="Filter by Payment Destination"
            value={destFilter}
            onChange={(e) => setDestFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="all">All Cash & Bank Accounts</option>
            <option value="cash_drawer">Cash Drawer</option>
            {data.bankAccounts.map((bk) => (
              <option key={bk.id} value={bk.id}>
                Bank: {bk.bankName} ({bk.accountNumber.slice(-4)})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Branch"
            value={branchFilter}
            disabled={panelScope === 'branch'}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 disabled:bg-slate-100"
          >
            <option value="all">All Branches</option>
            {data.branches.map((br) => (
              <option key={br.id} value={br.id}>{br.name}</option>
            ))}
          </select>

          <div>
            <label htmlFor="txn-from" className="block text-[11px] text-slate-500">From Date</label>
            <input
              id="txn-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
          </div>

          <div>
            <label htmlFor="txn-to" className="block text-[11px] text-slate-500">To Date</label>
            <input
              id="txn-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="mt-0.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
          </div>

          <div>
            <label htmlFor="txn-party" className="block text-[11px] text-slate-500">Customer / Supplier</label>
            <select
              id="txn-party"
              value={partyFilter}
              onChange={(e) => setPartyFilter(e.target.value)}
              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="all">All Customers & Suppliers</option>
              <optgroup label="Customers">
                {data.customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </optgroup>
              <optgroup label="Suppliers">
                {data.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.company}</option>
                ))}
              </optgroup>
            </select>
          </div>

          <div>
            <label htmlFor="txn-status" className="block text-[11px] text-slate-500">Status</label>
            <select
              id="txn-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="disputed">Disputed</option>
              <option value="returned">Returned</option>
            </select>
          </div>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>}

      {/* Transactions Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-4 py-3 font-medium">Date / Ref</th>
                <th className="px-4 py-3 font-medium">Type & Branch</th>
                <th className="px-4 py-3 font-medium">Details</th>
                <th className="px-4 py-3 font-medium">Customer / Party</th>
                <th className="px-4 py-3 font-medium">Cash / Bank Destination</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">Loading transaction history...</td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    No transactions match the current filters.
                  </td>
                </tr>
              ) : (
                rows.map((txn) => (
                  <tr key={txn.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">{txn.referenceNo}</div>
                      <div className="font-mono text-[11px] text-slate-500">{txn.date}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-800">{TXN_TYPE_LABELS[txn.type] || txn.type}</div>
                      <div className="text-[11px] text-slate-500">{txn.branchName}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-700 max-w-xs">
                      <div className="truncate" title={txn.summary}>{txn.summary}</div>
                      {txn.netProfit !== undefined && txn.netProfit !== 0 && (
                        <div className="text-[11px] text-teal-800 font-mono">
                          Your Profit: {formatBDT(txn.netProfit)}
                          {txn.bankMdr ? ` (MDR ${formatBDT(txn.bankMdr)})` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{txn.partyName || 'Walk-in'}</td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{txn.paymentDestinationLabel}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatBDT(txn.amount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`font-semibold capitalize ${
                          txn.status === 'completed'
                            ? 'text-teal-700'
                            : txn.status === 'pending'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        {txn.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
