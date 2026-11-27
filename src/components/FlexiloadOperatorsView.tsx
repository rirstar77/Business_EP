import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Edit3, Plus, Power, RefreshCw, Smartphone } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { calculateDsrRefillProfit, calculateDynamicCommission } from '../shared/commissionEngine';
import type { CommissionMode, CommissionSlab, MfsOperator } from '../shared/types';

interface FlexiloadOperatorsViewProps {
  data: ErpBootstrapPayload;
  panelScope: 'all_branches' | 'branch';
  activeBranchId: string;
  initialSubPage?: 'setup' | 'commission' | 'refills';
  onRefresh: () => Promise<void>;
}

interface LiveCommissionRow {
  operatorId: string;
  operatorName: string;
  operatorCode: string;
  numberPrefixes: string[];
  branchId: string;
  active: boolean;
  floatBalance: number;
  commissionMode: CommissionMode;
  flatPercent: number;
  flatFee: number;
  slabs: CommissionSlab[];
  updatedAt: string;
}

export function FlexiloadOperatorsView({
  data,
  panelScope,
  activeBranchId,
  initialSubPage = 'setup',
  onRefresh,
}: FlexiloadOperatorsViewProps) {
  const [subPage, setSubPage] = useState<'setup' | 'commission' | 'refills'>(initialSubPage);

  useEffect(() => {
    setSubPage(initialSubPage);
  }, [initialSubPage]);

  // Live API-fetched operators & commissions so changes sync immediately across tabs
  const [operators, setOperators] = useState<MfsOperator[]>([]);
  const [commissions, setCommissions] = useState<LiveCommissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Operator Setup Form state (Create or Edit)
  const [editingOpId, setEditingOpId] = useState<string | null>(null);
  const [opName, setOpName] = useState('');
  const [opCode, setOpCode] = useState('');
  const [opPrefixes, setOpPrefixes] = useState('');
  const [opSim, setOpSim] = useState('');
  const [opDevice, setOpDevice] = useState('');
  const [opBranchId, setOpBranchId] = useState(activeBranchId || data.branches[0]?.id || '');
  const [opFloat, setOpFloat] = useState('5000');
  const [opDsrRate, setOpDsrRate] = useState('2.7');
  const [opDailyLimit, setOpDailyLimit] = useState('80000');
  const [opMonthlyLimit, setOpMonthlyLimit] = useState('1200000');

  // DSR Refill Stock state
  const [refillOpId, setRefillOpId] = useState('');
  const [refillAmount, setRefillAmount] = useState('10000');
  const [refillCommType, setRefillCommType] = useState<'percent' | 'flat_per_1000'>('percent');
  const [refillCommRate, setRefillCommRate] = useState('2.7');
  const [refillSource, setRefillSource] = useState<'cash_drawer' | 'bank_account'>('cash_drawer');
  const [refillBankId, setRefillBankId] = useState(data.bankAccounts[0]?.id || '');
  const [refillDsrName, setRefillDsrName] = useState('Official Operator DSR');
  const [refillNote, setRefillNote] = useState('');

  // Commission Editor state
  const [selectedCommOpId, setSelectedCommOpId] = useState<string>('');
  const [commMode, setCommMode] = useState<CommissionMode>('flat_percent');
  const [commPercent, setCommPercent] = useState('2.75');
  const [commFlat, setCommFlat] = useState('0');
  const [slabs, setSlabs] = useState<CommissionSlab[]>([
    { minAmount: 20, maxAmount: 200, mode: 'flat_percent', value: 2.5 },
    { minAmount: 201, maxAmount: 5000, mode: 'flat_percent', value: 2.85 },
  ]);
  const [previewAmount, setPreviewAmount] = useState('1000');

  const fetchLiveOperators = useCallback(async () => {
    setLoading(true);
    try {
      const [opRes, commRes] = await Promise.all([
        apiRequest<{ operators: MfsOperator[] }>('/api/erp/flexiload/operators'),
        apiRequest<{ commissions: LiveCommissionRow[] }>('/api/erp/flexiload/commissions'),
      ]);
      setOperators(opRes.operators);
      setCommissions(commRes.commissions);
      if (commRes.commissions.length > 0 && !selectedCommOpId) {
        const first = commRes.commissions[0];
        setSelectedCommOpId(first.operatorId);
        setCommMode(first.commissionMode);
        setCommPercent(String(first.flatPercent));
        setCommFlat(String(first.flatFee));
        if (first.slabs.length > 0) setSlabs(first.slabs);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch Flexiload operators.');
    } finally {
      setLoading(false);
    }
  }, [selectedCommOpId]);

  useEffect(() => {
    fetchLiveOperators();
  }, [fetchLiveOperators]);

  // Re-fetch live commissions whenever user switches to Commission page
  useEffect(() => {
    if (subPage === 'commission') {
      apiRequest<{ commissions: LiveCommissionRow[] }>('/api/erp/flexiload/commissions')
        .then((res) => setCommissions(res.commissions))
        .catch(() => {});
    }
  }, [subPage]);

  const scopedOperators = useMemo(() => {
    if (panelScope === 'all_branches') return operators;
    return operators.filter((o) => o.branchId === activeBranchId);
  }, [operators, panelScope, activeBranchId]);

  const selectedCommRow = useMemo(
    () => commissions.find((c) => c.operatorId === selectedCommOpId) || commissions[0],
    [commissions, selectedCommOpId]
  );

  function loadCommissionEditor(row: LiveCommissionRow) {
    setSelectedCommOpId(row.operatorId);
    setCommMode(row.commissionMode);
    setCommPercent(String(row.flatPercent));
    setCommFlat(String(row.flatFee));
    setSlabs(
      row.slabs.length > 0
        ? row.slabs
        : [
            { minAmount: 20, maxAmount: 200, mode: 'flat_percent', value: row.flatPercent || 2.5 },
            { minAmount: 201, maxAmount: 5000, mode: 'flat_percent', value: (row.flatPercent || 2.5) + 0.25 },
          ]
    );
  }

  function startEditOperator(op: MfsOperator) {
    setEditingOpId(op.id);
    setOpName(op.name);
    setOpCode(op.operatorCode || '');
    setOpPrefixes((op.numberPrefixes || []).join(', '));
    setOpSim(op.simOrWalletNumber);
    setOpDevice(op.deviceLabel || '');
    setOpBranchId(op.branchId);
    setOpDailyLimit(String(op.dailyLimit));
    setOpMonthlyLimit(String(op.monthlyLimit));
    setError(null);
    setNotice(null);
  }

  function resetOperatorForm() {
    setEditingOpId(null);
    setOpName('');
    setOpCode('');
    setOpPrefixes('');
    setOpSim('');
    setOpDevice('');
    setOpFloat('5000');
    setOpDailyLimit('80000');
    setOpMonthlyLimit('1200000');
  }

  async function handleSaveOperator(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (editingOpId) {
        await apiRequest(`/api/erp/flexiload/operators/${editingOpId}`, {
          method: 'PUT',
          body: {
            name: opName,
            operatorCode: opCode,
            numberPrefixes: opPrefixes,
            simOrWalletNumber: opSim,
            deviceLabel: opDevice,
            branchId: opBranchId,
            defaultDsrCommissionRate: Number(opDsrRate) || 2.7,
            dailyLimit: Number(opDailyLimit) || 80000,
            monthlyLimit: Number(opMonthlyLimit) || 1200000,
          },
        });
        setNotice(`Updated Flexiload operator "${opName}" — synced live to Operator-Wise Commission.`);
      } else {
        const res = await apiRequest<{ operator: MfsOperator }>('/api/erp/flexiload/operators', {
          method: 'POST',
          body: {
            name: opName,
            operatorCode: opCode,
            numberPrefixes: opPrefixes,
            simOrWalletNumber: opSim || '01700-000000',
            deviceLabel: opDevice || `${opName} Counter SIM`,
            branchId: opBranchId || activeBranchId,
            floatBalance: Number(opFloat) || 0,
            defaultDsrCommissionRate: Number(opDsrRate) || 2.7,
            dailyLimit: Number(opDailyLimit) || 80000,
            monthlyLimit: Number(opMonthlyLimit) || 1200000,
          },
        });
        setNotice(`Added "${res.operator.name}" (${res.operator.operatorCode}) — ready in POS and Commission Setup.`);
        setSelectedCommOpId(res.operator.id);
      }
      resetOperatorForm();
      await fetchLiveOperators();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save operator.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleOperatorStatus(op: MfsOperator) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/flexiload/operators/${op.id}`, {
        method: 'PUT',
        body: { active: !op.active },
      });
      setNotice(`${op.name} is now ${!op.active ? 'Enabled' : 'Disabled'}.`);
      await fetchLiveOperators();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle status.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCommission(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCommRow) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/erp/flexiload/commissions/${selectedCommRow.operatorId}`, {
        method: 'PUT',
        body: {
          commissionMode: commMode,
          flatPercent: Number(commPercent) || 0,
          flatFee: Number(commFlat) || 0,
          slabs: commMode === 'slab' ? slabs : [],
        },
      });
      setNotice(`Saved commission rate for ${selectedCommRow.operatorName} (${selectedCommRow.operatorCode}).`);
      await fetchLiveOperators();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save commission rule.');
    } finally {
      setBusy(false);
    }
  }

  const previewCalc = useMemo(() => {
    const amt = Number(previewAmount) || 0;
    return calculateDynamicCommission({
      amount: amt,
      commissionMode: commMode,
      flatPercent: Number(commPercent) || 0,
      flatFee: Number(commFlat) || 0,
      slabs,
      feeDirection: 'earned_commission',
    });
  }, [previewAmount, commMode, commPercent, commFlat, slabs]);

  const branchNameById = useMemo(
    () => new Map(data.branches.map((b) => [b.id, b.name])),
    [data.branches]
  );

  const activeRefillOp = useMemo(
    () => scopedOperators.find((o) => o.id === refillOpId) || scopedOperators[0],
    [scopedOperators, refillOpId]
  );

  const refillPreview = useMemo(
    () =>
      calculateDsrRefillProfit({
        refillAmount: Number(refillAmount) || 0,
        commissionType: refillCommType,
        commissionRate: Number(refillCommRate) || 0,
      }),
    [refillAmount, refillCommType, refillCommRate]
  );

  async function handleRecordRefill(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRefillOp) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ refill: { refillAmount: number; dsrCommissionAmount: number; totalFloatAdded: number; operatorName: string } }>(
        '/api/erp/flexiload/refills',
        {
          method: 'POST',
          branchId: activeBranchId,
          idempotencyKey: `refill_${Date.now()}_${activeRefillOp.id}`,
          body: {
            operatorId: activeRefillOp.id,
            refillAmount: Number(refillAmount) || 0,
            commissionType: refillCommType,
            commissionRate: Number(refillCommRate) || 0,
            paymentSource: refillSource,
            bankAccountId: refillSource === 'bank_account' ? refillBankId : undefined,
            dsrName: refillDsrName,
            note: refillNote || `Refill Stock (${activeRefillOp.name})`,
            branchId: activeBranchId,
          },
        }
      );
      setRefillNote('');
      setNotice(
        `Refilled ${res.refill.operatorName}: Paid ${formatBDT(res.refill.refillAmount)} → Added ${formatBDT(res.refill.totalFloatAdded)} Float · Auto-Posted ${formatBDT(res.refill.dsrCommissionAmount)} DSR Commission Net Profit!`
      );
      await fetchLiveOperators();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record Flexiload refill.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Flexiload Operators, Commissions &amp; DSR Stock Refills
          </h1>
          <p className="text-xs text-slate-600">
            Manage telecom operators, auto-prefix detection, live commissions, and DSR stock refills with automatic Net Profit posting.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubPage('setup')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              subPage === 'setup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Operators ({scopedOperators.length})
          </button>
          <button
            type="button"
            onClick={() => setSubPage('commission')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              subPage === 'commission' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Operator Commissions
          </button>
          <button
            type="button"
            onClick={() => setSubPage('refills')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              subPage === 'refills' ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Refill Stock (DSR)
          </button>
        </div>
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">{error}</div>}

      {/* SUBPAGE 1: DEDICATED OPERATOR SETUP */}
      {subPage === 'setup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Operator Directory Table */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Smartphone className="h-4 w-4 text-teal-700" />
                Configured Flexiload Operators
              </div>
              <button
                type="button"
                onClick={fetchLiveOperators}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-2.5 font-medium">Operator / Code</th>
                    <th className="px-4 py-2.5 font-medium">Number Prefixes</th>
                    <th className="px-4 py-2.5 font-medium">Branch / SIM</th>
                    <th className="px-4 py-2.5 font-medium text-right">Float Balance</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        Loading live Flexiload operators...
                      </td>
                    </tr>
                  ) : (
                    scopedOperators.map((op) => (
                      <tr key={op.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{op.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">{op.operatorCode || 'CUSTOM'}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                          {(op.numberPrefixes && op.numberPrefixes.length > 0 ? op.numberPrefixes.join(', ') : 'Any')}
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-slate-700">{branchNameById.get(op.branchId) || 'Main'}</div>
                          <div className="font-mono text-[11px] text-slate-400">{op.simOrWalletNumber}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatBDT(op.floatBalance)}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`font-semibold ${op.active ? 'text-teal-700' : 'text-slate-400'}`}>
                            {op.active ? 'Enabled' : 'Disabled'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => startEditOperator(op)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleOperatorStatus(op)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Power className="h-3 w-3" />
                            {op.active ? 'Disable' : 'Enable'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Add / Edit Operator Form */}
          <form
            onSubmit={handleSaveOperator}
            className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Plus className="h-4 w-4 text-teal-700" />
                {editingOpId ? 'Edit Flexiload Operator' : 'Add Flexiload Operator'}
              </h2>
              {editingOpId && (
                <button
                  type="button"
                  onClick={resetOperatorForm}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="flx-name" className="block font-medium text-slate-700">Operator Name</label>
                <input
                  id="flx-name"
                  type="text"
                  required
                  value={opName}
                  onChange={(e) => setOpName(e.target.value)}
                  placeholder="e.g., Skitto or Grameenphone"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="flx-code" className="block font-medium text-slate-700">Operator Code</label>
                <input
                  id="flx-code"
                  type="text"
                  required
                  value={opCode}
                  onChange={(e) => setOpCode(e.target.value.toUpperCase())}
                  placeholder="e.g., SKT, GP, ROBI"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="flx-prefix" className="block font-medium text-slate-700">
                  Mobile Number Prefixes (comma-separated)
                </label>
                <input
                  id="flx-prefix"
                  type="text"
                  value={opPrefixes}
                  onChange={(e) => setOpPrefixes(e.target.value)}
                  placeholder="e.g., 017, 013"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label htmlFor="flx-sim" className="block font-medium text-slate-700">Agent SIM Number</label>
                <input
                  id="flx-sim"
                  type="text"
                  value={opSim}
                  onChange={(e) => setOpSim(e.target.value)}
                  placeholder="01700-991100"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label htmlFor="flx-branch" className="block font-medium text-slate-700">Assigned Branch</label>
                <select
                  id="flx-branch"
                  value={opBranchId}
                  onChange={(e) => setOpBranchId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {data.branches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name}
                    </option>
                  ))}
                </select>
              </div>
              {!editingOpId && (
                <div>
                  <label htmlFor="flx-float" className="block font-medium text-slate-700">Opening Float (BDT)</label>
                  <input
                    id="flx-float"
                    type="number"
                    min="0"
                    value={opFloat}
                    onChange={(e) => setOpFloat(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
              )}
              <div>
                <label htmlFor="flx-daily" className="block font-medium text-slate-700">Daily Limit (BDT)</label>
                <input
                  id="flx-daily"
                  type="number"
                  min="0"
                  value={opDailyLimit}
                  onChange={(e) => setOpDailyLimit(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              {editingOpId ? 'Save Operator Changes' : 'Save & Sync to Commission Page'}
            </button>
          </form>
        </div>
      )}

      {/* SUBPAGE 2: LIVE API-LINKED OPERATOR-WISE COMMISSION */}
      {subPage === 'commission' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Live Synced Operators List */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-slate-900">Synced Operators</div>
                <div className="text-[11px] text-slate-500">Loaded live from Operator Setup API</div>
              </div>
              <CheckCircle2 className="h-4 w-4 text-teal-700" />
            </div>
            <div className="divide-y divide-slate-100">
              {commissions.map((row) => {
                const isSelected = selectedCommRow?.operatorId === row.operatorId;
                return (
                  <button
                    key={row.operatorId}
                    type="button"
                    onClick={() => loadCommissionEditor(row)}
                    className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {row.operatorName} <span className="font-mono text-slate-500">({row.operatorCode})</span>
                      </span>
                      <span className="font-mono text-xs font-semibold text-teal-800">
                        {row.commissionMode === 'flat_percent'
                          ? `${row.flatPercent}%`
                          : row.commissionMode === 'flat_fee'
                          ? `${formatBDT(row.flatFee)} flat`
                          : row.commissionMode === 'combo'
                          ? `${formatBDT(row.flatFee)} + ${row.flatPercent}%`
                          : `${row.slabs.length} slabs`}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span>Prefixes: {row.numberPrefixes.join(', ') || 'Any'}</span>
                      <span>{row.active ? 'Enabled' : 'Disabled'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Commission Rule Editor + Earnings Preview */}
          {selectedCommRow && (
            <div className="lg:col-span-7 space-y-5">
              <form
                onSubmit={handleSaveCommission}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs"
              >
                <div className="border-b border-slate-200 pb-3 flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Commission Rule — {selectedCommRow.operatorName} ({selectedCommRow.operatorCode})
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Changes take effect immediately in Unified POS and Flexiload billing.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="comm-mode" className="block font-medium text-slate-700">Rate Type</label>
                    <select
                      id="comm-mode"
                      value={commMode}
                      onChange={(e) => setCommMode(e.target.value as CommissionMode)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="flat_percent">Percentage (%)</option>
                      <option value="flat_fee">Flat Amount (BDT)</option>
                      <option value="combo">Flat + Percentage</option>
                      <option value="slab">Amount-Range Slabs</option>
                    </select>
                  </div>
                  {(commMode === 'flat_percent' || commMode === 'combo' || commMode === 'slab') && (
                    <div>
                      <label htmlFor="comm-pct" className="block font-medium text-slate-700">
                        {commMode === 'slab' ? 'Fallback Rate (%)' : 'Commission (%)'}
                      </label>
                      <input
                        id="comm-pct"
                        type="number"
                        step="0.01"
                        min="0"
                        value={commPercent}
                        onChange={(e) => setCommPercent(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                      />
                    </div>
                  )}
                  {(commMode === 'flat_fee' || commMode === 'combo') && (
                    <div>
                      <label htmlFor="comm-flat" className="block font-medium text-slate-700">Flat Amount (BDT)</label>
                      <input
                        id="comm-flat"
                        type="number"
                        step="0.01"
                        min="0"
                        value={commFlat}
                        onChange={(e) => setCommFlat(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                      />
                    </div>
                  )}
                </div>

                {commMode === 'slab' && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">Amount-Range Commission Slabs</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSlabs((prev) => [...prev, { minAmount: 5001, maxAmount: 25000, mode: 'flat_percent', value: 3.0 }])
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        + Add Slab
                      </button>
                    </div>
                    {slabs.map((slab, idx) => (
                      <div key={idx} className="grid grid-cols-4 gap-2">
                        <input
                          type="number"
                          aria-label={`Slab ${idx + 1} min amount`}
                          value={slab.minAmount}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, minAmount: Number(e.target.value) || 0 } : s))
                            )
                          }
                          placeholder="Min"
                          className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                        />
                        <input
                          type="number"
                          aria-label={`Slab ${idx + 1} max amount`}
                          value={slab.maxAmount}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, maxAmount: Number(e.target.value) || 0 } : s))
                            )
                          }
                          placeholder="Max"
                          className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                        />
                        <select
                          aria-label={`Slab ${idx + 1} type`}
                          value={slab.mode}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, mode: e.target.value as 'flat_percent' | 'flat_fee' } : s
                              )
                            )
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1.5"
                        >
                          <option value="flat_percent">%</option>
                          <option value="flat_fee">Flat ৳</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          aria-label={`Slab ${idx + 1} value`}
                          value={slab.value}
                          onChange={(e) =>
                            setSlabs((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, value: Number(e.target.value) || 0 } : s))
                            )
                          }
                          placeholder="Rate"
                          className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-slate-900 px-5 py-2 font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  Save Operator Commission
                </button>
              </form>

              {/* Live Net Payout & Earnings Preview */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                  <Calculator className="h-4 w-4 text-teal-700" />
                  Live Net Payout & Your Profit Preview
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label htmlFor="flx-preview-amt" className="font-medium text-slate-700">
                    Test Recharge Amount (BDT)
                  </label>
                  <input
                    id="flx-preview-amt"
                    type="number"
                    min="10"
                    value={previewAmount}
                    onChange={(e) => setPreviewAmount(e.target.value)}
                    className="w-36 rounded-lg border border-slate-300 px-3 py-1.5 font-mono font-semibold"
                  />
                  <span className="text-[11px] text-slate-500">Matched Rule: {previewCalc.matchedRuleDescription}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 pt-2">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Customer Pays</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {formatBDT(previewCalc.amount)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Net Float Cost</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {formatBDT(Math.max(0, previewCalc.amount - previewCalc.earnedCommission))}
                    </div>
                  </div>
                  <div className="rounded-lg border border-teal-200 bg-teal-50 p-3">
                    <div className="text-[11px] text-teal-800">Your Profit (Earned)</div>
                    <div className="mt-1 font-mono text-base font-bold text-teal-800 tabular-nums">
                      {formatBDT(previewCalc.earnedCommission)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBPAGE 3: REFILL STOCK (DSR COMMISSION AUTO-PROFIT) */}
      {subPage === 'refills' && (
        <div className="space-y-6">
          <form onSubmit={handleRecordRefill} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Flexiload Operator Stock Refill &amp; DSR Commission Auto-Profit
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Refilling an operator SIM (e.g. ৳10,000 at 2.7% DSR rate) adds ৳10,270 to Float, deducts ৳10,000 from Cash/Bank, and automatically posts ৳270 Net Profit to Accounting.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label htmlFor="refill-op" className="block font-medium text-slate-700">Flexiload Operator</label>
                <select
                  id="refill-op"
                  value={activeRefillOp?.id || ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    setRefillOpId(id);
                    const found = scopedOperators.find((o) => o.id === id);
                    if (found) {
                      setRefillCommType(found.defaultDsrCommissionType || 'percent');
                      setRefillCommRate(String(found.defaultDsrCommissionRate ?? found.flatPercent ?? 2.7));
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {scopedOperators.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.name} ({op.operatorCode}) — Float {formatBDT(op.floatBalance)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="refill-amt" className="block font-medium text-slate-700">Refill Paid Amount (BDT)</label>
                <input
                  id="refill-amt"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={refillAmount}
                  onChange={(e) => setRefillAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-bold text-sm"
                />
              </div>
              <div>
                <label htmlFor="refill-rate" className="block font-medium text-slate-700">DSR Commission Rate</label>
                <div className="mt-1 flex gap-1.5">
                  <select
                    value={refillCommType}
                    onChange={(e) => setRefillCommType(e.target.value as 'percent' | 'flat_per_1000')}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-2"
                  >
                    <option value="percent">%</option>
                    <option value="flat_per_1000">৳/1k</option>
                  </select>
                  <input
                    id="refill-rate"
                    type="number"
                    step="0.01"
                    min="0"
                    value={refillCommRate}
                    onChange={(e) => setRefillCommRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="refill-src" className="block font-medium text-slate-700">Paid From</label>
                <select
                  id="refill-src"
                  value={refillSource}
                  onChange={(e) => setRefillSource(e.target.value as 'cash_drawer' | 'bank_account')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="cash_drawer">Cash Drawer</option>
                  <option value="bank_account">Bank Account</option>
                </select>
              </div>
              {refillSource === 'bank_account' && (
                <div>
                  <label htmlFor="refill-bank" className="block font-medium text-slate-700">Select Bank Account</label>
                  <select
                    id="refill-bank"
                    value={refillBankId}
                    onChange={(e) => setRefillBankId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    {data.bankAccounts.map((bk) => (
                      <option key={bk.id} value={bk.id}>{bk.bankName} ({bk.accountNumber.slice(-4)})</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="refill-dsr" className="block font-medium text-slate-700">DSR / Distributor Name</label>
                <input
                  id="refill-dsr"
                  type="text"
                  value={refillDsrName}
                  onChange={(e) => setRefillDsrName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="refill-note" className="block font-medium text-slate-700">Note / Slip Reference</label>
                <input
                  id="refill-note"
                  type="text"
                  value={refillNote}
                  onChange={(e) => setRefillNote(e.target.value)}
                  placeholder="Optional DSR voucher number"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            {/* Live DSR Profit Calculation Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
              <div>
                <div className="text-[11px] text-slate-600">Cash / Bank Paid to DSR</div>
                <div className="mt-0.5 font-mono text-base font-bold text-slate-900">{formatBDT(refillPreview.refillAmount)}</div>
              </div>
              <div>
                <div className="text-[11px] text-emerald-800 font-semibold">DSR Commission (Auto Net Profit)</div>
                <div className="mt-0.5 font-mono text-base font-bold text-emerald-700">+{formatBDT(refillPreview.dsrCommissionAmount)}</div>
              </div>
              <div>
                <div className="text-[11px] text-teal-900 font-semibold">Total Float Added to SIM</div>
                <div className="mt-0.5 font-mono text-base font-bold text-teal-800">{formatBDT(refillPreview.totalFloatAdded)}</div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !activeRefillOp}
                className="rounded-lg bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                {busy ? 'Posting Stock Refill...' : `Confirm Stock Refill (+${formatBDT(refillPreview.dsrCommissionAmount)} Net Profit)`}
              </button>
            </div>
          </form>

          {/* Refill Stock & DSR Profit History */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">Refill Stock &amp; DSR Commission History ({data.flexiloadRefills.length})</span>
              <span className="font-mono text-xs font-bold text-emerald-700">
                Total DSR Profit: {formatBDT(data.flexiloadRefills.reduce((s, r) => s + r.dsrCommissionAmount, 0))}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-2.5 font-medium">Date / Ref</th>
                    <th className="px-4 py-2.5 font-medium">Operator</th>
                    <th className="px-4 py-2.5 font-medium">Paid From</th>
                    <th className="px-4 py-2.5 font-medium text-right">Refill Paid</th>
                    <th className="px-4 py-2.5 font-medium text-right">DSR Profit</th>
                    <th className="px-4 py-2.5 font-medium text-right">Float Added</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.flexiloadRefills.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-semibold text-slate-800">{r.referenceNo}</div>
                        <div className="text-[11px] text-slate-400">{r.createdAt.slice(0, 10)} · {r.dsrName}</div>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{r.operatorName} ({r.operatorCode})</td>
                      <td className="px-4 py-2.5 text-slate-600">{r.bankLabel || 'Cash Drawer'}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatBDT(r.refillAmount)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700">+{formatBDT(r.dsrCommissionAmount)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-teal-800">{formatBDT(r.totalFloatAdded)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
