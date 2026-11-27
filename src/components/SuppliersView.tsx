import React, { useMemo, useState } from 'react';
import { ArrowLeft, Edit3, Plus, Search, Truck, Wallet } from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import type { Supplier } from '../shared/types';

interface SuppliersViewProps {
  data: ErpBootstrapPayload;
  onRefresh: () => Promise<void>;
}

type SupplierPageMode = 'list' | 'form' | 'details';

export function SuppliersView({ data, onRefresh }: SuppliersViewProps) {
  const [pageMode, setPageMode] = useState<SupplierPageMode>('list');
  const [selectedId, setSelectedId] = useState<string>(data.suppliers[0]?.id || '');
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [search, setSearch] = useState('');

  // Add / Edit Supplier form state
  const [sName, setSName] = useState('');
  const [sCompany, setSCompany] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sAddress, setSAddress] = useState('');

  // Quick Supplier Payment state
  const [payAmount, setPayAmount] = useState('');
  const [payChannel, setPayChannel] = useState<'cash' | 'bank'>('bank');
  const [payBankId, setPayBankId] = useState(data.bankAccounts[0]?.id || '');
  const [payNote, setPayNote] = useState('');

  // Quick Purchase Bill state
  const [buyProductId, setBuyProductId] = useState(data.products[0]?.id || '');
  const [buyQty, setBuyQty] = useState('5');
  const [buyUnitCost, setBuyUnitCost] = useState('');
  const [buyPaidNow, setBuyPaidNow] = useState('0');
  const [buyChannel, setBuyChannel] = useState<'cash' | 'bank'>('cash');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.suppliers.filter(
      (s) =>
        !q ||
        s.company.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q)
    );
  }, [data.suppliers, search]);

  const selectedSupplier = useMemo(
    () => data.suppliers.find((s) => s.id === selectedId) || data.suppliers[0],
    [data.suppliers, selectedId]
  );

  const totalPayable = data.suppliers.reduce((s, x) => s + x.payableBalance, 0);
  const totalAdvance = data.suppliers.reduce((s, x) => s + x.advanceBalance, 0);

  function openCreateForm() {
    setEditingSupplier(null);
    setSName('');
    setSCompany('');
    setSPhone('');
    setSEmail('');
    setSAddress('');
    setError(null);
    setNotice(null);
    setPageMode('form');
  }

  function openEditForm(sup: Supplier) {
    setEditingSupplier(sup);
    setSName(sup.name);
    setSCompany(sup.company);
    setSPhone(sup.phone);
    setSEmail(sup.email || '');
    setSAddress(sup.address || '');
    setError(null);
    setNotice(null);
    setPageMode('form');
  }

  function openDetails(sup: Supplier) {
    setSelectedId(sup.id);
    setError(null);
    setNotice(null);
    setPageMode('details');
  }

  async function handleSaveSupplier(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editingSupplier) {
        await apiRequest(`/api/erp/suppliers/${editingSupplier.id}`, {
          method: 'PUT',
          body: { name: sName, company: sCompany, phone: sPhone, email: sEmail, address: sAddress },
        });
        setNotice(`Updated supplier "${sCompany}".`);
        setSelectedId(editingSupplier.id);
      } else {
        const res = await apiRequest<{ supplier: Supplier }>('/api/erp/suppliers', {
          method: 'POST',
          body: { name: sName, company: sCompany, phone: sPhone, email: sEmail, address: sAddress },
        });
        setNotice(`Added supplier "${res.supplier.company}".`);
        setSelectedId(res.supplier.id);
      }
      setPageMode('details');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save supplier.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSupplierPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSupplier) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/suppliers/${selectedSupplier.id}/payment`, {
        method: 'POST',
        body: {
          amount: Number(payAmount) || 0,
          channel: payChannel,
          bankAccountId: payChannel === 'bank' ? payBankId : undefined,
          note: payNote || 'Supplier payment voucher',
        },
      });
      setPayAmount('');
      setPayNote('');
      setNotice(`Supplier payment posted for ${selectedSupplier.company}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Supplier payment failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePurchaseBill(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSupplier) return;
    setBusy(true);
    setError(null);
    try {
      const prod = data.products.find((p) => p.id === buyProductId);
      const unitCost = Number(buyUnitCost) || prod?.costPrice || 100;
      await apiRequest('/api/erp/purchases', {
        method: 'POST',
        body: {
          supplierId: selectedSupplier.id,
          items: [{ productId: buyProductId, qty: Number(buyQty) || 1, unitCost }],
          paidNow: Number(buyPaidNow) || 0,
          paymentChannel: buyChannel,
          bankAccountId: buyChannel === 'bank' ? payBankId : undefined,
        },
      });
      setBuyPaidNow('0');
      setNotice('Purchase bill posted — stock and supplier payable updated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purchase bill failed.');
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
              ? 'Suppliers & Payables'
              : pageMode === 'form'
              ? editingSupplier
                ? `Edit Supplier — ${editingSupplier.company}`
                : 'Add New Supplier'
              : selectedSupplier?.company || 'Supplier Details'}
          </h1>
          <p className="text-xs text-slate-600">
            Manage supplier profiles, payable & advance balances, stock purchase bills, and complete supplier Transaction History.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {pageMode !== 'list' && (
            <button
              type="button"
              onClick={() => setPageMode('list')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Suppliers List
            </button>
          )}
          {pageMode === 'list' && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Supplier
            </button>
          )}
          {pageMode === 'details' && selectedSupplier && (
            <button
              type="button"
              onClick={() => openEditForm(selectedSupplier)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              Edit Supplier
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Supplier Payable</div>
          <div className="mt-1 font-mono text-lg font-bold text-amber-800 tabular-nums">{formatBDT(totalPayable)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Supplier Advance Paid</div>
          <div className="mt-1 font-mono text-lg font-bold text-teal-800 tabular-nums">{formatBDT(totalAdvance)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active Suppliers</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{data.suppliers.length}</div>
        </div>
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">{error}</div>}

      {/* PAGE 1: SUPPLIERS LIST */}
      {pageMode === 'list' && (
        <div className="space-y-4">
          <div className="relative max-w-md text-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              aria-label="Search suppliers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search supplier by company, contact, or phone..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-2"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-4 py-3 font-medium">Company / Contact</th>
                    <th className="px-4 py-3 font-medium">Phone & Address</th>
                    <th className="px-4 py-3 font-medium text-right">Payable Balance</th>
                    <th className="px-4 py-3 font-medium text-right">Advance Balance</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSuppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openDetails(s)}
                          className="font-semibold text-slate-900 hover:text-teal-700 text-left cursor-pointer"
                        >
                          {s.company}
                        </button>
                        <div className="text-[11px] text-slate-500">{s.name}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div>{s.phone}</div>
                        <div className="text-[11px] text-slate-400">{s.address || '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-amber-800 tabular-nums">
                        {formatBDT(s.payableBalance)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-teal-800 tabular-nums">
                        {formatBDT(s.advanceBalance)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => openDetails(s)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Details & Pay
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(s)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Edit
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

      {/* PAGE 2: ADD / EDIT SUPPLIER */}
      {pageMode === 'form' && (
        <form onSubmit={handleSaveSupplier} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 text-xs max-w-2xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sup-co" className="block font-medium text-slate-700">Supplier / Company Name</label>
              <input id="sup-co" type="text" required value={sCompany} onChange={(e) => setSCompany(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="sup-name" className="block font-medium text-slate-700">Contact Person</label>
              <input id="sup-name" type="text" required value={sName} onChange={(e) => setSName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="sup-phone" className="block font-medium text-slate-700">Phone</label>
              <input id="sup-phone" type="text" required value={sPhone} onChange={(e) => setSPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            </div>
            <div>
              <label htmlFor="sup-email" className="block font-medium text-slate-700">Email (optional)</label>
              <input id="sup-email" type="email" value={sEmail} onChange={(e) => setSEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="sup-addr" className="block font-medium text-slate-700">Address</label>
              <input id="sup-addr" type="text" value={sAddress} onChange={(e) => setSAddress(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPageMode('list')} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 px-5 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              {editingSupplier ? 'Save Supplier Changes' : 'Create Supplier'}
            </button>
          </div>
        </form>
      )}

      {/* PAGE 3: SUPPLIER DETAILS */}
      {pageMode === 'details' && selectedSupplier && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">{selectedSupplier.company}</h2>
                <div className="mt-1 text-xs text-slate-500">
                  Contact: {selectedSupplier.name} · {selectedSupplier.phone} · {selectedSupplier.address || 'No address'}
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="text-slate-500">
                  Payable Balance: <strong className="font-mono text-base text-amber-800">{formatBDT(selectedSupplier.payableBalance)}</strong>
                </div>
                <div className="text-slate-500">
                  Advance Balance: <strong className="font-mono text-teal-800">{formatBDT(selectedSupplier.advanceBalance)}</strong>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              {/* Quick Supplier Payment */}
              <form onSubmit={handleSupplierPayment} className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <Wallet className="h-4 w-4 text-teal-700" />
                  Pay Supplier (Cash Drawer or Bank Account)
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="sp-amt" className="block font-medium text-slate-700">Amount (BDT)</label>
                    <input id="sp-amt" type="number" min="1" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono" />
                  </div>
                  <div>
                    <label htmlFor="sp-ch" className="block font-medium text-slate-700">Pay From</label>
                    <select id="sp-ch" value={payChannel} onChange={(e) => setPayChannel(e.target.value as 'cash' | 'bank')} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="cash">Cash Drawer</option>
                      <option value="bank">Bank Account</option>
                    </select>
                  </div>
                </div>
                {payChannel === 'bank' && (
                  <select aria-label="Supplier payment bank" value={payBankId} onChange={(e) => setPayBankId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    {data.bankAccounts.map((bk) => (
                      <option key={bk.id} value={bk.id}>{bk.bankName} ({formatBDT(bk.currentBalance)})</option>
                    ))}
                  </select>
                )}
                <input type="text" aria-label="Supplier payment note" value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Payment note / cheque ref..." className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2" />
                <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
                  Post Supplier Payment
                </button>
              </form>

              {/* Quick Stock Purchase Bill */}
              <form onSubmit={handlePurchaseBill} className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <Truck className="h-4 w-4 text-slate-700" />
                  Record Stock Purchase Bill
                </div>
                <select aria-label="Product to purchase" value={buyProductId} onChange={(e) => setBuyProductId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} (Cost {formatBDT(p.costPrice)})</option>
                  ))}
                </select>
                <div className="grid grid-cols-3 gap-2">
                  <input type="number" min="1" aria-label="Purchase qty" value={buyQty} onChange={(e) => setBuyQty(e.target.value)} placeholder="Qty" className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono" />
                  <input type="number" min="1" aria-label="Unit cost" value={buyUnitCost} onChange={(e) => setBuyUnitCost(e.target.value)} placeholder="Unit Cost" className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono" />
                  <input type="number" min="0" aria-label="Paid now" value={buyPaidNow} onChange={(e) => setBuyPaidNow(e.target.value)} placeholder="Paid Now" className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono" />
                </div>
                <select aria-label="Purchase paid channel" value={buyChannel} onChange={(e) => setBuyChannel(e.target.value as 'cash' | 'bank')} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="cash">Paid Now from Cash Drawer</option>
                  <option value="bank">Paid Now from Bank Account</option>
                </select>
                <button type="submit" disabled={busy} className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800 cursor-pointer">
                  Post Purchase Bill
                </button>
              </form>
            </div>

            {/* Complete Supplier Transaction History */}
            <div>
              <h3 className="text-xs font-semibold text-slate-800">Supplier Transaction History ({selectedSupplier.ledger.length})</h3>
              <div className="mt-2 overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <th className="px-3 py-2 font-medium">Date / Ref</th>
                      <th className="px-3 py-2 font-medium">Type</th>
                      <th className="px-3 py-2 font-medium">Details</th>
                      <th className="px-3 py-2 font-medium text-right">Payable Δ</th>
                      <th className="px-3 py-2 font-medium text-right">Remaining Payable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedSupplier.ledger.map((e) => (
                      <tr key={e.id}>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{e.date} · {e.referenceNo}</td>
                        <td className="px-3 py-2 capitalize text-slate-700">{e.type.replace('_', ' ')}</td>
                        <td className="px-3 py-2 text-slate-800">{e.note}</td>
                        <td className={`px-3 py-2 text-right font-mono tabular-nums ${e.payableDelta > 0 ? 'text-amber-800' : 'text-teal-800'}`}>
                          {formatBDT(e.payableDelta)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                          {formatBDT(e.resultingPayable)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
