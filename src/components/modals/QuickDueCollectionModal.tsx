import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, Printer, Search } from 'lucide-react';
import { FormModal } from '../ui/FormModal';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../../lib/api';
import { normalizeDrawerDues } from '../../shared/commissionEngine';
import type { Customer, DrawerHead, DueCollectionRecord } from '../../shared/types';

interface QuickDueCollectionModalProps {
  open: boolean;
  onClose: () => void;
  data: ErpBootstrapPayload;
  activeBranchId: string;
  initialCustomerId?: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const HEAD_LABELS: Record<DrawerHead, string> = {
  product_service: 'Product & Service Due',
  mfs: 'MFS & Bangla QR Due',
  flexiload: 'Flexiload Due',
};

interface MultiReceipt {
  referenceNo: string;
  totalCollected: number;
  paymentDestinationLabel: string;
  records: DueCollectionRecord[];
  customerName: string;
  customerPhone: string;
  remainingDue: number;
}

export function QuickDueCollectionModal({
  open,
  onClose,
  data,
  activeBranchId,
  initialCustomerId,
  onRefresh,
  onToast,
}: QuickDueCollectionModalProps) {
  const [search, setSearch] = useState('');
  const [customerId, setCustomerId] = useState(initialCustomerId || '');
  const [headAmounts, setHeadAmounts] = useState<Record<DrawerHead, string>>({
    product_service: '',
    mfs: '',
    flexiload: '',
  });
  const [paymentDestination, setPaymentDestination] = useState<'cash_drawer' | 'bank_account'>(
    'cash_drawer'
  );
  const [bankAccountId, setBankAccountId] = useState(data.bankAccounts[0]?.id || '');
  const [nextPromisedDate, setNextPromisedDate] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<MultiReceipt | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setReceipt(null);
    setNote('');
    setSearch('');
    setPaymentDestination('cash_drawer');
    setBankAccountId(data.bankAccounts[0]?.id || '');
    setHeadAmounts({ product_service: '', mfs: '', flexiload: '' });

    const target =
      (initialCustomerId && data.customers.find((c) => c.id === initialCustomerId)) ||
      data.customers.find((c) => c.receivableDue > 0) ||
      data.customers[0];

    if (target) {
      setCustomerId(target.id);
      setNextPromisedDate(target.promisedPaymentDate || '');
    }
    // Only reset form state when modal opens or a new initialCustomerId is passed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialCustomerId]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data.customers;
    return data.customers.filter(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
    );
  }, [data.customers, search]);

  const selectedCustomer: Customer | undefined = useMemo(
    () => data.customers.find((c) => c.id === customerId) || filteredCustomers[0],
    [data.customers, customerId, filteredCustomers]
  );

  const dues = useMemo(() => {
    if (!selectedCustomer) return { product_service: 0, mfs: 0, flexiload: 0 };
    return normalizeDrawerDues(selectedCustomer.drawerDues, selectedCustomer.receivableDue);
  }, [selectedCustomer]);

  const totalCollectingNow = useMemo(() => {
    return (
      Math.max(0, Number(headAmounts.product_service) || 0) +
      Math.max(0, Number(headAmounts.mfs) || 0) +
      Math.max(0, Number(headAmounts.flexiload) || 0)
    );
  }, [headAmounts]);

  const estimatedRemainingDue = Math.max(
    0,
    (selectedCustomer?.receivableDue || 0) - totalCollectingNow
  );

  function fillFullHead(head: DrawerHead) {
    const val = dues[head] || 0;
    setHeadAmounts((prev) => ({ ...prev, [head]: val > 0 ? String(val) : '' }));
  }

  function fillAllHeads() {
    setHeadAmounts({
      product_service: dues.product_service > 0 ? String(dues.product_service) : '',
      mfs: dues.mfs > 0 ? String(dues.mfs) : '',
      flexiload: dues.flexiload > 0 ? String(dues.flexiload) : '',
    });
  }

  async function handleCollect(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) {
      setError('Select a customer first.');
      return;
    }

    const allocations = (['product_service', 'mfs', 'flexiload'] as DrawerHead[])
      .map((head) => ({
        drawerHead: head,
        amount: Math.max(0, Number(headAmounts[head]) || 0),
      }))
      .filter((a) => a.amount > 0);

    if (allocations.length === 0) {
      setError('Enter a collection amount for at least one due head.');
      return;
    }
    if (paymentDestination === 'bank_account' && !bankAccountId) {
      setError('Select a bank account for bank deposits.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        referenceNo: string;
        totalCollected: number;
        paymentDestinationLabel: string;
        records: DueCollectionRecord[];
        customer: Customer;
      }>('/api/v1/credit-due/collect-multi', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          customerId: selectedCustomer.id,
          allocations,
          paymentDestination,
          bankAccountId: paymentDestination === 'bank_account' ? bankAccountId : undefined,
          nextPromisedDate: nextPromisedDate || undefined,
          note: note || undefined,
        },
      });
      await onRefresh();
      setReceipt({
        referenceNo: res.referenceNo,
        totalCollected: res.totalCollected,
        paymentDestinationLabel: res.paymentDestinationLabel,
        records: res.records,
        customerName: res.customer.name,
        customerPhone: res.customer.phone,
        remainingDue: res.customer.receivableDue,
      });
      onToast(`Collected ${formatBDT(res.totalCollected)} from ${res.customer.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record due collection.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCopySlip() {
    if (!receipt) return;
    const headLines = receipt.records.map(
      (r) => `  - ${HEAD_LABELS[r.drawerHead]}: ${formatBDT(r.amount)}`
    );
    const text = [
      `${data.tenant.branding.businessName} — Head-Wise Due Collection Slip`,
      `Ref: ${receipt.referenceNo} | Date: ${new Date().toISOString().slice(0, 10)}`,
      `Customer: ${receipt.customerName} (${receipt.customerPhone})`,
      ...headLines,
      `Total Collected: ${formatBDT(receipt.totalCollected)} into ${receipt.paymentDestinationLabel}`,
      `Remaining Total Due: ${formatBDT(receipt.remainingDue)}`,
    ].join('\n');
    navigator.clipboard
      ?.writeText(text)
      .then(() => onToast('Collection slip copied to clipboard.'));
  }

  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={receipt ? 'Due Collection Slip Ready' : 'Quick Due Collection (Head-Wise)'}
      subtitle={
        receipt
          ? 'Customer ledger, head-wise drawers, and double-entry accounting updated.'
          : 'Collect customer due across Product & Service, MFS, and Flexiload in a single step.'
      }
      size="lg"
      onSubmit={receipt ? undefined : handleCollect}
      submitLabel={
        totalCollectingNow > 0
          ? `Confirm Collection (${formatBDT(totalCollectingNow)})`
          : 'Confirm Collection'
      }
      submitting={submitting}
      hideFooter={Boolean(receipt)}
    >
      {receipt ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
            <div className="text-xs text-teal-950 space-y-1.5 flex-1">
              <div className="font-bold text-sm">
                Collected {formatBDT(receipt.totalCollected)} from {receipt.customerName}
              </div>
              <div>
                Reference <span className="font-mono font-semibold">{receipt.referenceNo}</span> ·
                Deposited into <strong>{receipt.paymentDestinationLabel}</strong>
              </div>
              <div className="rounded-lg border border-teal-200 bg-white/80 p-2.5 space-y-1">
                {receipt.records.map((rec) => (
                  <div key={rec.id} className="flex justify-between">
                    <span className="text-slate-600">{HEAD_LABELS[rec.drawerHead]}</span>
                    <span className="font-mono font-semibold text-teal-900">
                      {formatBDT(rec.amount)}
                    </span>
                  </div>
                ))}
              </div>
              <div>
                Remaining Total Due:{' '}
                <strong className="font-mono">{formatBDT(receipt.remainingDue)}</strong>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleCopySlip}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy / Share Slip
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Receipt
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          {/* Customer Selector + Phone Search */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Search Customer (Name or Phone)
              </label>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Type 017... or name"
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer Account <span className="text-red-500">*</span>
              </label>
              <select
                value={selectedCustomer?.id || ''}
                onChange={(e) => {
                  const id = e.target.value;
                  setCustomerId(id);
                  setHeadAmounts({ product_service: '', mfs: '', flexiload: '' });
                  const found = data.customers.find((c) => c.id === id);
                  if (found) setNextPromisedDate(found.promisedPaymentDate || '');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                {filteredCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone}) — Due: {formatBDT(c.receivableDue)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* All 3 Heads Simultaneous Input Table */}
          {selectedCustomer && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-900">{selectedCustomer.name}</div>
                  <div className="text-[11px] text-slate-500">{selectedCustomer.phone}</div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={fillAllHeads}
                    className="rounded-md border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                  >
                    Fill All Dues
                  </button>
                  <div className="text-right">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                      Current Total Due
                    </div>
                    <div className="font-mono text-sm font-bold text-red-700">
                      {formatBDT(selectedCustomer.receivableDue)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                {(['product_service', 'mfs', 'flexiload'] as DrawerHead[]).map((head) => {
                  const dueVal = dues[head] || 0;
                  return (
                    <div
                      key={head}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5"
                    >
                      <div className="min-w-[150px]">
                        <div className="text-xs font-semibold text-slate-800">
                          {HEAD_LABELS[head]}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Remaining:{' '}
                          <span
                            className={`font-mono font-bold ${
                              dueVal > 0 ? 'text-red-700' : 'text-slate-500'
                            }`}
                          >
                            {formatBDT(dueVal)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Collect amount for ${HEAD_LABELS[head]}`}
                          value={headAmounts[head]}
                          onChange={(e) =>
                            setHeadAmounts((prev) => ({ ...prev, [head]: e.target.value }))
                          }
                          placeholder="0.00"
                          className="w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-mono text-xs font-semibold focus:border-teal-700 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={dueVal <= 0}
                          onClick={() => fillFullHead(head)}
                          className="rounded-md border border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          Full
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Live Totals Summary */}
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs">
                <div>
                  <span className="text-slate-600">Total Collecting Now:</span>{' '}
                  <strong className="font-mono text-teal-900">
                    {formatBDT(totalCollectingNow)}
                  </strong>
                </div>
                <div className="text-right">
                  <span className="text-slate-600">Remaining Due After:</span>{' '}
                  <strong className="font-mono text-slate-900">
                    {formatBDT(estimatedRemainingDue)}
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* Destination & Bank Routing */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Receive Into <span className="text-red-500">*</span>
              </label>
              <select
                value={paymentDestination}
                onChange={(e) =>
                  setPaymentDestination(e.target.value as 'cash_drawer' | 'bank_account')
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                <option value="cash_drawer">Cash Drawer (Respective Category Drawers)</option>
                <option value="bank_account">Bank Account</option>
              </select>
            </div>

            {paymentDestination === 'bank_account' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Deposit Bank Account <span className="text-red-500">*</span>
                </label>
                <select
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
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
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Next Promise Date (Optional)
                </label>
                <input
                  type="date"
                  value={nextPromisedDate}
                  onChange={(e) => setNextPromisedDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {paymentDestination === 'bank_account' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Next Promise Date (Optional)
                </label>
                <input
                  type="date"
                  value={nextPromisedDate}
                  onChange={(e) => setNextPromisedDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
            )}
            <div className={paymentDestination === 'bank_account' ? '' : 'md:col-span-2'}>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Note / Reference
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g., Received cash at front counter"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}
    </FormModal>
  );
}
