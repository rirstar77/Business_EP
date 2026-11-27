import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  Calendar,
  Copy,
  CreditCard,
  Eye,
  MessageSquare,
  Phone,
  Plus,
  Search,
  UserPlus,
} from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { normalizeDrawerDues } from '../shared/commissionEngine';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { FormModal } from './ui/FormModal';
import type {
  Customer,
  CustomerCreditEntry,
  DrawerHead,
  DueCollectionRecord,
} from '../shared/types';

interface CreditDueHubViewProps {
  data: ErpBootstrapPayload;
  activePath: string;
  activeBranchId: string;
  onNavigate: (path: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
  onOpenQuickCollect: (customerId?: string) => void;
}

const HEAD_LABELS: Record<DrawerHead, string> = {
  product_service: 'Product & Service',
  mfs: 'MFS & Bangla QR',
  flexiload: 'Flexiload',
};

type HubTab = 'customers' | 'credit_history' | 'collection_history' | 'follow_ups';

export const CreditDueHubView: React.FC<CreditDueHubViewProps> = ({
  data,
  activePath,
  activeBranchId,
  onNavigate,
  onRefresh,
  onToast,
  onOpenQuickCollect,
}) => {
  const [tab, setTab] = useState<HubTab>(() =>
    activePath === '/admin/credit-due/follow-ups' ? 'follow_ups' : 'customers'
  );
  const [phoneSearch, setPhoneSearch] = useState('');

  // + New Credit Entry Modal state
  const [creditModalOpen, setCreditModalOpen] = useState(false);
  const [modalPhoneQuery, setModalPhoneQuery] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState(data.customers[0]?.id || '');
  const [creditHead, setCreditHead] = useState<DrawerHead>('product_service');
  const [creditAmount, setCreditAmount] = useState('');
  const [promisedDate, setPromisedDate] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [creditNote, setCreditNote] = useState('');
  const [submittingCredit, setSubmittingCredit] = useState(false);

  // Inline Quick Customer creation inside New Credit modal
  const [quickName, setQuickName] = useState('');
  const [quickLimit, setQuickLimit] = useState('25000');
  const [creatingCustomer, setCreatingCustomer] = useState(false);

  // Reminder Log Modal
  const [reminderTarget, setReminderTarget] = useState<Customer | null>(null);
  const [reminderChannel, setReminderChannel] = useState<'SMS' | 'WhatsApp' | 'Phone Call'>('WhatsApp');
  const [reminderText, setReminderText] = useState('');
  const [loggingReminder, setLoggingReminder] = useState(false);

  // React to sidebar direct paths (/new, /collect, /follow-ups)
  useEffect(() => {
    if (activePath === '/admin/credit-due/new') {
      setCreditModalOpen(true);
      onNavigate('/admin/credit-due');
    } else if (activePath === '/admin/credit-due/collect') {
      onOpenQuickCollect();
      onNavigate('/admin/credit-due');
    } else if (activePath === '/admin/credit-due/follow-ups') {
      setTab('follow_ups');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath]);

  const today = new Date().toISOString().slice(0, 10);

  const kpis = useMemo(() => {
    let totalDue = 0;
    let psDue = 0;
    let mfsDue = 0;
    let flxDue = 0;
    let overdueCount = 0;
    for (const c of data.customers) {
      totalDue += c.receivableDue;
      const d = normalizeDrawerDues(c.drawerDues, c.receivableDue);
      psDue += d.product_service;
      mfsDue += d.mfs;
      flxDue += d.flexiload;
      if (c.receivableDue > 0 && c.promisedPaymentDate && c.promisedPaymentDate < today) {
        overdueCount += 1;
      }
    }
    const collectedToday = data.dueCollectionRecords
      .filter((r) => r.createdAt.slice(0, 10) === today)
      .reduce((s, r) => s + r.amount, 0);
    return { totalDue, psDue, mfsDue, flxDue, overdueCount, collectedToday };
  }, [data.customers, data.dueCollectionRecords, today]);

  const dueCustomers = useMemo(() => {
    const q = phoneSearch.trim().toLowerCase();
    return data.customers
      .filter((c) => c.receivableDue > 0 || !q ? true : false)
      .filter((c) => {
        if (!q) return c.receivableDue > 0;
        return c.phone.toLowerCase().includes(q) || c.name.toLowerCase().includes(q);
      })
      .sort((a, b) => b.receivableDue - a.receivableDue);
  }, [data.customers, phoneSearch]);

  const followUps = useMemo(() => {
    const q = phoneSearch.trim().toLowerCase();
    return data.customers
      .filter((c) => c.receivableDue > 0)
      .filter((c) => !q || c.phone.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
      .sort((a, b) =>
        (a.promisedPaymentDate || '9999-12-31').localeCompare(b.promisedPaymentDate || '9999-12-31')
      );
  }, [data.customers, phoneSearch]);

  const filteredCreditEntries = useMemo(() => {
    const q = phoneSearch.trim().toLowerCase();
    return data.customerCreditEntries.filter(
      (e) =>
        !q ||
        e.customerPhone.toLowerCase().includes(q) ||
        e.customerName.toLowerCase().includes(q) ||
        e.referenceNo.toLowerCase().includes(q)
    );
  }, [data.customerCreditEntries, phoneSearch]);

  const filteredCollections = useMemo(() => {
    const q = phoneSearch.trim().toLowerCase();
    return data.dueCollectionRecords.filter(
      (r) =>
        !q ||
        r.customerPhone.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.referenceNo.toLowerCase().includes(q)
    );
  }, [data.dueCollectionRecords, phoneSearch]);

  const modalMatches = useMemo(() => {
    const q = modalPhoneQuery.trim().toLowerCase();
    if (!q) return data.customers;
    return data.customers.filter(
      (c) => c.phone.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    );
  }, [data.customers, modalPhoneQuery]);

  async function handleQuickCreateCustomer() {
    if (!quickName.trim() || !modalPhoneQuery.trim()) {
      onToast('Enter both phone number and customer name.', 'error');
      return;
    }
    setCreatingCustomer(true);
    try {
      const res = await apiRequest<{ customer: Customer }>('/api/erp/customers', {
        method: 'POST',
        body: {
          name: quickName.trim(),
          phone: modalPhoneQuery.trim(),
          creditLimit: Number(quickLimit) || 25000,
        },
      });
      await onRefresh();
      setSelectedCustomerId(res.customer.id);
      setQuickName('');
      onToast(`Customer "${res.customer.name}" created and selected.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create customer.', 'error');
    } finally {
      setCreatingCustomer(false);
    }
  }

  async function handleRecordCredit(e: React.FormEvent) {
    e.preventDefault();
    const targetId = selectedCustomerId || modalMatches[0]?.id;
    if (!targetId) {
      onToast('Select or create a customer first.', 'error');
      return;
    }
    const amt = Number(creditAmount);
    if (!amt || amt <= 0) {
      onToast('Enter a valid credit amount.', 'error');
      return;
    }
    setSubmittingCredit(true);
    try {
      await apiRequest('/api/v1/credit-due/entry', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          customerId: targetId,
          drawerHead: creditHead,
          amount: amt,
          promisedPaymentDate: promisedDate || undefined,
          note: creditNote.trim(),
        },
      });
      await onRefresh();
      setCreditAmount('');
      setCreditNote('');
      setCreditModalOpen(false);
      onToast(`Recorded ${formatBDT(amt)} credit entry (${HEAD_LABELS[creditHead]}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to record credit entry.', 'error');
    } finally {
      setSubmittingCredit(false);
    }
  }

  async function handleLogReminder(e: React.FormEvent) {
    e.preventDefault();
    if (!reminderTarget) return;
    setLoggingReminder(true);
    try {
      await apiRequest(`/api/erp/customers/${reminderTarget.id}/reminder`, {
        method: 'POST',
        body: {
          channel: reminderChannel,
          message:
            reminderText.trim() ||
            `Friendly reminder: Your due balance of ${formatBDT(reminderTarget.receivableDue)} is pending.`,
        },
      });
      setReminderTarget(null);
      setReminderText('');
      await onRefresh();
      onToast(`Logged ${reminderChannel} reminder for ${reminderTarget.name}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to log reminder.', 'error');
    } finally {
      setLoggingReminder(false);
    }
  }

  function copySlip(text: string) {
    navigator.clipboard?.writeText(text).then(() => onToast('Slip copied to clipboard.'));
  }

  const dueCustomerColumns: DataTableColumn<Customer>[] = [
    {
      key: 'customer',
      header: 'Customer & Phone',
      render: (c) => (
        <div>
          <div className="font-semibold text-slate-900">{c.name}</div>
          <div className="text-[11px] font-mono text-slate-500">{c.phone}</div>
        </div>
      ),
    },
    {
      key: 'heads',
      header: 'Head-Wise Breakdown',
      render: (c) => {
        const d = normalizeDrawerDues(c.drawerDues, c.receivableDue);
        return (
          <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">Prod: {formatBDT(d.product_service)}</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">MFS: {formatBDT(d.mfs)}</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">Flexi: {formatBDT(d.flexiload)}</span>
          </div>
        );
      },
    },
    {
      key: 'promise',
      header: 'Promise Date',
      render: (c) => {
        const overdue = Boolean(c.promisedPaymentDate && c.promisedPaymentDate < today && c.receivableDue > 0);
        return (
          <span className={`font-mono text-xs ${overdue ? 'font-bold text-red-700' : 'text-slate-600'}`}>
            {c.promisedPaymentDate || '—'}
            {overdue ? ' (Overdue)' : ''}
          </span>
        );
      },
    },
    {
      key: 'totalDue',
      header: 'Total Due',
      align: 'right',
      render: (c) => (
        <span className="font-mono font-bold text-red-700">{formatBDT(c.receivableDue)}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenQuickCollect(c.id)}
            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <ArrowDownLeft className="h-3 w-3" />
            Collect Due
          </button>
          <button
            type="button"
            onClick={() => {
              setReminderTarget(c);
              setReminderText(`Reminder from ${data.tenant.branding.businessName}: Open due ${formatBDT(c.receivableDue)}.`);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            title="Log SMS/WhatsApp Reminder"
          >
            <MessageSquare className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/admin/customers/${c.id}`)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            title="View Customer Profile"
          >
            <Eye className="h-3 w-3" />
          </button>
        </div>
      ),
    },
  ];

  const creditHistoryColumns: DataTableColumn<CustomerCreditEntry>[] = [
    { key: 'date', header: 'Date', render: (e) => <span className="font-mono text-slate-600">{e.createdAt.slice(0, 10)}</span> },
    { key: 'ref', header: 'Reference #', render: (e) => <span className="font-mono font-bold text-slate-900">{e.referenceNo}</span> },
    {
      key: 'cust',
      header: 'Customer',
      render: (e) => (
        <div>
          <div className="font-semibold text-slate-900">{e.customerName}</div>
          <div className="text-[11px] font-mono text-slate-500">{e.customerPhone}</div>
        </div>
      ),
    },
    { key: 'head', header: 'Due Head', render: (e) => <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{HEAD_LABELS[e.drawerHead]}</span> },
    { key: 'note', header: 'Note', render: (e) => <span className="text-slate-600">{e.note}</span> },
    { key: 'amt', header: 'Credit Amount', align: 'right', render: (e) => <span className="font-mono font-bold text-red-700">{formatBDT(e.amount)}</span> },
    {
      key: 'slip',
      header: 'Slip',
      align: 'right',
      render: (e) => (
        <button
          type="button"
          onClick={() =>
            copySlip(`Credit Slip ${e.referenceNo} | ${e.customerName} (${e.customerPhone}) | ${HEAD_LABELS[e.drawerHead]}: ${formatBDT(e.amount)}`)
          }
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <Copy className="h-3 w-3" />
          Copy Slip
        </button>
      ),
    },
  ];

  const collectionHistoryColumns: DataTableColumn<DueCollectionRecord>[] = [
    { key: 'date', header: 'Date', render: (r) => <span className="font-mono text-slate-600">{r.createdAt.slice(0, 10)}</span> },
    { key: 'ref', header: 'Receipt #', render: (r) => <span className="font-mono font-bold text-slate-900">{r.referenceNo}</span> },
    {
      key: 'cust',
      header: 'Customer',
      render: (r) => (
        <div>
          <div className="font-semibold text-slate-900">{r.customerName}</div>
          <div className="text-[11px] font-mono text-slate-500">{r.customerPhone}</div>
        </div>
      ),
    },
    { key: 'head', header: 'Due Head', render: (r) => <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">{HEAD_LABELS[r.drawerHead]}</span> },
    { key: 'dest', header: 'Deposited To', render: (r) => <span className="text-slate-700 font-medium">{r.paymentDestinationLabel}</span> },
    { key: 'amt', header: 'Collected', align: 'right', render: (r) => <span className="font-mono font-bold text-emerald-700">{formatBDT(r.amount)}</span> },
    {
      key: 'slip',
      header: 'Slip',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={() =>
            copySlip(`Collection Receipt ${r.referenceNo} | ${r.customerName} | Collected ${formatBDT(r.amount)} via ${r.paymentDestinationLabel}`)
          }
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <Copy className="h-3 w-3" />
          Copy Slip
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Smart Customer Credit & Due Hub</h1>
          <p className="text-xs text-slate-600">
            Track head-wise receivable dues across Products, MFS, and Flexiload with instant phone lookup, modal entry, and follow-up reminders.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenQuickCollect()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100 cursor-pointer"
          >
            <ArrowDownLeft className="h-3.5 w-3.5" />
            Collect Due
          </button>
          <button
            type="button"
            onClick={() => setCreditModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            New Credit Entry
          </button>
        </div>
      </div>

      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Receivable Due</span>
            <CreditCard className="h-4 w-4 text-red-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-red-700">{formatBDT(kpis.totalDue)}</div>
          <div className="mt-1 text-[11px] text-slate-500">
            {data.customers.filter((c) => c.receivableDue > 0).length} customer(s) with open balance
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Collected Today</span>
            <ArrowDownLeft className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-700">{formatBDT(kpis.collectedToday)}</div>
          <div className="mt-1 text-[11px] text-slate-500">
            {data.dueCollectionRecords.length} total collection receipt(s)
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Overdue Customers</span>
            <AlertCircle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-amber-700">{kpis.overdueCount}</div>
          <div className="mt-1 text-[11px] text-slate-500">Past promised payment date</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Due by Head</span>
            <Calendar className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-1.5 space-y-0.5 text-[11px] font-mono text-slate-800">
            <div className="flex justify-between"><span>Product & Service:</span><strong>{formatBDT(kpis.psDue)}</strong></div>
            <div className="flex justify-between"><span>MFS & QR:</span><strong>{formatBDT(kpis.mfsDue)}</strong></div>
            <div className="flex justify-between"><span>Flexiload:</span><strong>{formatBDT(kpis.flxDue)}</strong></div>
          </div>
        </div>
      </div>

      {/* Instant Phone Search Bar + Tab Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
          {(
            [
              ['customers', `All Due Customers (${dueCustomers.length})`],
              ['credit_history', `Credit Entries (${filteredCreditEntries.length})`],
              ['collection_history', `Collections (${filteredCollections.length})`],
              ['follow_ups', `Promise Schedule (${followUps.length})`],
            ] as Array<[HubTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                tab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[260px] flex-1 max-w-sm">
          <Phone className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={phoneSearch}
            onChange={(e) => setPhoneSearch(e.target.value)}
            placeholder="Instant lookup by phone (017...) or name..."
            className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-teal-700 focus:outline-none"
          />
        </div>
      </div>

      {/* Tabbed DataTables */}
      {tab === 'customers' && (
        <DataTable rows={dueCustomers} columns={dueCustomerColumns} getRowKey={(c) => c.id} />
      )}
      {tab === 'credit_history' && (
        <DataTable rows={filteredCreditEntries} columns={creditHistoryColumns} getRowKey={(e) => e.id} />
      )}
      {tab === 'collection_history' && (
        <DataTable rows={filteredCollections} columns={collectionHistoryColumns} getRowKey={(r) => r.id} />
      )}
      {tab === 'follow_ups' && (
        <DataTable rows={followUps} columns={dueCustomerColumns} getRowKey={(c) => c.id} />
      )}

      {/* + New Credit Entry Modal */}
      <FormModal
        open={creditModalOpen}
        onClose={() => setCreditModalOpen(false)}
        title="New Customer Credit Entry"
        subtitle="Lookup an existing customer by phone or create one inline, then log credit under the right drawer head."
        size="lg"
        onSubmit={handleRecordCredit}
        submitLabel="Record Credit Entry"
        submitting={submittingCredit}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Instant Phone / Name Lookup
              </label>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={modalPhoneQuery}
                  onChange={(e) => setModalPhoneQuery(e.target.value)}
                  placeholder="Type 017... or customer name"
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Select Customer *
              </label>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                {modalMatches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone}) — Open Due: {formatBDT(c.receivableDue)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Inline New Customer Creation when phone not found */}
          {modalPhoneQuery.trim().length >= 4 && modalMatches.length === 0 && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 space-y-2.5">
              <div className="text-xs font-bold text-teal-950 flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5" />
                No customer found for "{modalPhoneQuery}" — Create Inline
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                  placeholder="Customer full name *"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <input
                  type="number"
                  value={quickLimit}
                  onChange={(e) => setQuickLimit(e.target.value)}
                  placeholder="Credit limit"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={creatingCustomer}
                  onClick={handleQuickCreateCustomer}
                  className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  {creatingCustomer ? 'Creating...' : '+ Add & Select'}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Due Head *</label>
              <select
                value={creditHead}
                onChange={(e) => setCreditHead(e.target.value as DrawerHead)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                <option value="product_service">Product & Service</option>
                <option value="mfs">MFS & Bangla QR</option>
                <option value="flexiload">Flexiload</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Credit Amount (৳) *</label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                placeholder="e.g. 1500"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Promised Payment Date</label>
              <input
                type="date"
                value={promisedDate}
                onChange={(e) => setPromisedDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Note / Reason</label>
            <input
              type="text"
              value={creditNote}
              onChange={(e) => setCreditNote(e.target.value)}
              placeholder="e.g. Took 500 BDT GP Flexiload on credit"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </FormModal>

      {/* Log Reminder Modal */}
      <FormModal
        open={Boolean(reminderTarget)}
        onClose={() => setReminderTarget(null)}
        title={`Log Follow-Up Reminder — ${reminderTarget?.name || ''}`}
        size="sm"
        onSubmit={handleLogReminder}
        submitLabel="Save Reminder Log"
        submitting={loggingReminder}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Channel</label>
            <select
              value={reminderChannel}
              onChange={(e) => setReminderChannel(e.target.value as 'SMS' | 'WhatsApp' | 'Phone Call')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="WhatsApp">WhatsApp</option>
              <option value="SMS">SMS</option>
              <option value="Phone Call">Phone Call</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Message / Call Summary</label>
            <textarea
              rows={3}
              required
              value={reminderText}
              onChange={(e) => setReminderText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </FormModal>
    </div>
  );
};
