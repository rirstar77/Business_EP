import React, { useState } from 'react';
import { Plus, QrCode, RefreshCw, Smartphone, Wallet } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { evaluateOperatorLimits } from '../shared/commissionEngine';
import type { CommissionMode, FeeDirection, MfsCategory, MfsTxnStatus } from '../shared/types';
import { BanglaQrMdrSection } from './BanglaQrMdrSection';
import { FormModal } from './ui/FormModal';

interface MfsQrViewProps {
  data: ErpBootstrapPayload;
  activeBranchId: string;
  onRefresh: () => Promise<void>;
}

export function MfsQrView({ data, activeBranchId, onRefresh }: MfsQrViewProps) {
  const [subTab, setSubTab] = useState<'bangla_qr' | 'mfs_wallets'>('bangla_qr');
  const [showNewOp, setShowNewOp] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<MfsCategory>('mfs_cash_in');
  const [simOrWalletNumber, setSimOrWalletNumber] = useState('');
  const [deviceLabel, setDeviceLabel] = useState('');
  const [floatBalance, setFloatBalance] = useState('25000');
  const [commissionMode, setCommissionMode] = useState<CommissionMode>('slab');
  const [flatPercent, setFlatPercent] = useState('0.42');
  const [flatFee, setFlatFee] = useState('5');
  const [feeDirection, setFeeDirection] = useState<FeeDirection>('earned_commission');
  const [dailyLimit, setDailyLimit] = useState('200000');
  const [monthlyLimit, setMonthlyLimit] = useState('3500000');

  const [topupOpId, setTopupOpId] = useState<string>('');
  const [topupAmount, setTopupAmount] = useState('15000');
  const [topupSource, setTopupSource] = useState<'cash' | 'bank'>('cash');

  // MFS Refill (Purchase) Modal state
  const [refillOpen, setRefillOpen] = useState(false);
  const [refillOpId, setRefillOpId] = useState<string>('');
  const [refillAmount, setRefillAmount] = useState('20000');
  const [refillCommission, setRefillCommission] = useState('0');
  const [refillSource, setRefillSource] = useState<'cash_drawer' | 'bank_account' | 'supplier_credit'>('cash_drawer');
  const [refillBankId, setRefillBankId] = useState<string>(data.bankAccounts[0]?.id || '');
  const [refillDsrName, setRefillDsrName] = useState('');
  const [refillRefNo, setRefillRefNo] = useState('');
  const [refillNote, setRefillNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const mfsOnlyOperators = data.mfsOperators.filter((o) => o.category !== 'flexiload');
  const totalFloat = mfsOnlyOperators.reduce((s, o) => s + o.floatBalance, 0);
  const totalEarned = data.mfsTransactions
    .filter((t) => t.status === 'completed' && t.feeDirection === 'earned_commission')
    .reduce((s, t) => s + t.commissionOrFee, 0);
  const totalCharges = data.mfsTransactions
    .filter((t) => t.status === 'completed' && t.feeDirection === 'incurred_charge')
    .reduce((s, t) => s + t.commissionOrFee, 0);
  const pendingCount = data.mfsTransactions.filter((t) => t.status === 'pending').length;

  async function handleCreateOperator(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const slabs =
        commissionMode === 'slab'
          ? [
              { minAmount: 50, maxAmount: 999, mode: 'flat_fee', value: 5 },
              { minAmount: 1000, maxAmount: 5000, mode: 'flat_percent', value: Number(flatPercent) || 0.42 },
              { minAmount: 5001, maxAmount: 50000, mode: 'flat_percent', value: (Number(flatPercent) || 0.42) + 0.05 },
            ]
          : [];
      await apiRequest('/api/erp/mfs/operators', {
        method: 'POST',
        body: {
          name,
          category,
          simOrWalletNumber,
          deviceLabel,
          floatBalance: Number(floatBalance) || 0,
          commissionMode,
          flatPercent: Number(flatPercent) || 0,
          flatFee: Number(flatFee) || 0,
          slabs,
          feeDirection,
          dailyLimit: Number(dailyLimit) || 150000,
          monthlyLimit: Number(monthlyLimit) || 2500000,
        },
      });
      setName('');
      setSimOrWalletNumber('');
      setShowNewOp(false);
      setNotice('New MFS / Bangla QR wallet added and synced to accounts.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create operator');
    } finally {
      setBusy(false);
    }
  }

  async function handleTopup(e: React.FormEvent) {
    e.preventDefault();
    if (!topupOpId) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/mfs/operators/${topupOpId}/topup`, {
        method: 'POST',
        body: { amount: Number(topupAmount) || 0, source: topupSource },
      });
      setTopupOpId('');
      setNotice('Agent float topped up and posted to accounts.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Top-up failed');
    } finally {
      setBusy(false);
    }
  }

  function openMfsRefillModal(preselectedOpId?: string) {
    setError(null);
    const defaultOp = preselectedOpId || mfsOnlyOperators[0]?.id || '';
    setRefillOpId(defaultOp);
    setRefillAmount('20000');
    setRefillCommission('0');
    setRefillSource('cash_drawer');
    setRefillBankId(data.bankAccounts.find((b) => b.status === 'active')?.id || data.bankAccounts[0]?.id || '');
    setRefillDsrName('');
    setRefillRefNo('');
    setRefillNote('');
    setRefillOpen(true);
  }

  async function handleMfsRefillPurchase(e: React.FormEvent) {
    e.preventDefault();
    if (!refillOpId) {
      setError('Select an MFS wallet to refill.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ purchaseOrder: { purchaseNo: string } }>('/api/v1/mfs/refill', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          operatorId: refillOpId,
          amount: Number(refillAmount) || 0,
          commissionAmount: Number(refillCommission) || 0,
          paymentSource: refillSource,
          bankAccountId: refillSource === 'bank_account' ? refillBankId : undefined,
          dsrName: refillDsrName.trim() || undefined,
          referenceNo: refillRefNo.trim() || undefined,
          note: refillNote.trim() || undefined,
        },
      });
      setRefillOpen(false);
      setNotice(`MFS Refill (Purchase) ${res.purchaseOrder.purchaseNo} saved — wallet float, Purchases ledger & double-entry journal updated.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFS Refill (Purchase) failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusTransition(txnId: string, status: MfsTxnStatus) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/mfs/transactions/${txnId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      setNotice(`Updated MFS transaction status to ${status}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">MFS & Bangla QR (Receive-Only)</h1>
          <p className="text-xs text-slate-600">
            Receive payments via Bangla QR with Customer Charge vs. Bank MDR profit split, plus manage bKash, Nagad, Rocket & Upay agent wallets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="MFS and Bangla QR sections" className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'bangla_qr'}
              onClick={() => setSubTab('bangla_qr')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                subTab === 'bangla_qr' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              Bangla QR (Receive-Only) & MDR
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'mfs_wallets'}
              onClick={() => setSubTab('mfs_wallets')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                subTab === 'mfs_wallets' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              MFS Agent Wallets ({mfsOnlyOperators.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => openMfsRefillModal()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
          >
            <Wallet className="h-3.5 w-3.5" />
            MFS Refill (Purchase)
          </button>

          {subTab === 'mfs_wallets' && (
            <button
              type="button"
              onClick={() => setShowNewOp((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add MFS Wallet
            </button>
          )}
        </div>
      </div>

      {notice && subTab === 'bangla_qr' && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">{notice}</div>
      )}
      {error && subTab === 'bangla_qr' && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>
      )}

      {subTab === 'bangla_qr' ? (
        <BanglaQrMdrSection data={data} activeBranchId={activeBranchId} onRefresh={onRefresh} />
      ) : (
        <>
          {/* Reconciliation Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs text-slate-500">MFS & QR Live Float</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{formatBDT(totalFloat)}</div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Commission Earned</div>
              <div className="mt-1 font-mono text-lg font-bold text-teal-800 tabular-nums">+{formatBDT(totalEarned)}</div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Bank MDR / Charges</div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-800 tabular-nums">-{formatBDT(totalCharges)}</div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Pending Queue</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{pendingCount} awaiting</div>
            </div>
          </div>

          {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">{notice}</div>}
          {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>}

      {/* Add Dynamic Operator Form */}
      {showNewOp && (
        <form onSubmit={handleCreateOperator} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="font-display text-sm font-bold text-slate-900">Create Dynamic Operator & Commission Rule</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
            <div>
              <label htmlFor="mfs-name" className="block font-medium text-slate-700">Operator / Service Name</label>
              <input id="mfs-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Robi Flexiload SIM-3" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="mfs-cat" className="block font-medium text-slate-700">Service Category</label>
              <select id="mfs-cat" value={category} onChange={(e) => setCategory(e.target.value as MfsCategory)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="flexiload">Flexiload</option>
                <option value="mfs_cash_in">MFS Cash-In</option>
                <option value="mfs_cash_out">MFS Cash-Out</option>
                <option value="mfs_send_money">MFS Send Money</option>
                <option value="bangla_qr">Bangla QR Category</option>
              </select>
            </div>
            <div>
              <label htmlFor="mfs-sim" className="block font-medium text-slate-700">SIM / Wallet / Merchant ID</label>
              <input id="mfs-sim" type="text" value={simOrWalletNumber} onChange={(e) => setSimOrWalletNumber(e.target.value)} placeholder="018XX-XXXXXX" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="mfs-dev" className="block font-medium text-slate-700">Device / Handset Label</label>
              <input id="mfs-dev" type="text" value={deviceLabel} onChange={(e) => setDeviceLabel(e.target.value)} placeholder="Counter Handset #2" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="mfs-mode" className="block font-medium text-slate-700">Commission / Fee Mode</label>
              <select id="mfs-mode" value={commissionMode} onChange={(e) => setCommissionMode(e.target.value as CommissionMode)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="flat_percent">Flat Percentage (%)</option>
                <option value="flat_fee">Flat Fee (BDT)</option>
                <option value="combo">Hybrid / Combo (Flat + %)</option>
                <option value="slab">Amount-Range Slabs</option>
              </select>
            </div>
            <div>
              <label htmlFor="mfs-dir" className="block font-medium text-slate-700">Ledger Direction</label>
              <select id="mfs-dir" value={feeDirection} onChange={(e) => setFeeDirection(e.target.value as FeeDirection)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="earned_commission">Earned Commission (Income 4030)</option>
                <option value="incurred_charge">Incurred Charge / MDR (Expense 5020)</option>
              </select>
            </div>
            <div>
              <label htmlFor="mfs-pct" className="block font-medium text-slate-700">Rate % / Flat Fee</label>
              <div className="mt-1 flex gap-1.5">
                <input id="mfs-pct" type="number" step="0.01" value={flatPercent} onChange={(e) => setFlatPercent(e.target.value)} aria-label="Percentage rate" className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
                <input type="number" step="0.5" value={flatFee} onChange={(e) => setFlatFee(e.target.value)} aria-label="Flat fee BDT" className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
            </div>
            <div>
              <label htmlFor="mfs-flt" className="block font-medium text-slate-700">Opening Float / Daily Limit</label>
              <div className="mt-1 flex gap-1.5">
                <input id="mfs-flt" type="number" value={floatBalance} onChange={(e) => setFloatBalance(e.target.value)} aria-label="Opening float BDT" className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
                <input type="number" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} aria-label="Daily limit BDT" className="w-1/2 rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewOp(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer">
              Save Dynamic Operator
            </button>
          </div>
        </form>
      )}

      {/* Agent Float & Daily Limit Reconciliation Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-slate-900">MFS & Bangla QR Agent Wallets & Daily Limits</h2>
          <span className="text-xs text-slate-500">{mfsOnlyOperators.length} configured wallets</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-5 py-2.5 font-medium">Wallet / Service</th>
                <th className="px-4 py-2.5 font-medium">Commission / Charge Rule</th>
                <th className="px-4 py-2.5 font-medium text-right">Live Float</th>
                <th className="px-4 py-2.5 font-medium">Daily Limit Utilization</th>
                <th className="px-5 py-2.5 font-medium text-right">Float Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mfsOnlyOperators.map((op) => {
                const limit = evaluateOperatorLimits(op, 0);
                return (
                  <tr key={op.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-slate-900">{op.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {op.simOrWalletNumber} · {op.deviceLabel || op.category.replace('_', ' ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <div className="font-medium capitalize">{op.commissionMode.replace('_', ' ')}</div>
                      <div className="text-[11px] text-slate-500">
                        {op.commissionMode === 'slab'
                          ? `${op.slabs.length} slabs configured`
                          : op.commissionMode === 'combo'
                          ? `৳${op.flatFee} + ${op.flatPercent}%`
                          : op.commissionMode === 'flat_fee'
                          ? `Flat ৳${op.flatFee}`
                          : `${op.flatPercent}%`}{' '}
                        · {op.feeDirection === 'earned_commission' ? 'Earned Income' : 'Incurred MDR'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                      {formatBDT(op.floatBalance)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span>{formatBDT(op.todayVolume)} / {formatBDT(op.dailyLimit)}</span>
                        <span className={limit.status === 'blocked' ? 'text-red-700 font-semibold' : limit.status === 'warning' ? 'text-amber-700 font-semibold' : 'text-slate-600'}>
                          {limit.dailyUtilizationPercent}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className={`h-full ${limit.status === 'blocked' ? 'bg-red-600' : limit.status === 'warning' ? 'bg-amber-500' : 'bg-teal-700'}`}
                          style={{ width: `${Math.min(100, limit.dailyUtilizationPercent)}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setTopupOpId(op.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Top Up Float
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Top-Up Form */}
      {topupOpId && (
        <form onSubmit={handleTopup} className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 flex flex-wrap items-end gap-3 text-xs">
          <div>
            <div className="font-semibold text-slate-900">
              Replenish Float: {data.mfsOperators.find((o) => o.id === topupOpId)?.name}
            </div>
            <div className="text-[11px] text-slate-600">Posts balanced transfer journal (Dr Float 1030 / Cr Cash or Bank)</div>
          </div>
          <div>
            <label htmlFor="topup-amt" className="block font-medium text-slate-700">Amount (BDT)</label>
            <input id="topup-amt" type="number" min="1" required value={topupAmount} onChange={(e) => setTopupAmount(e.target.value)} className="mt-1 w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono" />
          </div>
          <div>
            <label htmlFor="topup-src" className="block font-medium text-slate-700">Funding Source</label>
            <select id="topup-src" value={topupSource} onChange={(e) => setTopupSource(e.target.value as 'cash' | 'bank')} className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5">
              <option value="cash">Cash Drawer (1010)</option>
              <option value="bank">Primary Bank (1020)</option>
            </select>
          </div>
          <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
            Confirm Top-Up
          </button>
          <button type="button" onClick={() => setTopupOpId('')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 cursor-pointer">
            Cancel
          </button>
        </form>
      )}

      {/* Transaction Lifecycle Sheet */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="font-display text-sm font-bold text-slate-900">MFS, Flexiload & Bangla QR Transaction Lifecycle</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-5 py-2.5 font-medium">Reference / Operator</th>
                <th className="px-4 py-2.5 font-medium">Target Number</th>
                <th className="px-4 py-2.5 font-medium text-right">Principal</th>
                <th className="px-4 py-2.5 font-medium text-right">Comm / Charge</th>
                <th className="px-4 py-2.5 font-medium">Lifecycle State</th>
                <th className="px-5 py-2.5 font-medium text-right">State Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.mfsTransactions.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3">
                    <div className="font-mono font-semibold text-slate-900">{t.referenceId}</div>
                    <div className="text-[11px] text-slate-500">{t.operatorName}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700">{t.targetNumber}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{formatBDT(t.amount)}</td>
                  <td className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${t.feeDirection === 'earned_commission' ? 'text-teal-800' : 'text-amber-700'}`}>
                    {t.feeDirection === 'earned_commission' ? '+' : '-'}
                    {formatBDT(t.commissionOrFee)}
                  </td>
                  <td className="px-4 py-3 font-medium capitalize">
                    <span
                      className={
                        t.status === 'completed'
                          ? 'text-teal-800'
                          : t.status === 'pending'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right space-x-2">
                    {t.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleStatusTransition(t.id, 'completed')}
                          className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                        >
                          Mark Completed
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleStatusTransition(t.id, 'failed')}
                          className="text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                        >
                          Mark Failed
                        </button>
                      </>
                    )}
                    {t.status === 'completed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStatusTransition(t.id, 'disputed')}
                        className="text-xs font-semibold text-amber-800 hover:underline cursor-pointer"
                      >
                        Flag Disputed (Reversal)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}
      {/* MFS Refill (Purchase) Modal */}
      <FormModal
        open={refillOpen}
        onClose={() => setRefillOpen(false)}
        title="MFS Refill (Purchase)"
        subtitle="Record agent wallet float purchase from distributor/DSR. Automatically updates MFS wallet float, Purchases history, and Double-Entry Ledger."
        size="md"
        onSubmit={handleMfsRefillPurchase}
        submitLabel="Confirm MFS Refill (Purchase)"
        submitting={busy}
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label htmlFor="mfs-refill-op" className="block font-semibold text-slate-700 mb-1">
              MFS Agent Wallet <span className="text-red-500">*</span>
            </label>
            <select
              id="mfs-refill-op"
              required
              value={refillOpId}
              onChange={(e) => setRefillOpId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium"
            >
              {mfsOnlyOperators.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.name} ({op.simOrWalletNumber}) — Float: {formatBDT(op.floatBalance)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="mfs-refill-amt" className="block font-semibold text-slate-700 mb-1">
                Refill Purchase Amount (৳) <span className="text-red-500">*</span>
              </label>
              <input
                id="mfs-refill-amt"
                type="number"
                min="1"
                step="0.01"
                required
                value={refillAmount}
                onChange={(e) => setRefillAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-semibold"
              />
            </div>
            <div>
              <label htmlFor="mfs-refill-comm" className="block font-semibold text-slate-700 mb-1">
                Distributor / DSR Bonus (৳)
              </label>
              <input
                id="mfs-refill-comm"
                type="number"
                min="0"
                step="0.01"
                value={refillCommission}
                onChange={(e) => setRefillCommission(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-emerald-900 font-medium">Total Float Added to Wallet</span>
            <span className="font-mono text-sm font-bold text-emerald-800">
              +{formatBDT((Number(refillAmount) || 0) + (Number(refillCommission) || 0))}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="mfs-refill-src" className="block font-semibold text-slate-700 mb-1">
                Payment Source <span className="text-red-500">*</span>
              </label>
              <select
                id="mfs-refill-src"
                value={refillSource}
                onChange={(e) =>
                  setRefillSource(e.target.value as 'cash_drawer' | 'bank_account' | 'supplier_credit')
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="cash_drawer">Cash Drawer (MFS Drawer)</option>
                <option value="bank_account">Bank Account</option>
                <option value="supplier_credit">Supplier / Distributor Credit (Due)</option>
              </select>
            </div>
            <div>
              <label htmlFor="mfs-refill-dsr" className="block font-semibold text-slate-700 mb-1">
                Distributor / DSR Name
              </label>
              <input
                id="mfs-refill-dsr"
                type="text"
                value={refillDsrName}
                onChange={(e) => setRefillDsrName(e.target.value)}
                placeholder="e.g., bKash Dhanmondi DSR"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          {refillSource === 'bank_account' && (
            <div>
              <label htmlFor="mfs-refill-bank" className="block font-semibold text-slate-700 mb-1">
                Paid From Bank Account <span className="text-red-500">*</span>
              </label>
              <select
                id="mfs-refill-bank"
                value={refillBankId}
                onChange={(e) => setRefillBankId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {data.bankAccounts
                  .filter((b) => b.status === 'active')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bankName} — {b.accountTitle} ({formatBDT(b.currentBalance)})
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="mfs-refill-ref" className="block font-semibold text-slate-700 mb-1">
                TrxID / Slip Ref
              </label>
              <input
                id="mfs-refill-ref"
                type="text"
                value={refillRefNo}
                onChange={(e) => setRefillRefNo(e.target.value)}
                placeholder="e.g., DSR-88291"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label htmlFor="mfs-refill-note" className="block font-semibold text-slate-700 mb-1">
                Note
              </label>
              <input
                id="mfs-refill-note"
                type="text"
                value={refillNote}
                onChange={(e) => setRefillNote(e.target.value)}
                placeholder="Optional refill note"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>
        </div>
      </FormModal>
    </div>
  );
}
