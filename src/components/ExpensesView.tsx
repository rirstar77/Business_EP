import React, { useEffect, useMemo, useState } from 'react';
import { Edit3, FolderPlus, Plus, Receipt, RefreshCw, Wallet } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { FormModal } from './ui/FormModal';
import type { ExpensePaymentSource, ExpenseRecord } from '../shared/types';

interface ExpensesViewProps {
  data: ErpBootstrapPayload;
  activePath: string;
  activeBranchId: string;
  onNavigate: (path: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const PAYMENT_SOURCE_OPTIONS: Array<{ value: ExpensePaymentSource; label: string }> = [
  { value: 'CASH_DRAWER', label: 'Cash Drawer (Default)' },
  { value: 'BANK_ACCOUNT', label: 'Bank Account' },
  { value: 'PRODUCT_DRAWER', label: 'Product & Service Drawer' },
  { value: 'MFS_DRAWER', label: 'MFS & Bangla QR Drawer' },
  { value: 'FLEXILOAD_DRAWER', label: 'Flexiload Drawer' },
];

export function ExpensesView({
  data,
  activePath,
  activeBranchId,
  onNavigate,
  onRefresh,
  onToast,
}: ExpensesViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const onlyRecurring = activePath === '/admin/expenses/recurring';

  // Add / Edit Expense Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRecord | null>(null);
  const [expCategoryId, setExpCategoryId] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expSource, setExpSource] = useState<ExpensePaymentSource>('CASH_DRAWER');
  const [expBankId, setExpBankId] = useState(data.bankAccounts[0]?.id || '');
  const [expNote, setExpNote] = useState('');
  const [expRecurring, setExpRecurring] = useState(false);
  const [expFrequency, setExpFrequency] = useState<'monthly' | 'weekly'>('monthly');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Add Expense Category Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatCode, setNewCatCode] = useState('5140');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  const expenseCategories = useMemo(
    () =>
      data.expenseCategories.length > 0
        ? data.expenseCategories
        : [
            { id: 'default_rent', tenantId: data.tenant.id, name: 'Shop Rent', accountCode: '5110', isActive: true },
            { id: 'default_util', tenantId: data.tenant.id, name: 'Electricity & Internet', accountCode: '5120', isActive: true },
            { id: 'default_tea', tenantId: data.tenant.id, name: 'Staff Tea & Snacks', accountCode: '5140', isActive: true },
            { id: 'default_maint', tenantId: data.tenant.id, name: 'Maintenance', accountCode: '5140', isActive: true },
            { id: 'default_trans', tenantId: data.tenant.id, name: 'Transport', accountCode: '5140', isActive: true },
          ],
    [data.expenseCategories, data.tenant.id]
  );

  // Auto-open Add Expense modal when navigating to /admin/expenses/new
  useEffect(() => {
    if (activePath === '/admin/expenses/new') {
      openCreateModal();
      onNavigate('/admin/expenses');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath]);

  function openCreateModal() {
    setEditing(null);
    setExpCategoryId(expenseCategories[0]?.id || '');
    setExpAmount('');
    setExpDate(new Date().toISOString().slice(0, 10));
    setExpSource('CASH_DRAWER');
    setExpBankId(data.bankAccounts.find((b) => b.status === 'active')?.id || '');
    setExpNote('');
    setExpRecurring(onlyRecurring);
    setExpFrequency('monthly');
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(exp: ExpenseRecord) {
    setEditing(exp);
    const matchedCat =
      expenseCategories.find((c) => c.id === exp.expenseCategoryId) ||
      expenseCategories.find((c) => c.name.toLowerCase() === exp.category.toLowerCase());
    setExpCategoryId(matchedCat?.id || expenseCategories[0]?.id || '');
    setExpAmount(String(exp.amount));
    setExpDate(exp.date.slice(0, 10));
    setExpSource(
      exp.paymentSource || (exp.paymentMethod === 'bank' ? 'BANK_ACCOUNT' : 'CASH_DRAWER')
    );
    setExpBankId(exp.bankAccountId || data.bankAccounts[0]?.id || '');
    setExpNote(exp.note || '');
    setExpRecurring(Boolean(exp.isRecurring));
    setExpFrequency(exp.recurringFrequency || 'monthly');
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const amountNum = Number(expAmount);
    if (!amountNum || amountNum <= 0) {
      setFormError('Enter a valid expense amount greater than zero.');
      return;
    }
    if (expSource === 'BANK_ACCOUNT' && !expBankId) {
      setFormError('Select a bank account for Bank Account payment source.');
      return;
    }
    const chosenCat = expenseCategories.find((c) => c.id === expCategoryId) || expenseCategories[0];
    setSubmitting(true);
    try {
      const payload = {
        expenseCategoryId: chosenCat?.id.startsWith('default_') ? undefined : chosenCat?.id,
        category: chosenCat?.name || 'Shop Rent',
        accountCode: chosenCat?.accountCode || '5110',
        amount: amountNum,
        date: expDate,
        paymentSource: expSource,
        bankAccountId: expSource === 'BANK_ACCOUNT' ? expBankId : undefined,
        note: expNote,
        isRecurring: expRecurring,
        recurringFrequency: expRecurring ? expFrequency : undefined,
        branchId: activeBranchId,
      };
      if (editing) {
        await apiRequest(`/api/v1/expenses/${editing.id}`, {
          method: 'PATCH',
          branchId: activeBranchId,
          body: payload,
        });
        onToast(`Updated expense "${payload.category}" (${formatBDT(amountNum)}).`);
      } else {
        await apiRequest('/api/v1/expenses', {
          method: 'POST',
          branchId: activeBranchId,
          body: payload,
        });
        onToast(`Recorded expense "${payload.category}" (${formatBDT(amountNum)}) and posted balanced journal.`);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save expense.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setSavingCat(true);
    try {
      await apiRequest('/api/v1/expense-categories', {
        method: 'POST',
        body: { name: newCatName.trim(), accountCode: newCatCode, description: newCatDesc.trim() },
      });
      setNewCatName('');
      setNewCatDesc('');
      setCatModalOpen(false);
      await onRefresh();
      onToast(`Expense category "${newCatName.trim()}" added.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create expense category.', 'error');
    } finally {
      setSavingCat(false);
    }
  }

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.expenses.filter((e) => {
      if (onlyRecurring && !e.isRecurring) return false;
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      const src = e.paymentSource || (e.paymentMethod === 'bank' ? 'BANK_ACCOUNT' : 'CASH_DRAWER');
      if (sourceFilter !== 'all' && src !== sourceFilter) return false;
      if (dateFrom && e.date < dateFrom) return false;
      if (dateTo && e.date > dateTo) return false;
      if (!q) return true;
      return (
        e.category.toLowerCase().includes(q) ||
        (e.note || '').toLowerCase().includes(q) ||
        (e.paymentSourceLabel || '').toLowerCase().includes(q) ||
        e.createdBy.toLowerCase().includes(q)
      );
    });
  }, [data.expenses, onlyRecurring, categoryFilter, sourceFilter, dateFrom, dateTo, search]);

  const kpis = useMemo(() => {
    const total = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const bankPaid = filteredExpenses
      .filter((e) => e.paymentSource === 'BANK_ACCOUNT' || e.paymentMethod === 'bank')
      .reduce((s, e) => s + e.amount, 0);
    const cashPaid = total - bankPaid;
    const recurringCount = data.expenses.filter((e) => e.isRecurring).length;
    return { total, cashPaid, bankPaid, count: filteredExpenses.length, recurringCount };
  }, [filteredExpenses, data.expenses]);

  const branchNameById = useMemo(() => new Map(data.branches.map((b) => [b.id, b.name])), [data.branches]);

  const columns: DataTableColumn<ExpenseRecord>[] = [
    {
      key: 'date',
      header: 'Date',
      render: (row) => <span className="font-mono text-slate-700">{row.date.slice(0, 10)}</span>,
    },
    {
      key: 'category',
      header: 'Category & Account',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <span>{row.category}</span>
            {row.isRecurring && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                Recurring ({row.recurringFrequency || 'monthly'})
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">
            COA {row.accountCode} · {branchNameById.get(row.branchId) || 'Main Branch'}
          </div>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Paid From',
      render: (row) => (
        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
          {row.paymentSourceLabel || (row.paymentMethod === 'bank' ? 'Bank Account' : 'Cash Drawer')}
        </span>
      ),
    },
    {
      key: 'note',
      header: 'Note / Narration',
      render: (row) => <span className="text-slate-600 line-clamp-1 max-w-xs">{row.note || '—'}</span>,
    },
    {
      key: 'createdBy',
      header: 'Recorded By',
      render: (row) => <span className="text-slate-600">{row.createdBy}</span>,
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => <span className="font-mono font-bold text-slate-900">{formatBDT(row.amount)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <button
          type="button"
          onClick={() => openEditModal(row)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <Edit3 className="h-3 w-3" />
          Edit
        </button>
      ),
    },
  ];

  const expenseCoaAccounts = useMemo(
    () => data.chartOfAccounts.filter((a) => a.type === 'expense' && a.active),
    [data.chartOfAccounts]
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {onlyRecurring ? 'Recurring Shop Expenses' : 'Shop Expenses'}
          </h1>
          <p className="text-xs text-slate-600">
            Track daily counter expenses, rent, utilities, and transport with automatic drawer/bank deduction and balanced double-entry journals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCatModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Add Category
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Expense
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Total Expenses</span>
            <Receipt className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">{formatBDT(kpis.total)}</div>
          <div className="mt-1 text-[11px] text-slate-500">{kpis.count} recorded voucher(s)</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Paid from Cash / Drawers</span>
            <Wallet className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">{formatBDT(kpis.cashPaid)}</div>
          <div className="mt-1 text-[11px] text-slate-500">Cash, Product, MFS & Flexiload drawers</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Paid via Bank Account</span>
            <Wallet className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">{formatBDT(kpis.bankPaid)}</div>
          <div className="mt-1 text-[11px] text-slate-500">Direct bank transfers & utility debits</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Recurring Schedules</span>
            <RefreshCw className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">{kpis.recurringCount}</div>
          <div className="mt-1 text-[11px] text-slate-500">Monthly & weekly fixed overhead</div>
        </div>
      </div>

      {/* DataTable */}
      <DataTable
        rows={filteredExpenses}
        columns={columns}
        getRowKey={(r) => r.id}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search category, note, drawer, or staff..."
        emptyTitle="No expenses recorded yet"
        emptyDescription='Click "Add Expense" to log your first shop expense with automatic Cash/Bank deduction and double-entry posting.'
        toolbarLeft={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by expense category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Categories</option>
              {expenseCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by payment source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Payment Sources</option>
              {PAYMENT_SOURCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        }
        toolbarRight={
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="From date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              aria-label="To date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
        }
        footerSummary={
          <>
            <span>Showing {filteredExpenses.length} expense record(s)</span>
            <span className="font-mono font-bold text-slate-900">Total: {formatBDT(kpis.total)}</span>
          </>
        }
      />

      {/* Add / Edit Expense Modal */}
      <FormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Shop Expense' : 'Add Shop Expense'}
        subtitle="Deducts automatically from the selected drawer or bank account and posts a balanced journal voucher."
        size="md"
        onSubmit={handleSaveExpense}
        submitLabel={editing ? 'Update Expense' : 'Record Expense'}
        submitting={submitting}
      >
        <div className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Expense Category <span className="text-red-500">*</span>
              </label>
              <select
                value={expCategoryId}
                onChange={(e) => setExpCategoryId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (COA {c.accountCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Expense Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Amount (৳) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="e.g. 2500"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-semibold focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Payment Source <span className="text-red-500">*</span>
              </label>
              <select
                value={expSource}
                onChange={(e) => setExpSource(e.target.value as ExpensePaymentSource)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                {PAYMENT_SOURCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {expSource === 'BANK_ACCOUNT' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Bank Account <span className="text-red-500">*</span>
              </label>
              <select
                value={expBankId}
                onChange={(e) => setExpBankId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                {data.bankAccounts
                  .filter((b) => b.status === 'active')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bankName} — {b.accountTitle} (Bal: {formatBDT(b.currentBalance)})
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Note / Reference</label>
            <textarea
              rows={2}
              value={expNote}
              onChange={(e) => setExpNote(e.target.value)}
              placeholder="e.g. November electricity & fiber internet bill"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={expRecurring}
                onChange={(e) => setExpRecurring(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              Mark as recurring overhead expense
            </label>
            {expRecurring && (
              <select
                value={expFrequency}
                onChange={(e) => setExpFrequency(e.target.value as 'monthly' | 'weekly')}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
              </select>
            )}
          </div>
        </div>
      </FormModal>

      {/* Add Expense Category Modal */}
      <FormModal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Add Expense Category"
        subtitle="Map a new operating expense category to your Chart of Accounts."
        size="sm"
        onSubmit={handleCreateCategory}
        submitLabel="Save Category"
        submitting={savingCat}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Category Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="e.g. Packaging & Thermal Paper"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Expense Ledger Account</label>
            <select
              value={newCatCode}
              onChange={(e) => setNewCatCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {expenseCoaAccounts.map((acc) => (
                <option key={acc.id} value={acc.code}>
                  {acc.code} — {acc.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description (Optional)</label>
            <input
              type="text"
              value={newCatDesc}
              onChange={(e) => setNewCatDesc(e.target.value)}
              placeholder="Short description"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </FormModal>
    </div>
  );
}
