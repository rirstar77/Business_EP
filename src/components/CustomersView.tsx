import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BellRing, Edit3, Plus, Search, UsersRound, Wallet } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { computeCustomerNetBalance } from '../shared/accountingEngine';
import { normalizeDrawerDues } from '../shared/commissionEngine';
import type { Customer, DrawerHead } from '../shared/types';

interface CustomersViewProps {
  data: ErpBootstrapPayload;
  activeBranchId: string;
  initialMode?: 'list' | 'form' | 'groups' | 'details';
  initialCustomerId?: string;
  onRefresh: () => Promise<void>;
  onOpenQuickCollect?: (customerId?: string) => void;
}

type CustomerPageMode = 'list' | 'form' | 'details' | 'groups';

export function CustomersView({
  data,
  activeBranchId,
  initialMode = 'list',
  initialCustomerId,
  onRefresh,
  onOpenQuickCollect,
}: CustomersViewProps) {
  const [pageMode, setPageMode] = useState<CustomerPageMode>(initialMode);
  const [selectedId, setSelectedId] = useState<string>(initialCustomerId || data.customers[0]?.id || '');
  useEffect(() => {
    setPageMode(initialMode);
    if (initialCustomerId) {
      setSelectedId(initialCustomerId);
    }
  }, [initialMode, initialCustomerId]);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [search, setSearch] = useState('');

  // Add / Edit Customer state
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cNid, setCNid] = useState('');
  const [cCreditLimit, setCCreditLimit] = useState('30000');
  const [cGroupId, setCGroupId] = useState(data.customerGroups[0]?.id || '');
  const [cPromisedDate, setCPromisedDate] = useState('');

  // Customer Group form state
  const [grpName, setGrpName] = useState('');
  const [grpDiscount, setGrpDiscount] = useState('0');
  const [grpCreditLimit, setGrpCreditLimit] = useState('25000');

  // Quick Drawer-Wise Due Collection state
  const [collectHead, setCollectHead] = useState<DrawerHead>('product_service');
  const [collectAmount, setCollectAmount] = useState('');
  const [collectDest, setCollectDest] = useState<'cash_drawer' | 'bank_account'>('cash_drawer');
  const [collectBankId, setCollectBankId] = useState(data.bankAccounts[0]?.id || '');
  const [collectNote, setCollectNote] = useState('');

  // Reminder state
  const [remChannel, setRemChannel] = useState<'WhatsApp' | 'SMS' | 'Phone Call'>('WhatsApp');
  const [remMessage, setRemMessage] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.groupName || '').toLowerCase().includes(q)
    );
  }, [data.customers, search]);

  const selectedCustomer = useMemo(
    () => data.customers.find((c) => c.id === selectedId) || data.customers[0],
    [data.customers, selectedId]
  );

  const totalDarDue = data.customers.reduce((s, c) => s + c.receivableDue, 0);
  const totalAdvance = data.customers.reduce((s, c) => s + c.payableAdvance, 0);

  function openCreateForm() {
    setEditingCustomer(null);
    setCName('');
    setCPhone('');
    setCEmail('');
    setCAddress('');
    setCNid('');
    setCCreditLimit('30000');
    setCGroupId(data.customerGroups[0]?.id || '');
    setCPromisedDate('');
    setError(null);
    setNotice(null);
    setPageMode('form');
  }

  function openEditForm(c: Customer) {
    setEditingCustomer(c);
    setCName(c.name);
    setCPhone(c.phone);
    setCEmail(c.email || '');
    setCAddress(c.address || '');
    setCNid(c.nidOrKyc || '');
    setCCreditLimit(String(c.creditLimit));
    setCGroupId(c.groupId || '');
    setCPromisedDate(c.promisedPaymentDate || '');
    setError(null);
    setNotice(null);
    setPageMode('form');
  }

  function openDetails(c: Customer) {
    setSelectedId(c.id);
    setError(null);
    setNotice(null);
    setPageMode('details');
  }

  async function handleSaveCustomer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const grp = data.customerGroups.find((g) => g.id === cGroupId);
      const bodyPayload = {
        name: cName,
        phone: cPhone,
        email: cEmail,
        address: cAddress,
        nidOrKyc: cNid,
        creditLimit: Number(cCreditLimit) || 0,
        groupId: grp?.id || undefined,
        groupName: grp?.name || undefined,
        promisedPaymentDate: cPromisedDate || undefined,
      };
      if (editingCustomer) {
        await apiRequest(`/api/erp/customers/${editingCustomer.id}`, {
          method: 'PUT',
          body: bodyPayload,
        });
        setNotice(`Updated customer "${cName}".`);
        setSelectedId(editingCustomer.id);
      } else {
        const res = await apiRequest<{ customer: Customer }>('/api/erp/customers', {
          method: 'POST',
          body: bodyPayload,
        });
        setNotice(`Added customer "${res.customer.name}".`);
        setSelectedId(res.customer.id);
      }
      setPageMode('details');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save customer.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/customer-groups', {
        method: 'POST',
        body: {
          name: grpName,
          discountPercent: Number(grpDiscount) || 0,
          defaultCreditLimit: Number(grpCreditLimit) || 0,
        },
      });
      setGrpName('');
      setGrpDiscount('0');
      setGrpCreditLimit('25000');
      setNotice('Customer group created.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create customer group.');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickDueCollection(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/drawers/due-collection', {
        method: 'POST',
        body: {
          customerId: selectedCustomer.id,
          drawerHead: collectHead,
          amount: Number(collectAmount) || 0,
          destinationType: collectDest,
          bankAccountId: collectDest === 'bank_account' ? collectBankId : undefined,
          note: collectNote || 'Quick Due Collection from Customer Profile',
          branchId: activeBranchId,
        },
      });
      setCollectAmount('');
      setCollectNote('');
      setNotice(`Due Collection recorded for ${selectedCustomer.name}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Due Collection failed.');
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
      setNotice('Due reminder logged.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {pageMode === 'list'
              ? 'Customers & Credit Directory'
              : pageMode === 'groups'
              ? 'Customer Groups & Price Tiers'
              : pageMode === 'form'
              ? editingCustomer
                ? `Edit Customer — ${editingCustomer.name}`
                : 'Add New Customer'
              : selectedCustomer?.name || 'Customer Profile'}
          </h1>
          <p className="text-xs text-slate-600">
            Track total Credit / Due, head-wise due breakdown, customer groups, promised dates, and complete transaction history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => setPageMode('list')}
              className={`rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                pageMode === 'list' || pageMode === 'details' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              All Customers ({data.customers.length})
            </button>
            <button
              type="button"
              onClick={() => setPageMode('groups')}
              className={`rounded-md px-3 py-1.5 font-semibold cursor-pointer ${
                pageMode === 'groups' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Customer Groups ({data.customerGroups.length})
            </button>
          </div>

          {pageMode === 'details' && (
            <button
              type="button"
              onClick={() => setPageMode('list')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to List
            </button>
          )}
          {pageMode !== 'form' && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Customer
            </button>
          )}
          {pageMode === 'details' && selectedCustomer && onOpenQuickCollect && (
            <button
              type="button"
              onClick={() => onOpenQuickCollect(selectedCustomer.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              <Wallet className="h-3.5 w-3.5" />
              Quick Due Collection (Head-Wise)
            </button>
          )}
          {pageMode === 'details' && selectedCustomer && (
            <button
              type="button"
              onClick={() => openEditForm(selectedCustomer)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Customer
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Customer Due</div>
          <div className="mt-1 font-mono text-lg font-bold text-red-700 tabular-nums">{formatBDT(totalDarDue)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Customer Advance</div>
          <div className="mt-1 font-mono text-lg font-bold text-teal-800 tabular-nums">{formatBDT(totalAdvance)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active Customers · Groups</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {data.customers.length} · {data.customerGroups.length}
          </div>
        </div>
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">{error}</div>}

      {/* PAGE 1: CUSTOMERS LIST */}
      {pageMode === 'list' && (
        <div className="space-y-4">
          <div className="relative max-w-md text-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              aria-label="Search customers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer by name, phone, or group..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-2"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Group / Promised Date</th>
                    <th className="px-4 py-3 font-medium text-right">Product/Svc Due</th>
                    <th className="px-4 py-3 font-medium text-right">MFS / QR Due</th>
                    <th className="px-4 py-3 font-medium text-right">Flexiload Due</th>
                    <th className="px-4 py-3 font-medium text-right">Total Due</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCustomers.map((c) => {
                    const dues = normalizeDrawerDues(c.drawerDues, c.receivableDue);
                    const net = computeCustomerNetBalance(c);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => openDetails(c)}
                            className="font-semibold text-slate-900 hover:text-teal-700 text-left cursor-pointer"
                          >
                            {c.name}
                          </button>
                          <div className="text-[11px] text-slate-500">{c.phone} · {c.address || 'No address'}</div>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-600">
                          <div className="font-medium text-slate-800">{c.groupName || 'Retail'}</div>
                          {c.promisedPaymentDate && (
                            <div className="text-amber-700 font-mono">Due by {c.promisedPaymentDate}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatBDT(dues.product_service)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatBDT(dues.mfs)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatBDT(dues.flexiload)}</td>
                        <td className={`px-4 py-3 text-right font-mono font-bold tabular-nums ${net > 0 ? 'text-red-700' : 'text-teal-800'}`}>
                          {net > 0 ? formatBDT(net) : net < 0 ? `Adv ${formatBDT(Math.abs(net))}` : '৳0'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => openDetails(c)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Profile & Collect
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(c)}
                            className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Edit
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PAGE 4: CUSTOMER GROUPS */}
      {pageMode === 'groups' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900 flex items-center gap-2">
              <UsersRound className="h-4 w-4 text-teal-700" />
              Customer Groups ({data.customerGroups.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-2.5 font-medium">Group Name</th>
                    <th className="px-4 py-2.5 font-medium text-right">Default Discount %</th>
                    <th className="px-4 py-2.5 font-medium text-right">Default Credit Limit</th>
                    <th className="px-4 py-2.5 font-medium text-right">Members</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.customerGroups.map((g) => {
                    const count = data.customers.filter((c) => c.groupId === g.id).length;
                    return (
                      <tr key={g.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-semibold text-slate-900">{g.name}</td>
                        <td className="px-4 py-3 text-right font-mono">{g.discountPercent}%</td>
                        <td className="px-4 py-3 text-right font-mono">{formatBDT(g.defaultCreditLimit)}</td>
                        <td className="px-4 py-3 text-right font-mono text-slate-600">{count}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleCreateGroup} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Plus className="h-4 w-4 text-teal-700" />
              Create Customer Group
            </h2>
            <div>
              <label htmlFor="grp-name" className="block font-medium text-slate-700">Group Name</label>
              <input id="grp-name" type="text" required value={grpName} onChange={(e) => setGrpName(e.target.value)} placeholder="e.g., VIP Wholesale" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="grp-disc" className="block font-medium text-slate-700">Default Discount (%)</label>
                <input id="grp-disc" type="number" min="0" max="50" step="0.5" value={grpDiscount} onChange={(e) => setGrpDiscount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label htmlFor="grp-lim" className="block font-medium text-slate-700">Default Credit Limit (BDT)</label>
                <input id="grp-lim" type="number" min="0" value={grpCreditLimit} onChange={(e) => setGrpCreditLimit(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
            </div>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 py-2.5 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              Save Customer Group
            </button>
          </form>
        </div>
      )}

      {/* PAGE 2: ADD / EDIT CUSTOMER */}
      {pageMode === 'form' && (
        <form onSubmit={handleSaveCustomer} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 text-xs max-w-2xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="c-name" className="block font-medium text-slate-700">Customer Name</label>
              <input id="c-name" type="text" required value={cName} onChange={(e) => setCName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="c-phone" className="block font-medium text-slate-700">Phone Number</label>
              <input id="c-phone" type="text" required value={cPhone} onChange={(e) => setCPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="c-group" className="block font-medium text-slate-700">Customer Group</label>
              <select id="c-group" value={cGroupId} onChange={(e) => setCGroupId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">Retail (Default)</option>
                {data.customerGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.discountPercent}% disc)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="c-promised" className="block font-medium text-slate-700">Promised Payment Date</label>
              <input id="c-promised" type="date" value={cPromisedDate} onChange={(e) => setCPromisedDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="c-email" className="block font-medium text-slate-700">Email (optional)</label>
              <input id="c-email" type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="c-nid" className="block font-medium text-slate-700">NID / Trade License</label>
              <input id="c-nid" type="text" value={cNid} onChange={(e) => setCNid(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="c-addr" className="block font-medium text-slate-700">Address</label>
              <input id="c-addr" type="text" value={cAddress} onChange={(e) => setCAddress(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="c-limit" className="block font-medium text-slate-700">Credit Limit (BDT)</label>
              <input id="c-limit" type="number" min="0" value={cCreditLimit} onChange={(e) => setCCreditLimit(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPageMode('list')} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              {editingCustomer ? 'Save Customer Changes' : 'Create Customer'}
            </button>
          </div>
        </form>
      )}

      {/* PAGE 3: CUSTOMER DETAILS / PROFILE */}
      {pageMode === 'details' && selectedCustomer && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">{selectedCustomer.name}</h2>
                <div className="mt-1 text-xs text-slate-500">
                  {selectedCustomer.phone} · {selectedCustomer.groupName || 'Retail'} · {selectedCustomer.address || 'No address'} · Limit {formatBDT(selectedCustomer.creditLimit)}
                  {selectedCustomer.promisedPaymentDate ? ` · Promised: ${selectedCustomer.promisedPaymentDate}` : ''}
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="text-slate-500">
                  Total Due: <strong className="font-mono text-base text-red-700">{formatBDT(selectedCustomer.receivableDue)}</strong>
                </div>
                <div className="text-slate-500">
                  Advance: <strong className="font-mono text-teal-800">{formatBDT(selectedCustomer.payableAdvance)}</strong>
                </div>
              </div>
            </div>

            {(() => {
              const dues = normalizeDrawerDues(selectedCustomer.drawerDues, selectedCustomer.receivableDue);
              const collected = normalizeDrawerDues(selectedCustomer.drawerCollected, 0);
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                    <div className="font-semibold text-slate-800">Product & Service Drawer</div>
                    <div className="mt-1 flex justify-between">
                      <span className="text-slate-500">Remaining Due</span>
                      <span className="font-mono font-bold text-red-700">{formatBDT(dues.product_service)}</span>
                    </div>
                    <div className="mt-0.5 flex justify-between">
                      <span className="text-slate-500">Collected</span>
                      <span className="font-mono font-semibold text-teal-800">{formatBDT(collected.product_service)}</span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                    <div className="font-semibold text-slate-800">MFS & Bangla QR Drawer</div>
                    <div className="mt-1 flex justify-between">
                      <span className="text-slate-500">Remaining Due</span>
                      <span className="font-mono font-bold text-red-700">{formatBDT(dues.mfs)}</span>
                    </div>
                    <div className="mt-0.5 flex justify-between">
                      <span className="text-slate-500">Collected</span>
                      <span className="font-mono font-semibold text-teal-800">{formatBDT(collected.mfs)}</span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                    <div className="font-semibold text-slate-800">Flexiload Drawer</div>
                    <div className="mt-1 flex justify-between">
                      <span className="text-slate-500">Remaining Due</span>
                      <span className="font-mono font-bold text-red-700">{formatBDT(dues.flexiload)}</span>
                    </div>
                    <div className="mt-0.5 flex justify-between">
                      <span className="text-slate-500">Collected</span>
                      <span className="font-mono font-semibold text-teal-800">{formatBDT(collected.flexiload)}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Wallet className="h-4 w-4 text-emerald-700 mt-0.5 shrink-0" />
                <div className="text-xs">
                  <div className="font-bold text-slate-900">
                    Head-Wise Due Collection (Product &amp; Service · MFS · Flexiload)
                  </div>
                  <p className="text-slate-600 mt-0.5">
                    Collect partial or full dues across all three heads in a single popup modal with Cash Drawer / Bank routing and instant receipt slip.
                  </p>
                </div>
              </div>
              {onOpenQuickCollect ? (
                <button
                  type="button"
                  onClick={() => onOpenQuickCollect(selectedCustomer.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  Quick Due Collection (Head-Wise)
                </button>
              ) : (
                <form onSubmit={handleQuickDueCollection} className="flex flex-wrap items-center gap-2 text-xs">
                  <select aria-label="Head" value={collectHead} onChange={(e) => setCollectHead(e.target.value as DrawerHead)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5">
                    <option value="product_service">Product &amp; Service</option>
                    <option value="mfs">MFS &amp; QR</option>
                    <option value="flexiload">Flexiload</option>
                  </select>
                  <input type="number" min="1" required value={collectAmount} onChange={(e) => setCollectAmount(e.target.value)} placeholder="Amount" className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono" />
                  <button type="submit" disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white cursor-pointer">
                    Collect
                  </button>
                </form>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-800">Customer Transaction History ({selectedCustomer.ledger.length})</h3>
              <div className="mt-2 overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="px-3 py-2 font-medium">Date / Ref</th>
                      <th className="px-3 py-2 font-medium">Details</th>
                      <th className="px-3 py-2 font-medium">Cash / Bank</th>
                      <th className="px-3 py-2 font-medium text-right">Due Δ</th>
                      <th className="px-3 py-2 font-medium text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedCustomer.ledger.map((e) => (
                      <tr key={e.id}>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{e.date} · {e.referenceNo}</td>
                        <td className="px-3 py-2 text-slate-800">{e.note}</td>
                        <td className="px-3 py-2 text-slate-600">{e.paymentDestination || '—'}</td>
                        <td className={`px-3 py-2 text-right font-mono tabular-nums ${e.receivableDelta > 0 ? 'text-red-700' : 'text-teal-800'}`}>
                          {e.receivableDelta !== 0 ? formatBDT(e.receivableDelta) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                          {formatBDT(e.resultingNetBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                <BellRing className="h-3.5 w-3.5 text-amber-700" />
                Due Reminder Log ({selectedCustomer.reminders.length})
              </div>
              <form onSubmit={handleLogReminder} className="flex flex-wrap gap-2">
                <select aria-label="Reminder channel" value={remChannel} onChange={(e) => setRemChannel(e.target.value as 'WhatsApp' | 'SMS' | 'Phone Call')} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="SMS">SMS</option>
                  <option value="Phone Call">Phone Call</option>
                </select>
                <input type="text" aria-label="Reminder note" value={remMessage} onChange={(e) => setRemMessage(e.target.value)} placeholder="Log follow-up call or WhatsApp promise..." className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-1.5" />
                <button type="submit" disabled={busy} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer">
                  Log Reminder
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
