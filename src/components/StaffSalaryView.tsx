import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Edit3,
  Plus,
  Printer,
  Trash2,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { FormModal } from './ui/FormModal';
import { calculateNetSalaryStructure } from '../shared/commissionEngine';
import type {
  SalaryComponentLine,
  StaffPayrollPayment,
  StaffSalaryStructure,
} from '../shared/types';

interface StaffSalaryViewProps {
  data: ErpBootstrapPayload;
  activeBranchId?: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function StaffSalaryView({ data, onRefresh, onToast }: StaffSalaryViewProps) {
  const [tab, setTab] = useState<'structures' | 'payments'>('structures');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  // Salary Structure Modal
  const [structModalOpen, setStructModalOpen] = useState(false);
  const [sUserId, setSUserId] = useState('');
  const [sRoleId, setSRoleId] = useState('');
  const [sBranchId, setSBranchId] = useState('');
  const [sBaseSalary, setSBaseSalary] = useState('18000');
  const [sCommissionPct, setSCommissionPct] = useState('1.5');
  const [sFrequency, setSFrequency] = useState<'monthly' | 'biweekly' | 'weekly'>('monthly');
  const [sEffectiveFrom, setSEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));
  const [sStatus, setSStatus] = useState<'active' | 'paused'>('active');
  const [sNotes, setSNotes] = useState('');
  const [sAllowances, setSAllowances] = useState<SalaryComponentLine[]>([
    { id: 'alw_1', label: 'House Rent Allowance', type: 'percent_of_base', value: 20 },
    { id: 'alw_2', label: 'Transport & Meal', type: 'fixed', value: 2000 },
  ]);
  const [sDeductions, setSDeductions] = useState<SalaryComponentLine[]>([]);

  // Pay Salary Modal
  const [payModalTarget, setPayModalTarget] = useState<StaffSalaryStructure | null>(null);
  const [pPeriod, setPPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [pBonus, setPBonus] = useState('0');
  const [pSource, setPSource] = useState<'CASH_DRAWER' | 'BANK_ACCOUNT'>('CASH_DRAWER');
  const [pBankId, setPBankId] = useState(data.bankAccounts[0]?.id || '');

  // Printable Payslip Modal
  const [payslip, setPayslip] = useState<StaffPayrollPayment | null>(null);

  const structures = data.staffSalaryStructures || [];
  const payments = data.staffPayrollPayments || [];

  const totalMonthlyPayroll = useMemo(() => {
    return structures
      .filter((s) => s.status === 'active')
      .reduce((sum, s) => {
        const calc = calculateNetSalaryStructure({
          baseSalary: s.baseSalary,
          allowances: s.allowances,
          deductions: s.deductions,
        });
        return sum + calc.netPay;
      }, 0);
  }, [structures]);

  const totalPaidToDate = useMemo(
    () => payments.reduce((sum, p) => sum + p.netPaid, 0),
    [payments]
  );

  const liveStructCalc = useMemo(
    () =>
      calculateNetSalaryStructure({
        baseSalary: Number(sBaseSalary) || 0,
        allowances: sAllowances,
        deductions: sDeductions,
      }),
    [sBaseSalary, sAllowances, sDeductions]
  );

  const payPreview = useMemo(() => {
    if (!payModalTarget) return null;
    return calculateNetSalaryStructure({
      baseSalary: payModalTarget.baseSalary,
      allowances: payModalTarget.allowances,
      deductions: payModalTarget.deductions,
      bonus: Number(pBonus) || 0,
    });
  }, [payModalTarget, pBonus]);

  function openNewStructure() {
    const firstUser = data.users[0];
    setSUserId(firstUser?.id || '');
    setSRoleId(firstUser?.roleId || data.roles[0]?.id || '');
    setSBranchId(firstUser?.branchId || '');
    setSBaseSalary('18000');
    setSCommissionPct('1.5');
    setSFrequency('monthly');
    setSEffectiveFrom(new Date().toISOString().slice(0, 10));
    setSStatus('active');
    setSNotes('');
    setSAllowances([
      { id: `alw_${Date.now()}_1`, label: 'House Rent Allowance', type: 'percent_of_base', value: 20 },
      { id: `alw_${Date.now()}_2`, label: 'Transport & Meal', type: 'fixed', value: 2000 },
    ]);
    setSDeductions([]);
    setStructModalOpen(true);
  }

  function openEditStructure(st: StaffSalaryStructure) {
    const u = data.users.find((x) => x.id === st.userId);
    setSUserId(st.userId);
    setSRoleId(u?.roleId || data.roles[0]?.id || '');
    setSBranchId(st.branchId || '');
    setSBaseSalary(String(st.baseSalary));
    setSCommissionPct(String(st.commissionPercent));
    setSFrequency(st.payFrequency);
    setSEffectiveFrom(st.effectiveFrom);
    setSStatus(st.status);
    setSNotes(st.notes || '');
    setSAllowances(st.allowances.map((a) => ({ ...a })));
    setSDeductions(st.deductions.map((d) => ({ ...d })));
    setStructModalOpen(true);
  }

  function addComponentLine(kind: 'allowance' | 'deduction') {
    const newItem: SalaryComponentLine = {
      id: `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      label: kind === 'allowance' ? 'Attendance Bonus' : 'Advance Deduction',
      type: 'fixed',
      value: 500,
    };
    if (kind === 'allowance') setSAllowances((p) => [...p, newItem]);
    else setSDeductions((p) => [...p, newItem]);
  }

  async function handleSaveStructure(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/v1/staff/salary-structures', {
        method: 'POST',
        body: {
          userId: sUserId,
          roleId: sRoleId || undefined,
          branchId: sBranchId || null,
          baseSalary: Number(sBaseSalary) || 0,
          allowances: sAllowances,
          deductions: sDeductions,
          commissionPercent: Number(sCommissionPct) || 0,
          payFrequency: sFrequency,
          effectiveFrom: sEffectiveFrom,
          status: sStatus,
          notes: sNotes,
        },
      });
      setStructModalOpen(false);
      await onRefresh();
      onToast('Saved dynamic staff salary structure.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save salary structure.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handlePaySalary(e: React.FormEvent) {
    e.preventDefault();
    if (!payModalTarget) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ payment: StaffPayrollPayment }>('/api/v1/staff/payroll/pay', {
        method: 'POST',
        body: {
          userId: payModalTarget.userId,
          payPeriod: pPeriod,
          commissionBonus: Number(pBonus) || 0,
          paymentSource: pSource,
          bankAccountId: pSource === 'BANK_ACCOUNT' ? pBankId : undefined,
        },
      });
      setPayModalTarget(null);
      setPayslip(res.payment);
      await onRefresh();
      onToast(`Disbursed ${formatBDT(res.payment.netPaid)} salary to ${res.payment.staffName} & posted to accounts.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to disburse salary.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const structureColumns: DataTableColumn<StaffSalaryStructure>[] = [
    {
      key: 'staff',
      header: 'Staff Member & Role',
      render: (s) => (
        <div>
          <div className="font-semibold text-slate-900">{s.staffName}</div>
          <div className="text-[11px] text-slate-500">
            {s.roleName} · {s.branchName}
          </div>
        </div>
      ),
    },
    {
      key: 'base',
      header: 'Base Salary',
      align: 'right',
      render: (s) => <span className="font-mono font-semibold text-slate-900">{formatBDT(s.baseSalary)}</span>,
    },
    {
      key: 'components',
      header: 'Allowances / Deductions',
      render: (s) => {
        const calc = calculateNetSalaryStructure({
          baseSalary: s.baseSalary,
          allowances: s.allowances,
          deductions: s.deductions,
        });
        return (
          <div className="text-xs font-mono">
            <span className="text-emerald-700">+{formatBDT(calc.totalAllowances)}</span>
            {' / '}
            <span className="text-red-700">-{formatBDT(calc.totalDeductions)}</span>
            <div className="font-sans text-[10px] text-slate-500">
              {s.allowances.length} allowance(s) · {s.deductions.length} deduction(s) · {s.commissionPercent}% sales comm
            </div>
          </div>
        );
      },
    },
    {
      key: 'net',
      header: 'Monthly Net Pay',
      align: 'right',
      render: (s) => {
        const calc = calculateNetSalaryStructure({
          baseSalary: s.baseSalary,
          allowances: s.allowances,
          deductions: s.deductions,
        });
        return <span className="font-mono font-bold text-teal-800">{formatBDT(calc.netPay)}</span>;
      },
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (s) => (
        <span
          className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
            s.status === 'active'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          {s.status}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openEditStructure(s)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Edit3 className="h-3 w-3" />
            Structure
          </button>
          <button
            type="button"
            onClick={() => {
              setPayModalTarget(s);
              setPBonus('0');
              setPPeriod(new Date().toISOString().slice(0, 7));
            }}
            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Banknote className="h-3 w-3" />
            Pay Salary
          </button>
        </div>
      ),
    },
  ];

  const paymentColumns: DataTableColumn<StaffPayrollPayment>[] = [
    {
      key: 'period',
      header: 'Pay Period & Date',
      render: (p) => (
        <div>
          <div className="font-mono font-bold text-slate-900">{p.payPeriod}</div>
          <div className="text-[11px] text-slate-500">{p.paidAt.slice(0, 10)}</div>
        </div>
      ),
    },
    {
      key: 'staff',
      header: 'Staff Member',
      render: (p) => <span className="font-semibold text-slate-900">{p.staffName}</span>,
    },
    {
      key: 'breakdown',
      header: 'Base + Allow + Bonus − Deduct',
      render: (p) => (
        <span className="font-mono text-[11px] text-slate-700">
          {formatBDT(p.baseSalary)} + {formatBDT(p.totalAllowances)} + {formatBDT(p.commissionBonus)} −{' '}
          {formatBDT(p.totalDeductions)}
        </span>
      ),
    },
    {
      key: 'source',
      header: 'Paid From',
      render: (p) => <span className="text-xs text-slate-700">{p.paymentSourceLabel}</span>,
    },
    {
      key: 'netPaid',
      header: 'Net Paid',
      align: 'right',
      render: (p) => <span className="font-mono font-bold text-teal-800">{formatBDT(p.netPaid)}</span>,
    },
    {
      key: 'slip',
      header: 'Payslip',
      align: 'right',
      render: (p) => (
        <button
          type="button"
          onClick={() => setPayslip(p)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <Printer className="h-3 w-3" />
          Slip
        </button>
      ),
    },
  ];

  const filteredStructures = structures.filter(
    (s) =>
      !search.trim() ||
      s.staffName.toLowerCase().includes(search.toLowerCase()) ||
      s.roleName.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Staff Salary Structures &amp; Monthly Payroll
          </h1>
          <p className="text-xs text-slate-600">
            Configure flexible Base Salary, Fixed or % Allowances, Deductions, and Sales Commission — then disburse payroll directly into Shop Expenses &amp; Double-Entry Accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewStructure}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Configure Salary Structure
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Staff with Active Salary Plan</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900">
            {structures.filter((s) => s.status === 'active').length} / {data.users.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Monthly Committed Payroll</div>
          <div className="mt-1 font-mono text-2xl font-bold text-teal-800">
            {formatBDT(totalMonthlyPayroll)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Payroll Disbursed</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900">
            {formatBDT(totalPaidToDate)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setTab('structures')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            tab === 'structures'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Salary Structures ({structures.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('payments')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            tab === 'payments'
              ? 'border-teal-700 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Payroll Disbursement History ({payments.length})
        </button>
      </div>

      {tab === 'structures' ? (
        <DataTable
          rows={filteredStructures}
          columns={structureColumns}
          getRowKey={(s) => s.id}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search staff member or role..."
          emptyMessage="No salary structures configured yet. Click Configure Salary Structure to begin."
        />
      ) : (
        <DataTable
          rows={payments}
          columns={paymentColumns}
          getRowKey={(p) => p.id}
          emptyMessage="No payroll disbursements recorded yet."
        />
      )}

      {/* Dynamic Salary Structure Modal */}
      <FormModal
        open={structModalOpen}
        onClose={() => setStructModalOpen(false)}
        title="Dynamic Staff Salary Structure"
        subtitle="Combine Base Salary with custom Fixed (৳) or Percentage (% of Base) Allowances & Deductions."
        size="lg"
        onSubmit={handleSaveStructure}
        submitLabel="Save Salary Structure"
        submitting={busy}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Staff Member *</label>
              <select
                required
                value={sUserId}
                onChange={(e) => {
                  setSUserId(e.target.value);
                  const u = data.users.find((x) => x.id === e.target.value);
                  if (u) {
                    setSRoleId(u.roleId);
                    setSBranchId(u.branchId || '');
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Role</label>
              <select
                value={sRoleId}
                onChange={(e) => setSRoleId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {data.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Branch</label>
              <select
                value={sBranchId}
                onChange={(e) => setSBranchId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">All Branches</option>
                {data.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Base Salary (৳) *</label>
              <input
                type="number"
                required
                min="1"
                value={sBaseSalary}
                onChange={(e) => setSBaseSalary(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sales Commission (%)</label>
              <input
                type="number"
                min="0"
                max="50"
                step="0.25"
                value={sCommissionPct}
                onChange={(e) => setSCommissionPct(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Pay Cycle</label>
              <select
                value={sFrequency}
                onChange={(e) => setSFrequency(e.target.value as 'monthly' | 'biweekly' | 'weekly')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="monthly">Monthly</option>
                <option value="biweekly">Bi-Weekly</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={sStatus}
                onChange={(e) => setSStatus(e.target.value as 'active' | 'paused')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="active">Active</option>
                <option value="paused">Paused</option>
              </select>
            </div>
          </div>

          {/* Dynamic Allowances */}
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-900">Allowances &amp; Perks</span>
              <button
                type="button"
                onClick={() => addComponentLine('allowance')}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
              >
                <Plus className="h-3 w-3" /> Add Allowance
              </button>
            </div>
            {sAllowances.map((line, idx) => (
              <div key={line.id} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={line.label}
                  onChange={(e) =>
                    setSAllowances((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                  }
                  placeholder="Allowance label"
                  className="col-span-5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <select
                  value={line.type}
                  onChange={(e) =>
                    setSAllowances((p) =>
                      p.map((x, i) =>
                        i === idx ? { ...x, type: e.target.value as 'fixed' | 'percent_of_base' } : x
                      )
                    )
                  }
                  className="col-span-3 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  <option value="fixed">Fixed (৳)</option>
                  <option value="percent_of_base">% of Base</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={line.value}
                  onChange={(e) =>
                    setSAllowances((p) =>
                      p.map((x, i) => (i === idx ? { ...x, value: Number(e.target.value) || 0 } : x))
                    )
                  }
                  className="col-span-3 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setSAllowances((p) => p.filter((_, i) => i !== idx))}
                  className="col-span-1 flex justify-center text-red-600 hover:text-red-800 cursor-pointer"
                  aria-label="Remove allowance"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Dynamic Deductions */}
          <div className="rounded-lg border border-red-200 bg-red-50/40 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-red-900">Deductions (Tax, Loan, Provident Fund)</span>
              <button
                type="button"
                onClick={() => addComponentLine('deduction')}
                className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50 cursor-pointer"
              >
                <Plus className="h-3 w-3" /> Add Deduction
              </button>
            </div>
            {sDeductions.length === 0 ? (
              <p className="text-[11px] text-slate-500">No recurring deductions added.</p>
            ) : (
              sDeductions.map((line, idx) => (
                <div key={line.id} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={line.label}
                    onChange={(e) =>
                      setSDeductions((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                    }
                    placeholder="Deduction label"
                    className="col-span-5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={line.type}
                    onChange={(e) =>
                      setSDeductions((p) =>
                        p.map((x, i) =>
                          i === idx ? { ...x, type: e.target.value as 'fixed' | 'percent_of_base' } : x
                        )
                      )
                    }
                    className="col-span-3 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="fixed">Fixed (৳)</option>
                    <option value="percent_of_base">% of Base</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={line.value}
                    onChange={(e) =>
                      setSDeductions((p) =>
                        p.map((x, i) => (i === idx ? { ...x, value: Number(e.target.value) || 0 } : x))
                      )
                    }
                    className="col-span-3 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setSDeductions((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 flex justify-center text-red-600 hover:text-red-800 cursor-pointer"
                    aria-label="Remove deduction"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Live Calculated Net Salary Preview */}
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-slate-600">Base Salary</div>
              <div className="font-mono font-bold text-slate-900">{formatBDT(liveStructCalc.baseSalary)}</div>
            </div>
            <div>
              <div className="text-emerald-700">Total Allowances</div>
              <div className="font-mono font-bold text-emerald-800">+{formatBDT(liveStructCalc.totalAllowances)}</div>
            </div>
            <div>
              <div className="text-red-700">Total Deductions</div>
              <div className="font-mono font-bold text-red-800">-{formatBDT(liveStructCalc.totalDeductions)}</div>
            </div>
            <div>
              <div className="text-teal-800 font-semibold">Net Monthly Salary</div>
              <div className="font-mono text-sm font-bold text-teal-900">{formatBDT(liveStructCalc.netPay)}</div>
            </div>
          </div>
        </div>
      </FormModal>

      {/* Pay Salary Modal */}
      <FormModal
        open={Boolean(payModalTarget)}
        onClose={() => setPayModalTarget(null)}
        title={`Disburse Salary — ${payModalTarget?.staffName || ''}`}
        subtitle="Deducts from Cash Drawer or Bank Account and posts automatically to Staff Salary Expense & Double-Entry Ledger."
        size="md"
        onSubmit={handlePaySalary}
        submitLabel="Confirm & Disburse Salary"
        submitting={busy}
      >
        {payModalTarget && payPreview && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pay Period (YYYY-MM) *</label>
                <input
                  type="month"
                  required
                  value={pPeriod}
                  onChange={(e) => setPPeriod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Commission / Overtime Bonus (৳)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={pBonus}
                  onChange={(e) => setPBonus(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pay From *</label>
                <select
                  value={pSource}
                  onChange={(e) => setPSource(e.target.value as 'CASH_DRAWER' | 'BANK_ACCOUNT')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="CASH_DRAWER">Cash Drawer</option>
                  <option value="BANK_ACCOUNT">Bank Account</option>
                </select>
              </div>
              {pSource === 'BANK_ACCOUNT' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Select Bank *</label>
                  <select
                    value={pBankId}
                    onChange={(e) => setPBankId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {data.bankAccounts.map((bk) => (
                      <option key={bk.id} value={bk.id}>
                        {bk.bankName} ({bk.accountNumber.slice(-4)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span>Base Salary</span>
                <span className="font-mono font-semibold">{formatBDT(payPreview.baseSalary)}</span>
              </div>
              <div className="flex justify-between text-emerald-800">
                <span>Allowances</span>
                <span className="font-mono">+{formatBDT(payPreview.totalAllowances)}</span>
              </div>
              <div className="flex justify-between text-indigo-800">
                <span>Commission / Bonus</span>
                <span className="font-mono">+{formatBDT(payPreview.bonus)}</span>
              </div>
              <div className="flex justify-between text-red-700">
                <span>Deductions</span>
                <span className="font-mono">-{formatBDT(payPreview.totalDeductions)}</span>
              </div>
              <div className="flex justify-between border-t border-teal-200 pt-2 text-sm font-bold text-teal-950">
                <span>Net Payable Salary</span>
                <span className="font-mono">{formatBDT(payPreview.netPay)}</span>
              </div>
            </div>
          </div>
        )}
      </FormModal>

      {/* Printable Payslip Modal */}
      {payslip && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs font-bold uppercase text-teal-700">Salary Payslip</div>
                <div className="text-base font-bold text-slate-900">{data.tenant.branding.businessName}</div>
                <div className="text-[11px] text-slate-500">
                  Pay Period: <span className="font-mono font-semibold">{payslip.payPeriod}</span>
                </div>
              </div>
              <Wallet className="h-5 w-5 text-teal-700" />
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Staff Member</span>
                <span className="font-semibold text-slate-900">{payslip.staffName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Paid From</span>
                <span className="font-medium text-slate-800">{payslip.paymentSourceLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Base Salary</span>
                <span className="font-mono">{formatBDT(payslip.baseSalary)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Allowances</span>
                <span className="font-mono">+{formatBDT(payslip.totalAllowances)}</span>
              </div>
              <div className="flex justify-between text-indigo-700">
                <span>Commission / Bonus</span>
                <span className="font-mono">+{formatBDT(payslip.commissionBonus)}</span>
              </div>
              <div className="flex justify-between text-red-700">
                <span>Deductions</span>
                <span className="font-mono">-{formatBDT(payslip.totalDeductions)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-teal-900">
                <span>Net Salary Paid</span>
                <span className="font-mono">{formatBDT(payslip.netPaid)}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Payslip
              </button>
              <button
                type="button"
                onClick={() => setPayslip(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
