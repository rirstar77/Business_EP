import React, { useMemo, useState } from 'react';
import {
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, formatBDT, type ErpBootstrapPayload } from '../lib/api';
import {
  calculateBanglaQrMdrSplit,
  calculateDynamicCommission,
  calculateFlexiloadProfitBreakdown,
  calculatePosCheckoutSummary,
  detectFlexiloadOperatorByPhone,
  evaluateOperatorLimits,
  filterProductsForBranchScope,
  resolveEffectiveTenantFeatures,
  roundMoney,
} from '../shared/commissionEngine';
import { computeCustomerNetBalance } from '../shared/accountingEngine';
import type { JournalVoucher, MfsOperator, PosCartLine, PosSale } from '../shared/types';

interface UnifiedPosViewProps {
  data: ErpBootstrapPayload;
  panelScope: 'all_branches' | 'branch';
  activeBranchId: string;
  onRefresh: () => Promise<void>;
  onNavigate?: (path: string) => void;
}

type PosMode = 'products' | 'services' | 'flexiload' | 'mfs' | 'bangla_qr';
const QUICK_AMOUNTS = [50, 100, 500, 1000, 5000, 10000];

export function UnifiedPosView({ data, panelScope, activeBranchId, onRefresh, onNavigate }: UnifiedPosViewProps) {
  const [mode, setMode] = useState<PosMode>('products');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>('flat');
  const [discountValue, setDiscountValue] = useState<string>('0');

  // MFS / Flexiload quick-add state
  const [selectedOpId, setSelectedOpId] = useState<string>(data.mfsOperators[0]?.id || '');
  const [targetNumber, setTargetNumber] = useState('');
  const [mfsAmount, setMfsAmount] = useState('500');
  const [flexiCustomerGave, setFlexiCustomerGave] = useState('');
  const [flexiCampaignBonus, setFlexiCampaignBonus] = useState('0');
  const [autoDetectedOpName, setAutoDetectedOpName] = useState<string | null>(null);

  // Multi-Channel Bangla QR (Receive-Only) state
  const [selectedQrChannelId, setSelectedQrChannelId] = useState<string>(data.banglaQrMdrConfigs[0]?.id || '');
  const activeQrCfg =
    data.banglaQrMdrConfigs.find((c) => c.id === selectedQrChannelId) || data.banglaQrMdrConfigs[0];
  const [qrAmount, setQrAmount] = useState('1000');
  const [qrRef, setQrRef] = useState('');

  // Ultra-Fast Default Cash Checkout state
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank' | 'split'>('cash');
  const [paidAmountInput, setPaidAmountInput] = useState<string>('');
  const [payBank, setPayBank] = useState<string>('0');
  const [bankAccountId, setBankAccountId] = useState<string>(data.bankAccounts[0]?.id || '');
  const [payMfsQr, setPayMfsQr] = useState<string>('0');
  const [payAdvance, setPayAdvance] = useState<string>('0');
  const [overrideCreditLimit, setOverrideCreditLimit] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modals
  const [receiptSale, setReceiptSale] = useState<{ sale: PosSale; voucher?: JournalVoucher } | null>(null);
  const [showRecentSales, setShowRecentSales] = useState(false);
  const [returnTarget, setReturnTarget] = useState<PosSale | null>(null);
  const [returnAmount, setReturnAmount] = useState('');
  const [returnReason, setReturnReason] = useState('Customer requested exchange / return');
  const [copiedShare, setCopiedShare] = useState(false);

  const selectedCustomer = useMemo(
    () => data.customers.find((c) => c.id === selectedCustomerId),
    [data.customers, selectedCustomerId]
  );

  const effectiveFeatures = useMemo(
    () => resolveEffectiveTenantFeatures(data.package.features, data.tenant.featureOverrides),
    [data.package.features, data.tenant.featureOverrides]
  );

  const qrSplitPreview = useMemo(() => {
    return calculateBanglaQrMdrSplit({
      receivedAmount: Number(qrAmount) || 0,
      customerChargeMode: activeQrCfg?.customerChargeMode || 'percent',
      customerChargeValue: activeQrCfg?.customerChargeValue ?? 1.0,
      bankMdrMode: activeQrCfg?.bankMdrMode || 'percent',
      bankMdrValue: activeQrCfg?.bankMdrValue ?? 0.8,
    });
  }, [qrAmount, activeQrCfg]);

  const linkedQrBank = useMemo(
    () =>
      data.bankAccounts.find((bk) => bk.id === activeQrCfg?.settlementBankAccountId) ||
      data.bankAccounts[0],
    [data.bankAccounts, activeQrCfg]
  );

  const branchScopedProducts = useMemo(
    () => filterProductsForBranchScope(data.products, panelScope, activeBranchId),
    [data.products, panelScope, activeBranchId]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return branchScopedProducts.filter(
      (p) =>
        p.active &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q))
    );
  }, [branchScopedProducts, search]);

  const filteredOperators = useMemo(() => {
    if (mode === 'flexiload') return data.mfsOperators.filter((o) => o.active && o.category === 'flexiload');
    if (mode === 'mfs')
      return data.mfsOperators.filter(
        (o) =>
          o.active &&
          (o.category === 'mfs_cash_in' || o.category === 'mfs_cash_out' || o.category === 'mfs_send_money')
      );
    if (mode === 'bangla_qr') return data.mfsOperators.filter((o) => o.active && o.category === 'bangla_qr');
    return [];
  }, [data.mfsOperators, mode]);

  const activeOperator: MfsOperator | undefined = useMemo(() => {
    return filteredOperators.find((o) => o.id === selectedOpId) || filteredOperators[0];
  }, [filteredOperators, selectedOpId]);

  const previewCommission = useMemo(() => {
    if (!activeOperator) return null;
    const amt = Number(mfsAmount) || 0;
    const calc = calculateDynamicCommission({
      amount: amt,
      commissionMode: activeOperator.commissionMode,
      flatPercent: activeOperator.flatPercent,
      flatFee: activeOperator.flatFee,
      slabs: activeOperator.slabs,
      feeDirection: activeOperator.feeDirection,
    });
    const limit = evaluateOperatorLimits(activeOperator, amt);
    return { calc, limit };
  }, [activeOperator, mfsAmount]);

  // Cart Totals Computation (supports Flat ৳ or Percentage % discount)
  const totals = useMemo(() => {
    let productServiceBase = 0;
    let customerPayableSubtotal = 0;
    let earnedCommission = 0;
    let incurredCharges = 0;

    for (const line of cart) {
      const lineTotal = roundMoney(line.unitPrice * line.qty + (line.extraTipAmount || 0));
      if (line.lineType === 'product' || line.lineType === 'service') {
        productServiceBase = roundMoney(productServiceBase + lineTotal);
        customerPayableSubtotal = roundMoney(customerPayableSubtotal + lineTotal);
      } else if (line.mfsCategory === 'flexiload' || line.mfsCategory === 'mfs_cash_in' || line.mfsCategory === 'mfs_send_money') {
        customerPayableSubtotal = roundMoney(customerPayableSubtotal + lineTotal);
      }
      if (line.feeDirection === 'earned_commission') {
        earnedCommission = roundMoney(
          earnedCommission +
            (line.commissionOrFee || 0) +
            (line.extraTipAmount || 0) +
            (line.campaignCommissionAmount || 0)
        );
      } else if (line.feeDirection === 'incurred_charge') {
        incurredCharges = roundMoney(incurredCharges + (line.commissionOrFee || 0));
      }
    }

    const discVal = Math.max(0, Number(discountValue) || 0);
    const discountAmount =
      discountType === 'flat'
        ? roundMoney(Math.min(productServiceBase, discVal))
        : roundMoney((productServiceBase * Math.min(100, discVal)) / 100);
    const vatRate = data.tenant.branding.vatRatePercent || 0;
    const vatAmount = roundMoney(((productServiceBase - discountAmount) * vatRate) / 100);
    const grandTotal = roundMoney(customerPayableSubtotal - discountAmount + vatAmount);

    return {
      productServiceBase,
      customerPayableSubtotal,
      discountAmount,
      vatAmount,
      grandTotal,
      earnedCommission,
      incurredCharges,
    };
  }, [cart, discountType, discountValue, data.tenant.branding.vatRatePercent]);

  const advanceAmt = roundMoney(Math.max(0, Number(payAdvance) || 0));
  const extraBankSplit = paymentMethod === 'split' ? roundMoney(Math.max(0, Number(payBank) || 0)) : 0;
  const extraQrSplit = paymentMethod === 'split' ? roundMoney(Math.max(0, Number(payMfsQr) || 0)) : 0;
  const effectivePaidInput = paidAmountInput === '' ? Math.max(0, roundMoney(totals.grandTotal - extraBankSplit - extraQrSplit - advanceAmt)) : Math.max(0, Number(paidAmountInput) || 0);
  const totalCollectedNow = roundMoney(effectivePaidInput + extraBankSplit + extraQrSplit + advanceAmt);

  const checkoutSummary = useMemo(
    () =>
      calculatePosCheckoutSummary({
        subtotal: totals.grandTotal,
        discountMode: 'flat',
        discountValue: 0,
        vatRatePercent: 0,
        paidAmount: totalCollectedNow,
      }),
    [totals.grandTotal, totalCollectedNow]
  );

  const computedDue = checkoutSummary.dueAmount;
  const computedChange = checkoutSummary.changeReturn;
  const appliedPrimaryAmount = roundMoney(Math.max(0, effectivePaidInput - computedChange));
  const finalCashAmount = paymentMethod === 'bank' ? 0 : appliedPrimaryAmount;
  const finalBankAmount = paymentMethod === 'bank' ? appliedPrimaryAmount : extraBankSplit;

  const projectedCustomerDue = selectedCustomer
    ? roundMoney(selectedCustomer.receivableDue + computedDue)
    : 0;
  const creditLimitExceeded = Boolean(
    selectedCustomer &&
      computedDue > 0 &&
      selectedCustomer.creditLimit > 0 &&
      projectedCustomerDue > selectedCustomer.creditLimit
  );

  function addProductToCart(productId: string) {
    const prod = data.products.find((p) => p.id === productId);
    if (!prod) return;
    setError(null);
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.lineType === 'product' && l.itemId === prod.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          lineType: 'product',
          itemId: prod.id,
          label: prod.name,
          qty: 1,
          unitPrice: prod.sellingPrice,
          costPrice: prod.costPrice,
        },
      ];
    });
  }

  function addServiceToCart(serviceId: string) {
    const svc = data.services.find((s) => s.id === serviceId);
    if (!svc) return;
    setError(null);
    setCart((prev) => [
      ...prev,
      {
        lineType: 'service',
        itemId: svc.id,
        label: svc.name,
        qty: 1,
        unitPrice: svc.price,
        staffCommissionAmount: roundMoney((svc.price * svc.staffCommissionPercent) / 100),
      },
    ]);
  }

  function addMfsLineToCart(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOperator) return;
    const amt = roundMoney(Number(mfsAmount) || 0);
    if (amt <= 0) {
      setError('Enter a positive transaction amount.');
      return;
    }
    const check = evaluateOperatorLimits(activeOperator, amt);
    if (check.status === 'blocked') {
      setError(check.reason || 'Operator limit exceeded.');
      return;
    }
    const calc = calculateDynamicCommission({
      amount: amt,
      commissionMode: activeOperator.commissionMode,
      flatPercent: activeOperator.flatPercent,
      flatFee: activeOperator.flatFee,
      slabs: activeOperator.slabs,
      feeDirection: activeOperator.feeDirection,
    });

    const lineType: PosCartLine['lineType'] =
      activeOperator.category === 'flexiload'
        ? 'flexiload'
        : activeOperator.category === 'bangla_qr'
        ? 'bangla_qr'
        : 'mfs';

    const isFlexi = activeOperator.category === 'flexiload';
    const flexiCalc = isFlexi
      ? calculateFlexiloadProfitBreakdown({
          rechargeAmount: amt,
          baseCommission: calc.earnedCommission,
          customerPaidAmount: flexiCustomerGave !== '' ? Number(flexiCustomerGave) : amt,
          campaignCommission: Number(flexiCampaignBonus) || 0,
        })
      : null;

    setError(null);
    setCart((prev) => [
      ...prev,
      {
        lineType,
        itemId: activeOperator.id,
        operatorId: activeOperator.id,
        label: `${activeOperator.name}${targetNumber.trim() ? ` (${targetNumber.trim()})` : ''}`,
        qty: 1,
        unitPrice: amt,
        targetNumber: targetNumber.trim(),
        mfsCategory: activeOperator.category,
        commissionOrFee: calc.commissionOrFee,
        feeDirection: activeOperator.feeDirection,
        customerPaidAmount: flexiCalc ? flexiCalc.customerPaidAmount : undefined,
        extraTipAmount: flexiCalc && flexiCalc.extraTipAmount > 0 ? flexiCalc.extraTipAmount : undefined,
        campaignCommissionAmount:
          flexiCalc && flexiCalc.campaignCommissionAmount > 0 ? flexiCalc.campaignCommissionAmount : undefined,
      },
    ]);
    if (isFlexi) {
      setFlexiCustomerGave('');
      setFlexiCampaignBonus('0');
    }
  }

  function updateQty(index: number, delta: number) {
    setCart((prev) => {
      const next = [...prev];
      const nextQty = next[index].qty + delta;
      if (nextQty <= 0) {
        next.splice(index, 1);
      } else {
        next[index] = { ...next[index], qty: nextQty };
      }
      return next;
    });
  }

  async function handleHoldCart() {
    if (cart.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/pos/hold', {
        method: 'POST',
        body: {
          label: selectedCustomer ? `${selectedCustomer.name} (${cart.length} items)` : `Counter Hold (${cart.length} items)`,
          customerId: selectedCustomerId || undefined,
          lines: cart,
          discountPercent: discountType === 'percent' ? Number(discountValue) || 0 : 0,
        },
      });
      setCart([]);
      setNotice('Cart placed on hold.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to hold cart');
    } finally {
      setBusy(false);
    }
  }

  async function handleResumeHold(holdId: string) {
    const held = data.heldCarts.find((h) => h.id === holdId);
    if (!held) return;
    setCart(held.lines);
    setSelectedCustomerId(held.customerId || '');
    setDiscountType('percent');
    setDiscountValue(String(held.discountPercent || 0));
    await apiRequest(`/api/erp/pos/hold/${holdId}`, { method: 'DELETE' });
    await onRefresh();
  }

  async function handleCheckout() {
    if (cart.length === 0) {
      setError('Add items or MFS/Flexiload lines to the cart first.');
      return;
    }
    if (computedDue > 0 && !selectedCustomerId) {
      setError('Select a Customer profile above to record the remaining Due amount.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ sale: PosSale; voucher: JournalVoucher }>('/api/erp/pos/checkout', {
        method: 'POST',
        branchId: activeBranchId,
        idempotencyKey: `pos_${Date.now()}_${cart.length}`,
        body: {
          lines: cart,
          customerId: selectedCustomerId || undefined,
          discountType,
          discountValue: Number(discountValue) || 0,
          overrideCreditLimit,
          payment: {
            cash: finalCashAmount,
            bankAmount: finalBankAmount,
            bankAccountId: bankAccountId || undefined,
            mfsQrAmount: extraQrSplit,
            mfsOperatorId: data.mfsOperators.find((o) => o.category === 'bangla_qr')?.id,
            dueAmount: computedDue,
            advanceUsed: advanceAmt,
          },
        },
      });
      setCart([]);
      setPaidAmountInput('');
      setPayBank('0');
      setPayMfsQr('0');
      setPayAdvance('0');
      setDiscountValue('0');
      setPaymentMethod('cash');
      setOverrideCreditLimit(false);
      setReceiptSale(res);
      setNotice(`Completed ${res.sale.invoiceNo} · Posted balanced voucher ${res.voucher.voucherNo}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setBusy(false);
    }
  }

  async function handlePosBanglaQrReceive(e: React.FormEvent) {
    e.preventDefault();
    const amt = roundMoney(Number(qrAmount) || 0);
    if (amt <= 0) {
      setError('Enter a valid Bangla QR received amount.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/erp/bangla-qr/receive', {
        method: 'POST',
        branchId: activeBranchId,
        body: {
          receivedAmount: amt,
          channelId: activeQrCfg?.id,
          bankAccountId: linkedQrBank?.id,
          customerName: selectedCustomer?.name || 'Walk-in Customer',
          customerPhone: selectedCustomer?.phone || '',
          referenceId: qrRef.trim() || undefined,
          branchId: activeBranchId,
        },
      });
      setNotice(
        `Received via ${activeQrCfg?.channelName || 'Bangla QR'} ${formatBDT(amt)} into ${linkedQrBank?.bankName || 'Bank'} · Customer Charge ${formatBDT(qrSplitPreview.customerCharge)} − Bank MDR ${formatBDT(qrSplitPreview.bankMdr)} = Net Profit ${formatBDT(qrSplitPreview.netProfit)}.`
      );
      setQrRef('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bangla QR receive failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSalesReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returnTarget) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/pos/return', {
        method: 'POST',
        body: {
          saleId: returnTarget.id,
          refundAmount: Number(returnAmount) || 0,
          reason: returnReason,
        },
      });
      setNotice(`Processed safe return reversal for ${returnTarget.invoiceNo}.`);
      setReturnTarget(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Return failed');
    } finally {
      setBusy(false);
    }
  }

  function handleCopyDigitalReceipt(sale: PosSale) {
    const summary = `${data.tenant.branding.businessName}\nInvoice: ${sale.invoiceNo}\nCustomer: ${sale.customerName}\nTotal: ${formatBDT(sale.grandTotal)}\nDate: ${sale.createdAt.slice(0, 10)}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(summary).catch(() => {});
    }
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  }

  return (
    <div className="space-y-4">
      {/* Top Counter KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Cash Drawer Balance</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {formatBDT(data.reports.cashFlow.netCash)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Bank Accounts Balance</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {formatBDT(data.bankAccounts.reduce((s, b) => s + b.currentBalance, 0))}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Today Invoices</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {data.posSales.length} · {formatBDT(data.posSales.reduce((s, x) => s + x.grandTotal, 0))}
          </div>
        </div>
        <div className="p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-xs text-slate-500">Recent & Returns</div>
            <div className="mt-1 text-xs font-medium text-slate-700">
              {data.heldCarts.length} held · {data.posSales.length} posted
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRecentSales((v) => !v)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
          >
            {showRecentSales ? 'Hide History' : 'Sales / Returns'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-teal-700 hover:text-teal-950 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {showRecentSales && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900">Recent POS Invoices & Safe Returns</h2>
            <span className="text-xs text-slate-500">Returns post reversal entries without deleting originals</span>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-medium">Invoice</th>
                  <th className="py-2 font-medium">Customer</th>
                  <th className="py-2 font-medium text-right">Total</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.posSales.slice(0, 10).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 font-mono font-semibold text-slate-900">{s.invoiceNo}</td>
                    <td className="py-2.5 text-slate-700">{s.customerName}</td>
                    <td className="py-2.5 text-right font-mono font-semibold tabular-nums">{formatBDT(s.grandTotal)}</td>
                    <td className="py-2.5">
                      <span className={s.status === 'completed' ? 'text-teal-800 font-medium' : 'text-amber-700 font-medium'}>
                        {s.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-2.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setReceiptSale({ sale: s })}
                        className="text-xs font-semibold text-slate-700 hover:text-slate-950 underline cursor-pointer"
                      >
                        Receipt
                      </button>
                      {s.status !== 'returned' && (
                        <button
                          type="button"
                          onClick={() => {
                            setReturnTarget(s);
                            setReturnAmount(String(s.grandTotal));
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:text-red-900 cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Return
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Single-Screen Dual Pane POS */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT PANE: Multi-Mode Item & Digital Service Picker */}
        <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="POS billing modes" className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'products', label: 'Products', enabled: effectiveFeatures.products },
                  { id: 'services', label: 'Services', enabled: effectiveFeatures.services },
                  { id: 'flexiload', label: 'Flexiload (Auto-Prefix)', enabled: effectiveFeatures.flexiload },
                  { id: 'mfs', label: 'MFS Agent', enabled: effectiveFeatures.mfs },
                  { id: 'bangla_qr', label: 'Bangla QR (Receive)', enabled: effectiveFeatures.banglaQr },
                ] as const
              )
                .filter((t) => t.enabled)
                .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === t.id}
                  onClick={() => {
                    setMode(t.id);
                    setAutoDetectedOpName(null);
                    const first = data.mfsOperators.find((o) =>
                      t.id === 'flexiload'
                        ? o.category === 'flexiload'
                        : t.id === 'bangla_qr'
                        ? o.category === 'bangla_qr'
                        : o.category.startsWith('mfs_')
                    );
                    if (first) setSelectedOpId(first.id);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/admin/credit-due')}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap cursor-pointer"
              >
                Credit &amp; Due Hub →
              </button>
            )}

            {mode === 'products' && (
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  aria-label="Search products by name, SKU, or barcode"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Scan barcode, SKU, or product..."
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-teal-700 focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* PRODUCTS GRID */}
          {mode === 'products' && (
            <div className="space-y-3">
              {panelScope === 'branch' && (
                <div className="rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-2 text-[11px] text-teal-900">
                  Showing only products assigned to{' '}
                  <strong>{data.branches.find((b) => b.id === activeBranchId)?.name || 'this branch'}</strong> ({filteredProducts.length} products).
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredProducts.map((p) => {
                  const displayStock =
                    panelScope === 'branch' && p.branchStocks?.[activeBranchId] !== undefined
                      ? p.branchStocks[activeBranchId]
                      : p.stockQty;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={displayStock <= 0}
                      onClick={() => addProductToCart(p.id)}
                      className="group rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-left hover:border-teal-700 hover:bg-white transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="truncate">{p.category}</span>
                        <span className={`font-mono tabular-nums ${displayStock <= p.reorderLevel ? 'text-amber-700 font-semibold' : ''}`}>
                          {displayStock} {p.unit}
                        </span>
                      </div>
                      <div className="mt-1.5 text-sm font-semibold text-slate-900 line-clamp-2">{p.name}</div>
                      <div className="mt-3 flex items-center justify-between">
                        <span className="font-mono text-sm font-bold text-teal-800 tabular-nums">
                          {formatBDT(p.sellingPrice)}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">{p.sku}</span>
                      </div>
                    </button>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <div className="col-span-full py-10 text-center text-xs text-slate-500">
                    No matching active products assigned to this branch.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SERVICES GRID */}
          {mode === 'services' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {data.services.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => addServiceToCart(s.id)}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-left hover:border-teal-700 hover:bg-white transition-colors cursor-pointer"
                >
                  <div className="text-[11px] text-slate-500">
                    {s.category} · {s.staffCommissionPercent}% technician incentive
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">{s.name}</div>
                  <div className="mt-3 font-mono text-sm font-bold text-teal-800 tabular-nums">
                    {formatBDT(s.price)}
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* FLEXILOAD / MFS FORM */}
          {(mode === 'flexiload' || mode === 'mfs') && (
            <form onSubmit={addMfsLineToCart} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {filteredOperators.map((op) => {
                  const selected = activeOperator?.id === op.id;
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => setSelectedOpId(op.id)}
                      className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-teal-700 bg-teal-50/50'
                          : 'border-slate-200 bg-slate-50 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900">{op.name}</span>
                        <span className="font-mono text-teal-800 font-semibold tabular-nums">
                          Float {formatBDT(op.floatBalance)}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {op.simOrWalletNumber} · {op.commissionMode.replace('_', ' ')} ({op.feeDirection === 'earned_commission' ? 'Earned' : 'Incurred'})
                      </div>
                    </button>
                  );
                })}
              </div>

              {activeOperator && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between">
                        <label htmlFor="pos-target-number" className="block text-xs font-medium text-slate-700">
                          {mode === 'flexiload' ? 'Mobile Number (Auto-Detects Operator)' : 'Wallet / Subscriber Number'}
                        </label>
                        {mode === 'flexiload' && autoDetectedOpName && (
                          <span className="text-[11px] font-bold text-teal-700">
                            Auto-Detected: {autoDetectedOpName}
                          </span>
                        )}
                      </div>
                      <input
                        id="pos-target-number"
                        type="text"
                        value={targetNumber}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTargetNumber(val);
                          if (mode === 'flexiload') {
                            const matched = detectFlexiloadOperatorByPhone(val, filteredOperators);
                            if (matched) {
                              setSelectedOpId(matched.id);
                              setAutoDetectedOpName(matched.name);
                            } else {
                              setAutoDetectedOpName(null);
                            }
                          }
                        }}
                        placeholder="Type 017, 018, 019, 016, 015..."
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="pos-mfs-amount" className="block text-xs font-medium text-slate-700">
                        Transaction Amount (BDT)
                      </label>
                      <input
                        id="pos-mfs-amount"
                        type="number"
                        min="1"
                        step="1"
                        value={mfsAmount}
                        onChange={(e) => setMfsAmount(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Quick Amount Presets */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-slate-500">Quick amounts:</span>
                    {QUICK_AMOUNTS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setMfsAmount(String(amt))}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs font-medium text-slate-800 hover:border-teal-700 hover:text-teal-800 tabular-nums cursor-pointer"
                      >
                        {formatBDT(amt)}
                      </button>
                    ))}
                  </div>

                  {/* Flexiload Extra Tip / Change & Campaign Bonus Inputs */}
                  {mode === 'flexiload' && (() => {
                    const rechargeAmt = Number(mfsAmount) || 0;
                    const baseComm = previewCommission?.calc.earnedCommission || 0;
                    const breakdown = calculateFlexiloadProfitBreakdown({
                      rechargeAmount: rechargeAmt,
                      baseCommission: baseComm,
                      customerPaidAmount: flexiCustomerGave !== '' ? Number(flexiCustomerGave) : rechargeAmt,
                      campaignCommission: Number(flexiCampaignBonus) || 0,
                    });
                    return (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div>
                            <label htmlFor="pos-flexi-gave" className="block font-semibold text-slate-700">
                              Customer Gave (৳) <span className="font-normal text-slate-500">(blank = exact)</span>
                            </label>
                            <input
                              id="pos-flexi-gave"
                              type="number"
                              min="0"
                              step="0.5"
                              value={flexiCustomerGave}
                              onChange={(e) => setFlexiCustomerGave(e.target.value)}
                              placeholder={`e.g., ${rechargeAmt + 2}`}
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                            />
                          </div>
                          <div>
                            <label htmlFor="pos-flexi-campaign" className="block font-semibold text-slate-700">
                              Campaign Bonus (৳) <span className="font-normal text-slate-500">(optional)</span>
                            </label>
                            <input
                              id="pos-flexi-campaign"
                              type="number"
                              min="0"
                              step="0.5"
                              value={flexiCampaignBonus}
                              onChange={(e) => setFlexiCampaignBonus(e.target.value)}
                              placeholder="0"
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-t border-emerald-200 pt-2.5 text-[11px]">
                          <div>
                            <div className="text-slate-500">Base Comm</div>
                            <div className="font-mono font-semibold text-slate-800">+{formatBDT(breakdown.baseCommission)}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Extra Tip / Change</div>
                            <div className="font-mono font-bold text-emerald-700">+{formatBDT(breakdown.extraTipAmount)}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Campaign Bonus</div>
                            <div className="font-mono font-bold text-indigo-700">+{formatBDT(breakdown.campaignCommissionAmount)}</div>
                          </div>
                          <div>
                            <div className="text-teal-800 font-semibold">Your Profit</div>
                            <div className="font-mono font-bold text-teal-800">+{formatBDT(breakdown.totalProfit)}</div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {previewCommission && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs">
                      <div className="text-slate-600">
                        Rule: <strong>{previewCommission.calc.matchedRuleDescription}</strong> ·{' '}
                        {previewCommission.calc.feeDirection === 'earned_commission' ? (
                          <span className="text-teal-800 font-mono font-semibold">
                            +{formatBDT(previewCommission.calc.earnedCommission)} base commission
                          </span>
                        ) : (
                          <span className="text-amber-700 font-mono font-semibold">
                            -{formatBDT(previewCommission.calc.incurredCharge)} MDR charge incurred
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Daily limit: {previewCommission.limit.dailyUtilizationPercent}%
                        {previewCommission.limit.status === 'blocked' && (
                          <span className="ml-2 font-sans font-semibold text-red-700">BLOCKED</span>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add {activeOperator.name} to Unified Cart
                  </button>
                </div>
              )}
            </form>
          )}

          {/* MULTI-CHANNEL PRE-LINKED BANGLA QR RECEIVE */}
          {mode === 'bangla_qr' && (
            <form onSubmit={handlePosBanglaQrReceive} className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Received via Bangla QR (One-Click Pre-Linked Bank Settlement)</h3>
                <p className="text-xs text-slate-600">
                  Choose a configured Bangla QR channel. Settlement bank account, Customer Charge, Bank MDR, and Net Profit apply automatically.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {data.banglaQrMdrConfigs.map((cfg) => {
                  const isSel = activeQrCfg?.id === cfg.id;
                  const bk = data.bankAccounts.find((b) => b.id === cfg.settlementBankAccountId);
                  return (
                    <button
                      key={cfg.id}
                      type="button"
                      onClick={() => setSelectedQrChannelId(cfg.id)}
                      className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                        isSel ? 'border-teal-700 bg-teal-50' : 'border-slate-200 bg-white hover:border-slate-400'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">{cfg.channelName || cfg.label}</div>
                      <div className="mt-1 text-[11px] text-teal-800 font-semibold">
                        Pre-Linked Bank: {bk ? `${bk.bankName} (${bk.accountNumber.slice(-4)})` : 'Default Bank'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Charge {cfg.customerChargeValue}{cfg.customerChargeMode === 'percent' ? '%' : ' ৳'} · Bank MDR {cfg.bankMdrValue}{cfg.bankMdrMode === 'percent' ? '%' : ' ৳'}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label htmlFor="pos-bqr-amt" className="block font-medium text-slate-700">
                    Received Amount (BDT)
                  </label>
                  <input
                    id="pos-bqr-amt"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={qrAmount}
                    onChange={(e) => setQrAmount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pos-bqr-ref" className="block font-medium text-slate-700">
                    QR Slip / Reference
                  </label>
                  <input
                    id="pos-bqr-ref"
                    type="text"
                    value={qrRef}
                    onChange={(e) => setQrRef(e.target.value)}
                    placeholder="e.g., BQR-109 (auto if blank)"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs">
                <div>
                  <div className="text-[11px] text-slate-600">Customer Charge</div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums">
                    {formatBDT(qrSplitPreview.customerCharge)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-600">Bank MDR</div>
                  <div className="mt-0.5 font-mono font-bold text-amber-800 tabular-nums">
                    -{formatBDT(qrSplitPreview.bankMdr)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-teal-800 font-semibold">Net Profit</div>
                  <div className="mt-0.5 font-mono font-bold text-teal-800 tabular-nums">
                    +{formatBDT(qrSplitPreview.netProfit)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-600">Settles to {linkedQrBank?.bankName || 'Bank'}</div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums">
                    {formatBDT(qrSplitPreview.netBankSettlement)}
                  </div>
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                Record Received via {activeQrCfg?.channelName || 'Bangla QR'}
              </button>
            </form>
          )}

          {/* Held Carts Bar */}
          {data.heldCarts.length > 0 && (
            <div className="border-t border-slate-200 pt-4">
              <div className="text-xs font-semibold text-slate-700">Held Carts ({data.heldCarts.length})</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {data.heldCarts.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => handleResumeHold(h.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100 cursor-pointer"
                  >
                    <PlayCircle className="h-3.5 w-3.5" />
                    Resume: {h.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT PANE: Unified Multi-Mode Cart & Split Settlement */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Unified Checkout Cart</h2>
              <div className="text-xs text-slate-500">{cart.length} line(s) · Atomic Double-Entry Checkout</div>
            </div>
            <button
              type="button"
              disabled={cart.length === 0 || busy}
              onClick={handleHoldCart}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <PauseCircle className="h-3.5 w-3.5" />
              Hold Cart
            </button>
          </div>

          {/* Customer Selector + Live Dar / Due Status */}
          <div>
            <label htmlFor="pos-customer" className="block text-xs font-medium text-slate-700">
              Customer Profile (for Dar / Due & Receipt)
            </label>
            <select
              id="pos-customer"
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-teal-700 focus:outline-none"
            >
              <option value="">Walk-in Counter Customer</option>
              {data.customers.map((c) => {
                const net = computeCustomerNetBalance(c);
                const statusText =
                  net > 0 ? `Dar / Due ${formatBDT(net)}` : net < 0 ? `Advance ${formatBDT(Math.abs(net))}` : 'Settled';
                return (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone}) — {statusText}
                  </option>
                );
              })}
            </select>
            {selectedCustomer && (
              <div className="mt-1.5 flex flex-wrap items-center justify-between text-[11px] text-slate-600">
                <span>
                  Dar / Due: <strong className="font-mono text-red-700">{formatBDT(selectedCustomer.receivableDue)}</strong> · Advance:{' '}
                  <strong className="font-mono text-teal-800">{formatBDT(selectedCustomer.payableAdvance)}</strong>
                </span>
                <span className="font-mono">Limit {formatBDT(selectedCustomer.creditLimit)}</span>
              </div>
            )}
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto border-y border-slate-200">
            {cart.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Select products, services, Flexiload, MFS, or Bangla QR from the left panel to begin billing.
              </div>
            ) : (
              cart.map((line, idx) => (
                <div key={`${line.itemId}-${idx}`} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 truncate">{line.label}</div>
                    <div className="text-[11px] text-slate-500">
                      {line.lineType.replace('_', ' ')} · {formatBDT(line.unitPrice)}
                      {line.commissionOrFee ? ` · Comm ${formatBDT(line.commissionOrFee)}` : ''}
                      {line.extraTipAmount ? ` · Extra Tip +${formatBDT(line.extraTipAmount)}` : ''}
                      {line.campaignCommissionAmount ? ` · Campaign +${formatBDT(line.campaignCommissionAmount)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {line.lineType === 'product' && (
                      <>
                        <button
                          type="button"
                          aria-label={`Decrease quantity for ${line.label}`}
                          onClick={() => updateQty(idx, -1)}
                          className="h-6 w-6 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          -
                        </button>
                        <span className="w-6 text-center font-mono font-semibold tabular-nums">{line.qty}</span>
                        <button
                          type="button"
                          aria-label={`Increase quantity for ${line.label}`}
                          onClick={() => updateQty(idx, 1)}
                          className="h-6 w-6 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          +
                        </button>
                      </>
                    )}
                    <span className="w-20 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {formatBDT(line.unitPrice * line.qty + (line.extraTipAmount || 0))}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${line.label}`}
                      onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Effortless Fast Checkout: Subtotal, Flat/% Discount, Paid Amount & Live Due/Change Status */}
          <div className="space-y-2 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums font-medium">{formatBDT(totals.customerPayableSubtotal)}</span>
            </div>

            {/* Discount Box (Flat ৳ or Percentage %) */}
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="pos-disc" className="text-slate-600 font-medium">
                Discount Box
              </label>
              <div className="flex items-center gap-1">
                <div className="inline-flex rounded border border-slate-300 bg-slate-100 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDiscountType('flat')}
                    className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                      discountType === 'flat' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    ৳ Flat
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('percent')}
                    className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                      discountType === 'percent' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    %
                  </button>
                </div>
                <input
                  id="pos-disc"
                  type="number"
                  min="0"
                  step="0.01"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono tabular-nums"
                />
              </div>
            </div>

            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>Discount Applied</span>
                <span className="font-mono tabular-nums">-{formatBDT(totals.discountAmount)}</span>
              </div>
            )}
            {totals.vatAmount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Output VAT ({data.tenant.branding.vatRatePercent}%)</span>
                <span className="font-mono tabular-nums">{formatBDT(totals.vatAmount)}</span>
              </div>
            )}
            {(totals.earnedCommission > 0 || totals.incurredCharges > 0) && (
              <div className="flex justify-between text-teal-800">
                <span>MFS / Flexiload Commission</span>
                <span className="font-mono tabular-nums">
                  +{formatBDT(totals.earnedCommission)}
                  {totals.incurredCharges > 0 ? ` / -${formatBDT(totals.incurredCharges)}` : ''}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
              <span>Net Payable</span>
              <span className="font-mono tabular-nums">{formatBDT(totals.grandTotal)}</span>
            </div>
          </div>

          {/* Ultra-Fast Payment Selector (Defaults to Cash Drawer) */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">Payment Channel</span>
              <div className="inline-flex rounded-md bg-slate-200/80 p-0.5 text-[11px]">
                {(
                  [
                    { id: 'cash', label: 'Cash Drawer' },
                    { id: 'bank', label: 'Bank Account' },
                    { id: 'split', label: 'Split' },
                  ] as const
                ).map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(ch.id);
                      if (ch.id !== 'split') {
                        setPayBank('0');
                        setPayMfsQr('0');
                      }
                    }}
                    className={`px-2.5 py-1 rounded font-semibold cursor-pointer transition-colors ${
                      paymentMethod === ch.id ? 'bg-teal-700 text-white' : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Paid Amount Input + 1-Click Full Paid Button */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="pos-paid-amount" className="text-[11px] font-semibold text-slate-700">
                  Paid Amount ({paymentMethod === 'bank' ? 'Bank Account' : 'Cash Drawer'})
                </label>
                <button
                  type="button"
                  onClick={() => setPaidAmountInput(String(Math.max(0, roundMoney(totals.grandTotal - extraBankSplit - extraQrSplit - advanceAmt))))}
                  className="text-[11px] font-bold text-teal-700 hover:underline cursor-pointer"
                >
                  Full Paid ({formatBDT(totals.grandTotal)})
                </button>
              </div>
              <input
                id="pos-paid-amount"
                type="number"
                min="0"
                step="0.01"
                value={paidAmountInput === '' ? String(effectivePaidInput) : paidAmountInput}
                onChange={(e) => setPaidAmountInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-mono font-bold text-slate-900 tabular-nums focus:border-teal-700 focus:outline-none"
              />
            </div>

            {/* Live Due / Full Paid / Change Return Status Banner */}
            {totals.grandTotal > 0 && (
              <div
                data-testid="pos-payment-status"
                className={`rounded-lg border px-3 py-2 flex items-center justify-between font-semibold ${
                  computedDue > 0
                    ? 'border-rose-300 bg-rose-50 text-rose-800'
                    : computedChange > 0
                    ? 'border-teal-300 bg-teal-50 text-teal-900'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                }`}
              >
                {computedDue > 0 ? (
                  <>
                    <span>Due Amount (Credit)</span>
                    <span className="font-mono text-sm font-bold">{formatBDT(computedDue)}</span>
                  </>
                ) : computedChange > 0 ? (
                  <>
                    <span>Change Return · Due: ৳0.00</span>
                    <span className="font-mono text-sm font-bold">{formatBDT(computedChange)}</span>
                  </>
                ) : (
                  <>
                    <span>Due: ৳0.00 (Full Paid)</span>
                    <span className="font-mono text-xs font-bold">SETTLED</span>
                  </>
                )}
              </div>
            )}

            {(paymentMethod === 'bank' || paymentMethod === 'split') && data.bankAccounts.length > 0 && (
              <div>
                <label htmlFor="pos-bank-select" className="block text-[11px] text-slate-600">
                  Target Bank Account
                </label>
                <select
                  id="pos-bank-select"
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {data.bankAccounts.map((bk) => (
                    <option key={bk.id} value={bk.id}>
                      {bk.bankName} — {bk.accountNumber}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {paymentMethod === 'split' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="pay-bank" className="block text-[11px] text-slate-600">
                    Bank Portion (BDT)
                  </label>
                  <input
                    id="pay-bank"
                    type="number"
                    min="0"
                    step="0.01"
                    value={payBank}
                    onChange={(e) => setPayBank(e.target.value)}
                    className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pay-qr" className="block text-[11px] text-slate-600">
                    Bangla QR Portion
                  </label>
                  <input
                    id="pay-qr"
                    type="number"
                    min="0"
                    step="0.01"
                    value={payMfsQr}
                    onChange={(e) => setPayMfsQr(e.target.value)}
                    className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono tabular-nums"
                  />
                </div>
              </div>
            )}

            {selectedCustomer && selectedCustomer.payableAdvance > 0 && (
              <div>
                <label htmlFor="pay-adv" className="block text-[11px] text-teal-800 font-medium">
                  Apply Customer Advance (Available: {formatBDT(selectedCustomer.payableAdvance)})
                </label>
                <input
                  id="pay-adv"
                  type="number"
                  min="0"
                  max={selectedCustomer.payableAdvance}
                  value={payAdvance}
                  onChange={(e) => setPayAdvance(e.target.value)}
                  className="mt-0.5 w-full rounded border border-teal-300 bg-white px-2.5 py-1.5 font-mono tabular-nums"
                />
              </div>
            )}

            {creditLimitExceeded && (
              <div className="rounded-md border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-800 space-y-1.5">
                <div>
                  <strong>Credit Limit Alert:</strong> Projected Due ({formatBDT(projectedCustomerDue)}) exceeds{' '}
                  {selectedCustomer?.name}&apos;s limit of {formatBDT(selectedCustomer?.creditLimit || 0)}.
                </div>
                <label className="flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overrideCreditLimit}
                    onChange={(e) => setOverrideCreditLimit(e.target.checked)}
                  />
                  Override credit limit &amp; log approval request
                </label>
              </div>
            )}
          </div>

          {error && <p className="text-xs font-medium text-red-700">{error}</p>}

          <button
            type="button"
            disabled={busy || cart.length === 0}
            onClick={handleCheckout}
            className="w-full rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors disabled:opacity-40 cursor-pointer"
          >
            {busy
              ? 'Posting Atomic Transaction...'
              : computedDue > 0
              ? `Complete Sale (Paid ${formatBDT(totals.grandTotal - computedDue)} · Due ${formatBDT(computedDue)})`
              : `Complete Fast Cash Checkout · ${formatBDT(totals.grandTotal)}`}
          </button>
        </div>
      </div>

      {/* Printable / Shareable Thermal 80mm / 58mm / A4 Receipt Modal */}
      {receiptSale && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between no-print pb-3 border-b border-slate-200">
              <h2 id="receipt-modal-title" className="font-display text-base font-bold text-slate-900">
                Digital & Printable Receipt ({data.tenant.branding.printTemplate.replace('_', ' ')})
              </h2>
              <button
                type="button"
                aria-label="Close receipt modal"
                onClick={() => setReceiptSale(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="printable-receipt mt-4 space-y-3 text-xs">
              <div className="text-center border-b border-dashed border-slate-300 pb-3">
                <div className="font-display text-base font-bold text-slate-900">
                  {data.tenant.branding.businessName}
                </div>
                <div className="text-[11px] text-slate-600">{data.tenant.branding.address}</div>
                <div className="text-[11px] text-slate-500">{data.tenant.branding.phone}</div>
              </div>

              <div className="flex justify-between text-[11px] text-slate-600">
                <span>Invoice: <strong className="font-mono text-slate-900">{receiptSale.sale.invoiceNo}</strong></span>
                <span className="font-mono">{receiptSale.sale.createdAt.slice(0, 10)}</span>
              </div>
              <div className="text-[11px] text-slate-600">
                Customer: <strong className="text-slate-900">{receiptSale.sale.customerName}</strong>
              </div>

              <table className="w-full border-y border-dashed border-slate-300 text-[11px]">
                <thead>
                  <tr className="text-slate-500">
                    <th className="py-1.5 text-left font-medium">Item / Service</th>
                    <th className="py-1.5 text-right font-medium">Qty</th>
                    <th className="py-1.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {receiptSale.sale.lines.map((l, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 pr-2 text-slate-900">{l.label}</td>
                      <td className="py-1.5 text-right font-mono tabular-nums">{l.qty}</td>
                      <td className="py-1.5 text-right font-mono font-semibold tabular-nums">
                        {formatBDT(l.unitPrice * l.qty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Subtotal</span>
                  <span className="font-mono tabular-nums">{formatBDT(receiptSale.sale.subtotal)}</span>
                </div>
                {receiptSale.sale.discountAmount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Discount</span>
                    <span className="font-mono tabular-nums">-{formatBDT(receiptSale.sale.discountAmount)}</span>
                  </div>
                )}
                {receiptSale.sale.vatAmount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">VAT</span>
                    <span className="font-mono tabular-nums">{formatBDT(receiptSale.sale.vatAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm text-slate-900 pt-1 border-t border-slate-200">
                  <span>Grand Total</span>
                  <span className="font-mono tabular-nums">{formatBDT(receiptSale.sale.grandTotal)}</span>
                </div>
                <div className="pt-1 text-[11px] text-slate-600">
                  Paid: Cash {formatBDT(receiptSale.sale.payment.cash)}
                  {receiptSale.sale.payment.bankAmount > 0 ? ` · Bank ${formatBDT(receiptSale.sale.payment.bankAmount)}` : ''}
                  {receiptSale.sale.payment.mfsQrAmount > 0 ? ` · QR/MFS ${formatBDT(receiptSale.sale.payment.mfsQrAmount)}` : ''}
                  {receiptSale.sale.payment.dueAmount > 0 ? ` · Dena Due ${formatBDT(receiptSale.sale.payment.dueAmount)}` : ''}
                </div>
              </div>

              {receiptSale.voucher && (
                <div className="rounded bg-slate-50 p-2 text-[11px] text-slate-600 border border-slate-200">
                  Double-Entry Posted: <strong className="font-mono">{receiptSale.voucher.voucherNo}</strong> (Dr{' '}
                  {formatBDT(receiptSale.voucher.totalDebit)} = Cr {formatBDT(receiptSale.voucher.totalCredit)})
                </div>
              )}

              <p className="pt-2 text-center text-[11px] text-slate-500">{data.tenant.branding.receiptFooter}</p>
            </div>

            <div className="mt-5 flex items-center gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => handleCopyDigitalReceipt(receiptSale.sale)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" />
                {copiedShare ? 'Copied Summary' : 'Share Receipt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sales Return / Partial Refund Modal */}
      {returnTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="return-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <form onSubmit={handleSalesReturn} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 id="return-modal-title" className="font-display text-base font-bold text-slate-900">
                Sales Return / Refund ({returnTarget.invoiceNo})
              </h2>
              <button type="button" aria-label="Close return dialog" onClick={() => setReturnTarget(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Full refund ({formatBDT(returnTarget.grandTotal)}) restores product inventory and posts a balanced reversal journal voucher. Partial refund posts a Sales Return allowance voucher.
            </p>
            <div>
              <label htmlFor="ret-amt" className="block text-xs font-medium text-slate-700">
                Refund Amount (BDT)
              </label>
              <input
                id="ret-amt"
                type="number"
                step="0.01"
                min="1"
                max={returnTarget.grandTotal}
                required
                value={returnAmount}
                onChange={(e) => setReturnAmount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ret-reason" className="block text-xs font-medium text-slate-700">
                Reason
              </label>
              <input
                id="ret-reason"
                type="text"
                required
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReturnTarget(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer">
                Post Reversal Refund
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
