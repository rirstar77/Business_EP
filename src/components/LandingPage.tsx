import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Lock, ShieldCheck, X } from 'lucide-react';
import { apiRequest, formatBDT, type SessionInfo } from '../lib/api';
import type { BillingCycle, SubscriptionPackage } from '../shared/types';

interface LandingPageProps {
  onAuthenticated: (session: SessionInfo, openAdmin?: boolean) => void;
  onStartOnboarding: (packageId: string, cycle: BillingCycle, couponCode?: string) => void;
}

interface PublicPromo {
  code: string;
  type: 'percent' | 'flat';
  value: number;
  minAmount: number;
  referralPartner?: string;
}

export function LandingPage({ onAuthenticated, onStartOnboarding }: LandingPageProps) {
  const [packages, setPackages] = useState<SubscriptionPackage[]>([]);
  const [promos, setPromos] = useState<PublicPromo[]>([]);
  const [loadingPackages, setLoadingPackages] = useState(true);
  const [cycle, setCycle] = useState<'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    type: 'percent' | 'flat';
    value: number;
    referralPartner?: string;
  } | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<string | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ packages: SubscriptionPackage[]; activePromos: PublicPromo[] }>('/api/public/packages')
      .then((res) => {
        if (!active) return;
        setPackages(res.packages);
        setPromos(res.activePromos);
      })
      .catch(() => {
        if (active) setPackages([]);
      })
      .finally(() => {
        if (active) setLoadingPackages(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleValidateCoupon(e: React.FormEvent) {
    e.preventDefault();
    setCouponFeedback(null);
    if (!couponInput.trim()) return;
    try {
      const sampleAmount = packages[1]?.prices[cycle] || packages[0]?.prices[cycle] || 2000;
      const res = await apiRequest<{
        valid: boolean;
        coupon: { code: string; type: 'percent' | 'flat'; value: number; referralPartner?: string };
      }>('/api/public/validate-coupon', {
        method: 'POST',
        body: { code: couponInput.trim(), amount: sampleAmount },
      });
      setAppliedCoupon(res.coupon);
      setCouponFeedback(
        `Applied ${res.coupon.code} (${res.coupon.type === 'percent' ? `${res.coupon.value}% off` : `${formatBDT(res.coupon.value)} off`})${res.coupon.referralPartner ? ` · ${res.coupon.referralPartner}` : ''}`
      );
    } catch (err) {
      setAppliedCoupon(null);
      setCouponFeedback(err instanceof Error ? err.message : 'Invalid code');
    }
  }

  function computeDiscounted(price: number): number {
    if (!appliedCoupon) return price;
    if (appliedCoupon.type === 'percent') {
      return Math.max(0, Math.round(price - (price * appliedCoupon.value) / 100));
    }
    return Math.max(0, price - appliedCoupon.value);
  }

  async function handleDemoLaunch(preset: 'dhaka_owner' | 'dhaka_cashier' | 'ctg_owner' | 'super_admin') {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ session: SessionInfo }>('/api/auth/demo-session', {
        method: 'POST',
        body: { preset },
      });
      onAuthenticated(res.session, preset === 'super_admin');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start demo session');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleCredentialLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await apiRequest<{ session: SessionInfo }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      onAuthenticated(res.session, res.session.user.isSuperAdmin);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setAuthBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            KhataLedger
          </a>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#pricing" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            <a href="#architecture" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Architecture
            </a>
            <a href="#compliance" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Compliance
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Workspace
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="mx-auto max-w-[1280px] px-6 pt-14 pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between py-2">
              <div>
                <p className="text-xs font-medium text-teal-800 tracking-wide">
                  Multi-Tenant Business ERP · Bangladesh Retail, MFS & Accounting
                </p>
                <h1 className="mt-4 font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] [text-wrap:balance]">
                  One counter screen for retail, MFS floats, Dena-Pawna, and balanced books.
                </h1>
                <p className="mt-5 text-base leading-relaxed text-slate-600 max-w-xl">
                  KhataLedger unites single-screen POS billing, dynamic Flexiload, bKash, Nagad, Rocket, Upay, and Bangla QR slab commissions, unlimited bank accounts, and automated double-entry accounting inside strict tenant-isolated workspaces.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onStartOnboarding(packages[1]?.id || 'pkg_growth', 'trial', appliedCoupon?.code)}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Start 14-Day Free Trial
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDemoLaunch('dhaka_owner')}
                    disabled={authBusy}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Launch Live Retail Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDemoLaunch('super_admin')}
                    disabled={authBusy}
                    className="text-sm font-medium text-teal-800 hover:text-teal-900 underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Super Admin Control Plane
                  </button>
                </div>
              </div>

              <div className="mt-10 border-t border-slate-200 pt-6 grid grid-cols-3 gap-6">
                <div>
                  <div className="font-mono text-xl font-semibold text-slate-900 tabular-nums">100%</div>
                  <div className="mt-1 text-xs text-slate-500">Debit = Credit posting check</div>
                </div>
                <div>
                  <div className="font-mono text-xl font-semibold text-slate-900 tabular-nums">4 Modes</div>
                  <div className="mt-1 text-xs text-slate-500">Slab, combo, flat % & fee</div>
                </div>
                <div>
                  <div className="font-mono text-xl font-semibold text-slate-900 tabular-nums">0 Hard Deletes</div>
                  <div className="mt-1 text-xs text-slate-500">Audited reversal vouchers</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[340px] overflow-hidden rounded-xl border border-slate-200 bg-slate-200">
                <img
                  src="/src/assets/images/hero_erp_commerce_1795709592918.jpg"
                  alt="Modern Dhaka retail checkout counter with POS terminal, thermal receipt printer, and Bangla QR standee"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* 4-column operational proof strip below hero split */}
          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Unified Single-Screen POS</div>
              <div className="mt-1.5 text-sm font-semibold text-slate-900">Products + Services + MFS + QR</div>
              <p className="mt-1 text-xs text-slate-600">Mix retail SKUs, repair jobs, Flexiload, and bKash/Nagad on one receipt with split payments.</p>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Dynamic MFS & QR Engine</div>
              <div className="mt-1.5 text-sm font-semibold text-slate-900">Real-Time Float & Slab Rules</div>
              <p className="mt-1 text-xs text-slate-600">Configure SIM/wallet mappings, daily limits, earned commissions, and Bangla QR MDR charges.</p>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Explicit Dena-Pawna Khata</div>
              <div className="mt-1.5 text-sm font-semibold text-slate-900">Receivable vs Advance Ledgers</div>
              <p className="mt-1 text-xs text-slate-600">Track customer dues separately from advances with 30/60/90-day aging and credit-limit alerts.</p>
            </div>
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Double-Entry Accounting</div>
              <div className="mt-1.5 text-sm font-semibold text-slate-900">Live Trial Balance & P&L</div>
              <p className="mt-1 text-xs text-slate-600">Every checkout, bank transfer, stock write-down, and expense posts balanced COA vouchers instantly.</p>
            </div>
          </div>
        </section>

        {/* Capabilities Asymmetric Bento */}
        <section id="capabilities" className="border-t border-slate-200 bg-white py-16">
          <div className="mx-auto max-w-[1280px] px-6">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-teal-800">Core Modules</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                Built for how multi-service retail counters actually settle cash and digital floats.
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 border border-slate-200 rounded-xl overflow-hidden bg-slate-50 flex flex-col">
                <div className="p-6">
                  <div className="text-xs font-medium text-slate-500">01. Single-Screen Multi-Mode POS</div>
                  <h3 className="mt-2 font-display text-xl font-semibold text-slate-900">
                    Bill retail goods, technician jobs, Flexiload, and MFS in one atomic checkout
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Cashiers never switch tabs between retail billing and telecom agent sheets. Split any checkout across Cash, Dynamic Bank Accounts, Bangla QR, and Customer Dena (Due) with instant 80mm/58mm thermal or A4 receipts and quick PIN screen lock.
                  </p>
                </div>
                <div className="mt-auto h-64 border-t border-slate-200 bg-slate-200">
                  <img
                    src="/src/assets/images/feature_pos_terminal_1795709589149.jpg"
                    alt="POS tablet terminal with thermal printer and QR payment stand"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>

              <div className="lg:col-span-5 border border-slate-200 rounded-xl overflow-hidden bg-slate-50 flex flex-col">
                <div className="p-6">
                  <div className="text-xs font-medium text-slate-500">02. Automated Double-Entry General Ledger</div>
                  <h3 className="mt-2 font-display text-xl font-semibold text-slate-900">
                    Continuous Trial Balance, Profit & Loss, and Balance Sheet integrity
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Every tenant gets an auto-seeded hierarchical Chart of Accounts. Sales, COGS, VAT, MFS commissions, Bangla QR charges, bank transfers, and shift Z-report variances post balanced vouchers automatically—with fiscal period locking and safe reversal entries.
                  </p>
                </div>
                <div className="mt-auto h-64 border-t border-slate-200 bg-slate-200">
                  <img
                    src="/src/assets/images/feature_ledger_desk_1795709594019.jpg"
                    alt="Financial controller desk with printed balance sheet and laptop"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Dynamic Packages Section (fetched from DB) */}
        <section id="pricing" className="border-t border-slate-200 bg-slate-50 py-16">
          <div className="mx-auto max-w-[1280px] px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div>
                <p className="text-xs font-medium text-teal-800">Dynamic Subscription Packages</p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900">
                  Live plans governed by the Super Admin control plane.
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Plans, quotas, feature flags, and promo discounts load directly from the database—zero hardcoded tiers.
                </p>
              </div>

              {/* Billing cycle segmented control */}
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 self-start">
                {(['monthly', 'quarterly', 'yearly'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setCycle(opt)}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      cycle === opt
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt === 'yearly' ? 'Yearly (2 mo free)' : opt}
                  </button>
                ))}
              </div>
            </div>

            {/* Coupon / Referral Redemption Bar */}
            <form
              onSubmit={handleValidateCoupon}
              className="mt-6 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-slate-200 bg-white p-4"
            >
              <label htmlFor="promo-code-input" className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                Promo or Referral Code
              </label>
              <input
                id="promo-code-input"
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder={promos.length > 0 ? `Try ${promos.map((p) => p.code).join(' or ')}` : 'Enter promo code'}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Apply Code
              </button>
              {appliedCoupon && (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponInput('');
                    setCouponFeedback(null);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                >
                  Clear
                </button>
              )}
              {couponFeedback && (
                <span className={`text-xs font-medium ${appliedCoupon ? 'text-teal-800' : 'text-red-700'}`}>
                  {couponFeedback}
                </span>
              )}
            </form>

            {/* Dynamic Package Cards */}
            {loadingPackages ? (
              <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-80 rounded-xl border border-slate-200 bg-white p-6 animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
                {packages.map((pkg, idx) => {
                  const rawPrice = pkg.prices[cycle];
                  const netPrice = computeDiscounted(rawPrice);
                  const isHighlighted = idx === 1;
                  return (
                    <div
                      key={pkg.id}
                      className={`flex flex-col justify-between rounded-xl border bg-white p-6 ${
                        isHighlighted ? 'border-teal-700 ring-1 ring-teal-700/20' : 'border-slate-200'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span>{pkg.audience}</span>
                          <span>{pkg.trialDays}d trial</span>
                        </div>
                        <h3 className="mt-2 font-display text-xl font-bold text-slate-900">{pkg.name}</h3>
                        <p className="mt-1.5 text-sm text-slate-600">{pkg.description}</p>

                        <div className="mt-5 flex items-baseline gap-2">
                          <span className="font-mono text-3xl font-bold text-slate-900 tabular-nums">
                            {formatBDT(netPrice)}
                          </span>
                          {appliedCoupon && netPrice < rawPrice && (
                            <span className="font-mono text-sm text-slate-400 line-through tabular-nums">
                              {formatBDT(rawPrice)}
                            </span>
                          )}
                          <span className="text-xs text-slate-500">/ {cycle}</span>
                        </div>

                        <dl className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 text-xs">
                          <div className="flex items-center justify-between">
                            <dt className="text-slate-500">Team users</dt>
                            <dd className="font-mono font-semibold text-slate-900 tabular-nums">Up to {pkg.quotas.maxUsers}</dd>
                          </div>
                          <div className="flex items-center justify-between">
                            <dt className="text-slate-500">Branches (branchId)</dt>
                            <dd className="font-mono font-semibold text-slate-900 tabular-nums">Up to {pkg.quotas.maxBranches}</dd>
                          </div>
                          <div className="flex items-center justify-between">
                            <dt className="text-slate-500">Monthly transactions</dt>
                            <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                              {pkg.quotas.maxMonthlyTransactions.toLocaleString()}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between">
                            <dt className="text-slate-500">Catalog products</dt>
                            <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                              {pkg.quotas.maxProducts.toLocaleString()}
                            </dd>
                          </div>
                        </dl>

                        <ul className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-700">
                          <li className="flex items-center gap-2">
                            <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                            <span>Unified POS, Flexiload, MFS & Bangla QR</span>
                          </li>
                          <li className="flex items-center gap-2">
                            <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                            <span>Customer Dena-Pawna & Double-Entry COA</span>
                          </li>
                          <li className="flex items-center gap-2">
                            <Check className={`h-3.5 w-3.5 shrink-0 ${pkg.features.multiBranch ? 'text-teal-700' : 'text-slate-300'}`} />
                            <span className={pkg.features.multiBranch ? '' : 'text-slate-400'}>
                              Multi-branch isolation & consolidated books
                            </span>
                          </li>
                          <li className="flex items-center gap-2">
                            <Check className={`h-3.5 w-3.5 shrink-0 ${pkg.features.apiWebhooks ? 'text-teal-700' : 'text-slate-300'}`} />
                            <span className={pkg.features.apiWebhooks ? '' : 'text-slate-400'}>
                              White-label receipts, API keys & webhooks
                            </span>
                          </li>
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => onStartOnboarding(pkg.id, cycle, appliedCoupon?.code)}
                        className={`mt-6 w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          isHighlighted
                            ? 'bg-teal-700 text-white hover:bg-teal-800'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        Start with {pkg.name}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Architecture & Compliance Section */}
        <section id="architecture" className="border-t border-slate-200 bg-white py-16">
          <div className="mx-auto max-w-[1280px] px-6 grid grid-cols-1 lg:grid-cols-2 gap-12">
            <div>
              <p className="text-xs font-medium text-teal-800">Engineering Architecture</p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900">
                Strict multi-tenant isolation & ACID transaction boundaries.
              </h2>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                Every operational collection is indexed and filtered by <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">tenantId</code> and <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">branchId</code>. Checkout, settlement, purchase, and bank mutations run inside atomic multi-document transactions so inventory, floats, customer khata, and double-entry vouchers either commit together or roll back completely.
              </p>
            </div>
            <div id="compliance" className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="border border-slate-200 rounded-xl p-5 bg-slate-50">
                <ShieldCheck className="h-5 w-5 text-teal-700" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">Immutable Reversals</h3>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  Financial vouchers cannot be hard-deleted. Corrections post offsetting reversal entries with full actor, branch, and before/after audit diffs.
                </p>
              </div>
              <div className="border border-slate-200 rounded-xl p-5 bg-slate-50">
                <Lock className="h-5 w-5 text-teal-700" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">Fiscal Locks & RBAC</h3>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                  Lock closed monthly periods against backdated edits, enforce custom cashier vs controller roles, and audit every Super Admin support session.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-slate-50 py-10">
        <div className="mx-auto max-w-[1280px] px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="font-display font-semibold text-slate-800">KhataLedger ERP</div>
          <div>Multi-Tenant Retail, MFS, Dena-Pawna & Double-Entry Accounting Platform · BDT Native</div>
        </div>
      </footer>

      {/* Sign-In & Instant Workspace Selector Modal */}
      {authModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 id="auth-modal-title" className="font-display text-lg font-bold text-slate-900">
                Sign in to KhataLedger Workspace
              </h2>
              <button
                type="button"
                aria-label="Close sign in dialog"
                onClick={() => setAuthModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5">
              <div className="text-xs font-semibold text-slate-500">Instant Demo Workspaces (Strict Tenant Isolation)</div>
              <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => handleDemoLaunch('dhaka_owner')}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-teal-700 hover:bg-teal-50/40 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-semibold text-slate-900">Dhaka Electronics Hub</div>
                  <div className="text-xs text-slate-500">Owner · Multi-Branch & Full COA</div>
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => handleDemoLaunch('dhaka_cashier')}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-teal-700 hover:bg-teal-50/40 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-semibold text-slate-900">Dhaka Counter Cashier</div>
                  <div className="text-xs text-slate-500">RBAC Restricted Cashier Role</div>
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => handleDemoLaunch('ctg_owner')}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-teal-700 hover:bg-teal-50/40 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-semibold text-slate-900">Chittagong Telecom Mart</div>
                  <div className="text-xs text-slate-500">Isolated Tenant #2 (Trial)</div>
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => handleDemoLaunch('super_admin')}
                  className="rounded-lg border border-slate-900 bg-slate-900 p-3 text-left text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <div className="text-sm font-semibold">SaaS Super Admin</div>
                  <div className="text-xs text-slate-300">Packages, Tenants & Impersonation</div>
                </button>
              </div>
            </div>

            <form onSubmit={handleCredentialLogin} className="mt-6 space-y-3 border-t border-slate-200 pt-5">
              <div className="text-xs font-semibold text-slate-500">Or Sign In with Tenant Credentials</div>
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-slate-700">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@dhakahub.bd"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-700">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
                />
              </div>
              {authError && <p className="text-xs font-medium text-red-700">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
              >
                {authBusy ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
