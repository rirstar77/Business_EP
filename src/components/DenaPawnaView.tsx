import React, { useMemo, useState } from 'react';
import { BellRing, Plus, Wallet } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { computeCustomerNetBalance } from '../shared/accountingEngine';

interface DenaPawnaViewProps {
  data: ErpBootstrapPayload;
  onRefresh: () => Promise<void>;
}

export function DenaPawnaView({ data, onRefresh }: DenaPawnaViewProps) {
  const [selectedId, setSelectedId] = useState<string>(data.customers[0]?.id || '');
  const [showAddCustomer, setShowAddCustomer] = useState(false);

  // Add customer state
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cNid, setCNid] = useState('');
  const [cCreditLimit, setCCreditLimit] = useState('30000');

  // Settlement Voucher state
  const [settleMode, setSettleMode] = useState<'collect_due' | 'receive_advance' | 'refund_advance'>('collect_due');
  const [settleAmount, setSettleAmount] = useState('');
  const [settleChannel, setSettleChannel] = useState<'cash' | 'bank'>('cash');
  const [settleNote, setSettleNote] = useState('');

  // Reminder log state
  const [remChannel, setRemChannel] = useState<'WhatsApp' | 'SMS' | 'Phone Call'>('WhatsApp');
  const [remMessage, setRemMessage] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedCustomer = useMemo(
    () => data.customers.find((c) => c.id === selectedId) || data.customers[0],
    [data.customers, selectedId]
  );

  const totalDena = data.customers.reduce((s, c) => s + c.receivableDue, 0);
  const totalPawna = data.customers.reduce((s, c) => s + c.payableAdvance, 0);
  const netReceivablePosition = totalDena - totalPawna;
  const aging = data.reports.customerAging;

  async function handleAddCustomer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ customer: { id: string } }>('/api/erp/customers', {
        method: 'POST',
        body: { name: cName, phone: cPhone, address: cAddress, nidOrKyc: cNid, creditLimit: Number(cCreditLimit) || 25000 },
      });
      setCName('');
      setCPhone('');
      setCAddress('');
      setCNid('');
      setShowAddCustomer(false);
      setSelectedId(res.customer.id);
      setNotice('Customer 360 profile created.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create customer');
    } finally {
      setBusy(false);
    }
  }

  async function handleSettlement(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/customers/${selectedCustomer.id}/settlement`, {
        method: 'POST',
        body: {
          mode: settleMode,
          amount: Number(settleAmount) || 0,
          channel: settleChannel,
          note: settleNote,
        },
      });
      setSettleAmount('');
      setSettleNote('');
      setNotice(`Posted Dena-Pawna settlement voucher for ${selectedCustomer.name}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Settlement failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogReminder(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer || !remMessage.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/api/erp/customers/${selectedCustomer.id}/reminder`, {
        method: 'POST',
        body: { channel: remChannel, message: remMessage },
      });
      setRemMessage('');
      setNotice('Due reminder logged to customer timeline.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to log reminder');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Customer 360 & Dena-Pawna Ledger</h1>
          <p className="text-xs text-slate-600">
            Explicit separation of Customer Receivable / Due (Dena) vs Customer Advance / Credit (Pawna), aging buckets, and settlement vouchers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddCustomer((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          New Customer Profile
        </button>
      </div>

      {/* Explicit Dena-Pawna & Aging Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Dena (Receivable Due)</div>
          <div className="mt-1 font-mono text-lg font-bold text-red-700 tabular-nums">{formatBDT(totalDena)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Pawna (Customer Advance)</div>
          <div className="mt-1 font-mono text-lg font-bold text-teal-800 tabular-nums">{formatBDT(totalPawna)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Net Dena-Pawna Position</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{formatBDT(netReceivablePosition)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Aging 0–60 Days</div>
          <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
            {formatBDT(aging.current0to30)} / {formatBDT(aging.days31to60)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Overdue 61–90 / 90+ Days</div>
          <div className="mt-1 font-mono text-sm font-semibold text-amber-800 tabular-nums">
            {formatBDT(aging.days61to90)} / {formatBDT(aging.days90Plus)}
          </div>
        </div>
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>}

      {showAddCustomer && (
        <form onSubmit={handleAddCustomer} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
          <h2 className="font-display text-sm font-bold text-slate-900">Create Customer KYC & Credit Profile</h2>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="cus-name" className="block font-medium text-slate-700">Customer Name</label>
              <input id="cus-name" type="text" required value={cName} onChange={(e) => setCName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="cus-phone" className="block font-medium text-slate-700">Phone</label>
              <input id="cus-phone" type="text" required value={cPhone} onChange={(e) => setCPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="cus-nid" className="block font-medium text-slate-700">NID / Trade License</label>
              <input id="cus-nid" type="text" value={cNid} onChange={(e) => setCNid(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="cus-limit" className="block font-medium text-slate-700">Credit Limit (BDT)</label>
              <input id="cus-limit" type="number" min="0" value={cCreditLimit} onChange={(e) => setCCreditLimit(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAddCustomer(false)} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white cursor-pointer">
              Create Profile
            </button>
          </div>
        </form>
      )}

      {/* Master-Detail Customer 360 & Settlement */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Customer Directory */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold text-slate-700">
            Customers ({data.customers.length})
          </div>
          <div className="divide-y divide-slate-100">
            {data.customers.map((c) => {
              const net = computeCustomerNetBalance(c);
              const active = selectedCustomer?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                    active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{c.name}</span>
                    <span
                      className={`font-mono text-xs font-bold tabular-nums ${
                        net > 0 ? 'text-red-700' : net < 0 ? 'text-teal-800' : 'text-slate-500'
                      }`}
                    >
                      {net > 0 ? `Dena ${formatBDT(net)}` : net < 0 ? `Pawna ${formatBDT(Math.abs(net))}` : 'Settled ৳0'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span>{c.phone} · {c.nidOrKyc || 'Standard KYC'}</span>
                    <span className="font-mono">Limit {formatBDT(c.creditLimit)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Customer 360 Detail, Settlement & Chronological Ledger */}
        {selectedCustomer && (
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">{selectedCustomer.name}</h2>
                  <div className="mt-1 text-xs text-slate-500">
                    {selectedCustomer.phone} · {selectedCustomer.address || 'No address'} · {selectedCustomer.nidOrKyc || 'No NID'}
                  </div>
                </div>
                <div className="text-right text-xs">
                  <div className="text-slate-500">
                    Dena (Receivable): <strong className="font-mono text-red-700">{formatBDT(selectedCustomer.receivableDue)}</strong>
                  </div>
                  <div className="text-slate-500">
                    Pawna (Advance): <strong className="font-mono text-teal-800">{formatBDT(selectedCustomer.payableAdvance)}</strong>
                  </div>
                </div>
              </div>

              {/* Settlement Voucher Form */}
              <form onSubmit={handleSettlement} className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <Wallet className="h-4 w-4 text-teal-700" />
                  Post Dena-Pawna Settlement Voucher (Double-Entry)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="dp-mode" className="block font-medium text-slate-700">Settlement Type</label>
                    <select
                      id="dp-mode"
                      value={settleMode}
                      onChange={(e) => setSettleMode(e.target.value as 'collect_due' | 'receive_advance' | 'refund_advance')}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="collect_due">Collect Dena (Due)</option>
                      <option value="receive_advance">Receive Pawna (Advance)</option>
                      <option value="refund_advance">Refund Pawna (Advance)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="dp-amt" className="block font-medium text-slate-700">Amount (BDT)</label>
                    <input
                      id="dp-amt"
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={settleAmount}
                      onChange={(e) => setSettleAmount(e.target.value)}
                      placeholder="e.g., 5000"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="dp-ch" className="block font-medium text-slate-700">Channel</label>
                    <select
                      id="dp-ch"
                      value={settleChannel}
                      onChange={(e) => setSettleChannel(e.target.value as 'cash' | 'bank')}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="cash">Cash Drawer (1010)</option>
                      <option value="bank">Bank Account (1020)</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Settlement voucher narration"
                    value={settleNote}
                    onChange={(e) => setSettleNote(e.target.value)}
                    placeholder="Voucher note or receipt number..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 whitespace-nowrap cursor-pointer"
                  >
                    Post Settlement
                  </button>
                </div>
              </form>

              {/* Chronological Ledger */}
              <div>
                <h3 className="text-xs font-semibold text-slate-700">Chronological Dena-Pawna Ledger</h3>
                <div className="mt-2 overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-3 py-2 font-medium">Date / Ref</th>
                        <th className="px-3 py-2 font-medium">Narration</th>
                        <th className="px-3 py-2 font-medium text-right">Dena Δ</th>
                        <th className="px-3 py-2 font-medium text-right">Pawna Δ</th>
                        <th className="px-3 py-2 font-medium text-right">Net Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedCustomer.ledger.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                            No ledger entries recorded yet.
                          </td>
                        </tr>
                      ) : (
                        selectedCustomer.ledger.map((e) => (
                          <tr key={e.id}>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                              {e.date} · {e.referenceNo}
                            </td>
                            <td className="px-3 py-2 text-slate-800">{e.note}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-red-700">
                              {e.receivableDelta !== 0 ? formatBDT(e.receivableDelta) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-teal-800">
                              {e.payableDelta !== 0 ? formatBDT(e.payableDelta) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                              {formatBDT(e.resultingNetBalance)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Due Reminder Log */}
              <div className="border-t border-slate-200 pt-4 space-y-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <BellRing className="h-3.5 w-3.5 text-amber-700" />
                  Due Reminder Log ({selectedCustomer.reminders.length})
                </div>
                <form onSubmit={handleLogReminder} className="flex flex-wrap gap-2">
                  <select
                    aria-label="Reminder channel"
                    value={remChannel}
                    onChange={(e) => setRemChannel(e.target.value as 'WhatsApp' | 'SMS' | 'Phone Call')}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="SMS">SMS</option>
                    <option value="Phone Call">Phone Call</option>
                  </select>
                  <input
                    type="text"
                    aria-label="Reminder log message"
                    value={remMessage}
                    onChange={(e) => setRemMessage(e.target.value)}
                    placeholder="Log follow-up note or payment promise..."
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    Log Reminder
                  </button>
                </form>
                {selectedCustomer.reminders.length > 0 && (
                  <div className="space-y-1.5">
                    {selectedCustomer.reminders.map((r) => (
                      <div key={r.id} className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                        <span className="font-mono text-slate-500">{r.date}</span> · <strong>{r.channel}</strong> · {r.message} — <span className="text-slate-500">{r.createdBy}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
