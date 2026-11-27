import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Eye,
  Printer,
  Receipt,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { formatBDT, type ErpBootstrapPayload } from '../lib/api';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import type { PosSale } from '../shared/types';

interface SalesViewProps {
  data: ErpBootstrapPayload;
  activePath: string;
  onNavigate: (path: string) => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

function getPaymentStatus(sale: PosSale): 'paid' | 'partial' | 'due' {
  const due = sale.payment?.dueAmount || 0;
  if (due <= 0.01) return 'paid';
  const paid =
    (sale.payment?.cash || 0) +
    (sale.payment?.bankAmount || 0) +
    (sale.payment?.mfsQrAmount || 0) +
    (sale.payment?.advanceUsed || 0);
  return paid > 0 ? 'partial' : 'due';
}

function estimateSaleProfit(sale: PosSale): number {
  let profit = 0;
  for (const line of sale.lines) {
    if (line.lineType === 'product') {
      profit += (line.unitPrice - (line.costPrice || 0)) * line.qty;
    } else if (line.lineType === 'service') {
      profit += line.unitPrice * line.qty - (line.staffCommissionAmount || 0);
    } else if (line.lineType === 'flexiload') {
      profit +=
        (line.feeDirection === 'earned_commission' ? line.commissionOrFee || 0 : 0) +
        (line.extraTipAmount || 0) +
        (line.campaignCommissionAmount || 0);
    } else if (line.feeDirection === 'earned_commission') {
      profit += line.commissionOrFee || 0;
    } else if (line.feeDirection === 'incurred_charge') {
      profit -= line.commissionOrFee || 0;
    }
  }
  return Math.round((profit - (sale.discountAmount || 0)) * 100) / 100;
}

const PAY_STATUS_STYLES = {
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  partial: 'bg-amber-50 text-amber-800 border-amber-200',
  due: 'bg-red-50 text-red-800 border-red-200',
};

export function SalesView({ data, activePath, onNavigate, onToast }: SalesViewProps) {
  const detailId =
    activePath.startsWith('/admin/sales/') && activePath !== '/admin/sales/'
      ? activePath.replace('/admin/sales/', '')
      : null;

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('all');
  const [cashierFilter, setCashierFilter] = useState('all');
  const [payStatusFilter, setPayStatusFilter] = useState<'all' | 'paid' | 'partial' | 'due'>('all');
  const [printMode, setPrintMode] = useState<'thermal_80mm' | 'a4'>('thermal_80mm');

  const branchName = (branchId: string) =>
    data.branches.find((b) => b.id === branchId)?.name || 'Main Branch';

  const cashierOptions = useMemo(() => {
    const names = new Set<string>();
    data.posSales.forEach((s) => names.add(s.cashierName || s.createdBy || 'Counter Staff'));
    data.users.forEach((u) => names.add(u.name));
    return Array.from(names).sort();
  }, [data.posSales, data.users]);

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.posSales.filter((s) => {
      if (branchFilter !== 'all' && s.branchId !== branchFilter) return false;
      const seller = s.cashierName || s.createdBy || 'Counter Staff';
      if (cashierFilter !== 'all' && seller !== cashierFilter) return false;
      const pStatus = getPaymentStatus(s);
      if (payStatusFilter !== 'all' && pStatus !== payStatusFilter) return false;
      if (!q) return true;
      return (
        s.invoiceNo.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        seller.toLowerCase().includes(q) ||
        s.lines.some((l) => l.label.toLowerCase().includes(q))
      );
    });
  }, [data.posSales, search, branchFilter, cashierFilter, payStatusFilter]);

  const kpis = useMemo(() => {
    const totalSales = filteredSales.reduce((s, x) => s + x.grandTotal, 0);
    const cashReceived = filteredSales.reduce((s, x) => s + (x.payment?.cash || 0), 0);
    const bankQrReceived = filteredSales.reduce(
      (s, x) => s + (x.payment?.bankAmount || 0) + (x.payment?.mfsQrAmount || 0),
      0
    );
    const dueSales = filteredSales.reduce((s, x) => s + (x.payment?.dueAmount || 0), 0);
    const netProfit = filteredSales.reduce((s, x) => s + estimateSaleProfit(x), 0);
    return { totalSales, cashReceived, bankQrReceived, dueSales, netProfit };
  }, [filteredSales]);

  const selectedSale = useMemo(
    () => (detailId ? data.posSales.find((s) => s.id === detailId) || null : null),
    [data.posSales, detailId]
  );

  function handleCopyReceipt(sale: PosSale) {
    const seller = sale.cashierName || sale.createdBy || 'Counter Staff';
    const lines = [
      `${data.tenant.branding.businessName} — Sales Receipt`,
      `Invoice: ${sale.invoiceNo} | Date: ${sale.createdAt.replace('T', ' ').slice(0, 16)}`,
      `Branch: ${branchName(sale.branchId)} | Sold By: ${seller}`,
      `Customer: ${sale.customerName}`,
      `--- Items ---`,
      ...sale.lines.map((l) => `  ${l.label} x${l.qty} = ${formatBDT(l.unitPrice * l.qty)}`),
      `Grand Total: ${formatBDT(sale.grandTotal)}`,
      `Paid Cash: ${formatBDT(sale.payment.cash)} | Bank/QR: ${formatBDT(
        sale.payment.bankAmount + sale.payment.mfsQrAmount
      )} | Due: ${formatBDT(sale.payment.dueAmount)}`,
    ];
    navigator.clipboard
      ?.writeText(lines.join('\n'))
      .then(() => onToast(`Copied receipt for ${sale.invoiceNo} to clipboard.`));
  }

  // =========================================================================
  // SALE DETAILS PAGE (/admin/sales/:saleId)
  // =========================================================================
  if (detailId) {
    if (!selectedSale) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-slate-800">Sales invoice not found.</div>
          <button
            type="button"
            onClick={() => onNavigate('/admin/sales')}
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Back to All Sales
          </button>
        </div>
      );
    }

    const sellerName = selectedSale.cashierName || selectedSale.createdBy || 'Counter Staff';
    const sellerUser = data.users.find(
      (u) => u.id === selectedSale.cashierUserId || u.name === sellerName
    );
    const sellerRole = sellerUser
      ? data.roles.find((r) => r.id === sellerUser.roleId)?.name || 'Staff'
      : 'Cashier';
    const payStatus = getPaymentStatus(selectedSale);
    const saleProfit = estimateSaleProfit(selectedSale);
    const bankUsed = selectedSale.payment.bankAccountId
      ? data.bankAccounts.find((b) => b.id === selectedSale.payment.bankAccountId)
      : undefined;

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-bold text-slate-900">
                {selectedSale.invoiceNo}
              </h1>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${PAY_STATUS_STYLES[payStatus]}`}
              >
                {payStatus}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                <UserCheck className="w-3 h-3 text-teal-700" />
                Sold By: {sellerName} ({sellerRole})
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {selectedSale.createdAt.replace('T', ' ').slice(0, 16)} · {branchName(selectedSale.branchId)} · Customer:{' '}
              <strong>{selectedSale.customerName}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/admin/sales')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Sales
            </button>
            <button
              type="button"
              onClick={() => handleCopyReceipt(selectedSale)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Share / Copy
            </button>
            <button
              type="button"
              onClick={() => {
                setPrintMode('thermal_80mm');
                setTimeout(() => window.print(), 60);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Thermal 80mm
            </button>
            <button
              type="button"
              onClick={() => {
                setPrintMode('a4');
                setTimeout(() => window.print(), 60);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              A4 Invoice
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Grand Total</div>
            <div className="mt-1 font-mono text-lg font-bold text-slate-900">
              {formatBDT(selectedSale.grandTotal)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Cash Drawer</div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-700">
              {formatBDT(selectedSale.payment.cash)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Bank / Bangla QR</div>
            <div className="mt-1 font-mono text-lg font-bold text-sky-800">
              {formatBDT(selectedSale.payment.bankAmount + selectedSale.payment.mfsQrAmount)}
            </div>
            {bankUsed && (
              <div className="text-[10px] text-slate-500 truncate">{bankUsed.bankName}</div>
            )}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Dar / Due Recorded</div>
            <div className="mt-1 font-mono text-lg font-bold text-red-700">
              {formatBDT(selectedSale.payment.dueAmount)}
            </div>
          </div>
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4">
            <div className="text-xs text-teal-800 font-semibold">Est. Your Profit</div>
            <div className="mt-1 font-mono text-lg font-bold text-teal-900">
              {formatBDT(saleProfit)}
            </div>
          </div>
        </div>

        {/* Printable Invoice Card */}
        <div
          className={`rounded-xl border border-slate-200 bg-white overflow-hidden ${
            printMode === 'thermal_80mm' ? '' : ''
          }`}
        >
          <div className="border-b border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Receipt className="w-4 h-4 text-teal-700" />
              Itemized Lines ({selectedSale.lines.length})
            </div>
            <div className="text-xs text-slate-500">
              Voucher ID:{' '}
              <span className="font-mono font-semibold text-slate-700">
                {selectedSale.journalVoucherId}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Item / Operator / Details</th>
                  <th className="px-4 py-2.5 font-medium text-right">Qty</th>
                  <th className="px-4 py-2.5 font-medium text-right">Unit Price</th>
                  <th className="px-4 py-2.5 font-medium text-right">Commission / Tip / Bonus</th>
                  <th className="px-4 py-2.5 font-medium text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedSale.lines.map((line, idx) => {
                  const extraTip = line.extraTipAmount || 0;
                  const campBonus = line.campaignCommissionAmount || 0;
                  const baseComm = line.commissionOrFee || 0;
                  return (
                    <tr key={`${line.itemId}_${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-3 capitalize">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                          {line.lineType.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{line.label}</div>
                        {line.targetNumber && (
                          <div className="font-mono text-[11px] text-slate-500">
                            Target: {line.targetNumber}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">{line.qty}</td>
                      <td className="px-4 py-3 text-right font-mono">{formatBDT(line.unitPrice)}</td>
                      <td className="px-4 py-3 text-right font-mono text-[11px]">
                        {line.lineType === 'flexiload' ? (
                          <div className="space-y-0.5 text-teal-800">
                            <div>Base: +{formatBDT(baseComm)}</div>
                            {extraTip > 0 && (
                              <div className="text-emerald-700 font-semibold">
                                Extra Tip: +{formatBDT(extraTip)}
                              </div>
                            )}
                            {campBonus > 0 && (
                              <div className="text-indigo-700 font-semibold">
                                Campaign: +{formatBDT(campBonus)}
                              </div>
                            )}
                          </div>
                        ) : baseComm > 0 ? (
                          <span className="text-teal-800">
                            {line.feeDirection === 'incurred_charge' ? '-' : '+'}
                            {formatBDT(baseComm)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                        {formatBDT(line.unitPrice * line.qty + extraTip)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="border-t border-slate-200 bg-slate-50 px-5 py-4 flex flex-wrap justify-between gap-4 text-xs">
            <div className="space-y-1 text-slate-600">
              <div>
                <strong>Sold By:</strong> {sellerName} ({sellerRole})
              </div>
              <div>
                <strong>Sale Status:</strong>{' '}
                <span className="capitalize font-semibold text-slate-900">
                  {selectedSale.status.replace('_', ' ')}
                </span>
              </div>
            </div>

            <div className="w-full sm:w-64 space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono">{formatBDT(selectedSale.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span className="font-mono">-{formatBDT(selectedSale.discountAmount)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>VAT</span>
                <span className="font-mono">+{formatBDT(selectedSale.vatAmount)}</span>
              </div>
              <div className="border-t border-slate-200 pt-1.5 flex justify-between text-sm font-bold text-slate-900">
                <span>Grand Total</span>
                <span className="font-mono">{formatBDT(selectedSale.grandTotal)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ALL SALES LIST PAGE (/admin/sales)
  // =========================================================================
  const columns: DataTableColumn<PosSale>[] = [
    {
      key: 'invoiceNo',
      header: 'Invoice #',
      render: (s) => (
        <div>
          <button
            type="button"
            onClick={() => onNavigate(`/admin/sales/${s.id}`)}
            className="font-mono font-bold text-slate-900 hover:text-teal-700 cursor-pointer"
          >
            {s.invoiceNo}
          </button>
          <div className="text-[11px] text-slate-500">
            {s.createdAt.replace('T', ' ').slice(0, 16)}
          </div>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Branch',
      render: (s) => (
        <div>
          <div className="font-semibold text-slate-900">{s.customerName}</div>
          <div className="text-[11px] text-slate-500">{branchName(s.branchId)}</div>
        </div>
      ),
    },
    {
      key: 'cashier',
      header: 'Sold By (Staff)',
      render: (s) => (
        <div className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-800">
          <UserCheck className="w-3 h-3 text-teal-700" />
          {s.cashierName || s.createdBy || 'Counter Staff'}
        </div>
      ),
    },
    {
      key: 'items',
      header: 'Lines / Flexiload Bonus',
      render: (s) => {
        const tipSum = s.lines.reduce((acc, l) => acc + (l.extraTipAmount || 0), 0);
        const bonusSum = s.lines.reduce((acc, l) => acc + (l.campaignCommissionAmount || 0), 0);
        return (
          <div className="text-xs">
            <div className="text-slate-800 font-medium">{s.lines.length} item(s)</div>
            {(tipSum > 0 || bonusSum > 0) && (
              <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                <Sparkles className="w-3 h-3" />
                +{formatBDT(tipSum + bonusSum)} tip/campaign
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'grandTotal',
      header: 'Grand Total',
      align: 'right',
      render: (s) => (
        <span className="font-mono font-bold text-slate-900">{formatBDT(s.grandTotal)}</span>
      ),
    },
    {
      key: 'payment',
      header: 'Cash / Bank / Due',
      align: 'right',
      render: (s) => (
        <div className="font-mono text-[11px]">
          <div className="text-emerald-700">
            Paid: {formatBDT(s.payment.cash + s.payment.bankAmount + s.payment.mfsQrAmount)}
          </div>
          {s.payment.dueAmount > 0 && (
            <div className="text-red-700 font-semibold">Due: {formatBDT(s.payment.dueAmount)}</div>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (s) => {
        const st = getPaymentStatus(s);
        return (
          <span
            className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${PAY_STATUS_STYLES[st]}`}
          >
            {st}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <button
          type="button"
          onClick={() => onNavigate(`/admin/sales/${s.id}`)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <Eye className="h-3 w-3" />
          Details
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            All Sales &amp; Invoice History
          </h1>
          <p className="text-xs text-slate-600">
            Track every POS invoice with Sold By staff attribution, payment breakdown, Flexiload tips/bonuses, and Thermal / A4 receipt printing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/admin/pos')}
          className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
        >
          Open Unified POS
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Sales ({filteredSales.length})</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900">
            {formatBDT(kpis.totalSales)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Cash Received</div>
          <div className="mt-1 font-mono text-lg font-bold text-emerald-700">
            {formatBDT(kpis.cashReceived)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Bank &amp; QR Received</div>
          <div className="mt-1 font-mono text-lg font-bold text-sky-800">
            {formatBDT(kpis.bankQrReceived)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Credit / Due Sales</div>
          <div className="mt-1 font-mono text-lg font-bold text-red-700">
            {formatBDT(kpis.dueSales)}
          </div>
        </div>
        <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4">
          <div className="text-xs text-teal-800 font-semibold">Est. Net Profit</div>
          <div className="mt-1 font-mono text-lg font-bold text-teal-900">
            {formatBDT(kpis.netProfit)}
          </div>
        </div>
      </div>

      <DataTable
        rows={filteredSales}
        columns={columns}
        getRowKey={(s) => s.id}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search invoice #, customer, item, or staff name..."
        emptyMessage="No sales match the selected filters."
        toolbarRight={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Branches</option>
              {data.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by staff seller"
              value={cashierFilter}
              onChange={(e) => setCashierFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Staff / Cashiers</option>
              {cashierOptions.map((c) => (
                <option key={c} value={c}>
                  Sold By: {c}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by payment status"
              value={payStatusFilter}
              onChange={(e) =>
                setPayStatusFilter(e.target.value as 'all' | 'paid' | 'partial' | 'due')
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Payment Status</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="due">Due</option>
            </select>
          </div>
        }
      />
    </div>
  );
}
