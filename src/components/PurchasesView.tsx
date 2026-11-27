import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CreditCard,
  Eye,
  PackagePlus,
  Plus,
  Printer,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { calculatePurchaseOrderTotals, computeWeightedAverageCost } from '../shared/commissionEngine';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { FormModal } from './ui/FormModal';
import type { PurchaseOrder, Supplier } from '../shared/types';

interface PurchasesViewProps {
  data: ErpBootstrapPayload;
  activePath: string;
  activeBranchId: string;
  onNavigate: (path: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

interface DraftPurchaseRow {
  productId: string;
  productName: string;
  sku: string;
  currentQty: number;
  currentCost: number;
  qty: string;
  unitCost: string;
  serialsText: string;
}

const STATUS_STYLE: Record<PurchaseOrder['paymentStatus'], string> = {
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  partial: 'bg-amber-50 text-amber-800 border-amber-200',
  due: 'bg-red-50 text-red-800 border-red-200',
};

export function PurchasesView({
  data,
  activePath,
  activeBranchId,
  onNavigate,
  onRefresh,
  onToast,
}: PurchasesViewProps) {
  const isNewPage = activePath === '/admin/purchases/new';
  const detailId =
    activePath.startsWith('/admin/purchases/') &&
    activePath !== '/admin/purchases/new' &&
    activePath !== '/admin/purchases/returns'
      ? activePath.replace('/admin/purchases/', '')
      : null;

  // List filter state
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'partial' | 'due'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'inventory' | 'mfs_refill'>('all');

  // New Purchase full-page workflow state
  const [supplierId, setSupplierId] = useState(data.suppliers[0]?.id || '');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [challanNo, setChallanNo] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [rows, setRows] = useState<DraftPurchaseRow[]>([]);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [shippingCost, setShippingCost] = useState('0');
  const [paymentSource, setPaymentSource] = useState<'cash_drawer' | 'bank_account' | 'supplier_credit'>('cash_drawer');
  const [bankAccountId, setBankAccountId] = useState(data.bankAccounts[0]?.id || '');
  const [paidAmount, setPaidAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [submittingPo, setSubmittingPo] = useState(false);

  // Quick Add Supplier modal inside New Purchase
  const [addSupOpen, setAddSupOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supCompany, setSupCompany] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [savingSup, setSavingSup] = useState(false);

  // Pay Due modal
  const [payDueTarget, setPayDueTarget] = useState<PurchaseOrder | null>(null);
  const [payDueAmount, setPayDueAmount] = useState('');
  const [payDueSource, setPayDueSource] = useState<'cash_drawer' | 'bank_account'>('cash_drawer');
  const [payDueBankId, setPayDueBankId] = useState(data.bankAccounts[0]?.id || '');
  const [payDueNote, setPayDueNote] = useState('');
  const [payingDue, setPayingDue] = useState(false);

  const selectedPurchase = useMemo(
    () => (detailId ? data.purchaseOrders.find((p) => p.id === detailId) || null : null),
    [data.purchaseOrders, detailId]
  );

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.purchaseOrders.filter((p) => {
      if (statusFilter !== 'all' && p.paymentStatus !== statusFilter) return false;
      const isMfsRefill = p.purchaseType === 'mfs_refill';
      if (typeFilter === 'mfs_refill' && !isMfsRefill) return false;
      if (typeFilter === 'inventory' && isMfsRefill) return false;
      if (!q) return true;
      return (
        p.purchaseNo.toLowerCase().includes(q) ||
        p.supplierName.toLowerCase().includes(q) ||
        (p.challanNo || '').toLowerCase().includes(q) ||
        (p.mfsOperatorName || '').toLowerCase().includes(q) ||
        p.branchName.toLowerCase().includes(q)
      );
    });
  }, [data.purchaseOrders, search, statusFilter, typeFilter]);

  const kpis = useMemo(() => {
    const total = data.purchaseOrders.reduce((s, p) => s + p.grandTotal, 0);
    const paid = data.purchaseOrders.reduce((s, p) => s + p.paidAmount, 0);
    const due = data.purchaseOrders.reduce((s, p) => s + p.dueAmount, 0);
    return { total, paid, due, count: data.purchaseOrders.length };
  }, [data.purchaseOrders]);

  const pickerProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return data.products.slice(0, 8);
    return data.products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [data.products, productQuery]);

  const draftTotals = useMemo(() => {
    const parsed = rows.map((r) => ({ qty: Number(r.qty) || 0, unitCost: Number(r.unitCost) || 0 }));
    const rawTotals = calculatePurchaseOrderTotals({
      items: parsed,
      discountAmount: Number(discountAmount) || 0,
      shippingCost: Number(shippingCost) || 0,
      paidAmount:
        paymentSource === 'supplier_credit'
          ? 0
          : paidAmount === ''
          ? parsed.reduce((s, i) => s + i.qty * i.unitCost, 0) - (Number(discountAmount) || 0) + (Number(shippingCost) || 0)
          : Number(paidAmount) || 0,
    });
    return rawTotals;
  }, [rows, discountAmount, shippingCost, paidAmount, paymentSource]);

  function addProductRow(productId: string) {
    const prod = data.products.find((p) => p.id === productId);
    if (!prod) return;
    setRows((prev) => {
      const existing = prev.find((r) => r.productId === prod.id);
      if (existing) {
        return prev.map((r) =>
          r.productId === prod.id ? { ...r, qty: String((Number(r.qty) || 0) + 1) } : r
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          currentQty: prod.stockQty,
          currentCost: prod.costPrice,
          qty: '5',
          unitCost: String(prod.costPrice),
          serialsText: '',
        },
      ];
    });
    setProductQuery('');
  }

  async function handleQuickAddSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (!supName.trim() || !supCompany.trim()) return;
    setSavingSup(true);
    try {
      const res = await apiRequest<{ supplier: Supplier }>('/api/erp/suppliers', {
        method: 'POST',
        body: { name: supName.trim(), company: supCompany.trim(), phone: supPhone.trim() || '01700-000000' },
      });
      await onRefresh();
      setSupplierId(res.supplier.id);
      setSupName('');
      setSupCompany('');
      setSupPhone('');
      setAddSupOpen(false);
      onToast(`Supplier "${res.supplier.company}" created and selected.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add supplier.', 'error');
    } finally {
      setSavingSup(false);
    }
  }

  async function handleSubmitPurchase(e: React.FormEvent) {
    e.preventDefault();
    if (!supplierId) {
      onToast('Select a supplier first.', 'error');
      return;
    }
    if (rows.length === 0) {
      onToast('Add at least one product item to save this purchase.', 'error');
      return;
    }
    setSubmittingPo(true);
    try {
      const res = await apiRequest<{ purchase: PurchaseOrder }>('/api/v1/purchases', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          supplierId,
          date: purchaseDate,
          challanNo: challanNo.trim() || undefined,
          discountAmount: Number(discountAmount) || 0,
          shippingCost: Number(shippingCost) || 0,
          paymentSource,
          bankAccountId: paymentSource === 'bank_account' ? bankAccountId : undefined,
          paidAmount: paymentSource === 'supplier_credit' ? 0 : draftTotals.paidAmount,
          notes: notes.trim() || undefined,
          items: rows.map((r) => ({
            productId: r.productId,
            qty: Number(r.qty) || 1,
            unitCost: Number(r.unitCost) || 0,
            serialsText: r.serialsText,
          })),
        },
      });
      await onRefresh();
      setRows([]);
      setChallanNo('');
      setDiscountAmount('0');
      setShippingCost('0');
      setPaidAmount('');
      setNotes('');
      onToast(`Purchase ${res.purchase.purchaseNo} saved — stock, WAC & accounting journal updated.`);
      onNavigate(`/admin/purchases/${res.purchase.id}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save purchase order.', 'error');
    } finally {
      setSubmittingPo(false);
    }
  }

  function openPayDueModal(po: PurchaseOrder) {
    setPayDueTarget(po);
    setPayDueAmount(String(po.dueAmount));
    setPayDueSource('cash_drawer');
    setPayDueBankId(data.bankAccounts.find((b) => b.status === 'active')?.id || '');
    setPayDueNote('');
  }

  async function handleConfirmPayDue(e: React.FormEvent) {
    e.preventDefault();
    if (!payDueTarget) return;
    setPayingDue(true);
    try {
      await apiRequest(`/api/v1/purchases/${payDueTarget.id}/pay-due`, {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          amount: Number(payDueAmount) || 0,
          paymentSource: payDueSource,
          bankAccountId: payDueSource === 'bank_account' ? payDueBankId : undefined,
          note: payDueNote,
        },
      });
      setPayDueTarget(null);
      await onRefresh();
      onToast(`Recorded supplier due payment for ${payDueTarget.purchaseNo}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to record supplier payment.', 'error');
    } finally {
      setPayingDue(false);
    }
  }

  // =========================================================================
  // SUB-VIEW 1: DEDICATED FULL-PAGE NEW PURCHASE (/admin/purchases/new)
  // =========================================================================
  if (isNewPage) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">Add New Purchase (Stock-In)</h1>
            <p className="text-xs text-slate-600">
              Receive multi-item supplier shipments with automatic Weighted Average Cost (WAC), branch stock increment, and double-entry posting.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/admin/purchases')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to All Purchases
          </button>
        </div>

        <form onSubmit={handleSubmitPurchase} className="space-y-5">
          {/* Supplier & Bill Meta */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">
                  Supplier <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setAddSupOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  <UserPlus className="h-3 w-3" />
                  + Add Supplier
                </button>
              </div>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                {data.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.company} — {s.name} (Payable: {formatBDT(s.payableBalance)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Purchase Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Challan / Reference #</label>
              <input
                type="text"
                value={challanNo}
                onChange={(e) => setChallanNo(e.target.value)}
                placeholder="e.g. CH-2026-991"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Product Picker + Item Lines */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-sm font-bold text-slate-900">Purchase Line Items</h2>
              <div className="relative w-full sm:w-80">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder="Search product by name, SKU, or barcode..."
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {pickerProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addProductRow(p.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:border-teal-500 hover:bg-teal-50 cursor-pointer"
                >
                  <PackagePlus className="h-3.5 w-3.5 text-teal-700" />
                  <span>{p.name}</span>
                  <span className="font-mono text-[10px] text-slate-500">({formatBDT(p.costPrice)})</span>
                </button>
              ))}
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Product</th>
                    <th className="px-3 py-2.5 w-24">Qty</th>
                    <th className="px-3 py-2.5 w-32">Unit Cost (৳)</th>
                    <th className="px-3 py-2.5">Live New WAC</th>
                    <th className="px-3 py-2.5">Optional Serials / IMEIs</th>
                    <th className="px-3 py-2.5 text-right">Line Total</th>
                    <th className="px-3 py-2.5 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        Click a product above to add items to this purchase bill.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => {
                      const q = Math.max(0, Number(r.qty) || 0);
                      const c = Math.max(0, Number(r.unitCost) || 0);
                      const nextWac = computeWeightedAverageCost(r.currentQty, r.currentCost, q, c);
                      return (
                        <tr key={r.productId}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-900">{r.productName}</div>
                            <div className="text-[11px] text-slate-500">
                              {r.sku} · Stock: {r.currentQty} · Prev Cost: {formatBDT(r.currentCost)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="1"
                              value={r.qty}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((x) => (x.productId === r.productId ? { ...x, qty: e.target.value } : x))
                                )
                              }
                              className="w-20 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={r.unitCost}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((x) => (x.productId === r.productId ? { ...x, unitCost: e.target.value } : x))
                                )
                              }
                              className="w-28 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                            />
                          </td>
                          <td className="px-3 py-2.5 font-mono text-teal-700 font-semibold">
                            {formatBDT(nextWac)}
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="text"
                              value={r.serialsText}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((x) =>
                                    x.productId === r.productId ? { ...x, serialsText: e.target.value } : x
                                  )
                                )
                              }
                              placeholder="Comma-separated IMEIs"
                              className="w-full min-w-[140px] rounded border border-slate-300 px-2 py-1 text-[11px]"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                            {formatBDT(q * c)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              aria-label={`Remove ${r.productName}`}
                              onClick={() => setRows((prev) => prev.filter((x) => x.productId !== r.productId))}
                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payment & Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h2 className="font-display text-sm font-bold text-slate-900">Payment & Adjustments</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier Discount (৳)</label>
                  <input
                    type="number"
                    min="0"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Shipping / Transport (৳)</label>
                  <input
                    type="number"
                    min="0"
                    value={shippingCost}
                    onChange={(e) => setShippingCost(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Destination</label>
                  <select
                    value={paymentSource}
                    onChange={(e) =>
                      setPaymentSource(e.target.value as 'cash_drawer' | 'bank_account' | 'supplier_credit')
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="cash_drawer">Cash Drawer (Default)</option>
                    <option value="bank_account">Bank Account</option>
                    <option value="supplier_credit">Supplier Credit / Full Due</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {paymentSource !== 'supplier_credit' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Amount Paid Now (৳) <span className="text-slate-400 font-normal">(blank = full paid)</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value)}
                      placeholder={String(draftTotals.grandTotal)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-semibold"
                    />
                  </div>
                )}
                {paymentSource === 'bank_account' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Bank Account</label>
                    <select
                      value={bankAccountId}
                      onChange={(e) => setBankAccountId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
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
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional invoice notes or delivery details"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-900 text-white p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2.5 text-xs">
                <div className="text-sm font-bold font-display text-white">Purchase Summary</div>
                <div className="flex justify-between text-slate-300">
                  <span>Items Subtotal</span>
                  <span className="font-mono">{formatBDT(draftTotals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Discount</span>
                  <span className="font-mono">-{formatBDT(draftTotals.discountAmount)}</span>
                </div>
                <div className="flex justify-between text-slate-300">
                  <span>Shipping</span>
                  <span className="font-mono">+{formatBDT(draftTotals.shippingCost)}</span>
                </div>
                <div className="border-t border-slate-700 pt-2.5 flex justify-between text-sm font-bold">
                  <span>Grand Total</span>
                  <span className="font-mono text-teal-300">{formatBDT(draftTotals.grandTotal)}</span>
                </div>
                <div className="flex justify-between text-emerald-300">
                  <span>Paying Now</span>
                  <span className="font-mono font-semibold">{formatBDT(draftTotals.paidAmount)}</span>
                </div>
                <div className="flex justify-between text-amber-300">
                  <span>Supplier Due</span>
                  <span className="font-mono font-semibold">{formatBDT(draftTotals.dueAmount)}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingPo || rows.length === 0}
                className="w-full rounded-lg bg-teal-600 py-2.5 text-xs font-bold text-white hover:bg-teal-500 cursor-pointer disabled:opacity-50"
              >
                {submittingPo ? 'Saving Purchase...' : 'Complete Purchase & Stock-In'}
              </button>
            </div>
          </div>
        </form>

        {/* Quick Add Supplier Modal */}
        <FormModal
          open={addSupOpen}
          onClose={() => setAddSupOpen(false)}
          title="Quick Add Supplier"
          size="sm"
          onSubmit={handleQuickAddSupplier}
          submitLabel="Add Supplier"
          submitting={savingSup}
        >
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Distributor Name *</label>
              <input
                type="text"
                required
                value={supCompany}
                onChange={(e) => setSupCompany(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Person *</label>
              <input
                type="text"
                required
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
              <input
                type="text"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="017..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </FormModal>
      </div>
    );
  }

  // =========================================================================
  // SUB-VIEW 2: PURCHASE DETAILS PAGE (/admin/purchases/:purchaseId)
  // =========================================================================
  if (detailId) {
    if (!selectedPurchase) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-slate-800">Purchase voucher not found</div>
          <button
            type="button"
            onClick={() => onNavigate('/admin/purchases')}
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Back to All Purchases
          </button>
        </div>
      );
    }

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-bold text-slate-900">{selectedPurchase.purchaseNo}</h1>
              {selectedPurchase.purchaseType === 'mfs_refill' && (
                <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                  MFS Refill (Purchase)
                </span>
              )}
              <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase ${STATUS_STYLE[selectedPurchase.paymentStatus]}`}>
                {selectedPurchase.paymentStatus}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              {selectedPurchase.supplierName} · {selectedPurchase.branchName} · Date: {selectedPurchase.date}
              {selectedPurchase.challanNo ? ` · Challan: ${selectedPurchase.challanNo}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/admin/purchases')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Purchases
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Voucher
            </button>
            {selectedPurchase.dueAmount > 0 && (
              <button
                type="button"
                onClick={() => openPayDueModal(selectedPurchase)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <CreditCard className="h-3.5 w-3.5" />
                Pay Due ({formatBDT(selectedPurchase.dueAmount)})
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Grand Total</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-900">{formatBDT(selectedPurchase.grandTotal)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Paid Amount</div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-700">{formatBDT(selectedPurchase.paidAmount)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Remaining Due</div>
            <div className="mt-1 font-mono text-xl font-bold text-red-700">{formatBDT(selectedPurchase.dueAmount)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Total Quantity</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-900">
              {selectedPurchase.items.reduce((s, i) => s + i.qty, 0)} unit(s)
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3 font-display text-sm font-bold text-slate-900">
            Purchased Items & WAC Impact
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-4 py-2.5">SKU</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  <th className="px-4 py-2.5 text-right">Unit Cost</th>
                  <th className="px-4 py-2.5 text-right">Updated WAC</th>
                  <th className="px-4 py-2.5 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedPurchase.items.map((item) => (
                  <tr key={item.productId}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{item.productName}</td>
                    <td className="px-4 py-3 font-mono text-slate-500">{item.sku}</td>
                    <td className="px-4 py-3 text-right font-mono">{item.qty}</td>
                    <td className="px-4 py-3 text-right font-mono">{formatBDT(item.unitCost)}</td>
                    <td className="px-4 py-3 text-right font-mono text-teal-700">
                      {formatBDT(item.newWeightedCost ?? item.unitCost)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                      {formatBDT(item.lineTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selectedPurchase.notes && (
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              <strong>Notes:</strong> {selectedPurchase.notes}
            </div>
          )}
        </div>

        {/* Pay Due Modal */}
        <FormModal
          open={Boolean(payDueTarget)}
          onClose={() => setPayDueTarget(null)}
          title={`Pay Supplier Due — ${payDueTarget?.purchaseNo || ''}`}
          subtitle={payDueTarget ? `Remaining payable to ${payDueTarget.supplierName}: ${formatBDT(payDueTarget.dueAmount)}` : undefined}
          size="sm"
          onSubmit={handleConfirmPayDue}
          submitLabel="Confirm Payment"
          submitting={payingDue}
        >
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Amount (৳) *</label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={payDueAmount}
                onChange={(e) => setPayDueAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Pay From</label>
              <select
                value={payDueSource}
                onChange={(e) => setPayDueSource(e.target.value as 'cash_drawer' | 'bank_account')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="cash_drawer">Cash Drawer</option>
                <option value="bank_account">Bank Account</option>
              </select>
            </div>
            {payDueSource === 'bank_account' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bank Account</label>
                <select
                  value={payDueBankId}
                  onChange={(e) => setPayDueBankId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {data.bankAccounts
                    .filter((b) => b.status === 'active')
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} ({formatBDT(b.currentBalance)})
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Note</label>
              <input
                type="text"
                value={payDueNote}
                onChange={(e) => setPayDueNote(e.target.value)}
                placeholder="Payment reference"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </FormModal>
      </div>
    );
  }

  // =========================================================================
  // SUB-VIEW 3: ALL PURCHASES DATATABLE (/admin/purchases)
  // =========================================================================
  const columns: DataTableColumn<PurchaseOrder>[] = [
    {
      key: 'purchaseNo',
      header: 'Purchase Invoice #',
      render: (row) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono font-bold text-slate-900">{row.purchaseNo}</span>
            {row.purchaseType === 'mfs_refill' && (
              <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                MFS Refill (Purchase)
              </span>
            )}
          </div>
          {row.challanNo && <div className="text-[11px] text-slate-500">Challan: {row.challanNo}</div>}
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      render: (row) => <span className="font-mono text-slate-700">{row.date}</span>,
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (row) => <span className="font-semibold text-slate-900">{row.supplierName}</span>,
    },
    {
      key: 'branch',
      header: 'Branch',
      render: (row) => <span className="text-slate-600">{row.branchName}</span>,
    },
    {
      key: 'items',
      header: 'Items',
      align: 'center',
      render: (row) => (
        <span className="font-mono text-slate-700">
          {row.items.length} ({row.items.reduce((s, i) => s + i.qty, 0)} qty)
        </span>
      ),
    },
    {
      key: 'grandTotal',
      header: 'Grand Total',
      align: 'right',
      render: (row) => <span className="font-mono font-bold text-slate-900">{formatBDT(row.grandTotal)}</span>,
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      render: (row) => <span className="font-mono text-emerald-700">{formatBDT(row.paidAmount)}</span>,
    },
    {
      key: 'due',
      header: 'Due',
      align: 'right',
      render: (row) => (
        <span className={`font-mono font-semibold ${row.dueAmount > 0 ? 'text-red-700' : 'text-slate-400'}`}>
          {formatBDT(row.dueAmount)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (row) => (
        <span className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_STYLE[row.paymentStatus]}`}>
          {row.paymentStatus}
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
            onClick={() => onNavigate(`/admin/purchases/${row.id}`)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Eye className="h-3 w-3" />
            Details
          </button>
          {row.dueAmount > 0 && (
            <button
              type="button"
              onClick={() => openPayDueModal(row)}
              className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Pay Due
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">All Purchases</h1>
          <p className="text-xs text-slate-600">
            Manage supplier stock-in invoices, Weighted Average Cost updates, and supplier credit settlements.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/admin/purchases/new')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add New Purchase
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Purchases</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900">{formatBDT(kpis.total)}</div>
          <div className="text-[11px] text-slate-500">{kpis.count} purchase voucher(s)</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Paid</div>
          <div className="mt-1 font-mono text-xl font-bold text-emerald-700">{formatBDT(kpis.paid)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Outstanding Supplier Due</div>
          <div className="mt-1 font-mono text-xl font-bold text-red-700">{formatBDT(kpis.due)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Active Suppliers</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900">{data.suppliers.length}</div>
        </div>
      </div>

      <DataTable
        rows={filteredPurchases}
        columns={columns}
        getRowKey={(r) => r.id}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search invoice #, challan #, supplier, or branch..."
        toolbarLeft={
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
            {(
              [
                { id: 'all', label: 'All Purchases' },
                { id: 'inventory', label: 'Inventory' },
                { id: 'mfs_refill', label: 'MFS Refills' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                  typeFilter === opt.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
        toolbarRight={
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
            {(['all', 'paid', 'partial', 'due'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-2.5 py-1 font-semibold capitalize cursor-pointer ${
                  statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        }
      />

      {/* Pay Due Modal */}
      <FormModal
        open={Boolean(payDueTarget)}
        onClose={() => setPayDueTarget(null)}
        title={`Pay Supplier Due — ${payDueTarget?.purchaseNo || ''}`}
        subtitle={payDueTarget ? `Remaining payable to ${payDueTarget.supplierName}: ${formatBDT(payDueTarget.dueAmount)}` : undefined}
        size="sm"
        onSubmit={handleConfirmPayDue}
        submitLabel="Confirm Payment"
        submitting={payingDue}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Amount (৳) *</label>
            <input
              type="number"
              min="1"
              step="0.01"
              required
              value={payDueAmount}
              onChange={(e) => setPayDueAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Pay From</label>
            <select
              value={payDueSource}
              onChange={(e) => setPayDueSource(e.target.value as 'cash_drawer' | 'bank_account')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="cash_drawer">Cash Drawer</option>
              <option value="bank_account">Bank Account</option>
            </select>
          </div>
          {payDueSource === 'bank_account' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bank Account</label>
              <select
                value={payDueBankId}
                onChange={(e) => setPayDueBankId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {data.bankAccounts
                  .filter((b) => b.status === 'active')
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bankName} ({formatBDT(b.currentBalance)})
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Note</label>
            <input
              type="text"
              value={payDueNote}
              onChange={(e) => setPayDueNote(e.target.value)}
              placeholder="Payment reference"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>
      </FormModal>
    </div>
  );
}
