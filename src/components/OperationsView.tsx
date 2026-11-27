import React, { useState } from 'react';
import { Bell, Check, Download, KeyRound, Receipt, ShieldAlert, X } from 'lucide-react';
import { apiRequest, downloadTenantExport, formatBDT, formatShortDate, type ErpBootstrapPayload } from '../lib/api';
import type { PrintTemplate } from '../shared/types';

interface OperationsViewProps {
  data: ErpBootstrapPayload;
  onRefresh: () => Promise<void>;
}

export function OperationsView({ data, onRefresh }: OperationsViewProps) {
  const [subTab, setSubTab] = useState<'zreport' | 'expenses' | 'approvals' | 'settings' | 'audit'>('zreport');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Z-Report state
  const expectedCash = data.reports.cashFlow.netCash;
  const expectedBank = data.bankAccounts.reduce((s, b) => s + b.currentBalance, 0);
  const expectedMfs = data.mfsOperators.reduce((s, m) => s + m.floatBalance, 0);
  const [actualCash, setActualCash] = useState(String(expectedCash));
  const [actualBank, setActualBank] = useState(String(expectedBank));
  const [actualMfs, setActualMfs] = useState(String(expectedMfs));
  const [zNotes, setZNotes] = useState('');

  // Expense state
  const [expCategory, setExpCategory] = useState('Shop Utilities & Internet');
  const [expAccount, setExpAccount] = useState('5100');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<'cash' | 'bank'>('cash');
  const [expNote, setExpNote] = useState('');
  const [expRecurring, setExpRecurring] = useState(false);

  // Branding state
  const [bName, setBName] = useState(data.tenant.branding.businessName);
  const [bAddress, setBAddress] = useState(data.tenant.branding.address);
  const [bPhone, setBPhone] = useState(data.tenant.branding.phone);
  const [bVat, setBVat] = useState(String(data.tenant.branding.vatRatePercent));
  const [bTemplate, setBTemplate] = useState<PrintTemplate>(data.tenant.branding.printTemplate);

  // RBAC Role & API Key state
  const [roleName, setRoleName] = useState('');
  const [apiLabel, setApiLabel] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  async function handleCloseShift(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/shift/close', {
        method: 'POST',
        body: {
          actualCash: Number(actualCash) || 0,
          actualBankTotal: Number(actualBank) || 0,
          actualMfsFloatTotal: Number(actualMfs) || 0,
          notes: zNotes || 'End of day shift reconciliation Z-Report',
        },
      });
      setZNotes('');
      setNotice('Shift Z-Report closed and cash variance reconciled in General Ledger.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to close shift');
    } finally {
      setBusy(false);
    }
  }

  async function handlePostExpense(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/expenses', {
        method: 'POST',
        body: {
          category: expCategory,
          accountCode: expAccount,
          amount: Number(expAmount) || 0,
          paymentMethod: expMethod,
          note: expNote || expCategory,
          isRecurring: expRecurring,
        },
      });
      setExpAmount('');
      setExpNote('');
      setNotice('Expense posted with double-entry journal voucher.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Expense failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveApproval(id: string, status: 'approved' | 'rejected') {
    setBusy(true);
    try {
      await apiRequest(`/api/erp/approvals/${id}/resolve`, { method: 'POST', body: { status } });
      setNotice(`Approval request marked ${status}.`);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkNotificationsRead() {
    await apiRequest('/api/erp/notifications/read-all', { method: 'POST' });
    await onRefresh();
  }

  async function handleSaveBranding(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/settings/branding', {
        method: 'POST',
        body: {
          businessName: bName,
          address: bAddress,
          phone: bPhone,
          vatRatePercent: Number(bVat) || 0,
          printTemplate: bTemplate,
        },
      });
      setNotice('White-label branding & receipt template saved.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Branding update failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault();
    if (!roleName.trim()) return;
    setBusy(true);
    try {
      await apiRequest('/api/erp/settings/roles', {
        method: 'POST',
        body: { name: roleName, permissions: ['pos:sell', 'mfs:transact', 'customers:read', 'accounting:read'] },
      });
      setRoleName('');
      setNotice('Custom RBAC role created.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateApiKey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ plainSecretOnce: string }>('/api/erp/settings/api-keys', {
        method: 'POST',
        body: { label: apiLabel, webhookUrl: webhookUrl || undefined },
      });
      setCreatedSecret(res.plainSecretOnce);
      setApiLabel('');
      setWebhookUrl('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate API key');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Operations, Shift Z-Report, Governance & Export</h1>
          <p className="text-xs text-slate-600">
            Cash drawer reconciliation, expenses, high-risk approval queue, notifications, RBAC, branding, audit trail, and portable backups.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => downloadTenantExport('csv', data.tenant.slug)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export Ledger CSV
          </button>
          <button
            type="button"
            onClick={() => downloadTenantExport('json', data.tenant.slug)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Backup JSON
          </button>
        </div>
      </div>

      <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            { id: 'zreport', label: 'Shift Closing Z-Report' },
            { id: 'expenses', label: 'Expenses & Recurring' },
            { id: 'approvals', label: `Approvals & Inbox (${data.approvalRequests.filter((a) => a.status === 'pending').length})` },
            { id: 'settings', label: 'Branding, RBAC & API Keys' },
            { id: 'audit', label: 'Audit Logs & Schemas' },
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

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>}

      {/* 1. Z-REPORT */}
      {subTab === 'zreport' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleCloseShift} className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
            <h2 className="font-display text-sm font-bold text-slate-900">Daily Cash Drawer & Float Closing Z-Report</h2>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <div className="text-slate-500">Expected Cash Drawer (1010)</div>
                  <div className="mt-1 font-mono text-sm font-bold text-slate-900">{formatBDT(expectedCash)}</div>
                </div>
                <div>
                  <label htmlFor="z-cash" className="block font-medium text-slate-700">Actual Counted Cash</label>
                  <input id="z-cash" type="number" step="0.01" required value={actualCash} onChange={(e) => setActualCash(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <div className="text-slate-500">Expected Dynamic Banks</div>
                  <div className="mt-1 font-mono text-sm font-bold text-slate-900">{formatBDT(expectedBank)}</div>
                </div>
                <div>
                  <label htmlFor="z-bank" className="block font-medium text-slate-700">Actual Bank Statement Sum</label>
                  <input id="z-bank" type="number" step="0.01" required value={actualBank} onChange={(e) => setActualBank(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <div className="text-slate-500">Expected MFS / QR Floats</div>
                  <div className="mt-1 font-mono text-sm font-bold text-slate-900">{formatBDT(expectedMfs)}</div>
                </div>
                <div>
                  <label htmlFor="z-mfs" className="block font-medium text-slate-700">Actual Handset Float Sum</label>
                  <input id="z-mfs" type="number" step="0.01" required value={actualMfs} onChange={(e) => setActualMfs(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono" />
                </div>
              </div>
              <div>
                <label htmlFor="z-notes" className="block font-medium text-slate-700">Handover Notes</label>
                <input id="z-notes" type="text" value={zNotes} onChange={(e) => setZNotes(e.target.value)} placeholder="Cashier shift closing remarks..." className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex justify-between font-mono">
              <span className="font-sans text-slate-600">Projected Cash Variance</span>
              <span className={Number(actualCash) - expectedCash === 0 ? 'text-teal-800 font-bold' : 'text-amber-700 font-bold'}>
                {formatBDT((Number(actualCash) || 0) - expectedCash)}
              </span>
            </div>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              Close Shift & Post Z-Report
            </button>
          </form>

          <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Closed Shift Z-Reports ({data.shiftZReports.length})
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {data.shiftZReports.length === 0 ? (
                <div className="p-6 text-center text-slate-400">No Z-Reports closed yet for this tenant.</div>
              ) : (
                data.shiftZReports.map((z) => (
                  <div key={z.id} className="p-4 space-y-1">
                    <div className="flex justify-between font-semibold text-slate-900">
                      <span>{formatShortDate(z.closedAt)} · Closed by {z.closedBy}</span>
                      <span className={`font-mono ${z.cashVariance === 0 ? 'text-teal-800' : 'text-amber-700'}`}>
                        Variance {formatBDT(z.cashVariance)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono">
                      Cash {formatBDT(z.actualCash)} · Bank {formatBDT(z.actualBankTotal)} · MFS Float {formatBDT(z.actualMfsFloatTotal)}
                    </div>
                    <div className="text-[11px] text-slate-500">{z.notes}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. EXPENSES */}
      {subTab === 'expenses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={handlePostExpense} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
              <Receipt className="h-4 w-4 text-teal-700" />
              Record Expense / Petty Cash
            </div>
            <div>
              <label htmlFor="exp-cat" className="block font-medium text-slate-700">Expense Title</label>
              <input id="exp-cat" type="text" required value={expCategory} onChange={(e) => setExpCategory(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="exp-acc" className="block font-medium text-slate-700">COA Expense Account</label>
                <select id="exp-acc" value={expAccount} onChange={(e) => setExpAccount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {data.chartOfAccounts.filter((a) => a.type === 'expense').map((a) => (
                    <option key={a.id} value={a.code}>{a.code} — {a.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="exp-amt" className="block font-medium text-slate-700">Amount (BDT)</label>
                <input id="exp-amt" type="number" min="1" required value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
            </div>
            <div>
              <label htmlFor="exp-meth" className="block font-medium text-slate-700">Paid From</label>
              <select id="exp-meth" value={expMethod} onChange={(e) => setExpMethod(e.target.value as 'cash' | 'bank')} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="cash">Cash Drawer / Petty Cash (1010)</option>
                <option value="bank">Bank Account (1020)</option>
              </select>
            </div>
            <input type="text" aria-label="Expense narration" value={expNote} onChange={(e) => setExpNote(e.target.value)} placeholder="Receipt reference or vendor..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input type="checkbox" checked={expRecurring} onChange={(e) => setExpRecurring(e.target.checked)} />
              Save as monthly recurring expense template
            </label>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white cursor-pointer">
              Post Expense Voucher
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Posted Expenses ({data.expenses.length})
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {data.expenses.length === 0 ? (
                <div className="p-6 text-center text-slate-400">No operating expenses posted yet.</div>
              ) : (
                data.expenses.map((ex) => (
                  <div key={ex.id} className="px-5 py-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {ex.category} {ex.isRecurring ? '· Recurring Monthly' : ''}
                      </div>
                      <div className="text-[11px] text-slate-500">{ex.date} · {ex.note} · via {ex.paymentMethod}</div>
                    </div>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">{formatBDT(ex.amount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. APPROVALS & INBOX */}
      {subTab === 'approvals' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShieldAlert className="h-4 w-4 text-amber-700" />
              High-Risk Approval Workflow Queue
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {data.approvalRequests.map((a) => (
                <div key={a.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 capitalize">{a.actionType.replace('_', ' ')}</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">{formatBDT(a.amount)}</span>
                  </div>
                  <p className="text-slate-600">{a.summary}</p>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Requested by {a.requestedBy} · Status: <strong className="capitalize text-slate-800">{a.status}</strong></span>
                    {a.status === 'pending' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResolveApproval(a.id, 'approved')}
                          className="inline-flex items-center gap-1 rounded bg-teal-700 px-2.5 py-1 font-semibold text-white cursor-pointer"
                        >
                          <Check className="h-3 w-3" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleResolveApproval(a.id, 'rejected')}
                          className="inline-flex items-center gap-1 rounded border border-red-300 px-2.5 py-1 font-semibold text-red-700 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Bell className="h-4 w-4 text-teal-700" />
                Notifications & Activity Inbox
              </div>
              <button type="button" onClick={handleMarkNotificationsRead} className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer">
                Mark all read
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {data.notifications.map((n) => (
                <div key={n.id} className={`p-4 ${n.read ? 'opacity-65' : 'bg-slate-50/70'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{n.title}</span>
                    <span className={`text-[11px] font-semibold uppercase ${n.severity === 'critical' ? 'text-red-700' : 'text-amber-700'}`}>
                      {n.severity}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{n.message}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. BRANDING, RBAC & API KEYS */}
      {subTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <form onSubmit={handleSaveBranding} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <h2 className="font-display text-sm font-bold text-slate-900">White-Label Branding & Print Templates</h2>
            <div>
              <label htmlFor="br-name" className="block font-medium text-slate-700">Business Display Name</label>
              <input id="br-name" type="text" required value={bName} onChange={(e) => setBName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="br-phone" className="block font-medium text-slate-700">Support Phone</label>
                <input id="br-phone" type="text" value={bPhone} onChange={(e) => setBPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label htmlFor="br-vat" className="block font-medium text-slate-700">Default Output VAT (%)</label>
                <input id="br-vat" type="number" min="0" max="30" step="0.5" value={bVat} onChange={(e) => setBVat(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
            </div>
            <div>
              <label htmlFor="br-addr" className="block font-medium text-slate-700">Invoice Header Address</label>
              <input id="br-addr" type="text" value={bAddress} onChange={(e) => setBAddress(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="br-tpl" className="block font-medium text-slate-700">POS Receipt Print Format</label>
              <select id="br-tpl" value={bTemplate} onChange={(e) => setBTemplate(e.target.value as PrintTemplate)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="thermal_80mm">Thermal 80mm POS Slip</option>
                <option value="thermal_58mm">Thermal 58mm Compact Slip</option>
                <option value="a4_invoice">A4 Corporate Tax Invoice</option>
              </select>
            </div>
            <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              Save Branding Settings
            </button>
          </form>

          <div className="space-y-5">
            <form onSubmit={handleCreateRole} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <h2 className="font-display text-sm font-bold text-slate-900">Tenant Custom RBAC Roles ({data.roles.length})</h2>
              <div className="space-y-1.5">
                {data.roles.map((r) => (
                  <div key={r.id} className="flex justify-between border-b border-slate-100 py-1.5">
                    <span className="font-semibold text-slate-800">{r.name}</span>
                    <span className="font-mono text-[11px] text-slate-500">{r.permissions.join(', ')}</span>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-2">
                <input type="text" value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="New role (e.g., Branch Auditor)" className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5" />
                <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white cursor-pointer">
                  Add Role
                </button>
              </div>
            </form>

            <form onSubmit={handleCreateApiKey} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                <KeyRound className="h-4 w-4 text-teal-700" />
                Tenant-Scoped API Keys & Webhooks
              </div>
              <div className="space-y-1.5">
                {data.apiKeys.map((k) => (
                  <div key={k.id} className="rounded border border-slate-200 bg-slate-50 p-2.5">
                    <div className="flex justify-between font-semibold text-slate-900">
                      <span>{k.label}</span>
                      <span className="font-mono text-slate-600">{k.keyPrefix}</span>
                    </div>
                    {k.webhookUrl && <div className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">{k.webhookUrl}</div>}
                  </div>
                ))}
              </div>
              {createdSecret && (
                <div className="rounded border border-teal-300 bg-teal-50 p-2.5 font-mono text-[11px] text-teal-950 break-all">
                  Generated Key (shown once): {createdSecret}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input type="text" required value={apiLabel} onChange={(e) => setApiLabel(e.target.value)} placeholder="Key label" className="rounded-lg border border-slate-300 px-3 py-1.5" />
                <input type="url" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://your-domain.com/webhook" className="rounded-lg border border-slate-300 px-3 py-1.5" />
              </div>
              <button type="submit" disabled={busy} className="rounded-lg bg-slate-900 px-4 py-1.5 font-semibold text-white cursor-pointer">
                Generate Scoped API Key
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 5. AUDIT LOGS & MONGOOSE SCHEMA BLUEPRINTS */}
      {subTab === 'audit' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Immutable Audit Trail ({data.auditLogs.length})
            </div>
            <div className="divide-y divide-slate-100 text-xs max-h-96 overflow-y-auto">
              {data.auditLogs.map((log) => (
                <div key={log.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">{log.action}</span>
                    <span className="font-mono text-[11px] text-slate-500">{log.createdAt.slice(0, 19).replace('T', ' ')}</span>
                  </div>
                  <div className="mt-0.5 text-slate-700">{log.summary}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Actor: {log.actorName} ({log.actorRole})
                    {log.impersonatedBy ? ` · Impersonated by ${log.impersonatedBy}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Multi-Tenant Collection Schema & Compound tenantId Index Registry ({data.schemaBlueprints.length} Collections)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-2 font-medium">Collection</th>
                    <th className="px-4 py-2 font-medium">Isolation Scope</th>
                    <th className="px-4 py-2 font-medium">Primary Compound Indexes</th>
                    <th className="px-5 py-2 font-medium text-right">Immutable Financials</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.schemaBlueprints.map((s) => (
                    <tr key={s.collection}>
                      <td className="px-5 py-2 font-mono font-semibold text-slate-900">{s.collection}</td>
                      <td className="px-4 py-2 text-slate-600">{s.scope}</td>
                      <td className="px-4 py-2 font-mono text-[11px] text-slate-600">
                        {s.indexes.map((ix) => JSON.stringify(ix.fields)).join(' · ')}
                      </td>
                      <td className="px-5 py-2 text-right text-slate-700">
                        {s.financialImmutability ? 'Reversal Only' : 'CRUD'}
                      </td>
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
