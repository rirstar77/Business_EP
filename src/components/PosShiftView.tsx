import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  History,
  PlayCircle,
  RefreshCw,
  Square,
} from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { FormModal } from './ui/FormModal';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { applyShiftCorrectionsToSnapshot, roundMoney } from '../shared/commissionEngine';
import type { PosShiftCorrection, PosShiftSession, ShiftBalanceSnapshot } from '../shared/types';

interface PosShiftViewProps {
  data: ErpBootstrapPayload;
  activeBranchId: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

interface ShiftStateResponse {
  activeShift: PosShiftSession | null;
  lastClosedShift: PosShiftSession | null;
  carriedForwardBalances: ShiftBalanceSnapshot;
  liveSnapshot: ShiftBalanceSnapshot;
  history: PosShiftSession[];
}

interface PendingCorrection {
  targetType: PosShiftCorrection['targetType'];
  targetKey: string;
  targetLabel: string;
  previousBalance: number;
  correctedBalance: number;
  reason: string;
}

export function PosShiftView({ data, activeBranchId, onRefresh, onToast }: PosShiftViewProps) {
  const [shiftState, setShiftState] = useState<ShiftStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Pre-open staged corrections (before clicking Accept & Start Day)
  const [preOpenCorrections, setPreOpenCorrections] = useState<PendingCorrection[]>([]);
  const [openNotes, setOpenNotes] = useState('');

  // Correction Modal (used for both before_open and before_close)
  const [corModalOpen, setCorModalOpen] = useState(false);
  const [corStage, setCorStage] = useState<'before_open' | 'before_close'>('before_open');
  const [corTargetType, setCorTargetType] = useState<PosShiftCorrection['targetType']>('productServiceDrawer');
  const [corTargetKey, setCorTargetKey] = useState('productServiceDrawer');
  const [corTargetLabel, setCorTargetLabel] = useState('Product & Service Drawer');
  const [corPrevVal, setCorPrevVal] = useState(0);
  const [corNewVal, setCorNewVal] = useState('0');
  const [corReason, setCorReason] = useState('');

  // Close Shift Modal (Expected vs Actual count)
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [actualProd, setActualProd] = useState('0');
  const [actualMfs, setActualMfs] = useState('0');
  const [actualFlexi, setActualFlexi] = useState('0');
  const [actualSims, setActualSims] = useState<Record<string, string>>({});
  const [closeNotes, setCloseNotes] = useState('');

  const activeOps = useMemo(() => data.mfsOperators.filter((o) => o.active), [data.mfsOperators]);
  const branchName = useMemo(
    () => data.branches.find((b) => b.id === activeBranchId)?.name || 'Main Branch',
    [data.branches, activeBranchId]
  );

  const loadShiftState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ShiftStateResponse>('/api/v1/shifts/state', {
        branchId: activeBranchId,
      });
      setShiftState(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load POS shift state.', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeBranchId, onToast]);

  useEffect(() => {
    loadShiftState();
  }, [loadShiftState]);

  const previewOpeningSnapshot = useMemo(() => {
    if (!shiftState) return null;
    const applied = applyShiftCorrectionsToSnapshot(
      shiftState.carriedForwardBalances,
      preOpenCorrections
    );
    applied.cashDrawer = roundMoney(
      applied.productServiceDrawer + applied.mfsDrawer + applied.flexiloadDrawer
    );
    return applied;
  }, [shiftState, preOpenCorrections]);

  function openCorrectionModal(
    stage: 'before_open' | 'before_close',
    targetType: PosShiftCorrection['targetType'],
    targetKey: string,
    targetLabel: string,
    currentBalance: number
  ) {
    setCorStage(stage);
    setCorTargetType(targetType);
    setCorTargetKey(targetKey);
    setCorTargetLabel(targetLabel);
    setCorPrevVal(currentBalance);
    setCorNewVal(String(currentBalance));
    setCorReason('');
    setCorModalOpen(true);
  }

  async function handleSaveCorrection(e: React.FormEvent) {
    e.preventDefault();
    const nextVal = roundMoney(Math.max(0, Number(corNewVal) || 0));
    if (!corReason.trim()) {
      onToast('Please enter a mandatory reason for this balance correction.', 'error');
      return;
    }

    if (corStage === 'before_open') {
      setPreOpenCorrections((prev) => [
        ...prev.filter((c) => !(c.targetType === corTargetType && c.targetKey === corTargetKey)),
        {
          targetType: corTargetType,
          targetKey: corTargetKey,
          targetLabel: corTargetLabel,
          previousBalance: corPrevVal,
          correctedBalance: nextVal,
          reason: corReason.trim(),
        },
      ]);
      setCorModalOpen(false);
      onToast(`Staged pre-open correction for ${corTargetLabel}. Click "Accept & Start Day" to apply.`);
      return;
    }

    setBusy(true);
    try {
      await apiRequest('/api/v1/shifts/correction', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          targetType: corTargetType,
          targetKey: corTargetKey,
          targetLabel: corTargetLabel,
          correctedBalance: nextVal,
          reason: corReason.trim(),
        },
      });
      setCorModalOpen(false);
      await loadShiftState();
      await onRefresh();
      onToast(`Applied audited correction to ${corTargetLabel}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to apply correction.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleAcceptAndStartDay() {
    setBusy(true);
    try {
      const res = await apiRequest<{ shift: PosShiftSession }>('/api/v1/shifts/open', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          corrections: preOpenCorrections,
          notes: openNotes,
        },
      });
      setPreOpenCorrections([]);
      setOpenNotes('');
      await loadShiftState();
      await onRefresh();
      onToast(`Opened POS Day Shift ${res.shift.shiftNo} with carried-forward balances.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to open POS shift.', 'error');
    } finally {
      setBusy(false);
    }
  }

  function openCloseShiftDialog() {
    if (!shiftState) return;
    const live = shiftState.liveSnapshot;
    setActualProd(String(live.productServiceDrawer));
    setActualMfs(String(live.mfsDrawer));
    setActualFlexi(String(live.flexiloadDrawer));
    const simMap: Record<string, string> = {};
    for (const op of activeOps) {
      simMap[op.id] = String(live.simWallets[op.id] ?? op.floatBalance);
    }
    setActualSims(simMap);
    setCloseNotes('');
    setCloseModalOpen(true);
  }

  async function handleCloseShift(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const prodVal = roundMoney(Math.max(0, Number(actualProd) || 0));
      const mfsVal = roundMoney(Math.max(0, Number(actualMfs) || 0));
      const flexiVal = roundMoney(Math.max(0, Number(actualFlexi) || 0));
      const simWallets: Record<string, number> = {};
      for (const op of activeOps) {
        simWallets[op.id] = roundMoney(Math.max(0, Number(actualSims[op.id] ?? op.floatBalance) || 0));
      }
      const res = await apiRequest<{ shift: PosShiftSession }>('/api/v1/shifts/close', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          closingBalances: {
            cashDrawer: roundMoney(prodVal + mfsVal + flexiVal),
            productServiceDrawer: prodVal,
            mfsDrawer: mfsVal,
            flexiloadDrawer: flexiVal,
            simWallets,
          },
          notes: closeNotes,
        },
      });
      setCloseModalOpen(false);
      await loadShiftState();
      await onRefresh();
      onToast(
        `Closed shift ${res.shift.shiftNo}. Closing balances will automatically carry forward tomorrow.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to close shift.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const historyColumns: DataTableColumn<PosShiftSession>[] = [
    {
      key: 'shiftNo',
      header: 'Shift #',
      render: (s) => (
        <div>
          <div className="font-mono font-bold text-slate-900">{s.shiftNo}</div>
          <div className="text-[11px] text-slate-500">{s.openedAt.slice(0, 16).replace('T', ' ')}</div>
        </div>
      ),
    },
    {
      key: 'staff',
      header: 'Opened / Closed By',
      render: (s) => (
        <div className="text-xs">
          <div className="font-medium text-slate-800">Open: {s.openedBy}</div>
          <div className="text-[11px] text-slate-500">Close: {s.closedBy || 'Active Shift'}</div>
        </div>
      ),
    },
    {
      key: 'opening',
      header: 'Opening Cash Drawer',
      align: 'right',
      render: (s) => (
        <span className="font-mono font-semibold text-slate-800">
          {formatBDT(s.openingBalances.cashDrawer)}
        </span>
      ),
    },
    {
      key: 'closing',
      header: 'Closing Cash Drawer',
      align: 'right',
      render: (s) => (
        <span className="font-mono font-bold text-teal-800">
          {s.closingBalances ? formatBDT(s.closingBalances.cashDrawer) : 'Open'}
        </span>
      ),
    },
    {
      key: 'variance',
      header: 'Cash Variance',
      align: 'right',
      render: (s) => {
        if (!s.closingBalances || !s.expectedClosingBalances) {
          return <span className="text-xs text-slate-400">—</span>;
        }
        const v = roundMoney(s.closingBalances.cashDrawer - s.expectedClosingBalances.cashDrawer);
        return (
          <span
            className={`font-mono font-bold ${
              Math.abs(v) < 0.01 ? 'text-emerald-700' : v > 0 ? 'text-sky-700' : 'text-red-700'
            }`}
          >
            {v > 0 ? `+${formatBDT(v)}` : formatBDT(v)}
          </span>
        );
      },
    },
    {
      key: 'corrections',
      header: 'Corrections',
      align: 'center',
      render: (s) => (
        <span className="font-mono text-xs font-semibold text-slate-700">{s.corrections.length}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (s) => (
        <span
          className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
            s.status === 'open'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-slate-200 bg-slate-100 text-slate-700'
          }`}
        >
          {s.status}
        </span>
      ),
    },
  ];

  if (loading || !shiftState) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading POS Opening &amp; Closing Register...
      </div>
    );
  }

  const activeShift = shiftState.activeShift;
  const displaySnap = activeShift ? shiftState.liveSnapshot : previewOpeningSnapshot || shiftState.carriedForwardBalances;

  const drawerRows: Array<{
    targetType: PosShiftCorrection['targetType'];
    targetKey: string;
    label: string;
    sublabel: string;
    carried: number;
    current: number;
    editable: boolean;
  }> = [
    {
      targetType: 'cashDrawer',
      targetKey: 'cashDrawer',
      label: 'Total Cash Drawer (Combined)',
      sublabel: 'Sum of Product & Service + MFS + Flexiload Cash Drawers',
      carried: shiftState.carriedForwardBalances.cashDrawer,
      current: displaySnap.cashDrawer,
      editable: false,
    },
    {
      targetType: 'productServiceDrawer',
      targetKey: 'productServiceDrawer',
      label: 'Product & Service Drawer',
      sublabel: 'Retail sales, service bills & product due cash',
      carried: shiftState.carriedForwardBalances.productServiceDrawer,
      current: displaySnap.productServiceDrawer,
      editable: true,
    },
    {
      targetType: 'mfsDrawer',
      targetKey: 'mfsDrawer',
      label: 'MFS & Bangla QR Drawer',
      sublabel: 'bKash, Nagad, Rocket, Upay counter cash',
      carried: shiftState.carriedForwardBalances.mfsDrawer,
      current: displaySnap.mfsDrawer,
      editable: true,
    },
    {
      targetType: 'flexiloadDrawer',
      targetKey: 'flexiloadDrawer',
      label: 'Flexiload Drawer',
      sublabel: 'Daily telecom recharge counter cash',
      carried: shiftState.carriedForwardBalances.flexiloadDrawer,
      current: displaySnap.flexiloadDrawer,
      editable: true,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            POS Daily Opening &amp; Closing Register
          </h1>
          <p className="text-xs text-slate-600">
            Branch: <strong>{branchName}</strong> · Yesterday&apos;s Closing Balance automatically carries forward as today&apos;s Opening Balance across all Cash Drawers &amp; SIM Wallets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadShiftState}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {activeShift ? (
            <button
              type="button"
              onClick={openCloseShiftDialog}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              Close Day &amp; Verify Variance
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleAcceptAndStartDay}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-60"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              Accept &amp; Start Day
            </button>
          )}
        </div>
      </div>

      {/* Status Banner */}
      {activeShift ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
            <div>
              <div className="text-sm font-bold text-emerald-950">
                Active Shift Open: <span className="font-mono">{activeShift.shiftNo}</span>
              </div>
              <div className="text-xs text-emerald-800">
                Opened by <strong>{activeShift.openedBy}</strong> at{' '}
                {activeShift.openedAt.slice(0, 16).replace('T', ' ')} · Live balances below update automatically with every POS sale, MFS refill, expense &amp; due collection.
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-emerald-800">Opening Cash Drawer</div>
            <div className="font-mono text-base font-bold text-emerald-950">
              {formatBDT(activeShift.openingBalances.cashDrawer)}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ClipboardCheck className="h-5 w-5 text-amber-700 shrink-0" />
            <div>
              <div className="text-sm font-bold text-amber-950">
                Ready to Open Today&apos;s POS Shift (Carry-Forward Loaded)
              </div>
              <div className="text-xs text-amber-900">
                {shiftState.lastClosedShift
                  ? `Carried forward from closed shift ${shiftState.lastClosedShift.shiftNo} (${shiftState.lastClosedShift.closedAt?.slice(0, 10)}).`
                  : 'Initialized from current live drawer & SIM wallet balances.'}{' '}
                Verify balances below, record any Correction with a reason if cash/float differs, or click <strong>Accept &amp; Start Day</strong>.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={openNotes}
              onChange={(e) => setOpenNotes(e.target.value)}
              placeholder="Optional opening note..."
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs w-52"
            />
          </div>
        </div>
      )}

      {/* Drawers & SIM Wallets Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Cash Drawers Card */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Cash Drawers (4-Head Register)</h2>
              <p className="text-[11px] text-slate-500">
                {activeShift ? 'Live expected balances — apply pre-close Correction if physical cash differs' : 'Carried-forward opening balances — click Correction to adjust before opening'}
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {drawerRows.map((row) => {
              const staged = preOpenCorrections.find(
                (c) => c.targetType === row.targetType && c.targetKey === row.targetKey
              );
              return (
                <div key={row.targetKey} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">{row.label}</div>
                    <div className="text-[11px] text-slate-500">{row.sublabel}</div>
                    {staged && (
                      <div className="mt-1 text-[11px] font-medium text-amber-700">
                        Pre-open correction staged: {formatBDT(staged.previousBalance)} →{' '}
                        {formatBDT(staged.correctedBalance)} ({staged.reason})
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {formatBDT(row.current)}
                      </div>
                      {!activeShift && (
                        <div className="text-[10px] text-slate-400">
                          Carry-fwd: {formatBDT(row.carried)}
                        </div>
                      )}
                    </div>
                    {row.editable && (
                      <button
                        type="button"
                        onClick={() =>
                          openCorrectionModal(
                            activeShift ? 'before_close' : 'before_open',
                            row.targetType,
                            row.targetKey,
                            row.label,
                            row.current
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        Correction
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* MFS & Flexiload SIM Wallets Card */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <h2 className="text-sm font-bold text-slate-900">
              MFS &amp; Flexiload SIM Wallets ({activeOps.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Carried-forward digital wallet float across GP, Robi, Banglalink, bKash, Nagad &amp; Rocket SIMs
            </p>
          </div>
          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
            {activeOps.map((op) => {
              const curVal = displaySnap.simWallets[op.id] ?? op.floatBalance;
              const staged = preOpenCorrections.find(
                (c) => c.targetType === 'simWallet' && c.targetKey === op.id
              );
              return (
                <div key={op.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">{op.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {op.simOrWalletNumber} · {op.category}
                    </div>
                    {staged && (
                      <div className="mt-0.5 text-[11px] text-amber-700 font-medium">
                        Correction: {formatBDT(staged.previousBalance)} → {formatBDT(staged.correctedBalance)} ({staged.reason})
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="font-mono text-sm font-bold text-teal-800 tabular-nums">
                      {formatBDT(curVal)}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openCorrectionModal(
                          activeShift ? 'before_close' : 'before_open',
                          'simWallet',
                          op.id,
                          `${op.name} (${op.simOrWalletNumber})`,
                          curVal
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      Correction
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Active Shift Audited Corrections Log */}
      {activeShift && activeShift.corrections.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Audited Balance Corrections on Shift {activeShift.shiftNo} ({activeShift.corrections.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500">
                  <th className="pb-2">Stage</th>
                  <th className="pb-2">Drawer / SIM Wallet</th>
                  <th className="pb-2 text-right">Previous</th>
                  <th className="pb-2 text-right">Corrected</th>
                  <th className="pb-2 text-right">Delta</th>
                  <th className="pb-2">Reason</th>
                  <th className="pb-2">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeShift.corrections.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 uppercase text-[10px] font-bold text-slate-600">
                      {c.stage.replace('_', ' ')}
                    </td>
                    <td className="py-2 font-semibold text-slate-900">{c.targetLabel}</td>
                    <td className="py-2 text-right font-mono">{formatBDT(c.previousBalance)}</td>
                    <td className="py-2 text-right font-mono font-bold text-teal-800">
                      {formatBDT(c.correctedBalance)}
                    </td>
                    <td
                      className={`py-2 text-right font-mono font-semibold ${
                        c.delta >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {c.delta >= 0 ? `+${formatBDT(c.delta)}` : formatBDT(c.delta)}
                    </td>
                    <td className="py-2 text-slate-700">{c.reason}</td>
                    <td className="py-2 text-slate-500">{c.correctedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Shift History Table */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          <History className="h-3.5 w-3.5" />
          Shift Opening &amp; Closing History
        </div>
        <DataTable
          rows={shiftState.history}
          columns={historyColumns}
          getRowKey={(s) => s.id}
          emptyMessage="No shift sessions logged for this branch yet."
        />
      </div>

      {/* Audited Balance Correction Modal */}
      <FormModal
        open={corModalOpen}
        onClose={() => setCorModalOpen(false)}
        title={`Balance Correction — ${corTargetLabel}`}
        subtitle={
          corStage === 'before_open'
            ? 'Adjust carried-forward Opening Balance before starting today’s counter shift.'
            : 'Apply an audited mid-shift / pre-close balance correction with mandatory reason.'
        }
        size="sm"
        onSubmit={handleSaveCorrection}
        submitLabel={corStage === 'before_open' ? 'Stage Pre-Open Correction' : 'Apply Audited Correction'}
        submitting={busy}
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between text-xs">
            <span className="text-slate-600">Current System Balance</span>
            <span className="font-mono font-bold text-slate-900">{formatBDT(corPrevVal)}</span>
          </div>
          <div>
            <label htmlFor="shift-cor-val" className="block text-xs font-semibold text-slate-700 mb-1">
              Actual / Corrected Balance (৳) *
            </label>
            <input
              id="shift-cor-val"
              type="number"
              min="0"
              step="0.01"
              required
              value={corNewVal}
              onChange={(e) => setCorNewVal(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-bold"
            />
          </div>
          <div className="text-xs font-mono text-slate-600">
            Variance Delta:{' '}
            <strong
              className={
                roundMoney((Number(corNewVal) || 0) - corPrevVal) >= 0 ? 'text-emerald-700' : 'text-red-700'
              }
            >
              {roundMoney((Number(corNewVal) || 0) - corPrevVal) >= 0 ? '+' : ''}
              {formatBDT(roundMoney((Number(corNewVal) || 0) - corPrevVal))}
            </strong>
          </div>
          <div>
            <label htmlFor="shift-cor-reason" className="block text-xs font-semibold text-slate-700 mb-1">
              Mandatory Correction Reason *
            </label>
            <textarea
              id="shift-cor-reason"
              rows={2}
              required
              value={corReason}
              onChange={(e) => setCorReason(e.target.value)}
              placeholder="e.g. Owner took ৳2,000 home cash after closing, or physical coin recount"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </FormModal>

      {/* Close Shift Modal (Expected vs Actual Count) */}
      <FormModal
        open={closeModalOpen}
        onClose={() => setCloseModalOpen(false)}
        title={`Close Day Shift — ${activeShift?.shiftNo || ''}`}
        subtitle="Enter counted physical cash & SIM float balances. Any difference vs expected is logged as Variance, and closing balances carry forward automatically."
        size="lg"
        onSubmit={handleCloseShift}
        submitLabel="Confirm & Close Day Shift"
        submitting={busy}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                label: 'Product & Service Drawer',
                expected: shiftState.liveSnapshot.productServiceDrawer,
                val: actualProd,
                set: setActualProd,
              },
              {
                label: 'MFS & Bangla QR Drawer',
                expected: shiftState.liveSnapshot.mfsDrawer,
                val: actualMfs,
                set: setActualMfs,
              },
              {
                label: 'Flexiload Drawer',
                expected: shiftState.liveSnapshot.flexiloadDrawer,
                val: actualFlexi,
                set: setActualFlexi,
              },
            ].map((item) => {
              const variance = roundMoney((Number(item.val) || 0) - item.expected);
              return (
                <div key={item.label} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                  <div className="text-xs font-bold text-slate-900">{item.label}</div>
                  <div className="text-[11px] text-slate-500">
                    Expected: <span className="font-mono font-semibold">{formatBDT(item.expected)}</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.val}
                    onChange={(e) => item.set(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold"
                  />
                  <div
                    className={`text-[11px] font-mono font-semibold ${
                      Math.abs(variance) < 0.01
                        ? 'text-emerald-700'
                        : variance > 0
                        ? 'text-sky-700'
                        : 'text-red-700'
                    }`}
                  >
                    Variance: {variance >= 0 ? `+${formatBDT(variance)}` : formatBDT(variance)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-lg border border-slate-200 p-3 space-y-2">
            <div className="text-xs font-bold text-slate-900">SIM Wallet Closing Float Balances</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto">
              {activeOps.map((op) => {
                const expected = shiftState.liveSnapshot.simWallets[op.id] ?? op.floatBalance;
                const val = actualSims[op.id] ?? String(expected);
                const diff = roundMoney((Number(val) || 0) - expected);
                return (
                  <div key={op.id} className="flex items-center justify-between gap-2 rounded-md border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">{op.name}</div>
                      <div className="text-[10px] text-slate-500">Exp: {formatBDT(expected)}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={val}
                        onChange={(e) => setActualSims((p) => ({ ...p, [op.id]: e.target.value }))}
                        className="w-28 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-right"
                      />
                      {Math.abs(diff) >= 0.01 && (
                        <div className={`text-[10px] font-mono ${diff > 0 ? 'text-sky-700' : 'text-red-700'}`}>
                          {diff > 0 ? `+${formatBDT(diff)}` : formatBDT(diff)}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Closing Notes (Optional)</label>
            <input
              type="text"
              value={closeNotes}
              onChange={(e) => setCloseNotes(e.target.value)}
              placeholder="e.g. All cash drawers verified and locked in safe."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </FormModal>
    </div>
  );
}
