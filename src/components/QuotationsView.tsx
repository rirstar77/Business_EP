import React, { useState } from 'react';
import { ArrowRightCircle, Copy, FileText, Plus, Trash2 } from 'lucide-react';
import { apiRequest, type ErpBootstrapPayload } from '../lib/api';

interface QuotationsViewProps {
  data: ErpBootstrapPayload;
  activeBranchId: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const fmt = (n: number) => `৳${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const QuotationsView: React.FC<QuotationsViewProps> = ({
  data,
  activeBranchId,
  onRefresh,
  onToast,
}) => {
  const [customerId, setCustomerId] = useState(data.customers[0]?.id || '');
  const [validUntil, setValidUntil] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [discountAmount, setDiscountAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [selectedProdId, setSelectedProdId] = useState(data.products[0]?.id || '');
  const [qty, setQty] = useState('1');
  const [lines, setLines] = useState<Array<{ itemType: 'product' | 'service'; itemId: string; label: string; qty: number; unitPrice: number }>>([]);
  const [busy, setBusy] = useState(false);

  const addProductLine = () => {
    const p = data.products.find((item) => item.id === selectedProdId);
    if (!p) return;
    setLines((prev) => [...prev, { itemType: 'product', itemId: p.id, label: p.name, qty: Math.max(1, Number(qty) || 1), unitPrice: p.sellingPrice }]);
  };

  const subtotal = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const grandTotal = Math.max(0, subtotal - (Number(discountAmount) || 0));

  const createQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) {
      onToast('Add at least one item to the quotation.', 'error');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/erp/quotations', {
        method: 'POST',
        branchId: activeBranchId,
        body: { customerId: customerId || undefined, validUntil, discountAmount: Number(discountAmount) || 0, notes, lines },
      });
      setLines([]);
      setDiscountAmount('0');
      setNotes('');
      await onRefresh();
      onToast('Quotation created successfully.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create quotation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const convertToSale = async (quotationId: string, paymentChannel: 'cash_drawer' | 'bank_account') => {
    setBusy(true);
    try {
      const res = await apiRequest<{ sale: { invoiceNo: string } }>(`/api/erp/quotations/${quotationId}/convert`, {
        method: 'POST',
        branchId: activeBranchId,
        body: { paymentChannel, bankAccountId: data.bankAccounts[0]?.id },
      });
      await onRefresh();
      onToast(`Quotation converted to live POS Sale (${res.sale.invoiceNo}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not convert quotation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h1 className="text-xl font-bold text-slate-900">Quotations &amp; Estimates</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Create professional price quotations and convert accepted quotes into live POS sales in one click.
        </p>
      </div>

      <form onSubmit={createQuotation} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <FileText className="w-4 h-4 text-teal-600" />
          New Customer Quotation
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Customer</label>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
              <option value="">Walk-in Customer</option>
              {data.customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Valid Until</label>
            <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Flat Discount (৳)</label>
            <input type="number" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery terms" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-slate-100">
          <div className="flex-1 min-w-52">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Add Product to Quote</label>
            <select value={selectedProdId} onChange={(e) => setSelectedProdId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
              {data.products.map((p) => <option key={p.id} value={p.id}>{p.name} — {fmt(p.sellingPrice)}</option>)}
            </select>
          </div>
          <div className="w-24">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Qty</label>
            <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono" />
          </div>
          <button type="button" onClick={addProductLine} className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Add Line
          </button>
        </div>

        {lines.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="p-2 text-left">Item</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Rate</th>
                  <th className="p-2 text-right">Total</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="p-2 font-medium text-slate-900">{l.label}</td>
                    <td className="p-2 text-right font-mono">{l.qty}</td>
                    <td className="p-2 text-right font-mono">{fmt(l.unitPrice)}</td>
                    <td className="p-2 text-right font-mono font-semibold">{fmt(l.qty * l.unitPrice)}</td>
                    <td className="p-2 text-right">
                      <button type="button" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-600 hover:text-rose-800">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="bg-slate-50 p-3 flex items-center justify-between text-sm font-bold">
              <span>Quotation Net Total: {fmt(grandTotal)}</span>
              <button type="submit" disabled={busy} className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg">
                Save Quotation
              </button>
            </div>
          </div>
        )}
      </form>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="text-base font-bold text-slate-900 mb-3">All Quotations ({data.quotations.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="pb-2">Quote #</th>
                <th className="pb-2">Customer</th>
                <th className="pb-2">Valid Until</th>
                <th className="pb-2 text-right">Total</th>
                <th className="pb-2">Status</th>
                <th className="pb-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.quotations.map((q) => (
                <tr key={q.id}>
                  <td className="py-3 font-mono text-xs font-bold text-slate-900">{q.quoteNo}</td>
                  <td className="py-3">
                    <div className="font-semibold text-slate-900">{q.customerName}</div>
                    <div className="text-xs text-slate-500">{q.lines.map((l) => `${l.label} x${l.qty}`).join(', ')}</div>
                  </td>
                  <td className="py-3 text-xs text-slate-600">{q.validUntil}</td>
                  <td className="py-3 text-right font-mono font-bold text-slate-900">{fmt(q.grandTotal)}</td>
                  <td className="py-3 text-xs font-semibold uppercase">
                    {q.status === 'converted' ? (
                      <span className="text-emerald-700">Converted ({q.convertedInvoiceNo})</span>
                    ) : (
                      <span className="text-amber-700">{q.status}</span>
                    )}
                  </td>
                  <td className="py-3 text-right whitespace-nowrap space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(`Quotation ${q.quoteNo} for ${q.customerName}: ${fmt(q.grandTotal)} (Valid until ${q.validUntil})`).catch(() => {});
                        onToast('Quotation summary copied.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                    {q.status !== 'converted' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => convertToSale(q.id, 'cash_drawer')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white rounded-lg"
                      >
                        <ArrowRightCircle className="w-3.5 h-3.5" /> Convert to Sale
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
