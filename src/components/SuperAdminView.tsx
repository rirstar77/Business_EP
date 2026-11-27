import React, { useEffect, useState } from 'react';
import { Eye, Plus, Shield } from 'lucide-react';
import { apiRequest, formatBDT, type AdminOverviewPayload, type SessionInfo } from '../lib/api';
import type { TenantStatus } from '../shared/types';

interface SuperAdminViewProps {
  onImpersonated: (session: SessionInfo) => void;
}

export function SuperAdminView({ onImpersonated }: SuperAdminViewProps) {
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Dynamic Package state
  const [pkgName, setPkgName] = useState('');
  const [pkgAudience, setPkgAudience] = useState('For regional wholesale & agency desks');
  const [pkgMonthly, setPkgMonthly] = useState('4990');
  const [pkgQuarterly, setPkgQuarterly] = useState('13900');
  const [pkgYearly, setPkgYearly] = useState('49900');
  const [pkgUsers, setPkgUsers] = useState('25');
  const [pkgBranches, setPkgBranches] = useState('10');

  // Create Coupon state
  const [cpnCode, setCpnCode] = useState('');
  const [cpnType, setCpnType] = useState<'percent' | 'flat'>('percent');
  const [cpnValue, setCpnValue] = useState('15');
  const [cpnPartner, setCpnPartner] = useState('');

  async function loadOverview() {
    setLoading(true);
    try {
      const res = await apiRequest<AdminOverviewPayload>('/api/admin/overview');
      setOverview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load control plane');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function handleTenantStatus(tenantId: string, status: TenantStatus) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/admin/tenants/${tenantId}/status`, { method: 'PATCH', body: { status } });
      setNotice(`Updated tenant status to ${status}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status change failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleImpersonate(tenantId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ session: SessionInfo }>('/api/admin/impersonate', {
        method: 'POST',
        body: { tenantId },
      });
      onImpersonated(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impersonation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePackage(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/admin/packages', {
        method: 'POST',
        body: {
          name: pkgName,
          audience: pkgAudience,
          monthlyPrice: Number(pkgMonthly) || 2490,
          quarterlyPrice: Number(pkgQuarterly) || 6990,
          yearlyPrice: Number(pkgYearly) || 24900,
          maxUsers: Number(pkgUsers) || 10,
          maxBranches: Number(pkgBranches) || 5,
          multiBranch: true,
          apiWebhooks: true,
          whiteLabelBranding: true,
        },
      });
      setPkgName('');
      setNotice('Dynamic SaaS package created — now live on the public landing page.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Package creation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePackageStatus(pkgId: string, current: string) {
    setBusy(true);
    try {
      const next = current === 'active' ? 'inactive' : 'active';
      await apiRequest(`/api/admin/packages/${pkgId}`, { method: 'PATCH', body: { status: next } });
      setNotice(`Package status set to ${next}.`);
      await loadOverview();
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCoupon(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/admin/coupons', {
        method: 'POST',
        body: { code: cpnCode, type: cpnType, value: Number(cpnValue) || 10, referralPartner: cpnPartner },
      });
      setCpnCode('');
      setCpnPartner('');
      setNotice('Promo / referral code created and activated.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Coupon failed');
    } finally {
      setBusy(false);
    }
  }

  if (loading || !overview) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading SaaS Super Admin Control Plane...</div>;
  }

  const totalMrr = overview.billingInvoices.reduce((s, inv) => s + inv.netAmount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-800">
            <Shield className="h-4 w-4" />
            Platform Governance
          </div>
          <h1 className="mt-1 font-display text-xl font-bold text-slate-900">SaaS Super Admin Control Plane</h1>
          <p className="text-xs text-slate-600">
            Manage isolated tenants, dynamic subscription packages, quotas, promo coupons, and audited support impersonation.
          </p>
        </div>
      </div>

      {/* Platform KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Isolated Tenants</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{overview.tenants.length}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active Dynamic Packages</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {overview.packages.filter((p) => p.status === 'active').length} / {overview.packages.length}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active Coupons & Referrals</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">{overview.coupons.length}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Billed SaaS Revenue</div>
          <div className="mt-1 font-mono text-lg font-bold text-teal-800 tabular-nums">{formatBDT(totalMrr)}</div>
        </div>
      </div>

      {notice && <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">{notice}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">{error}</div>}

      {/* Tenant Lifecycle & Audited Support Impersonation */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
          Tenant Lifecycle Management & Audited Support Impersonation
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-5 py-2.5 font-medium">Tenant / Slug</th>
                <th className="px-4 py-2.5 font-medium">Package / Billing</th>
                <th className="px-4 py-2.5 font-medium">Usage</th>
                <th className="px-4 py-2.5 font-medium">Lifecycle Status</th>
                <th className="px-5 py-2.5 font-medium text-right">Support Impersonation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overview.tenants.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3">
                    <div className="font-semibold text-slate-900">{t.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{t.slug}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {t.packageName} · <span className="capitalize">{t.billingCycle}</span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600 tabular-nums">
                    {t.branchCount} br · {t.userCount} usr · {t.voucherCount} JV
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Lifecycle status for ${t.name}`}
                      value={t.status}
                      onChange={(e) => handleTenantStatus(t.id, e.target.value as TenantStatus)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold capitalize"
                    >
                      <option value="active">Active</option>
                      <option value="trial">Trial</option>
                      <option value="grace">Grace Period</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleImpersonate(t.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Impersonate Workspace
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dynamic Packages CRUD + Coupons CRUD */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Dynamic Subscription Packages (Synced Live to Public Landing)
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {overview.packages.map((p) => (
                <div key={p.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {p.name} · <span className={p.status === 'active' ? 'text-teal-800' : 'text-slate-400'}>{p.status}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {formatBDT(p.prices.monthly)}/mo · {formatBDT(p.prices.yearly)}/yr · {p.quotas.maxUsers} {p.quotas.maxUsers === 1 ? 'user' : 'users'} · {p.quotas.maxBranches} {p.quotas.maxBranches === 1 ? 'branch' : 'branches'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTogglePackageStatus(p.id, p.status)}
                    className="rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    {p.status === 'active' ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleCreatePackage} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
              <Plus className="h-4 w-4 text-teal-700" />
              Create New Dynamic Package
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="col-span-2 sm:col-span-3">
                <label htmlFor="pkg-name" className="block font-medium text-slate-700">Package Name</label>
                <input id="pkg-name" type="text" required value={pkgName} onChange={(e) => setPkgName(e.target.value)} placeholder="e.g., Dealer Pro Multi-Branch" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label htmlFor="pkg-mo" className="block font-medium text-slate-700">Monthly (BDT)</label>
                <input id="pkg-mo" type="number" required value={pkgMonthly} onChange={(e) => setPkgMonthly(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label htmlFor="pkg-qt" className="block font-medium text-slate-700">Quarterly (BDT)</label>
                <input id="pkg-qt" type="number" required value={pkgQuarterly} onChange={(e) => setPkgQuarterly(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label htmlFor="pkg-yr" className="block font-medium text-slate-700">Yearly (BDT)</label>
                <input id="pkg-yr" type="number" required value={pkgYearly} onChange={(e) => setPkgYearly(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label htmlFor="pkg-usr" className="block font-medium text-slate-700">Max Users</label>
                <input id="pkg-usr" type="number" required value={pkgUsers} onChange={(e) => setPkgUsers(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label htmlFor="pkg-br" className="block font-medium text-slate-700">Max Branches</label>
                <input id="pkg-br" type="number" required value={pkgBranches} onChange={(e) => setPkgBranches(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div className="flex items-end">
                <button type="submit" disabled={busy} className="w-full rounded-lg bg-teal-700 py-2 font-semibold text-white hover:bg-teal-800 cursor-pointer">
                  Publish Package
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Coupons & Referrals */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
              Promo Codes & Referral Programs
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {overview.coupons.map((c) => (
                <div key={c.id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <div className="font-mono font-bold text-slate-900">{c.code}</div>
                    <div className="text-[11px] text-slate-500">
                      {c.type === 'percent' ? `${c.value}% off` : `${formatBDT(c.value)} off`} · Used {c.usedCount}/{c.maxUses}
                      {c.referralPartner ? ` · ${c.referralPartner}` : ''}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">Exp {c.expiresAt}</span>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleCreateCoupon} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <h2 className="font-display text-sm font-bold text-slate-900">Create Promo / Referral Code</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cpn-code" className="block font-medium text-slate-700">Code</label>
                <input id="cpn-code" type="text" required value={cpnCode} onChange={(e) => setCpnCode(e.target.value)} placeholder="EID2026" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase" />
              </div>
              <div>
                <label htmlFor="cpn-type" className="block font-medium text-slate-700">Discount Type</label>
                <select id="cpn-type" value={cpnType} onChange={(e) => setCpnType(e.target.value as 'percent' | 'flat')} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="percent">Percentage (%)</option>
                  <option value="flat">Flat Amount (BDT)</option>
                </select>
              </div>
              <div>
                <label htmlFor="cpn-val" className="block font-medium text-slate-700">Value</label>
                <input id="cpn-val" type="number" min="1" required value={cpnValue} onChange={(e) => setCpnValue(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label htmlFor="cpn-partner" className="block font-medium text-slate-700">Referral Partner</label>
                <input id="cpn-partner" type="text" value={cpnPartner} onChange={(e) => setCpnPartner(e.target.value)} placeholder="Optional partner" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-slate-900 py-2 font-semibold text-white cursor-pointer">
              Create Promo Code
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
