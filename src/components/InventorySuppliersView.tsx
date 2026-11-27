import React, { useState } from 'react';
import { Barcode, Plus, Wrench, X } from 'lucide-react';
import { apiRequest, formatBDT, formatShortDate, type ErpBootstrapPayload } from '../lib/api';
import type { Product, ServiceJobStatus } from '../shared/types';

interface InventorySuppliersViewProps {
  data: ErpBootstrapPayload;
  onRefresh: () => Promise<void>;
}

export function InventorySuppliersView({ data, onRefresh }: InventorySuppliersViewProps) {
  const [subTab, setSubTab] = useState<'products' | 'services' | 'suppliers'>('products');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add Product state
  const [pName, setPName] = useState('');
  const [pCat, setPCat] = useState('Power & Charging');
  const [pUnit, setPUnit] = useState('pcs');
  const [pCost, setPCost] = useState('');
  const [pSell, setPSell] = useState('');
  const [pStock, setPStock] = useState('');

  // Stock Adjustment state
  const [adjProductId, setAdjProductId] = useState(data.products[0]?.id || '');
  const [adjType, setAdjType] = useState<'damage' | 'wastage' | 'adjustment'>('damage');
  const [adjQty, setAdjQty] = useState('1');
  const [adjNote, setAdjNote] = useState('');

  // Barcode / QR label modal
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);

  // Service Job state
  const [jobServiceId, setJobServiceId] = useState(data.services[0]?.id || '');
  const [jobTech, setJobTech] = useState('Rashedul Karim');
  const [jobCustomerId, setJobCustomerId] = useState('');
  const [jobSpareId, setJobSpareId] = useState('');
  const [jobSpareQty, setJobSpareQty] = useState('1');
  const [jobNotes, setJobNotes] = useState('');

  // Supplier Purchase & Payment state
  const [supId, setSupId] = useState(data.suppliers[0]?.id || '');
  const [poProductId, setPoProductId] = useState(data.products[0]?.id || '');
  const [poQty, setPoQty] = useState('10');
  const [poCost, setPoCost] = useState('1500');
  const [poPaid, setPoPaid] = useState('5000');
  const [paySupId, setPaySupId] = useState(data.suppliers[0]?.id || '');
  const [payAmt, setPayAmt] = useState('');
  const [payChannel, setPayChannel] = useState<'cash' | 'bank'>('cash');

  // New Supplier state
  const [newSupCompany, setNewSupCompany] = useState('');
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');

  async function handleAddProduct(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/products', {
        method: 'POST',
        body: {
          name: pName,
          category: pCat,
          unit: pUnit,
          costPrice: Number(pCost) || 0,
          sellingPrice: Number(pSell) || 0,
          stockQty: Number(pStock) || 0,
        },
      });
      setPName('');
      setPCost('');
      setPSell('');
      setPStock('');
      setNotice('Product SKU added to catalog and inventory ledger.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add product');
    } finally {
      setBusy(false);
    }
  }

  async function handleStockAdjustment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/products/adjustment', {
        method: 'POST',
        body: {
          productId: adjProductId,
          type: adjType,
          qtyDelta: Number(adjQty) || 0,
          note: adjNote || `Stock ${adjType}`,
        },
      });
      setAdjNote('');
      setNotice(`Posted stock ${adjType} voucher to Inventory & Loss accounts.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Adjustment failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/services/jobs', {
        method: 'POST',
        body: {
          serviceId: jobServiceId,
          technicianName: jobTech,
          customerId: jobCustomerId || undefined,
          spareProductId: jobSpareId || undefined,
          spareQty: jobSpareId ? Number(jobSpareQty) || 1 : 0,
          notes: jobNotes,
        },
      });
      setJobNotes('');
      setJobSpareId('');
      setNotice('Service job ticket created with technician incentive calculated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create service job');
    } finally {
      setBusy(false);
    }
  }

  async function handleJobStatus(jobId: string, status: ServiceJobStatus) {
    setBusy(true);
    try {
      await apiRequest(`/api/erp/services/jobs/${jobId}`, { method: 'PATCH', body: { status } });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handlePurchaseBill(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/suppliers/purchase', {
        method: 'POST',
        body: {
          supplierId: supId,
          productId: poProductId,
          qty: Number(poQty) || 0,
          unitCost: Number(poCost) || 0,
          paidNow: Number(poPaid) || 0,
          paymentChannel: 'cash',
        },
      });
      setNotice('Purchase bill posted: inventory stock, weighted cost, AP ledger, and double-entry journal updated.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purchase failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSupplierPayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/erp/suppliers/${paySupId}/payment`, {
        method: 'POST',
        body: { amount: Number(payAmt) || 0, channel: payChannel },
      });
      setPayAmt('');
      setNotice('Supplier payment voucher posted to Accounts Payable (2010).');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSupplier(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/suppliers', {
        method: 'POST',
        body: { company: newSupCompany, name: newSupName, phone: newSupPhone },
      });
      setNewSupCompany('');
      setNewSupName('');
      setNewSupPhone('');
      setNotice('Supplier added.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add supplier');
    } finally {
      setBusy(false);
    }
  }

  const totalInventoryVal = data.products.reduce((s, p) => s + p.stockQty * p.costPrice, 0);
  const lowStockCount = data.products.filter((p) => p.stockQty <= p.reorderLevel).length;
  const totalSupplierPayable = data.suppliers.reduce((s, sp) => s + sp.payableBalance, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Inventory, Services & Suppliers</h1>
          <p className="text-xs text-slate-600">
            SKU stock control, barcode/QR labels, damage/wastage vouchers, technician repair jobs, and supplier purchase ledgers.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 p-1">
          {(
            [
              { id: 'products', label: 'Products & Stock' },
              { id: 'services', label: 'Services & Jobs' },
              { id: 'suppliers', label: 'Suppliers & Purchases' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Inventory Cost Value (1200)</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{formatBDT(totalInventoryVal)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Reorder Alerts</div>
          <div className={`mt-1 font-mono text-lg font-bold tabular-nums ${lowStockCount > 0 ? 'text-amber-700' : 'text-teal-800'}`}>
            {lowStockCount} SKU(s) low
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active Service Jobs</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{data.serviceJobs.length}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Supplier Payable AP (2010)</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{formatBDT(totalSupplierPayable)}</div>
        </div>
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>}

      {/* PRODUCTS & STOCK SUB-TAB */}
      {subTab === 'products' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form onSubmit={handleAddProduct} className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                <Plus className="h-4 w-4 text-teal-700" />
                Add Product SKU
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="col-span-2 sm:col-span-3">
                  <label htmlFor="prd-name" className="block font-medium text-slate-700">Product Name</label>
                  <input id="prd-name" type="text" required value={pName} onChange={(e) => setPName(e.target.value)} placeholder="e.g., Samsung 45W Super Fast Adapter" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label htmlFor="prd-cat" className="block font-medium text-slate-700">Category</label>
                  <input id="prd-cat" type="text" value={pCat} onChange={(e) => setPCat(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label htmlFor="prd-unit" className="block font-medium text-slate-700">Unit</label>
                  <input id="prd-unit" type="text" value={pUnit} onChange={(e) => setPUnit(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label htmlFor="prd-qty" className="block font-medium text-slate-700">Opening Stock</label>
                  <input id="prd-qty" type="number" min="0" value={pStock} onChange={(e) => setPStock(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
                <div>
                  <label htmlFor="prd-cost" className="block font-medium text-slate-700">Cost Price (BDT)</label>
                  <input id="prd-cost" type="number" min="0" required value={pCost} onChange={(e) => setPCost(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
                <div>
                  <label htmlFor="prd-sell" className="block font-medium text-slate-700">Selling Price (BDT)</label>
                  <input id="prd-sell" type="number" min="0" required value={pSell} onChange={(e) => setPSell(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
                <div className="flex items-end">
                  <button type="submit" disabled={busy} className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800 cursor-pointer">
                    Save Product
                  </button>
                </div>
              </div>
            </form>

            <form onSubmit={handleStockAdjustment} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="font-display text-sm font-bold text-slate-900">Damage / Wastage / Stock Adjustment</div>
              <p className="text-[11px] text-slate-500">Automatically posts Dr Inventory Loss (5050) / Cr Inventory (1200).</p>
              <div>
                <label htmlFor="adj-prd" className="block font-medium text-slate-700">Product</label>
                <select id="adj-prd" value={adjProductId} onChange={(e) => setAdjProductId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Stock: {p.stockQty})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="adj-type" className="block font-medium text-slate-700">Voucher Type</label>
                  <select id="adj-type" value={adjType} onChange={(e) => setAdjType(e.target.value as 'damage' | 'wastage' | 'adjustment')} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <option value="damage">Damage Write-off</option>
                    <option value="wastage">Wastage / Expired</option>
                    <option value="adjustment">Positive/Negative Count</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="adj-qty" className="block font-medium text-slate-700">Quantity</label>
                  <input id="adj-qty" type="number" required value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
              </div>
              <input type="text" aria-label="Adjustment reason" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} placeholder="Reason / audit note..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              <button type="submit" disabled={busy} className="w-full rounded-lg bg-amber-700 py-2 font-semibold text-white hover:bg-amber-800 cursor-pointer">
                Post Stock Adjustment Voucher
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Product Catalog & Stock Ledger
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="px-5 py-2.5 font-medium">SKU / Product</th>
                    <th className="px-4 py-2.5 font-medium">Category</th>
                    <th className="px-4 py-2.5 font-medium text-right">Cost</th>
                    <th className="px-4 py-2.5 font-medium text-right">Sell Price</th>
                    <th className="px-4 py-2.5 font-medium text-right">Stock</th>
                    <th className="px-5 py-2.5 font-medium text-right">Label</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.products.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">{p.sku} · {p.barcode}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{p.category}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{formatBDT(p.costPrice)}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-teal-800 tabular-nums">{formatBDT(p.sellingPrice)}</td>
                      <td className={`px-4 py-3 text-right font-mono font-bold tabular-nums ${p.stockQty <= p.reorderLevel ? 'text-amber-700' : 'text-slate-900'}`}>
                        {p.stockQty} {p.unit}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setLabelProduct(p)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Barcode className="h-3 w-3" />
                          Barcode Label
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

      {/* SERVICES & TECHNICIAN JOBS SUB-TAB */}
      {subTab === 'services' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleCreateJob} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
              <Wrench className="h-4 w-4 text-teal-700" />
              Create Technician Service Job
            </div>
            <div>
              <label htmlFor="jb-svc" className="block font-medium text-slate-700">Service</label>
              <select id="jb-svc" value={jobServiceId} onChange={(e) => setJobServiceId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                {data.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {formatBDT(s.price)} ({s.staffCommissionPercent}% comm)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="jb-tech" className="block font-medium text-slate-700">Assigned Technician / Staff</label>
              <input id="jb-tech" type="text" required value={jobTech} onChange={(e) => setJobTech(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label htmlFor="jb-cust" className="block font-medium text-slate-700">Customer (Optional)</label>
              <select id="jb-cust" value={jobCustomerId} onChange={(e) => setJobCustomerId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Walk-in Client</option>
                {data.customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label htmlFor="jb-spare" className="block font-medium text-slate-700">Consume Spare Part (Optional)</label>
                <select id="jb-spare" value={jobSpareId} onChange={(e) => setJobSpareId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="">No spare part</option>
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.stockQty} left)</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="jb-sqty" className="block font-medium text-slate-700">Qty</label>
                <input id="jb-sqty" type="number" min="1" value={jobSpareQty} onChange={(e) => setJobSpareQty(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono" />
              </div>
            </div>
            <input type="text" aria-label="Job diagnostic notes" value={jobNotes} onChange={(e) => setJobNotes(e.target.value)} placeholder="Job diagnostic notes..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
              Open Service Job Ticket
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Active Service Job Workflow & Staff Incentives
            </div>
            <div className="divide-y divide-slate-100">
              {data.serviceJobs.map((j) => (
                <div key={j.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-mono font-semibold text-slate-900">{j.jobNo} · {j.serviceName}</div>
                    <div className="mt-0.5 text-slate-600">
                      Client: {j.customerName} · Tech: <strong>{j.technicianName}</strong> · Incentive: <span className="font-mono text-teal-800">{formatBDT(j.staffCommissionAmount)}</span>
                    </div>
                    {j.partsUsed.length > 0 && (
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Parts consumed: {j.partsUsed.map((pt) => `${pt.productName} x${pt.qty}`).join(', ')}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-900">{formatBDT(j.fee)}</span>
                    <select
                      aria-label={`Status for job ${j.jobNo}`}
                      value={j.status}
                      onChange={(e) => handleJobStatus(j.id, e.target.value as ServiceJobStatus)}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold capitalize"
                    >
                      <option value="queued">Queued</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                      <option value="billed">Billed</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUPPLIERS & PURCHASES SUB-TAB */}
      {subTab === 'suppliers' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form onSubmit={handlePurchaseBill} className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="font-display text-sm font-bold text-slate-900">Record Supplier Purchase Bill (Auto Stock & Weighted Cost)</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor="po-sup" className="block font-medium text-slate-700">Supplier</label>
                  <select id="po-sup" value={supId} onChange={(e) => setSupId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    {data.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.company}</option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label htmlFor="po-prd" className="block font-medium text-slate-700">Product SKU</label>
                  <select id="po-prd" value={poProductId} onChange={(e) => setPoProductId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    {data.products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="po-qty" className="block font-medium text-slate-700">Purchase Qty</label>
                  <input id="po-qty" type="number" min="1" required value={poQty} onChange={(e) => setPoQty(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
                <div>
                  <label htmlFor="po-cost" className="block font-medium text-slate-700">Unit Cost (BDT)</label>
                  <input id="po-cost" type="number" min="1" required value={poCost} onChange={(e) => setPoCost(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
                <div>
                  <label htmlFor="po-paid" className="block font-medium text-slate-700">Paid Now (Cash)</label>
                  <input id="po-paid" type="number" min="0" value={poPaid} onChange={(e) => setPoPaid(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="font-mono text-slate-600">
                  Total Bill: <strong>{formatBDT((Number(poQty) || 0) * (Number(poCost) || 0))}</strong>
                </span>
                <button type="submit" disabled={busy} className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
                  Post Purchase Bill
                </button>
              </div>
            </form>

            <form onSubmit={handleSupplierPayment} className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="font-display text-sm font-bold text-slate-900">Supplier Payment Voucher</div>
              <div>
                <label htmlFor="sp-sup" className="block font-medium text-slate-700">Supplier</label>
                <select id="sp-sup" value={paySupId} onChange={(e) => setPaySupId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {data.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.company} (Payable: {formatBDT(s.payableBalance)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sp-amt" className="block font-medium text-slate-700">Payment Amount</label>
                  <input id="sp-amt" type="number" min="1" required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
                <div>
                  <label htmlFor="sp-ch" className="block font-medium text-slate-700">Source</label>
                  <select id="sp-ch" value={payChannel} onChange={(e) => setPayChannel(e.target.value as 'cash' | 'bank')} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <option value="cash">Cash (1010)</option>
                    <option value="bank">Bank (1020)</option>
                  </select>
                </div>
              </div>
              <button type="submit" disabled={busy} className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800 cursor-pointer">
                Post Supplier Payment
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-bold text-slate-900">Supplier Directory & Payable Ledger</div>
              <form onSubmit={handleAddSupplier} className="flex flex-wrap items-center gap-2 text-xs">
                <input type="text" required value={newSupCompany} onChange={(e) => setNewSupCompany(e.target.value)} placeholder="Company name" className="rounded border border-slate-300 px-2.5 py-1" />
                <input type="text" required value={newSupName} onChange={(e) => setNewSupName(e.target.value)} placeholder="Contact person" className="rounded border border-slate-300 px-2.5 py-1" />
                <input type="text" required value={newSupPhone} onChange={(e) => setNewSupPhone(e.target.value)} placeholder="Phone" className="rounded border border-slate-300 px-2.5 py-1 font-mono w-32" />
                <button type="submit" disabled={busy} className="rounded bg-slate-900 px-3 py-1 font-semibold text-white cursor-pointer">Add Supplier</button>
              </form>
            </div>
            <div className="divide-y divide-slate-100">
              {data.suppliers.map((s) => (
                <div key={s.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{s.company}</div>
                    <div className="text-slate-500">{s.name} · {s.phone} · {s.ledger.length} ledger record(s)</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-bold text-slate-900">Payable: {formatBDT(s.payableBalance)}</div>
                    {s.advanceBalance > 0 && <div className="text-teal-800">Advance: {formatBDT(s.advanceBalance)}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Printable SVG Barcode Label Modal */}
      {labelProduct && (
        <div role="dialog" aria-modal="true" aria-labelledby="barcode-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between no-print">
              <h2 id="barcode-title" className="font-display text-base font-bold text-slate-900">SKU Barcode & Price Tag</h2>
              <button type="button" aria-label="Close barcode modal" onClick={() => setLabelProduct(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="printable-receipt rounded-lg border border-dashed border-slate-400 p-4 text-center space-y-2">
              <div className="text-xs font-bold text-slate-900">{data.tenant.branding.businessName}</div>
              <div className="text-xs font-medium text-slate-800">{labelProduct.name}</div>
              <svg viewBox="0 0 220 56" className="mx-auto h-14 w-52" role="img" aria-label={`Barcode ${labelProduct.barcode}`}>
                {labelProduct.barcode.split('').map((ch, idx) => {
                  const code = ch.charCodeAt(0);
                  const w = (code % 3) + 1.5;
                  return <rect key={idx} x={10 + idx * 16} y={4} width={w * 2.2} height={44} fill="#0f172a" />;
                })}
              </svg>
              <div className="font-mono text-xs tracking-widest text-slate-700">{labelProduct.barcode}</div>
              <div className="font-mono text-base font-bold text-slate-900">{formatBDT(labelProduct.sellingPrice)}</div>
            </div>
            <button type="button" onClick={() => window.print()} className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white cursor-pointer no-print">
              Print Shelf Label
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
