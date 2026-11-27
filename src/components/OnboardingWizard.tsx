import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { apiRequest, formatBDT, type SessionInfo } from '../lib/api';
import type { BillingCycle, SubscriptionPackage } from '../shared/types';

interface OnboardingWizardProps {
  packages: SubscriptionPackage[];
  initialPackageId: string;
  initialCycle: BillingCycle;
  initialCoupon?: string;
  onClose: () => void;
  onComplete: (session: SessionInfo) => void;
}

export function OnboardingWizard({
  packages,
  initialPackageId,
  initialCycle,
  initialCoupon = '',
  onClose,
  onComplete,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('+880 17');
  const [address, setAddress] = useState('Dhanmondi, Dhaka');
  const [packageId, setPackageId] = useState(initialPackageId || packages[0]?.id || 'pkg_growth');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(initialCycle);
  const [couponCode, setCouponCode] = useState(initialCoupon);
  const [referralCode, setReferralCode] = useState('');

  // Opening Balances & Migration
  const [openingCash, setOpeningCash] = useState('50000');
  const [bankName, setBankName] = useState('The City Bank PLC');
  const [openingBank, setOpeningBank] = useState('150000');
  const [openingMfsFloat, setOpeningMfsFloat] = useState('75000');

  const [openingCustomerName, setOpeningCustomerName] = useState('');
  const [openingCustomerDena, setOpeningCustomerDena] = useState('0');
  const [openingSupplierName, setOpeningSupplierName] = useState('');
  const [openingSupplierPayable, setOpeningSupplierPayable] = useState('0');
  const [initialProductName, setInitialProductName] = useState('');
  const [initialProductQty, setInitialProductQty] = useState('10');
  const [initialProductCost, setInitialProductCost] = useState('1200');
  const [initialProductSell, setInitialProductSell] = useState('1650');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cashNum = Number(openingCash) || 0;
  const bankNum = Number(openingBank) || 0;
  const mfsNum = Number(openingMfsFloat) || 0;
  const custDenaNum = openingCustomerName.trim() ? Number(openingCustomerDena) || 0 : 0;
  const supPayNum = openingSupplierName.trim() ? Number(openingSupplierPayable) || 0 : 0;
  const invVal = initialProductName.trim()
    ? (Number(initialProductQty) || 0) * (Number(initialProductCost) || 0)
    : 0;
  const totalAssets = cashNum + bankNum + mfsNum + custDenaNum + invVal;
  const openingEquity = totalAssets - supPayNum;

  async function handleFinish(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ session: SessionInfo }>('/api/public/onboard', {
        method: 'POST',
        body: {
          businessName,
          ownerName,
          email,
          password,
          phone,
          address,
          packageId,
          billingCycle,
          couponCode,
          referralCode,
          openingCash: cashNum,
          bankName,
          openingBank: bankNum,
          openingMfsFloat: mfsNum,
          openingCustomerName,
          openingCustomerDena: custDenaNum,
          openingSupplierName,
          openingSupplierPayable: supPayNum,
          initialProductName,
          initialProductQty: Number(initialProductQty) || 0,
          initialProductCost: Number(initialProductCost) || 0,
          initialProductSell: Number(initialProductSell) || 0,
        },
      });
      onComplete(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
    >
      <div className="my-8 w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="text-xs font-medium text-teal-800">
              Guided Tenant Onboarding · Step {step} of 3
            </div>
            <h2 id="onboarding-title" className="mt-1 font-display text-xl font-bold text-slate-900">
              Create Isolated Tenant & Opening Balances
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close onboarding wizard"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleFinish} className="mt-5 space-y-5">
          {step === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="ob-biz" className="block text-xs font-medium text-slate-700">
                  Business / Shop Name
                </label>
                <input
                  id="ob-biz"
                  type="text"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g., Sylhet Digital Telecom & Retail"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ob-owner" className="block text-xs font-medium text-slate-700">
                  Owner Full Name
                </label>
                <input
                  id="ob-owner"
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="e.g., Ashraful Karim"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ob-phone" className="block text-xs font-medium text-slate-700">
                  Business Phone
                </label>
                <input
                  id="ob-phone"
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ob-email" className="block text-xs font-medium text-slate-700">
                  Owner Login Email
                </label>
                <input
                  id="ob-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@sylhetdigital.bd"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ob-pass" className="block text-xs font-medium text-slate-700">
                  Password (min 6 chars)
                </label>
                <input
                  id="ob-pass"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ob-pkg" className="block text-xs font-medium text-slate-700">
                  Subscription Package
                </label>
                <select
                  id="ob-pkg"
                  value={packageId}
                  onChange={(e) => setPackageId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-teal-700 focus:outline-none"
                >
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatBDT(p.prices.monthly)}/mo
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ob-cycle" className="block text-xs font-medium text-slate-700">
                  Billing Cycle
                </label>
                <select
                  id="ob-cycle"
                  value={billingCycle}
                  onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-teal-700 focus:outline-none"
                >
                  <option value="trial">14-Day Free Trial (৳0 today)</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
              <div>
                <label htmlFor="ob-coupon" className="block text-xs font-medium text-slate-700">
                  Promo Code (Optional)
                </label>
                <input
                  id="ob-coupon"
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="LAUNCH20"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ob-ref" className="block text-xs font-medium text-slate-700">
                  Referral Partner Code (Optional)
                </label>
                <input
                  id="ob-ref"
                  type="text"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value)}
                  placeholder="SME-DHK-01"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600">
                Enter your starting liquid floats in BDT (৳). KhataLedger will automatically seed a full 25-account Chart of Accounts and post a balanced Double-Entry Opening Voucher.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ob-cash" className="block text-xs font-medium text-slate-700">
                    Opening Cash Drawer (BDT)
                  </label>
                  <input
                    id="ob-cash"
                    type="number"
                    min="0"
                    value={openingCash}
                    onChange={(e) => setOpeningCash(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ob-mfs" className="block text-xs font-medium text-slate-700">
                    Opening MFS / Flexiload Float (BDT)
                  </label>
                  <input
                    id="ob-mfs"
                    type="number"
                    min="0"
                    value={openingMfsFloat}
                    onChange={(e) => setOpeningMfsFloat(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ob-bank-name" className="block text-xs font-medium text-slate-700">
                    Primary Dynamic Bank Name
                  </label>
                  <input
                    id="ob-bank-name"
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ob-bank-bal" className="block text-xs font-medium text-slate-700">
                    Opening Bank Balance (BDT)
                  </label>
                  <input
                    id="ob-bank-bal"
                    type="number"
                    min="0"
                    value={openingBank}
                    onChange={(e) => setOpeningBank(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ob-addr" className="block text-xs font-medium text-slate-700">
                    Main Branch Address
                  </label>
                  <input
                    id="ob-addr"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600">
                Optional: migrate an opening Customer Dena (receivable), Supplier Payable, and first Catalog SKU right into your Opening Balance Sheet.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ob-cust-name" className="block text-xs font-medium text-slate-700">
                    Opening Customer Name (Optional)
                  </label>
                  <input
                    id="ob-cust-name"
                    type="text"
                    value={openingCustomerName}
                    onChange={(e) => setOpeningCustomerName(e.target.value)}
                    placeholder="e.g., Karim Enterprise"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ob-cust-dena" className="block text-xs font-medium text-slate-700">
                    Opening Customer Dena / Due (BDT)
                  </label>
                  <input
                    id="ob-cust-dena"
                    type="number"
                    min="0"
                    value={openingCustomerDena}
                    onChange={(e) => setOpeningCustomerDena(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ob-sup-name" className="block text-xs font-medium text-slate-700">
                    Opening Supplier Name (Optional)
                  </label>
                  <input
                    id="ob-sup-name"
                    type="text"
                    value={openingSupplierName}
                    onChange={(e) => setOpeningSupplierName(e.target.value)}
                    placeholder="e.g., Metro Distributors"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ob-sup-pay" className="block text-xs font-medium text-slate-700">
                    Opening Supplier Payable (BDT)
                  </label>
                  <input
                    id="ob-sup-pay"
                    type="number"
                    min="0"
                    value={openingSupplierPayable}
                    onChange={(e) => setOpeningSupplierPayable(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                  <div className="sm:col-span-2">
                    <label htmlFor="ob-prod-name" className="block text-xs font-medium text-slate-700">
                      Initial Product SKU (Optional)
                    </label>
                    <input
                      id="ob-prod-name"
                      type="text"
                      value={initialProductName}
                      onChange={(e) => setInitialProductName(e.target.value)}
                      placeholder="e.g., Xiaomi 20W Charger"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ob-prod-qty" className="block text-xs font-medium text-slate-700">
                      Qty
                    </label>
                    <input
                      id="ob-prod-qty"
                      type="number"
                      min="0"
                      value={initialProductQty}
                      onChange={(e) => setInitialProductQty(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ob-prod-cost" className="block text-xs font-medium text-slate-700">
                      Unit Cost / Sell
                    </label>
                    <div className="mt-1 flex gap-1">
                      <input
                        id="ob-prod-cost"
                        type="number"
                        min="0"
                        value={initialProductCost}
                        onChange={(e) => setInitialProductCost(e.target.value)}
                        aria-label="Unit Cost"
                        className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono tabular-nums"
                      />
                      <input
                        type="number"
                        min="0"
                        value={initialProductSell}
                        onChange={(e) => setInitialProductSell(e.target.value)}
                        aria-label="Selling Price"
                        className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Balanced Opening Double-Entry Preview */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="font-semibold text-slate-900">Opening Balance Sheet Equation Preview</div>
                <div className="mt-2 grid grid-cols-3 gap-4 font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500 font-sans">Total Assets (Dr)</div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-900">{formatBDT(totalAssets)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">Liabilities (Cr)</div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-900">{formatBDT(supPayNum)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">Opening Equity (Cr)</div>
                    <div className="mt-0.5 text-sm font-semibold text-teal-800">{formatBDT(openingEquity)}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && <p className="text-xs font-medium text-red-700">{error}</p>}

          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            ) : (
              <span className="text-xs text-slate-500">Default Cashier PIN: 1234</span>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={() => {
                  if (step === 1 && (!businessName.trim() || !ownerName.trim() || !email.trim() || password.length < 6)) {
                    setError('Complete business name, owner name, valid email, and password (6+ chars).');
                    return;
                  }
                  setError(null);
                  setStep((s) => (s === 1 ? 2 : 3));
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Continue
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                {busy ? 'Provisioning Tenant...' : 'Launch Isolated Workspace'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
