import React, { useMemo, useState } from 'react';
import { Plus, QrCode, Settings2 } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { calculateBanglaQrMdrSplit } from '../shared/commissionEngine';

interface BanglaQrMdrSectionProps {
  data: ErpBootstrapPayload;
  activeBranchId: string;
  onRefresh: () => Promise<void>;
}

export function BanglaQrMdrSection({ data, activeBranchId, onRefresh }: BanglaQrMdrSectionProps) {
  const [selectedChannelId, setSelectedChannelId] = useState<string>(data.banglaQrMdrConfigs[0]?.id || '');
  const [creatingNew, setCreatingNew] = useState(false);

  const selectedCfg =
    data.banglaQrMdrConfigs.find((c) => c.id === selectedChannelId) || data.banglaQrMdrConfigs[0];

  // Channel / MDR Setup state
  const [channelName, setChannelName] = useState(selectedCfg?.channelName || selectedCfg?.label || 'City Bank Bangla QR');
  const [merchantTerminalId, setMerchantTerminalId] = useState(selectedCfg?.merchantTerminalId || 'BQR-CITY-001');
  const [customerChargeMode, setCustomerChargeMode] = useState<'percent' | 'flat'>(
    selectedCfg?.customerChargeMode || 'percent'
  );
  const [customerChargeValue, setCustomerChargeValue] = useState(
    String(selectedCfg?.customerChargeValue ?? 1.0)
  );
  const [bankMdrMode, setBankMdrMode] = useState<'percent' | 'flat'>(
    selectedCfg?.bankMdrMode || 'percent'
  );
  const [bankMdrValue, setBankMdrValue] = useState(String(selectedCfg?.bankMdrValue ?? 0.8));
  const [settlementBankId, setSettlementBankId] = useState(
    selectedCfg?.settlementBankAccountId || data.bankAccounts[0]?.id || ''
  );

  // Receive via Bangla QR state (Receive-Only)
  const [receiveAmount, setReceiveAmount] = useState('1000');
  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerPhone, setCustomerPhone] = useState('');
  const [referenceId, setReferenceId] = useState('');
  const [settlementMode, setSettlementMode] = useState<'merchant_receive' | 'cash_payout'>('merchant_receive');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function selectChannel(id: string) {
    setCreatingNew(false);
    setSelectedChannelId(id);
    const cfg = data.banglaQrMdrConfigs.find((c) => c.id === id);
    if (cfg) {
      setChannelName(cfg.channelName || cfg.label);
      setMerchantTerminalId(cfg.merchantTerminalId || '');
      setCustomerChargeMode(cfg.customerChargeMode);
      setCustomerChargeValue(String(cfg.customerChargeValue));
      setBankMdrMode(cfg.bankMdrMode);
      setBankMdrValue(String(cfg.bankMdrValue));
      setSettlementBankId(cfg.settlementBankAccountId);
    }
  }

  function startNewChannel() {
    setCreatingNew(true);
    setChannelName('');
    setMerchantTerminalId('');
    setCustomerChargeMode('percent');
    setCustomerChargeValue('1.0');
    setBankMdrMode('percent');
    setBankMdrValue('0.75');
    setSettlementBankId(data.bankAccounts[0]?.id || '');
  }

  const liveSplit = useMemo(() => {
    return calculateBanglaQrMdrSplit({
      receivedAmount: Number(receiveAmount) || 0,
      customerChargeMode,
      customerChargeValue: Number(customerChargeValue) || 0,
      bankMdrMode,
      bankMdrValue: Number(bankMdrValue) || 0,
    });
  }, [receiveAmount, customerChargeMode, customerChargeValue, bankMdrMode, bankMdrValue]);

  async function handleSaveChannel(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (creatingNew || !selectedCfg) {
        const res = await apiRequest<{ channel: { id: string; channelName?: string } }>('/api/erp/bangla-qr/channels', {
          method: 'POST',
          body: {
            channelName,
            label: `${channelName} (Receive Only)`,
            merchantTerminalId,
            customerChargeMode,
            customerChargeValue: Number(customerChargeValue) || 0,
            bankMdrMode,
            bankMdrValue: Number(bankMdrValue) || 0,
            settlementBankAccountId: settlementBankId,
            branchId: activeBranchId,
          },
        });
        setCreatingNew(false);
        setSelectedChannelId(res.channel.id);
        setNotice(`Created new Bangla QR channel "${channelName}" pre-linked to your selected Bank Account.`);
      } else {
        await apiRequest(`/api/erp/bangla-qr/channels/${selectedCfg.id}`, {
          method: 'PUT',
          body: {
            channelName,
            label: `${channelName} (Receive Only)`,
            merchantTerminalId,
            customerChargeMode,
            customerChargeValue: Number(customerChargeValue) || 0,
            bankMdrMode,
            bankMdrValue: Number(bankMdrValue) || 0,
            settlementBankAccountId: settlementBankId,
          },
        });
        setNotice(`Updated Bangla QR channel "${channelName}" MDR & Settlement Bank Account.`);
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Bangla QR channel.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordBanglaQrReceive(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ split: typeof liveSplit; bank: { bankName: string } }>(
        '/api/erp/bangla-qr/receive',
        {
          method: 'POST',
          body: {
            receivedAmount: Number(receiveAmount) || 0,
            channelId: selectedCfg?.id,
            customerName,
            customerPhone,
            referenceId,
            bankAccountId: settlementBankId,
            settlementMode,
            branchId: activeBranchId,
          },
        }
      );
      setReferenceId('');
      setNotice(
        `Received via ${channelName}: ${formatBDT(res.split.receivedAmount)} settled into ${res.bank.bankName} (Customer Charge ${formatBDT(res.split.customerCharge)}, Bank MDR ${formatBDT(res.split.bankMdr)}, Net Profit ${formatBDT(res.split.netProfit)}).`
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record Bangla QR payment.');
    } finally {
      setBusy(false);
    }
  }

  const qrTxns = useMemo(
    () => data.mfsTransactions.filter((t) => t.category === 'bangla_qr'),
    [data.mfsTransactions]
  );

  return (
    <div className="space-y-5">
      {/* Multi-Channel Bangla QR Switcher */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Configured Bangla QR Channels ({data.banglaQrMdrConfigs.length})</h3>
            <p className="text-xs text-slate-500">Each channel is pre-linked to its own Settlement Bank Account for 1-click POS receiving.</p>
          </div>
          <button
            type="button"
            onClick={startNewChannel}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Add Bangla QR Channel
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.banglaQrMdrConfigs.map((cfg) => {
            const bk = data.bankAccounts.find((b) => b.id === cfg.settlementBankAccountId);
            const active = !creatingNew && selectedCfg?.id === cfg.id;
            return (
              <button
                key={cfg.id}
                type="button"
                onClick={() => selectChannel(cfg.id)}
                className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                  active ? 'border-teal-700 bg-teal-50/70' : 'border-slate-200 bg-slate-50 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">{cfg.channelName || cfg.label}</span>
                  <span className="font-mono text-[10px] text-slate-500">{cfg.merchantTerminalId || 'BQR'}</span>
                </div>
                <div className="mt-1 text-[11px] font-semibold text-teal-800">
                  Bank: {bk ? `${bk.bankName} (${bk.accountNumber.slice(-4)})` : 'Not Linked'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Charge {cfg.customerChargeValue}{cfg.customerChargeMode === 'percent' ? '%' : ' ৳'} · MDR {cfg.bankMdrValue}{cfg.bankMdrMode === 'percent' ? '%' : ' ৳'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Multi-Channel MDR Setup Form */}
        <form
          onSubmit={handleSaveChannel}
          className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
              <Settings2 className="h-4 w-4 text-teal-700" />
              {creatingNew ? 'Create New Bangla QR Channel' : `Edit Channel: ${channelName}`}
            </div>
            <span className="text-[11px] font-semibold text-teal-800">Receive-Only</span>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="bqr-label" className="block font-medium text-slate-700">Channel Name</label>
                <input
                  id="bqr-label"
                  type="text"
                  required
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  placeholder="e.g., EBL Bangla QR"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="bqr-term" className="block font-medium text-slate-700">Merchant Terminal ID</label>
                <input
                  id="bqr-term"
                  type="text"
                  value={merchantTerminalId}
                  onChange={(e) => setMerchantTerminalId(e.target.value)}
                  placeholder="BQR-EBL-001"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="bqr-chg-mode" className="block font-medium text-slate-700">Customer Charge Type</label>
                <select
                  id="bqr-chg-mode"
                  value={customerChargeMode}
                  onChange={(e) => setCustomerChargeMode(e.target.value as 'percent' | 'flat')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="percent">Percentage (%)</option>
                  <option value="flat">Flat Amount (BDT)</option>
                </select>
              </div>
              <div>
                <label htmlFor="bqr-chg-val" className="block font-medium text-slate-700">Customer Charge</label>
                <input
                  id="bqr-chg-val"
                  type="number"
                  step="0.01"
                  min="0"
                  value={customerChargeValue}
                  onChange={(e) => setCustomerChargeValue(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>

              <div>
                <label htmlFor="bqr-mdr-mode" className="block font-medium text-slate-700">Bank MDR Type</label>
                <select
                  id="bqr-mdr-mode"
                  value={bankMdrMode}
                  onChange={(e) => setBankMdrMode(e.target.value as 'percent' | 'flat')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="percent">Percentage (%)</option>
                  <option value="flat">Flat Amount (BDT)</option>
                </select>
              </div>
              <div>
                <label htmlFor="bqr-mdr-val" className="block font-medium text-slate-700">Bank MDR Deducted</label>
                <input
                  id="bqr-mdr-val"
                  type="number"
                  step="0.01"
                  min="0"
                  value={bankMdrValue}
                  onChange={(e) => setBankMdrValue(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div>
              <label htmlFor="bqr-bank" className="block font-medium text-slate-700">
                Pre-Linked Settlement Bank Account
              </label>
              <select
                id="bqr-bank"
                value={settlementBankId}
                onChange={(e) => setSettlementBankId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                {data.bankAccounts.map((bk) => (
                  <option key={bk.id} value={bk.id}>
                    {bk.bankName} — {bk.accountNumber} (Bal: {formatBDT(bk.currentBalance)})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-slate-900 py-2.5 font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              {creatingNew ? 'Create Bangla QR Channel' : 'Save Channel MDR & Bank Link'}
            </button>
          </div>
        </form>

        {/* Live Receive via Selected Bangla QR Channel */}
        <form
          onSubmit={handleRecordBanglaQrReceive}
          className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 border-b border-slate-200 pb-3">
            <QrCode className="h-4 w-4 text-teal-700" />
            Receive via {channelName || 'Bangla QR'}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="bqr-amt" className="block font-medium text-slate-700">Amount Received (BDT)</label>
              <input
                id="bqr-amt"
                type="number"
                min="1"
                step="0.01"
                required
                value={receiveAmount}
                onChange={(e) => setReceiveAmount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-semibold"
              />
            </div>
            <div>
              <label htmlFor="bqr-mode" className="block font-medium text-slate-700">Receive Purpose</label>
              <select
                id="bqr-mode"
                value={settlementMode}
                onChange={(e) => setSettlementMode(e.target.value as 'merchant_receive' | 'cash_payout')}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="merchant_receive">Merchant Payment (Settle to Bank)</option>
                <option value="cash_payout">QR Receive &amp; Give Cash from Drawer</option>
              </select>
            </div>
            <div>
              <label htmlFor="bqr-cus" className="block font-medium text-slate-700">Customer Name</label>
              <input
                id="bqr-cus"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label htmlFor="bqr-ref" className="block font-medium text-slate-700">QR Reference / TrxID</label>
              <input
                id="bqr-ref"
                type="text"
                value={referenceId}
                onChange={(e) => setReferenceId(e.target.value)}
                placeholder="Auto-generated if blank"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="text-[11px] font-semibold text-slate-700">Automatic MDR &amp; Profit Split</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <div>
                <div className="text-[11px] text-slate-500">Customer Charge</div>
                <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {formatBDT(liveSplit.customerCharge)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Bank MDR</div>
                <div className="font-mono text-sm font-bold text-amber-800 tabular-nums">
                  -{formatBDT(liveSplit.bankMdr)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-teal-800 font-semibold">Net Profit</div>
                <div className="font-mono text-sm font-bold text-teal-800 tabular-nums">
                  {formatBDT(liveSplit.netProfit)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Net to Bank</div>
                <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {formatBDT(liveSplit.netBankSettlement)}
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            Record Received via {channelName || 'Bangla QR'}
          </button>
        </form>
      </div>

      {/* Bangla QR Receive History */}
      {qrTxns.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3 text-xs font-bold text-slate-900">
            Recent Bangla QR Receipts ({qrTxns.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2 font-medium">Reference</th>
                  <th className="px-4 py-2 font-medium">Customer</th>
                  <th className="px-4 py-2 font-medium text-right">Received</th>
                  <th className="px-4 py-2 font-medium text-right">Customer Charge</th>
                  <th className="px-4 py-2 font-medium text-right">Bank MDR</th>
                  <th className="px-4 py-2 font-medium text-right">Net Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {qrTxns.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2 font-mono font-semibold text-slate-900">{t.referenceId}</td>
                    <td className="px-4 py-2 text-slate-700">{t.targetNumber}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{formatBDT(t.amount)}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{formatBDT(t.customerCharge || 0)}</td>
                    <td className="px-4 py-2 text-right font-mono text-amber-800 tabular-nums">{formatBDT(t.bankMdr || 0)}</td>
                    <td className="px-4 py-2 text-right font-mono font-bold text-teal-800 tabular-nums">{formatBDT(t.netProfit ?? t.commissionOrFee)}</td>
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
