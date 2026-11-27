import React, { useMemo, useState } from 'react';
import { CheckCircle2, Lock, Plus, RotateCcw, Unlock } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import type { AccountType } from '../shared/types';

interface AccountingViewProps {
  data: ErpBootstrapPayload;
  onRefresh: () => Promise<void>;
}

type AccountingSubTab = 'trial_balance' | 'pnl' | 'balance_sheet' | 'journals' | 'books' | 'coa';

export function AccountingView({ data, onRefresh }: AccountingViewProps) {
  const [subTab, setSubTab] = useState<AccountingSubTab>('trial_balance');
  const [selectedGlAccount, setSelectedGlAccount] = useState<string>('1010');

  // Manual Journal Voucher state
  const [showManualJv, setShowManualJv] = useState(false);
  const [jvDate, setJvDate] = useState(new Date().toISOString().slice(0, 10));
  const [jvNarration, setJvNarration] = useState('');
  const [jvDrAcc, setJvDrAcc] = useState('5110');
  const [jvCrAcc, setJvCrAcc] = useState('1010');
  const [jvAmount, setJvAmount] = useState('');

  // Custom COA state
  const [coaCode, setCoaCode] = useState('');
  const [coaName, setCoaName] = useState('');
  const [coaType, setCoaType] = useState<AccountType>('expense');

  // Fiscal period lock state
  const [lockPeriodInput, setLockPeriodInput] = useState('2026-10');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const { trialBalance, profitAndLoss, balanceSheet, cashFlow } = data.reports;

  const glEntries = useMemo(() => {
    const entries: Array<{ date: string; voucherNo: string; narration: string; debit: number; credit: number }> = [];
    for (const v of [...data.journalVouchers].reverse()) {
      for (const l of v.lines) {
        if (l.accountCode === selectedGlAccount) {
          entries.push({
            date: v.date,
            voucherNo: v.voucherNo,
            narration: l.memo || v.narration,
            debit: l.debit,
            credit: l.credit,
          });
        }
      }
    }
    return entries;
  }, [data.journalVouchers, selectedGlAccount]);

  const vatLedger = useMemo(() => {
    const rows: Array<{ date: string; voucherNo: string; narration: string; debit: number; credit: number }> = [];
    for (const v of data.journalVouchers) {
      for (const l of v.lines) {
        if (l.accountCode === '2100') {
          rows.push({ date: v.date, voucherNo: v.voucherNo, narration: v.narration, debit: l.debit, credit: l.credit });
        }
      }
    }
    return rows;
  }, [data.journalVouchers]);

  async function handlePostManualJournal(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const amt = Number(jvAmount) || 0;
      await apiRequest('/api/erp/accounting/journal', {
        method: 'POST',
        body: {
          date: jvDate,
          narration: jvNarration,
          lines: [
            { accountCode: jvDrAcc, debit: amt, credit: 0 },
            { accountCode: jvCrAcc, debit: 0, credit: amt },
          ],
        },
      });
      setJvNarration('');
      setJvAmount('');
      setShowManualJv(false);
      setNotice('Balanced manual journal voucher posted to General Ledger.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post voucher');
    } finally {
      setBusy(false);
    }
  }

  async function handleReverseVoucher(voucherId: string, voucherNo: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/accounting/journal/${voucherId}/reverse`, {
        method: 'POST',
        body: { reason: `Controller reversal requested for ${voucherNo}` },
      });
      setNotice(`Posted offsetting safe reversal voucher for ${voucherNo}. Original preserved for audit trail.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reversal failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/accounting/accounts', {
        method: 'POST',
        body: { code: coaCode, name: coaName, type: coaType },
      });
      setCoaCode('');
      setCoaName('');
      setNotice('Added custom account to tenant Chart of Accounts.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add account');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleLock(period: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/accounting/lock-period', {
        method: 'POST',
        body: { period },
      });
      setNotice(`Updated fiscal period lock state for ${period}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Period lock failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Full Double-Entry Accounting & Financial Reports</h1>
          <p className="text-xs text-slate-600">
            Real-time Trial Balance, Profit & Loss, Balance Sheet, General Ledger, VAT Book, Safe Reversals, and Fiscal Period Locking.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowManualJv((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          New Journal Voucher
        </button>
      </div>

      {/* Mathematical Accounting Integrity Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${trialBalance.isBalanced ? 'text-teal-700' : 'text-red-600'}`} />
            <span>Trial Balance Integrity</span>
          </div>
          <div className="mt-1.5 space-y-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="font-sans text-[11px] font-medium text-slate-500">Debit</span>
              <span>{formatBDT(trialBalance.totalDebit)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="font-sans text-[11px] font-medium text-slate-500">Credit</span>
              <span>{formatBDT(trialBalance.totalCredit)}</span>
            </div>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Net Profit (P&L)</div>
          <div className={`mt-1.5 font-mono text-lg font-bold tabular-nums whitespace-nowrap ${profitAndLoss.netProfit >= 0 ? 'text-teal-800' : 'text-red-700'}`}>
            {formatBDT(profitAndLoss.netProfit)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500 flex items-center justify-between gap-2">
            <span>Balance Sheet Equation</span>
            <span className={`font-semibold ${balanceSheet.isBalanced ? 'text-teal-700' : 'text-red-600'}`}>
              {balanceSheet.isBalanced ? 'A = L+E' : 'Check'}
            </span>
          </div>
          <div className="mt-1.5 space-y-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="font-sans text-[11px] font-medium text-slate-500">Assets</span>
              <span>{formatBDT(balanceSheet.totalAssets)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 whitespace-nowrap">
              <span className="font-sans text-[11px] font-medium text-slate-500">Liab. + Eq.</span>
              <span>{formatBDT(balanceSheet.totalLiabilitiesAndEquity)}</span>
            </div>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Posted Vouchers / Locked Months</div>
          <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 tabular-nums whitespace-nowrap">
            {data.journalVouchers.length} · {data.tenant.lockedFiscalPeriods.length} locked
          </div>
        </div>
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>}

      {/* Manual Journal Form */}
      {showManualJv && (
        <form onSubmit={handlePostManualJournal} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <h2 className="font-display text-sm font-bold text-slate-900">Post Balanced Journal Voucher</h2>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div>
              <label htmlFor="jv-date" className="block font-medium text-slate-700">Voucher Date</label>
              <input id="jv-date" type="date" required value={jvDate} onChange={(e) => setJvDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="jv-dr" className="block font-medium text-slate-700">Debit Account</label>
              <select id="jv-dr" value={jvDrAcc} onChange={(e) => setJvDrAcc(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                {data.chartOfAccounts.map((a) => (
                  <option key={a.id} value={a.code}>{a.code} — {a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="jv-cr" className="block font-medium text-slate-700">Credit Account</label>
              <select id="jv-cr" value={jvCrAcc} onChange={(e) => setJvCrAcc(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                {data.chartOfAccounts.map((a) => (
                  <option key={a.id} value={a.code}>{a.code} — {a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="jv-amt" className="block font-medium text-slate-700">Amount (BDT)</label>
              <input id="jv-amt" type="number" min="0.01" step="0.01" required value={jvAmount} onChange={(e) => setJvAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="jv-nar" className="block font-medium text-slate-700">Narration</label>
              <input id="jv-nar" type="text" required value={jvNarration} onChange={(e) => setJvNarration(e.target.value)} placeholder="Adjustment description" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowManualJv(false)} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white cursor-pointer">
              Post Voucher
            </button>
          </div>
        </form>
      )}

      {/* Report Navigation Tabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            { id: 'trial_balance', label: 'Trial Balance' },
            { id: 'pnl', label: 'Profit & Loss' },
            { id: 'balance_sheet', label: 'Balance Sheet' },
            { id: 'journals', label: 'Journal Vouchers & Day Book' },
            { id: 'books', label: 'General Ledger, Cash Flow & VAT' },
            { id: 'coa', label: 'Chart of Accounts & Period Lock' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. TRIAL BALANCE */}
      {subTab === 'trial_balance' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900">Trial Balance</h2>
            <span className="text-xs font-semibold text-teal-800">
              {trialBalance.isBalanced ? 'Balanced (Debit = Credit)' : 'Imbalance Detected'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-5 py-2.5 font-medium">Code</th>
                  <th className="px-4 py-2.5 font-medium">Account Title</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium text-right">Debit Balance</th>
                  <th className="px-5 py-2.5 font-medium text-right">Credit Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trialBalance.rows.map((r) => (
                  <tr key={r.accountCode} className="hover:bg-slate-50">
                    <td className="px-5 py-2.5 font-mono text-slate-600">{r.accountCode}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{r.accountName}</td>
                    <td className="px-4 py-2.5 capitalize text-slate-500">{r.accountType}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {r.debitBalance > 0 ? formatBDT(r.debitBalance) : '—'}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono tabular-nums">
                      {r.creditBalance > 0 ? formatBDT(r.creditBalance) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
                  <td colSpan={3} className="px-5 py-3">Total Trial Balance</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{formatBDT(trialBalance.totalDebit)}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{formatBDT(trialBalance.totalCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 2. PROFIT & LOSS */}
      {subTab === 'pnl' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-sm font-bold text-slate-900 border-b border-slate-200 pb-3">
              Income & Commission Revenue
            </h2>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {profitAndLoss.incomeRows.map((r) => (
                <div key={r.accountCode} className="py-2.5 flex justify-between">
                  <span className="text-slate-700"><span className="font-mono text-slate-400 mr-2">{r.accountCode}</span>{r.accountName}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">{formatBDT(r.amount)}</span>
                </div>
              ))}
              <div className="pt-3 flex justify-between font-bold text-sm text-teal-800">
                <span>Total Revenue</span>
                <span className="font-mono tabular-nums">{formatBDT(profitAndLoss.totalIncome)}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-sm font-bold text-slate-900 border-b border-slate-200 pb-3">
              Cost of Goods Sold & Operating Expenses
            </h2>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {profitAndLoss.expenseRows.map((r) => (
                <div key={r.accountCode} className="py-2.5 flex justify-between">
                  <span className="text-slate-700"><span className="font-mono text-slate-400 mr-2">{r.accountCode}</span>{r.accountName}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">{formatBDT(r.amount)}</span>
                </div>
              ))}
              <div className="pt-3 flex justify-between font-bold text-sm text-slate-900">
                <span>Total Expenses</span>
                <span className="font-mono tabular-nums">{formatBDT(profitAndLoss.totalExpense)}</span>
              </div>
              <div className="mt-4 pt-3 border-t-2 border-slate-900 flex justify-between font-bold text-base">
                <span>Net Operating Profit / (Loss)</span>
                <span className={`font-mono tabular-nums ${profitAndLoss.netProfit >= 0 ? 'text-teal-800' : 'text-red-700'}`}>
                  {formatBDT(profitAndLoss.netProfit)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. BALANCE SHEET */}
      {subTab === 'balance_sheet' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-sm font-bold text-slate-900 border-b border-slate-200 pb-3">Assets</h2>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {balanceSheet.assets.map((r) => (
                <div key={r.accountCode} className="py-2.5 flex justify-between">
                  <span className="text-slate-700"><span className="font-mono text-slate-400 mr-2">{r.accountCode}</span>{r.accountName}</span>
                  <span className="font-mono font-semibold tabular-nums">{formatBDT(r.amount)}</span>
                </div>
              ))}
              <div className="pt-3 border-t-2 border-slate-900 flex justify-between font-bold text-sm text-slate-900">
                <span>Total Assets</span>
                <span className="font-mono tabular-nums">{formatBDT(balanceSheet.totalAssets)}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 border-b border-slate-200 pb-3">Liabilities</h2>
              <div className="mt-3 divide-y divide-slate-100 text-xs">
                {balanceSheet.liabilities.map((r) => (
                  <div key={r.accountCode} className="py-2.5 flex justify-between">
                    <span className="text-slate-700"><span className="font-mono text-slate-400 mr-2">{r.accountCode}</span>{r.accountName}</span>
                    <span className="font-mono font-semibold tabular-nums">{formatBDT(r.amount)}</span>
                  </div>
                ))}
                <div className="pt-2.5 flex justify-between font-semibold text-slate-900">
                  <span>Total Liabilities</span>
                  <span className="font-mono tabular-nums">{formatBDT(balanceSheet.totalLiabilities)}</span>
                </div>
              </div>
            </div>

            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 border-b border-slate-200 pb-3">Equity</h2>
              <div className="mt-3 divide-y divide-slate-100 text-xs">
                {balanceSheet.equity.map((r) => (
                  <div key={r.accountCode} className="py-2.5 flex justify-between">
                    <span className="text-slate-700"><span className="font-mono text-slate-400 mr-2">{r.accountCode}</span>{r.accountName}</span>
                    <span className="font-mono font-semibold tabular-nums">{formatBDT(r.amount)}</span>
                  </div>
                ))}
                <div className="py-2.5 flex justify-between">
                  <span className="text-slate-700">Current Period Net Profit (Retained)</span>
                  <span className="font-mono font-semibold text-teal-800 tabular-nums">{formatBDT(balanceSheet.retainedEarnings)}</span>
                </div>
                <div className="pt-3 border-t-2 border-slate-900 flex justify-between font-bold text-sm text-slate-900">
                  <span>Total Liabilities & Equity</span>
                  <span className="font-mono tabular-nums">{formatBDT(balanceSheet.totalLiabilitiesAndEquity)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. JOURNAL VOUCHERS & DAY BOOK */}
      {subTab === 'journals' && (
        <div className="space-y-3">
          {data.journalVouchers.map((v) => (
            <div key={v.id} className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <span className="font-mono font-bold text-slate-900">{v.voucherNo}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="font-mono text-slate-600">{v.date}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="font-medium text-slate-700">{v.voucherType}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className={v.status === 'posted' ? 'text-teal-800 font-semibold' : 'text-amber-700 font-semibold'}>
                    {v.status}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-slate-700 tabular-nums">
                    Dr {formatBDT(v.totalDebit)} = Cr {formatBDT(v.totalCredit)}
                  </span>
                  {v.status === 'posted' && v.voucherType !== 'OPENING' && v.voucherType !== 'REVERSAL' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReverseVoucher(v.id, v.voucherNo)}
                      className="inline-flex items-center gap-1 rounded border border-red-200 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Safe Reverse
                    </button>
                  )}
                </div>
              </div>
              <div className="text-slate-700">{v.narration}</div>
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="text-slate-400">
                    <th className="py-1 font-medium">Account</th>
                    <th className="py-1 font-medium">Memo</th>
                    <th className="py-1 font-medium text-right">Debit</th>
                    <th className="py-1 font-medium text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {v.lines.map((l, i) => (
                    <tr key={i}>
                      <td className="py-1 font-medium text-slate-800">
                        <span className="font-mono text-slate-400 mr-1.5">{l.accountCode}</span>
                        {l.accountName}
                      </td>
                      <td className="py-1 text-slate-500">{l.memo || '—'}</td>
                      <td className="py-1 text-right font-mono tabular-nums">{l.debit > 0 ? formatBDT(l.debit) : '—'}</td>
                      <td className="py-1 text-right font-mono tabular-nums">{l.credit > 0 ? formatBDT(l.credit) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      {/* 5. GENERAL LEDGER, CASH/BANK FLOW & VAT BOOK */}
      {subTab === 'books' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <div className="text-slate-500">Cash Book Net (1010)</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">{formatBDT(cashFlow.netCash)}</div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono">
                In {formatBDT(cashFlow.cashIn)} · Out {formatBDT(cashFlow.cashOut)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <div className="text-slate-500">Bank Book Net (1020)</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">{formatBDT(cashFlow.netBank)}</div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono">
                In {formatBDT(cashFlow.bankIn)} · Out {formatBDT(cashFlow.bankOut)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
              <div className="text-slate-500">MFS & QR Liquid Float Net (1030/1035)</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">{formatBDT(cashFlow.netMfs)}</div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono">
                In {formatBDT(cashFlow.mfsIn)} · Out {formatBDT(cashFlow.mfsOut)}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-sm font-bold text-slate-900">General Ledger Inspector</h2>
              <select
                aria-label="Filter General Ledger by Account"
                value={selectedGlAccount}
                onChange={(e) => setSelectedGlAccount(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                {data.chartOfAccounts.map((a) => (
                  <option key={a.id} value={a.code}>{a.code} — {a.name}</option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 font-medium">Date</th>
                    <th className="py-2 font-medium">Voucher</th>
                    <th className="py-2 font-medium">Narration</th>
                    <th className="py-2 font-medium text-right">Debit</th>
                    <th className="py-2 font-medium text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {glEntries.map((row, i) => (
                    <tr key={i}>
                      <td className="py-2 font-mono text-slate-600">{row.date}</td>
                      <td className="py-2 font-mono font-semibold text-slate-900">{row.voucherNo}</td>
                      <td className="py-2 text-slate-700">{row.narration}</td>
                      <td className="py-2 text-right font-mono tabular-nums">{row.debit > 0 ? formatBDT(row.debit) : '—'}</td>
                      <td className="py-2 text-right font-mono tabular-nums">{row.credit > 0 ? formatBDT(row.credit) : '—'}</td>
                    </tr>
                  ))}
                  {glEntries.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">No entries posted to this account yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2 text-xs">
            <h2 className="font-display text-sm font-bold text-slate-900">VAT / Output Tax Payable Ledger (2100)</h2>
            {vatLedger.length === 0 ? (
              <p className="text-slate-500">No VAT postings recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {vatLedger.map((r, i) => (
                  <div key={i} className="py-2 flex justify-between">
                    <span><strong className="font-mono">{r.voucherNo}</strong> · {r.date} · {r.narration}</span>
                    <span className="font-mono font-semibold tabular-nums">{formatBDT(r.credit - r.debit)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. CHART OF ACCOUNTS & FISCAL PERIOD LOCK */}
      {subTab === 'coa' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Dynamic Tenant Chart of Accounts ({data.chartOfAccounts.length})
            </div>
            <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100 text-xs">
              {data.chartOfAccounts.map((a) => (
                <div key={a.id} className="px-5 py-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-semibold text-slate-900 mr-2.5">{a.code}</span>
                    <span className="text-slate-800">{a.name}</span>
                  </div>
                  <span className="text-[11px] capitalize text-slate-500">
                    {a.type} · {a.isSystem ? 'System' : 'Custom'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <form onSubmit={handleAddAccount} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <h2 className="font-display text-sm font-bold text-slate-900">Add Custom Account</h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="coa-code" className="block font-medium text-slate-700">Account Code</label>
                  <input id="coa-code" type="text" required value={coaCode} onChange={(e) => setCoaCode(e.target.value)} placeholder="e.g., 5150" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
                <div>
                  <label htmlFor="coa-type" className="block font-medium text-slate-700">Category</label>
                  <select id="coa-type" value={coaType} onChange={(e) => setCoaType(e.target.value as AccountType)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    <option value="asset">Asset</option>
                    <option value="liability">Liability</option>
                    <option value="equity">Equity</option>
                    <option value="income">Income</option>
                    <option value="expense">Expense</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="coa-name" className="block font-medium text-slate-700">Account Name</label>
                <input id="coa-name" type="text" required value={coaName} onChange={(e) => setCoaName(e.target.value)} placeholder="e.g., Delivery & Courier Charges" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <button type="submit" disabled={busy} className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white cursor-pointer">
                Add to Tenant COA
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                <Lock className="h-4 w-4 text-teal-700" />
                Fiscal Period Locking (Month Close)
              </div>
              <p className="text-[11px] text-slate-500">
                Locking a fiscal period blocks any new postings, manual journals, or reversals dated in that month.
              </p>
              <div className="flex gap-2">
                <input
                  type="month"
                  aria-label="Fiscal period to lock or unlock"
                  value={lockPeriodInput}
                  onChange={(e) => setLockPeriodInput(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleToggleLock(lockPeriodInput)}
                  className="rounded-lg bg-teal-700 px-3.5 py-1.5 font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  Toggle Lock
                </button>
              </div>
              <div className="space-y-1.5 pt-2">
                {data.tenant.lockedFiscalPeriods.map((p) => (
                  <div key={p} className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-3 py-2">
                    <span className="font-mono font-semibold text-slate-900">{p} · Closed</span>
                    <button
                      type="button"
                      onClick={() => handleToggleLock(p)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
                    >
                      <Unlock className="h-3 w-3" />
                      Unlock
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
