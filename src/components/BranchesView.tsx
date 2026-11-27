import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Boxes,
  Building2,
  Edit3,
  Eye,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { FormModal } from './ui/FormModal';
import type { Branch } from '../shared/types';

interface BranchesViewProps {
  data: ErpBootstrapPayload;
  activePath: string;
  onNavigate: (path: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function BranchesView({
  data,
  activePath,
  onNavigate,
  onRefresh,
  onToast,
}: BranchesViewProps) {
  const isNewPage = activePath === '/admin/branches/new';
  const editMatch = activePath.match(/^\/admin\/branches\/([^/]+)\/edit$/);
  const editBranchId = editMatch ? editMatch[1] : null;
  const detailBranchId =
    !isNewPage &&
    !editBranchId &&
    activePath.startsWith('/admin/branches/') &&
    activePath !== '/admin/branches/products'
      ? activePath.replace('/admin/branches/', '')
      : null;

  const [search, setSearch] = useState('');

  // Create / Edit Branch form state
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [managerUserId, setManagerUserId] = useState('');
  const [managerSearch, setManagerSearch] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [openingPs, setOpeningPs] = useState('0');
  const [openingMfs, setOpeningMfs] = useState('0');
  const [openingFlx, setOpeningFlx] = useState('0');
  const [saving, setSaving] = useState(false);

  // Allocate Products modal state
  const [allocBranch, setAllocBranch] = useState<Branch | null>(null);
  const [allocProductIds, setAllocProductIds] = useState<string[]>([]);
  const [savingAlloc, setSavingAlloc] = useState(false);

  const editBranch = useMemo(
    () => (editBranchId ? data.branches.find((b) => b.id === editBranchId) || null : null),
    [data.branches, editBranchId]
  );

  const detailBranch = useMemo(
    () => (detailBranchId ? data.branches.find((b) => b.id === detailBranchId) || null : null),
    [data.branches, detailBranchId]
  );

  useEffect(() => {
    if (isNewPage) {
      setName('');
      setCode('');
      setAddress('');
      setPhone('');
      setManagerUserId(data.users[0]?.id || '');
      setManagerSearch('');
      setStatus('active');
      setOpeningPs('0');
      setOpeningMfs('0');
      setOpeningFlx('0');
    } else if (editBranch) {
      setName(editBranch.name);
      setCode(editBranch.code);
      setAddress(editBranch.address);
      setPhone(editBranch.phone);
      setManagerUserId(editBranch.managerUserId || '');
      setManagerSearch('');
      setStatus(editBranch.status);
    }
  }, [isNewPage, editBranch, data.users]);

  const roleNameById = useMemo(() => new Map(data.roles.map((r) => [r.id, r.name])), [data.roles]);
  const userById = useMemo(() => new Map(data.users.map((u) => [u.id, u])), [data.users]);

  const managerOptions = useMemo(() => {
    const q = managerSearch.trim().toLowerCase();
    return data.users.filter(
      (u) => !q || u.name.toLowerCase().includes(q) || (u.phone || '').includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [data.users, managerSearch]);

  const filteredBranches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.branches.filter(
      (b) =>
        !q ||
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        (b.managerName || '').toLowerCase().includes(q) ||
        b.address.toLowerCase().includes(q)
    );
  }, [data.branches, search]);

  function openAllocateModal(branch: Branch) {
    setAllocBranch(branch);
    const assigned = data.products
      .filter((p) => (p.assignedBranchIds && p.assignedBranchIds.includes(branch.id)) || p.branchId === branch.id)
      .map((p) => p.id);
    setAllocProductIds(assigned);
  }

  async function handleSaveAllocation(e: React.FormEvent) {
    e.preventDefault();
    if (!allocBranch) return;
    setSavingAlloc(true);
    try {
      await apiRequest(`/api/v1/branches/${allocBranch.id}/allocate-products`, {
        method: 'POST',
        body: { productIds: allocProductIds },
      });
      await onRefresh();
      onToast(`Updated product allocation for ${allocBranch.name}.`);
      setAllocBranch(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to allocate products.', 'error');
    } finally {
      setSavingAlloc(false);
    }
  }

  async function handleSubmitBranch(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editBranch) {
        await apiRequest(`/api/v1/branches/${editBranch.id}`, {
          method: 'PATCH',
          body: { name, code, address, phone, managerUserId: managerUserId || '', status },
        });
        await onRefresh();
        onToast(`Updated branch "${name}".`);
        onNavigate(`/admin/branches/${editBranch.id}`);
      } else {
        const res = await apiRequest<{ branch: Branch }>('/api/v1/branches', {
          method: 'POST',
          body: {
            name,
            code,
            address,
            phone,
            managerUserId: managerUserId || undefined,
            status,
            openingProductDrawer: Number(openingPs) || 0,
            openingMfsDrawer: Number(openingMfs) || 0,
            openingFlexiloadDrawer: Number(openingFlx) || 0,
          },
        });
        await onRefresh();
        onToast(`Created branch "${res.branch.name}" and initialized 3 category drawers.`);
        onNavigate(`/admin/branches/${res.branch.id}`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save branch.', 'error');
    } finally {
      setSaving(false);
    }
  }

  // =========================================================================
  // SUB-VIEW 1: ADD / EDIT BRANCH PAGE (/admin/branches/new | /:id/edit)
  // =========================================================================
  if (isNewPage || editBranchId) {
    return (
      <div className="space-y-5 max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              {editBranch ? `Edit Branch — ${editBranch.name}` : 'Add New Branch'}
            </h1>
            <p className="text-xs text-slate-600">
              Assign a Branch Manager from your created users and configure branch drawer balances.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/admin/branches')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Branches
          </button>
        </div>

        <form onSubmit={handleSubmitBranch} className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Uttara Sector-7 Outlet"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Code *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. DHK-UTT"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Road, Sector, Area, City"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Contact Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+880 17..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Searchable Branch Manager Dropdown from Created Users */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="text-xs font-bold text-slate-900">Branch Manager Assignment</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Filter Staff by Name / Phone</label>
                <input
                  type="text"
                  value={managerSearch}
                  onChange={(e) => setManagerSearch(e.target.value)}
                  placeholder="Type staff name or phone..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Select Branch Manager (from Created Users)
                </label>
                <select
                  value={managerUserId}
                  onChange={(e) => setManagerUserId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                >
                  <option value="">Unassigned</option>
                  {managerOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({roleNameById.get(u.roleId) || 'Staff'}) {u.phone ? `· ${u.phone}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {!editBranch && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div>
                <div className="text-xs font-bold text-slate-900">Initial Branch Drawer Opening Cash (৳)</div>
                <div className="text-[11px] text-slate-500">
                  All 3 category drawers (Product & Service, MFS & Bangla QR, Flexiload) are auto-initialized on save.
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Product & Service Drawer</label>
                  <input
                    type="number"
                    min="0"
                    value={openingPs}
                    onChange={(e) => setOpeningPs(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">MFS & Bangla QR Drawer</label>
                  <input
                    type="number"
                    min="0"
                    value={openingMfs}
                    onChange={(e) => setOpeningMfs(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Flexiload Drawer</label>
                  <input
                    type="number"
                    min="0"
                    value={openingFlx}
                    onChange={(e) => setOpeningFlx(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            >
              <option value="active">Status: Active</option>
              <option value="inactive">Status: Inactive</option>
            </select>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('/admin/branches')}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : editBranch ? 'Save Branch Changes' : 'Create Branch'}
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  // =========================================================================
  // SUB-VIEW 2: COMPREHENSIVE BRANCH DETAILS PAGE (/admin/branches/:branchId)
  // =========================================================================
  if (detailBranchId) {
    if (!detailBranch) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-slate-800">Branch not found</div>
          <button
            type="button"
            onClick={() => onNavigate('/admin/branches')}
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Back to All Branches
          </button>
        </div>
      );
    }

    const branchDrawers = data.categoryDrawers.filter((d) => d.branchId === detailBranch.id);
    const assignedProducts = data.products.filter(
      (p) => (p.assignedBranchIds && p.assignedBranchIds.includes(detailBranch.id)) || p.branchId === detailBranch.id
    );
    const lowStockCount = assignedProducts.filter((p) => (p.branchStocks?.[detailBranch.id] ?? p.stockQty) <= p.reorderLevel).length;
    const branchStaff = data.users.filter((u) => u.branchId === detailBranch.id || u.id === detailBranch.managerUserId);
    const recentTxns = data.unifiedTransactions.filter((t) => t.branchId === detailBranch.id).slice(0, 15);
    const managerUser = detailBranch.managerUserId ? userById.get(detailBranch.managerUserId) : undefined;

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-xl font-bold text-slate-900">{detailBranch.name}</h1>
              <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                {detailBranch.code}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                  detailBranch.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-200 text-slate-600'
                }`}
              >
                {detailBranch.status}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {detailBranch.address || 'No address set'} · {detailBranch.phone || 'No phone set'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/admin/branches')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Branches
            </button>
            <button
              type="button"
              onClick={() => openAllocateModal(detailBranch)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Boxes className="h-3.5 w-3.5" />
              Allocate Products
            </button>
            <button
              type="button"
              onClick={() => onNavigate(`/admin/branches/${detailBranch.id}/edit`)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Branch
            </button>
          </div>
        </div>

        {/* Overview & 3 Branch Drawers */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">Assigned Branch Manager</div>
            <div className="mt-1.5 text-sm font-bold text-slate-900">
              {managerUser?.name || detailBranch.managerName || 'Unassigned'}
            </div>
            <div className="text-xs text-slate-500">
              {managerUser?.phone || detailBranch.managerPhone || 'No phone'}
            </div>
            <div className="mt-2 text-[11px] text-teal-700 font-medium">
              {branchStaff.length} staff member(s) assigned
            </div>
          </div>

          {branchDrawers.map((d) => (
            <div key={d.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{d.label}</span>
                <Wallet className="h-3.5 w-3.5 text-teal-600" />
              </div>
              <div className="mt-1.5 font-mono text-lg font-bold text-slate-900">
                {formatBDT(d.cashBalance + d.digitalBalance)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Cash: {formatBDT(d.cashBalance)} · Digital: {formatBDT(d.digitalBalance)}
              </div>
            </div>
          ))}
        </div>

        {/* Assigned Products & Low-Stock Alerts */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Branch-Assigned Products ({assignedProducts.length})
              </h2>
              {lowStockCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  <AlertTriangle className="h-3 w-3" />
                  {lowStockCount} Low Stock
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => openAllocateModal(detailBranch)}
              className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
            >
              Manage Allocation
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Branch Stock</th>
                  <th className="px-4 py-2.5 text-right">Reorder Level</th>
                  <th className="px-4 py-2.5 text-right">Selling Price</th>
                  <th className="px-4 py-2.5 text-center">Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assignedProducts.map((p) => {
                  const qty = p.branchStocks?.[detailBranch.id] ?? p.stockQty;
                  const low = qty <= p.reorderLevel;
                  return (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{p.sku}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{p.category}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900">
                        {qty} {p.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-500">{p.reorderLevel}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatBDT(p.sellingPrice)}</td>
                      <td className="px-4 py-2.5 text-center">
                        {low ? (
                          <span className="rounded bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                            Low Stock
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Healthy
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Staff & Recent Transactions Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3 flex items-center gap-2 font-display text-sm font-bold text-slate-900">
              <Users className="h-4 w-4 text-teal-700" />
              Branch Staff ({branchStaff.length})
            </div>
            <div className="divide-y divide-slate-100">
              {branchStaff.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">No staff assigned to this branch yet.</div>
              ) : (
                branchStaff.map((u) => (
                  <div key={u.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">{u.name}</div>
                      <div className="text-[11px] text-slate-500">{u.email}</div>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {roleNameById.get(u.roleId) || 'Staff'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3 font-display text-sm font-bold text-slate-900">
              Recent Branch Transactions
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-2">Date</th>
                    <th className="px-4 py-2">Reference</th>
                    <th className="px-4 py-2">Summary</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentTxns.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        No transactions recorded for this branch yet.
                      </td>
                    </tr>
                  ) : (
                    recentTxns.map((t) => (
                      <tr key={t.id}>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{t.date}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{t.referenceNo}</td>
                        <td className="px-4 py-2.5 text-slate-700">{t.summary}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900">
                          {formatBDT(t.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Allocate Products Modal */}
        <FormModal
          open={Boolean(allocBranch)}
          onClose={() => setAllocBranch(null)}
          title={`Allocate Products — ${allocBranch?.name || ''}`}
          subtitle="Select which products are available in this branch's POS and inventory."
          size="md"
          onSubmit={handleSaveAllocation}
          submitLabel="Save Allocation"
          submitting={savingAlloc}
        >
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {data.products.map((p) => {
              const checked = allocProductIds.includes(p.id);
              return (
                <label
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setAllocProductIds((prev) =>
                          prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        )
                      }
                      className="rounded border-slate-300 text-teal-700"
                    />
                    <span>
                      <span className="font-semibold text-slate-900">{p.name}</span>
                      <span className="ml-2 font-mono text-[11px] text-slate-500">{p.sku}</span>
                    </span>
                  </span>
                  <span className="font-mono text-slate-600">Total Stock: {p.stockQty}</span>
                </label>
              );
            })}
          </div>
        </FormModal>
      </div>
    );
  }

  // =========================================================================
  // SUB-VIEW 3: ALL BRANCHES DATATABLE (/admin/branches)
  // =========================================================================
  const columns: DataTableColumn<Branch>[] = [
    {
      key: 'code',
      header: 'Branch Code',
      render: (row) => (
        <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
          {row.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Branch Name & Address',
      render: (row) => (
        <div>
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <span>{row.name}</span>
            {row.isDefault && (
              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">HQ</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">
            {row.address} · {row.phone}
          </div>
        </div>
      ),
    },
    {
      key: 'manager',
      header: 'Branch Manager',
      render: (row) => {
        const mgr = row.managerUserId ? userById.get(row.managerUserId) : undefined;
        return (
          <div>
            <div className="font-semibold text-slate-800">{mgr?.name || row.managerName || 'Unassigned'}</div>
            <div className="text-[11px] text-slate-500">{mgr?.phone || row.managerPhone || '—'}</div>
          </div>
        );
      },
    },
    {
      key: 'products',
      header: 'Assigned Products',
      align: 'center',
      render: (row) => {
        const count = data.products.filter(
          (p) => (p.assignedBranchIds && p.assignedBranchIds.includes(row.id)) || p.branchId === row.id
        ).length;
        return <span className="font-mono font-semibold text-slate-800">{count}</span>;
      },
    },
    {
      key: 'drawers',
      header: 'Combined Drawer Balance',
      align: 'right',
      render: (row) => {
        const total = data.categoryDrawers
          .filter((d) => d.branchId === row.id)
          .reduce((s, d) => s + d.cashBalance + d.digitalBalance, 0);
        return <span className="font-mono font-bold text-slate-900">{formatBDT(total)}</span>;
      },
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (row) => (
        <span
          className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
            row.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-200 text-slate-600'
          }`}
        >
          {row.status}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onNavigate(`/admin/branches/${row.id}`)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Eye className="h-3 w-3" />
            Details
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/admin/branches/${row.id}/edit`)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Edit3 className="h-3 w-3" />
            Edit
          </button>
          <button
            type="button"
            onClick={() => openAllocateModal(row)}
            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            Allocate
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">All Branches</h1>
          <p className="text-xs text-slate-600">
            Manage retail outlets, assigned branch managers, per-branch product allocations, and isolated category drawers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/admin/branches/new')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add New Branch
        </button>
      </div>

      <DataTable
        rows={filteredBranches}
        columns={columns}
        getRowKey={(r) => r.id}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search branch code, name, manager, or address..."
        footerSummary={
          <span className="flex items-center gap-1.5">
            <Building2 className="h-3.5 w-3.5 text-teal-700" />
            {data.branches.length} of {data.package.quotas.maxBranches} branch quota used ({data.package.name})
          </span>
        }
      />

      {/* Allocate Products Modal */}
      <FormModal
        open={Boolean(allocBranch)}
        onClose={() => setAllocBranch(null)}
        title={`Allocate Products — ${allocBranch?.name || ''}`}
        subtitle="Select which products are available in this branch's POS and inventory."
        size="md"
        onSubmit={handleSaveAllocation}
        submitLabel="Save Allocation"
        submitting={savingAlloc}
      >
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {data.products.map((p) => {
            const checked = allocProductIds.includes(p.id);
            return (
              <label
                key={p.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setAllocProductIds((prev) =>
                        prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                      )
                    }
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>
                    <span className="font-semibold text-slate-900">{p.name}</span>
                    <span className="ml-2 font-mono text-[11px] text-slate-500">{p.sku}</span>
                  </span>
                </span>
                <span className="font-mono text-slate-600">Total Stock: {p.stockQty}</span>
              </label>
            );
          })}
        </div>
      </FormModal>
    </div>
  );
}
