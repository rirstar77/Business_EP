import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, ClipboardCheck, Layers, Wallet } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { normalizeDrawerDues } from '../shared/commissionEngine';
import type { DrawerHead } from '../shared/types';

interface DrawersViewProps {
  data: ErpBootstrapPayload;
  panelScope: 'all_branches' | 'branch';
  activeBranchId: string;
  initialTab?: 'drawers' | 'check' | 'transfers';
  onRefresh: () => Promise<void>;
}

const HEAD_LABELS: Record<DrawerHead, string> = {
  product_service: 'Product & Service Drawer',
  mfs: 'MFS & Bangla QR Drawer',
  flexiload: 'Flexiload Drawer',
};

export function DrawersView({ data, panelScope, activeBranchId, initialTab = 'drawers', onRefresh }: DrawersViewProps) {
  const [subTab, setSubTab] = useState<'drawers' | 'check' | 'transfers'>(initialTab);
  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const [customerId, setCustomerId] = useState(data.customers[0]?.id || '');
  const [drawerHead, setDrawerHead] = useState<DrawerHead>('product_service');
  const [amount, setAmount] = useState('');
  const [destType, setDestType] = useState<'cash_drawer' | 'bank_account'>('cash_drawer');
  const [bankAccountId, setBankAccountId] = useState(data.bankAccounts[0]?.id || '');
  const [note, setNote] = useState('');

  // Drawer Transfer state
  const [trFrom, setTrFrom] = useState<DrawerHead>('product_service');
  const [trToType, setTrToType] = useState<'drawer' | 'bank_account'>('bank_account');
  const [trToHead, setTrToHead] = useState<DrawerHead>('flexiload');
  const [trToBank, setTrToBank] = useState(data.bankAccounts[0]?.id || '');
  const [trAmount, setTrAmount] = useState('');
  const [trNote, setTrNote] = useState('');

  // Drawer Check state
  const [chkHead, setChkHead] = useState<DrawerHead>('product_service');
  const [chkType, setChkType] = useState<'opening' | 'closing'>('closing');
  const [chkActual, setChkActual] = useState('');
  const [chkNote, setChkNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const branchById = useMemo(() => new Map(data.branches.map((b) => [b.id, b])), [data.branches]);

  const scopedDrawers = useMemo(() => {
    if (panelScope === 'all_branches') return data.categoryDrawers;
    return data.categoryDrawers.filter((d) => d.branchId === activeBranchId);
  }, [data.categoryDrawers, panelScope, activeBranchId]);

  const headTotals = useMemo(() => {
    const totals: Record<DrawerHead, { cash: number; digital: number; due: number; collected: number }> = {
      product_service: { cash: 0, digital: 0, due: 0, collected: 0 },
      mfs: { cash: 0, digital: 0, due: 0, collected: 0 },
      flexiload: { cash: 0, digital: 0, due: 0, collected: 0 },
    };
    for (const d of scopedDrawers) {
      totals[d.head].cash += d.cashBalance;
      totals[d.head].digital += d.digitalBalance;
      totals[d.head].due += d.totalDueOutstanding;
      totals[d.head].collected += d.totalDueCollected;
    }
    return totals;
  }, [scopedDrawers]);

  const selectedCustomer = useMemo(
    () => data.customers.find((c) => c.id === customerId),
    [data.customers, customerId]
  );

  async function handleCollectDue(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/erp/drawers/due-collection', {
        method: 'POST',
        body: {
          customerId,
          drawerHead,
          amount: Number(amount) || 0,
          destinationType: destType,
          bankAccountId: destType === 'bank_account' ? bankAccountId : undefined,
          note: note || `Due Collection under ${HEAD_LABELS[drawerHead]}`,
          branchId: activeBranchId,
        },
      });
      setAmount('');
      setNote('');
      setNotice(`Due Collection recorded under ${HEAD_LABELS[drawerHead]} and posted to Accounting.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record Due Collection.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDrawerTransfer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/erp/drawers/transfer', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          fromHead: trFrom,
          toType: trToType,
          toHead: trToType === 'drawer' ? trToHead : undefined,
          toBankAccountId: trToType === 'bank_account' ? trToBank : undefined,
          amount: Number(trAmount) || 0,
          note: trNote || 'Drawer cash transfer',
          branchId: activeBranchId,
        },
      });
      setTrAmount('');
      setTrNote('');
      setNotice('Drawer transfer completed and posted.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transfer drawer cash.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDrawerCheck(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/erp/drawers/check', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          drawerHead: chkHead,
          checkType: chkType,
          actualCash: Number(chkActual) || 0,
          note: chkNote,
          branchId: activeBranchId,
        },
      });
      setChkActual('');
      setChkNote('');
      setNotice(`Logged ${chkType} drawer check for ${HEAD_LABELS[chkHead]}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log drawer check.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Category Drawers, Transfers &amp; Opening/Closing Checks
          </h1>
          <p className="text-xs text-slate-600">
            {panelScope === 'all_branches'
              ? 'Admin Overview: Showing Product & Service, MFS & Bangla QR, and Flexiload drawers across all branches.'
              : `Branch View: Showing drawers strictly for ${branchById.get(activeBranchId)?.name || 'selected branch'}.`}
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 p-1">
          {[
            { id: 'drawers', label: 'Drawers & Due Collection' },
            { id: 'transfers', label: 'Drawer Transfers' },
            { id: 'check', label: 'Drawer Check' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as 'drawers' | 'check' | 'transfers')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3 Category Drawer Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['product_service', 'mfs', 'flexiload'] as DrawerHead[]).map((head) => {
          const t = headTotals[head];
          return (
            <div key={head} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900">{HEAD_LABELS[head]}</h2>
                <Layers className="h-4 w-4 text-teal-700" />
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                <div>
                  <div className="text-slate-500">Cash Drawer</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">{formatBDT(t.cash)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Digital Float / QR</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums">{formatBDT(t.digital)}</div>
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <div className="text-slate-500">Remaining Dar / Due</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-red-700 tabular-nums">{formatBDT(t.due)}</div>
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <div className="text-slate-500">Due Collected</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-teal-800 tabular-nums">{formatBDT(t.collected)}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">{error}</div>}

      {subTab === 'transfers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleDrawerTransfer} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
              <ArrowRightLeft className="h-4 w-4 text-teal-700" />
              Transfer Cash Between Drawers or Bank
            </div>
            <div>
              <label className="block font-medium text-slate-700">From Drawer</label>
              <select value={trFrom} onChange={(e) => setTrFrom(e.target.value as DrawerHead)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="product_service">Product &amp; Service Drawer</option>
                <option value="mfs">MFS &amp; Bangla QR Drawer</option>
                <option value="flexiload">Flexiload Drawer</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700">Transfer To</label>
              <select value={trToType} onChange={(e) => setTrToType(e.target.value as 'drawer' | 'bank_account')} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="bank_account">Deposit to Bank Account</option>
                <option value="drawer">Another Category Drawer</option>
              </select>
            </div>
            {trToType === 'bank_account' ? (
              <div>
                <label className="block font-medium text-slate-700">Target Bank Account</label>
                <select value={trToBank} onChange={(e) => setTrToBank(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {data.bankAccounts.map((bk) => <option key={bk.id} value={bk.id}>{bk.bankName} ({bk.accountNumber.slice(-4)})</option>)}
                </select>
              </div>
            ) : (
              <div>
                <label className="block font-medium text-slate-700">Target Drawer</label>
                <select value={trToHead} onChange={(e) => setTrToHead(e.target.value as DrawerHead)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="product_service">Product &amp; Service Drawer</option>
                  <option value="mfs">MFS &amp; Bangla QR Drawer</option>
                  <option value="flexiload">Flexiload Drawer</option>
                </select>
              </div>
            )}
            <div>
              <label className="block font-medium text-slate-700">Transfer Amount (BDT)</label>
              <input type="number" min="1" required value={trAmount} onChange={(e) => setTrAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-medium text-slate-700">Note</label>
              <input type="text" value={trNote} onChange={(e) => setTrNote(e.target.value)} placeholder="End-of-day bank deposit" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              Confirm Drawer Transfer
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Recent Drawer Transfers ({data.drawerTransfers.length})
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">From</th>
                  <th className="px-4 py-2">To</th>
                  <th className="px-4 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.drawerTransfers.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">No drawer transfers recorded yet.</td></tr>
                ) : (
                  data.drawerTransfers.map((t) => (
                    <tr key={t.id}>
                      <td className="px-4 py-2.5 text-slate-500">{t.createdAt.slice(0, 10)}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">
                        {t.fromHead in HEAD_LABELS ? HEAD_LABELS[t.fromHead as DrawerHead] : t.fromHead.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {t.toHead in HEAD_LABELS
                          ? HEAD_LABELS[t.toHead as DrawerHead]
                          : t.toHead === 'bank_account'
                          ? data.bankAccounts.find((b) => b.id === t.bankAccountId)?.bankName || 'Bank Account'
                          : t.toHead.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900">{formatBDT(t.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'check' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleDrawerCheck} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
              <ClipboardCheck className="h-4 w-4 text-teal-700" />
              Opening / Closing Drawer Cash Check
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700">Drawer</label>
                <select value={chkHead} onChange={(e) => setChkHead(e.target.value as DrawerHead)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="product_service">Product &amp; Service</option>
                  <option value="mfs">MFS &amp; Bangla QR</option>
                  <option value="flexiload">Flexiload</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700">Check Type</label>
                <select value={chkType} onChange={(e) => setChkType(e.target.value as 'opening' | 'closing')} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="opening">Opening Check</option>
                  <option value="closing">Closing Check</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700">Physical Counted Cash (BDT)</label>
              <input type="number" min="0" step="0.01" required value={chkActual} onChange={(e) => setChkActual(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-medium text-slate-700">Remarks</label>
              <input type="text" value={chkNote} onChange={(e) => setChkNote(e.target.value)} placeholder="Count verified by shift supervisor" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-slate-900 py-2.5 font-semibold text-white hover:bg-slate-800 cursor-pointer">
              Save Drawer Count Check
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Drawer Check &amp; Variance Log ({data.drawerChecks.length})
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Drawer / Type</th>
                  <th className="px-4 py-2 text-right">Expected</th>
                  <th className="px-4 py-2 text-right">Counted</th>
                  <th className="px-4 py-2 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.drawerChecks.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-400">No drawer checks logged yet.</td></tr>
                ) : (
                  data.drawerChecks.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 text-slate-500">{c.createdAt.slice(0, 10)}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900 capitalize">{HEAD_LABELS[c.drawerHead]} ({c.checkType})</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatBDT(c.expectedBalance)}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatBDT(c.actualBalance)}</td>
                      <td className={`px-4 py-2.5 text-right font-mono font-bold ${c.variance === 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {c.variance >= 0 ? `+${formatBDT(c.variance)}` : formatBDT(c.variance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'drawers' && <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Record Drawer-Wise Due Collection Form */}
        <form
          onSubmit={handleCollectDue}
          className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
            <Wallet className="h-4 w-4 text-teal-700" />
            Record Drawer-Wise Due Collection
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="drw-cus" className="block font-medium text-slate-700">Customer</label>
              <select
                id="drw-cus"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                {data.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Total Due: {formatBDT(c.receivableDue)})
                  </option>
                ))}
              </select>
            </div>

            {selectedCustomer && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 grid grid-cols-3 gap-2 text-[11px]">
                {(() => {
                  const dues = normalizeDrawerDues(selectedCustomer.drawerDues, selectedCustomer.receivableDue);
                  return (
                    <>
                      <div>
                        <div className="text-slate-500">Product/Svc Due</div>
                        <div className="font-mono font-bold text-red-700">{formatBDT(dues.product_service)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">MFS / QR Due</div>
                        <div className="font-mono font-bold text-red-700">{formatBDT(dues.mfs)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">Flexiload Due</div>
                        <div className="font-mono font-bold text-red-700">{formatBDT(dues.flexiload)}</div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="drw-head" className="block font-medium text-slate-700">Target Drawer / Head</label>
                <select
                  id="drw-head"
                  value={drawerHead}
                  onChange={(e) => setDrawerHead(e.target.value as DrawerHead)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="product_service">Product & Service</option>
                  <option value="mfs">MFS & Bangla QR</option>
                  <option value="flexiload">Flexiload</option>
                </select>
              </div>
              <div>
                <label htmlFor="drw-amt" className="block font-medium text-slate-700">Collection Amount (BDT)</label>
                <input
                  id="drw-amt"
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g., 500"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="drw-dest" className="block font-medium text-slate-700">Receive Into</label>
                <select
                  id="drw-dest"
                  value={destType}
                  onChange={(e) => setDestType(e.target.value as 'cash_drawer' | 'bank_account')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="cash_drawer">Cash Drawer</option>
                  <option value="bank_account">Bank Account</option>
                </select>
              </div>
              {destType === 'bank_account' && (
                <div>
                  <label htmlFor="drw-bank" className="block font-medium text-slate-700">Select Bank Account</label>
                  <select
                    id="drw-bank"
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    {data.bankAccounts.map((bk) => (
                      <option key={bk.id} value={bk.id}>
                        {bk.bankName} ({bk.accountNumber.slice(-4)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="drw-note" className="block font-medium text-slate-700">Note</label>
              <input
                id="drw-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional receipt note..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Confirm Due Collection
            </button>
          </div>
        </form>

        {/* Customer Drawer-Wise Due & Collection Transparency Table */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
            Customer Dar / Due Breakdown by Drawer Head
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Customer</th>
                  <th className="px-4 py-2.5 font-medium text-right">Product & Service</th>
                  <th className="px-4 py-2.5 font-medium text-right">MFS & QR</th>
                  <th className="px-4 py-2.5 font-medium text-right">Flexiload</th>
                  <th className="px-4 py-2.5 font-medium text-right">Total Due</th>
                  <th className="px-4 py-2.5 font-medium text-right">Total Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.customers.map((c) => {
                  const dues = normalizeDrawerDues(c.drawerDues, c.receivableDue);
                  const col = normalizeDrawerDues(c.drawerCollected, 0);
                  const totalCol = col.product_service + col.mfs + col.flexiload;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{c.name}</div>
                        <div className="text-[11px] text-slate-500">{c.phone}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatBDT(dues.product_service)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatBDT(dues.mfs)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatBDT(dues.flexiload)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-red-700 tabular-nums">
                        {formatBDT(c.receivableDue)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-teal-800 tabular-nums">
                        {formatBDT(totalCol)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>}

      {/* Per-Branch Drawer Breakdown (Main Admin Panel) */}
      {panelScope === 'all_branches' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
            All Branches — Drawer Balances Overview
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Branch</th>
                  <th className="px-4 py-2.5 font-medium">Drawer</th>
                  <th className="px-4 py-2.5 font-medium text-right">Cash Drawer</th>
                  <th className="px-4 py-2.5 font-medium text-right">Digital / Float</th>
                  <th className="px-4 py-2.5 font-medium text-right">Remaining Due</th>
                  <th className="px-4 py-2.5 font-medium text-right">Collected Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.categoryDrawers.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {branchById.get(d.branchId)?.name || d.branchId}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{d.label}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatBDT(d.cashBalance)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatBDT(d.digitalBalance)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-red-700 tabular-nums">{formatBDT(d.totalDueOutstanding)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-teal-800 tabular-nums">{formatBDT(d.totalDueCollected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
