import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  Edit3,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import type { Branch, RbacRole } from '../shared/types';

export type BranchesTeamTab = 'branches' | 'stock_transfers' | 'users' | 'roles' | 'assign_role';

interface BranchesTeamViewProps {
  data: ErpBootstrapPayload;
  initialTab?: BranchesTeamTab;
  onRefresh: () => Promise<void>;
}

const RBAC_MODULES = [
  { key: 'pos', label: 'Unified POS' },
  { key: 'transactions', label: 'Transaction History' },
  { key: 'products', label: 'Products & Catalog' },
  { key: 'services', label: 'Services & Repairs' },
  { key: 'flexiload', label: 'Flexiload & Refills' },
  { key: 'mfs_qr', label: 'MFS & Bangla QR' },
  { key: 'banks', label: 'Bank Accounts' },
  { key: 'drawers', label: 'Drawers & Due Collection' },
  { key: 'customers', label: 'Customers & Credit Hub' },
  { key: 'suppliers', label: 'Suppliers & Purchases' },
  { key: 'accounting', label: 'Accounting & Reports' },
  { key: 'branches', label: 'Branches & Transfers' },
  { key: 'staff_roles', label: 'Users & Roles' },
] as const;

const RBAC_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export'] as const;

export function BranchesTeamView({
  data,
  initialTab = 'branches',
  onRefresh,
}: BranchesTeamViewProps) {
  const [tab, setTab] = useState<BranchesTeamTab>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Branch CRUD state with dynamic Branch Manager selector
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [brName, setBrName] = useState('');
  const [brCode, setBrCode] = useState('');
  const [brAddress, setBrAddress] = useState('');
  const [brPhone, setBrPhone] = useState('');
  const [brManagerUserId, setBrManagerUserId] = useState(data.users[0]?.id || '');

  // Branch Stock Transfer state
  const [trFromBranch, setTrFromBranch] = useState(data.branches[0]?.id || '');
  const [trToBranch, setTrToBranch] = useState(data.branches[1]?.id || data.branches[0]?.id || '');
  const [trProductId, setTrProductId] = useState(data.products[0]?.id || '');
  const [trQty, setTrQty] = useState('5');
  const [trNote, setTrNote] = useState('');

  // Custom Roles CRUD state
  const [editingRole, setEditingRole] = useState<RbacRole | null>(null);
  const [roleName, setRoleName] = useState('');
  const [rolePerms, setRolePerms] = useState<string[]>(['pos:view', 'pos:create', 'transactions:view']);

  // Users Management CRUD state
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffPassword, setStaffPassword] = useState('Staff@2026');
  const [staffBranchId, setStaffBranchId] = useState(data.branches[0]?.id || '');
  const [staffRoleId, setStaffRoleId] = useState(data.roles.find((r) => !r.isSystem)?.id || data.roles[0]?.id || '');

  // Dedicated Assign Role state
  const [assignUserId, setAssignUserId] = useState(data.users[1]?.id || data.users[0]?.id || '');
  const [assignRoleId, setAssignRoleId] = useState(data.roles.find((r) => !r.isSystem)?.id || data.roles[0]?.id || '');
  const [assignBranchId, setAssignBranchId] = useState(data.branches[0]?.id || '');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const roleNameById = useMemo(() => new Map(data.roles.map((r) => [r.id, r.name])), [data.roles]);
  const branchNameById = useMemo(() => new Map(data.branches.map((b) => [b.id, b.name])), [data.branches]);
  const userNameById = useMemo(() => new Map(data.users.map((u) => [u.id, u.name])), [data.users]);

  const activeUsers = useMemo(() => data.users.filter((u) => u.status === 'active'), [data.users]);

  function startEditBranch(br: Branch) {
    setEditingBranch(br);
    setBrName(br.name);
    setBrCode(br.code);
    setBrAddress(br.address);
    setBrPhone(br.phone);
    setBrManagerUserId(br.managerUserId || '');
  }

  function resetBranchForm() {
    setEditingBranch(null);
    setBrName('');
    setBrCode('');
    setBrAddress('');
    setBrPhone('');
    setBrManagerUserId(data.users[0]?.id || '');
  }

  async function handleSaveBranch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const managerUser = data.users.find((u) => u.id === brManagerUserId);
      const payload = {
        name: brName,
        code: brCode,
        address: brAddress,
        phone: brPhone,
        managerUserId: managerUser?.id || undefined,
        managerName: managerUser?.name || undefined,
      };
      if (editingBranch) {
        await apiRequest(`/api/erp/branches/${editingBranch.id}`, {
          method: 'PUT',
          body: payload,
        });
        setNotice(`Updated branch "${brName}" (Manager: ${managerUser?.name || 'Unassigned'}).`);
      } else {
        await apiRequest('/api/erp/branches', {
          method: 'POST',
          body: payload,
        });
        setNotice(`Created branch "${brName}" with dedicated MFS, Flexiload & Product/Service drawers.`);
      }
      resetBranchForm();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save branch.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStockTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (trFromBranch === trToBranch) {
      setError('Source and destination branch must be different.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/stock-transfers', {
        method: 'POST',
        body: {
          fromBranchId: trFromBranch,
          toBranchId: trToBranch,
          productId: trProductId,
          qty: Number(trQty) || 1,
          note: trNote || 'Inter-branch stock replenishment',
        },
      });
      setTrNote('');
      setNotice('Branch stock transfer completed and branch stock balances updated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transfer stock.');
    } finally {
      setBusy(false);
    }
  }

  function startEditRole(role: RbacRole) {
    setEditingRole(role);
    setRoleName(role.name);
    setRolePerms([...role.permissions]);
  }

  function resetRoleForm() {
    setEditingRole(null);
    setRoleName('');
    setRolePerms(['pos:view', 'pos:create', 'transactions:view']);
  }

  function togglePerm(permKey: string) {
    setRolePerms((prev) => (prev.includes(permKey) ? prev.filter((p) => p !== permKey) : [...prev, permKey]));
  }

  async function handleSaveRole(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editingRole) {
        await apiRequest(`/api/erp/roles/${editingRole.id}`, {
          method: 'PUT',
          body: { name: roleName, permissions: rolePerms },
        });
        setNotice(`Updated custom role "${roleName}".`);
      } else {
        await apiRequest('/api/erp/roles', {
          method: 'POST',
          body: { name: roleName, permissions: rolePerms },
        });
        setNotice(`Created custom role "${roleName}" (${rolePerms.length} permissions).`);
      }
      resetRoleForm();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save role.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRole(role: RbacRole) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/roles/${role.id}`, { method: 'DELETE' });
      setNotice(`Deleted custom role "${role.name}".`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete role.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveStaff(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editingStaffId) {
        await apiRequest(`/api/erp/staff/${editingStaffId}`, {
          method: 'PUT',
          body: { name: staffName, phone: staffPhone, branchId: staffBranchId, roleId: staffRoleId },
        });
        setNotice(`Updated user "${staffName}".`);
        setEditingStaffId(null);
      } else {
        await apiRequest('/api/erp/staff', {
          method: 'POST',
          body: {
            name: staffName,
            email: staffEmail,
            phone: staffPhone,
            password: staffPassword,
            branchId: staffBranchId,
            roleId: staffRoleId,
          },
        });
        setNotice(`Created user account "${staffName}". You can now assign them as a Branch Manager or adjust roles.`);
      }
      setStaffName('');
      setStaffEmail('');
      setStaffPhone('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save user account.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStaffStatus(staffId: string, currentStatus: string) {
    setBusy(true);
    setError(null);
    try {
      const next = currentStatus === 'active' ? 'disabled' : 'active';
      await apiRequest(`/api/erp/staff/${staffId}`, { method: 'PUT', body: { status: next } });
      setNotice(`User account status changed to ${next}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change user status.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignRoleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!assignUserId || !assignRoleId) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/roles/assign', {
        method: 'POST',
        body: {
          userId: assignUserId,
          roleId: assignRoleId,
          branchId: assignBranchId || undefined,
        },
      });
      const uName = userNameById.get(assignUserId) || 'User';
      const rName = roleNameById.get(assignRoleId) || 'Role';
      setNotice(`Assigned role "${rName}" to ${uName}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign role.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Branches, Transfers, Users & Role Assignment
          </h1>
          <p className="text-xs text-slate-600">
            Assign dynamic Branch Managers from created users, move stock between branches, and manage Users & Roles separately.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1 gap-0.5">
          {(
            [
              { id: 'branches', label: `Branches (${data.branches.length})` },
              { id: 'stock_transfers', label: `Stock Transfers (${data.stockTransfers.length})` },
              { id: 'users', label: `Users (${data.users.length})` },
              { id: 'roles', label: `Roles (${data.roles.length})` },
              { id: 'assign_role', label: 'Assign Role' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setError(null);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">{error}</div>
      )}

      {/* TAB 1: BRANCHES WITH DYNAMIC USER-FETCHED MANAGER SELECTOR */}
      {tab === 'branches' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            {data.branches.map((br) => {
              const assignedProducts = data.products.filter((p) =>
                p.assignedBranchIds && p.assignedBranchIds.length > 0
                  ? p.assignedBranchIds.includes(br.id)
                  : p.branchId === br.id
              );
              const brDrawers = data.categoryDrawers.filter((d) => d.branchId === br.id);
              const resolvedManager =
                br.managerName || (br.managerUserId ? userNameById.get(br.managerUserId) : undefined) || 'Unassigned';
              return (
                <div key={br.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
                        <Building2 className="h-4 w-4 text-teal-700" />
                        {br.name} <span className="font-mono text-xs text-slate-500">({br.code})</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {br.address || 'No address'} · {br.phone || 'No phone'}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-700">
                        Branch Manager:{' '}
                        <span className="font-semibold text-teal-800">{resolvedManager}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => startEditBranch(br)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      Edit
                    </button>
                  </div>

                  {/* Assigned Products Summary */}
                  <div className="border-t border-slate-100 pt-2.5">
                    <div className="text-[11px] font-semibold text-slate-700">
                      Assigned Products ({assignedProducts.length}):{' '}
                      <span className="font-normal text-slate-600">
                        {assignedProducts.map((p) => p.name).join(', ') || 'None assigned'}
                      </span>
                    </div>
                  </div>

                  {/* Branch Drawers Snapshot */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    {brDrawers.map((d) => (
                      <div key={d.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                        <div className="font-semibold text-slate-800 truncate">{d.label}</div>
                        <div className="mt-1 font-mono text-[11px] text-slate-700">
                          Cash: {formatBDT(d.cashBalance)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          Float: {formatBDT(d.digitalBalance)} · Due: {formatBDT(d.totalDueOutstanding)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleSaveBranch} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Plus className="h-4 w-4 text-teal-700" />
                {editingBranch ? `Edit Branch — ${editingBranch.code}` : 'Create New Branch'}
              </h2>
              {editingBranch && (
                <button type="button" onClick={resetBranchForm} className="text-[11px] text-slate-500 cursor-pointer">
                  Cancel
                </button>
              )}
            </div>
            <div>
              <label htmlFor="br-name" className="block font-medium text-slate-700">Branch Name</label>
              <input id="br-name" type="text" required value={brName} onChange={(e) => setBrName(e.target.value)} placeholder="e.g., Uttara Sector-7 Counter" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="br-code" className="block font-medium text-slate-700">Branch Code</label>
              <input id="br-code" type="text" required value={brCode} onChange={(e) => setBrCode(e.target.value.toUpperCase())} placeholder="e.g., DHK-UTT" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
            </div>
            <div>
              <label htmlFor="br-manager" className="block font-medium text-slate-700">Branch Manager (Select Created User)</label>
              <select
                id="br-manager"
                value={brManagerUserId}
                onChange={(e) => setBrManagerUserId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="">-- Select Branch Manager --</option>
                {activeUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({roleNameById.get(u.roleId) || 'Staff'} · {u.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="br-addr" className="block font-medium text-slate-700">Address</label>
              <input id="br-addr" type="text" value={brAddress} onChange={(e) => setBrAddress(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="br-phone" className="block font-medium text-slate-700">Phone</label>
              <input id="br-phone" type="text" value={brPhone} onChange={(e) => setBrPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              {editingBranch ? 'Save Branch Changes' : 'Create Branch & Drawers'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: BRANCH STOCK TRANSFERS */}
      {tab === 'stock_transfers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleStockTransfer} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ArrowRightLeft className="h-4 w-4 text-teal-700" />
              Transfer Stock Between Branches
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="tr-from" className="block font-medium text-slate-700">From Branch</label>
                <select id="tr-from" value={trFromBranch} onChange={(e) => setTrFromBranch(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {data.branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="tr-to" className="block font-medium text-slate-700">To Branch</label>
                <select id="tr-to" value={trToBranch} onChange={(e) => setTrToBranch(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {data.branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="tr-prod" className="block font-medium text-slate-700">Product</label>
              <select id="tr-prod" value={trProductId} onChange={(e) => setTrProductId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Total Stock: {p.stockQty} {p.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="tr-qty" className="block font-medium text-slate-700">Quantity</label>
                <input id="tr-qty" type="number" min="1" required value={trQty} onChange={(e) => setTrQty(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label htmlFor="tr-note" className="block font-medium text-slate-700">Reference Note</label>
                <input id="tr-note" type="text" value={trNote} onChange={(e) => setTrNote(e.target.value)} placeholder="Delivery slip / note" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <button type="submit" disabled={busy || data.branches.length < 2} className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-50">
              Complete Stock Transfer
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Stock Transfer History ({data.stockTransfers.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-2.5 font-medium">Transfer Ref</th>
                    <th className="px-4 py-2.5 font-medium">Route</th>
                    <th className="px-4 py-2.5 font-medium">Items</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.stockTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                        No inter-branch stock transfers recorded yet.
                      </td>
                    </tr>
                  ) : (
                    data.stockTransfers.map((st) => (
                      <tr key={st.id}>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                          <div>{st.transferNo}</div>
                          <div className="text-slate-400">{st.createdAt.slice(0, 10)}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-800">
                          {st.fromBranchName} &rarr; {st.toBranchName}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {st.productName} &times; {st.qty}
                        </td>
                        <td className="px-4 py-3 font-semibold text-teal-700 capitalize">{st.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: USERS (SEPARATED FROM ROLES) */}
      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-teal-700" />
              All Users ({data.users.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-2.5 font-medium">User</th>
                    <th className="px-4 py-2.5 font-medium">Branch</th>
                    <th className="px-4 py-2.5 font-medium">Role</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{u.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {u.email}{u.phone ? ` · ${u.phone}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {u.branchId ? branchNameById.get(u.branchId) || u.branchId : 'All Branches'}
                      </td>
                      <td className="px-4 py-3 text-slate-700 font-medium">
                        {roleNameById.get(u.roleId) || u.roleId}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`font-semibold capitalize ${u.status === 'active' ? 'text-teal-700' : 'text-slate-400'}`}>
                          {u.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStaffId(u.id);
                            setStaffName(u.name);
                            setStaffEmail(u.email);
                            setStaffPhone(u.phone || '');
                            setStaffBranchId(u.branchId || data.branches[0]?.id || '');
                            setStaffRoleId(u.roleId);
                          }}
                          className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleStaffStatus(u.id, u.status)}
                          className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          {u.status === 'active' ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleSaveStaff} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <UserPlus className="h-4 w-4 text-teal-700" />
                {editingStaffId ? 'Edit User Account' : 'Add New User'}
              </h2>
              {editingStaffId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingStaffId(null);
                    setStaffName('');
                    setStaffEmail('');
                    setStaffPhone('');
                  }}
                  className="text-[11px] text-slate-500 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div>
              <label htmlFor="stf-name" className="block font-medium text-slate-700">Full Name</label>
              <input id="stf-name" type="text" required value={staffName} onChange={(e) => setStaffName(e.target.value)} placeholder="e.g., Tanvir Hossain" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="stf-phone" className="block font-medium text-slate-700">Phone Number</label>
              <input id="stf-phone" type="text" value={staffPhone} onChange={(e) => setStaffPhone(e.target.value)} placeholder="01711-000000" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            {!editingStaffId && (
              <>
                <div>
                  <label htmlFor="stf-email" className="block font-medium text-slate-700">Work Email</label>
                  <input id="stf-email" type="email" required value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label htmlFor="stf-pass" className="block font-medium text-slate-700">Initial Password</label>
                  <input id="stf-pass" type="password" required value={staffPassword} onChange={(e) => setStaffPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
              </>
            )}
            <div>
              <label htmlFor="stf-br" className="block font-medium text-slate-700">Assigned Branch</label>
              <select id="stf-br" value={staffBranchId} onChange={(e) => setStaffBranchId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                {data.branches.map((br) => (
                  <option key={br.id} value={br.id}>{br.name} ({br.code})</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="stf-role" className="block font-medium text-slate-700">Role</label>
              <select id="stf-role" value={staffRoleId} onChange={(e) => setStaffRoleId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                {data.roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>

            <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              {editingStaffId ? 'Save User Changes' : 'Create User Account'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: ROLES (GRANULAR RBAC MATRIX) */}
      {tab === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              All Roles ({data.roles.length})
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {data.roles.map((r) => (
                <div key={r.id} className="p-4 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{r.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.permissions.includes('*') ? 'Full Access (*)' : `${r.permissions.length} permissions`}
                    </div>
                  </div>
                  {!r.isSystem && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditRole(r)}
                        className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Delete role ${r.name}`}
                        onClick={() => handleDeleteRole(r)}
                        className="rounded border border-red-200 p-1 text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleSaveRole} className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900">
                {editingRole ? `Edit Role — ${editingRole.name}` : 'Create Custom Role'}
              </h2>
              {editingRole && (
                <button type="button" onClick={resetRoleForm} className="text-[11px] text-slate-500 cursor-pointer">
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label htmlFor="role-name" className="block font-medium text-slate-700">Role Name</label>
              <input
                id="role-name"
                type="text"
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="e.g., Branch Manager or Flexiload Supervisor"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2 font-semibold">Module</th>
                    {RBAC_ACTIONS.map((act) => (
                      <th key={act} className="px-2 py-2 font-semibold text-center capitalize">{act}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {RBAC_MODULES.map((mod) => (
                    <tr key={mod.key} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-medium text-slate-800">{mod.label}</td>
                      {RBAC_ACTIONS.map((act) => {
                        const permKey = `${mod.key}:${act}`;
                        return (
                          <td key={act} className="px-2 py-2 text-center">
                            <input
                              type="checkbox"
                              aria-label={`${mod.label} ${act}`}
                              checked={rolePerms.includes(permKey)}
                              onChange={() => togglePerm(permKey)}
                              className="cursor-pointer"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
                {editingRole ? 'Update Custom Role' : 'Create Custom Role'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 5: DEDICATED ASSIGN ROLE TO CREATED USERS */}
      {tab === 'assign_role' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleAssignRoleSubmit} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
            <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-teal-700" />
              Assign Role to Created User
            </h2>
            <p className="text-slate-600">
              Select any existing user account and assign a Role and Branch scope immediately. Permissions take effect on their next API call.
            </p>
            <div>
              <label htmlFor="asgn-user" className="block font-medium text-slate-700">Select User</label>
              <select
                id="asgn-user"
                value={assignUserId}
                onChange={(e) => {
                  const uid = e.target.value;
                  setAssignUserId(uid);
                  const u = data.users.find((x) => x.id === uid);
                  if (u) {
                    setAssignRoleId(u.roleId);
                    setAssignBranchId(u.branchId || data.branches[0]?.id || '');
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email}) — Current: {roleNameById.get(u.roleId) || u.roleId}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="asgn-role" className="block font-medium text-slate-700">Assign Role</label>
              <select
                id="asgn-role"
                value={assignRoleId}
                onChange={(e) => setAssignRoleId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                {data.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.permissions.includes('*') ? 'Full Access' : `${r.permissions.length} perms`})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="asgn-branch" className="block font-medium text-slate-700">Assigned Branch Scope</label>
              <select
                id="asgn-branch"
                value={assignBranchId}
                onChange={(e) => setAssignBranchId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="">All Branches (Main Admin Scope)</option>
                {data.branches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name} ({br.code})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Save Role Assignment
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Current User Role Assignments
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-2.5 font-medium">User</th>
                    <th className="px-4 py-2.5 font-medium">Assigned Role</th>
                    <th className="px-4 py-2.5 font-medium">Branch Scope</th>
                    <th className="px-4 py-2.5 font-medium text-right">Quick Select</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.users.map((u) => (
                    <tr key={u.id} className={u.id === assignUserId ? 'bg-teal-50/50' : 'hover:bg-slate-50'}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{u.name}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-teal-800">
                        {roleNameById.get(u.roleId) || u.roleId}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {u.branchId ? branchNameById.get(u.branchId) || u.branchId : 'All Branches'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setAssignUserId(u.id);
                            setAssignRoleId(u.roleId);
                            setAssignBranchId(u.branchId || '');
                          }}
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Change Role
                        </button>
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
