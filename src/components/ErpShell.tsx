import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Building2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FileBarChart2,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Truck,
  UserCog,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import type { ErpBootstrapPayload, SessionInfo } from '../lib/api';
import {
  findNavPathLabel,
  SIDEBAR_NAVIGATION_TREE,
  type NavParentItem,
} from '../config/navigationTree';
import { APP_LABELS } from '../config/labels';
import { resolveEffectiveTenantFeatures } from '../shared/commissionEngine';
import type { PackageFeatureFlags } from '../shared/types';

function isNavItemEnabledByFeatures(
  parentId: string,
  childId: string,
  features: Required<PackageFeatureFlags> | null
): boolean {
  if (!features) return true;
  if (parentId === 'nav_products') return features.products;
  if (parentId === 'nav_services') return features.services;
  if (parentId === 'nav_pos') return features.unifiedPos;
  if (parentId === 'nav_credit' && childId !== 'credit_txns') return features.denaPawnaLedger;
  if (parentId === 'nav_branches') return features.multiBranch;
  if (parentId === 'nav_telecom') {
    if (childId.startsWith('flx_')) return features.flexiload;
    if (childId === 'mfs_svc' || childId === 'mfs_refill') return features.mfs;
    if (childId === 'mfs_bqr') return features.banglaQr;
    if (childId === 'mfs_recon') return features.mfs || features.banglaQr;
  }
  if (parentId === 'nav_banks' && childId.startsWith('bnk_')) return features.dynamicBanks;
  if (parentId === 'nav_accounts' && (childId === 'acc_coa' || childId === 'acc_journals' || childId === 'acc_locks')) {
    return features.doubleEntryAccounting;
  }
  if (childId === 'usr_payroll') return features.staffPayroll;
  if (childId === 'rep_flexiload') return features.flexiload;
  if (childId === 'rep_mfs_qr') return features.mfs || features.banglaQr;
  if (childId === 'set_api') return features.apiWebhooks;
  return true;
}

export type ViewScopeMode = 'main_admin' | 'branch_view';

interface ErpShellProps {
  session: SessionInfo;
  data: ErpBootstrapPayload | null;
  activePath: string;
  panelScope: 'all_branches' | 'branch';
  onChangePanelScope: (scope: 'all_branches' | 'branch') => void;
  onNavigate: (path: string) => void;
  onSwitchBranch: (branchId: string) => void;
  onOpenQuickCollect: () => void;
  onLockPos: () => void;
  onStopImpersonation: () => void;
  onLogout: () => void;
  onGoToLanding: () => void;
  children: React.ReactNode;
}

const PARENT_ICONS: Record<NavParentItem['iconKey'], React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  pos: ShoppingCart,
  credit: CreditCard,
  products: Package,
  services: Wrench,
  customers: Users,
  suppliers: Truck,
  telecom: Smartphone,
  banks: Landmark,
  branches: Building2,
  accounts: BookOpen,
  reports: FileBarChart2,
  users: UserCog,
  roles: ShieldCheck,
  settings: Settings,
};

function canAccessModule(permissions: string[] | undefined, moduleKey?: string): boolean {
  if (!moduleKey) return true;
  if (!permissions || permissions.length === 0) return true;
  if (permissions.includes('*')) return true;
  return permissions.some((p) => p === moduleKey || p.startsWith(`${moduleKey}:`));
}

export function ErpShell({
  session,
  data,
  activePath,
  panelScope,
  onChangePanelScope,
  onNavigate,
  onSwitchBranch,
  onOpenQuickCollect,
  onLockPos,
  onStopImpersonation,
  onLogout,
  onGoToLanding,
  children,
}: ErpShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');

  // Determine which parent contains the activePath so it opens automatically
  const activeParentId = useMemo(() => {
    for (const grp of SIDEBAR_NAVIGATION_TREE) {
      for (const item of grp.items) {
        if (item.children.some((c) => c.path === activePath)) {
          return item.id;
        }
      }
    }
    return 'nav_dashboard';
  }, [activePath]);

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({
    nav_dashboard: true,
    nav_pos: true,
    nav_credit: true,
  });

  useEffect(() => {
    if (activeParentId) {
      setExpandedIds((prev) => ({ ...prev, [activeParentId]: true }));
    }
  }, [activeParentId]);

  const toggleParent = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const navCrumb = findNavPathLabel(activePath);
  const isSuperAdminRoute = activePath.startsWith('/super-admin') || activePath.startsWith('/admin/super-admin');
  const unreadAlerts = data ? data.notifications.filter((n) => !n.read).length : 0;
  const pendingApprovals = data ? data.approvalRequests.filter((a) => a.status === 'pending').length : 0;

  const effectiveFeatures = useMemo(
    () =>
      data
        ? resolveEffectiveTenantFeatures(data.package.features, data.tenant.featureOverrides)
        : null,
    [data]
  );

  const filteredTree = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    const perms = session.user.permissions;
    return SIDEBAR_NAVIGATION_TREE.map((grp) => {
      const visibleItems = grp.items
        .map((parent) => {
          const allowedChildren = parent.children.filter((ch) => {
            if (!canAccessModule(perms, ch.permissionModule || parent.permissionModule)) return false;
            if (!isNavItemEnabledByFeatures(parent.id, ch.id, effectiveFeatures)) return false;
            if (!q) return true;
            return (
              ch.label.toLowerCase().includes(q) ||
              parent.label.toLowerCase().includes(q) ||
              ch.path.toLowerCase().includes(q)
            );
          });
          if (allowedChildren.length === 0) return null;
          return { ...parent, children: allowedChildren };
        })
        .filter((x): x is NavParentItem => x !== null);
      if (visibleItems.length === 0) return null;
      return { ...grp, items: visibleItems };
    }).filter((x): x is NonNullable<typeof x> => x !== null);
  }, [menuSearch, session.user.permissions, effectiveFeatures]);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-200">
      <div className="border-b border-slate-800 px-5 py-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate('/admin/dashboard')}
          className="text-left font-display text-base font-bold tracking-tight text-white hover:text-teal-300 transition-colors cursor-pointer"
        >
          {APP_LABELS.brandName}
        </button>
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden rounded p-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {data && (
        <div className="border-b border-slate-800 px-4 py-3 space-y-2">
          <div>
            <div className="text-xs font-semibold text-white truncate">{data.tenant.branding.businessName}</div>
            <div className="mt-0.5 text-[11px] text-slate-400 truncate">
              {data.package.name} · {panelScope === 'all_branches' ? APP_LABELS.mainAdminScope : APP_LABELS.branchViewScope}
            </div>
          </div>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-2" />
            <input
              type="text"
              aria-label="Filter menu"
              value={menuSearch}
              onChange={(e) => setMenuSearch(e.target.value)}
              placeholder="Find menu or report..."
              className="w-full rounded-md border border-slate-700 bg-slate-800/80 pl-8 pr-2.5 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>
      )}

      <nav aria-label="ERP Workspace Navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {data &&
          filteredTree.map((group) => (
            <div key={group.group}>
              <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.group}
              </div>
              <div className="mt-1.5 space-y-0.5">
                {group.items.map((parent) => {
                  const Icon = PARENT_ICONS[parent.iconKey] || LayoutDashboard;
                  const isOpen = Boolean(menuSearch.trim()) || Boolean(expandedIds[parent.id]);
                  const hasActiveChild = parent.children.some((c) => c.path === activePath);
                  const badge =
                    parent.id === 'nav_settings' && unreadAlerts + pendingApprovals > 0
                      ? unreadAlerts + pendingApprovals
                      : 0;
                  return (
                    <div key={parent.id}>
                      <button
                        type="button"
                        onClick={() => toggleParent(parent.id)}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          hasActiveChild
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className={`h-3.5 w-3.5 shrink-0 ${hasActiveChild ? 'text-teal-400' : 'text-slate-400'}`} />
                          <span className="truncate">{parent.label}</span>
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {badge > 0 && (
                            <span className="font-mono text-[10px] text-amber-300 tabular-nums">{badge}</span>
                          )}
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="mt-0.5 ml-3.5 border-l border-slate-800 pl-2.5 space-y-0.5">
                          {parent.children.map((ch) => {
                            const active = activePath === ch.path;
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() => {
                                  onNavigate(ch.path);
                                  setMobileMenuOpen(false);
                                }}
                                className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors text-left cursor-pointer ${
                                  active
                                    ? 'bg-teal-700 text-white font-semibold'
                                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                                }`}
                              >
                                <span className="truncate">{ch.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

        {session.user.isSuperAdmin && (
          <div className="border-t border-slate-800 pt-3">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Platform Control
            </div>
            <button
              type="button"
              onClick={() => {
                onNavigate('/super-admin/tenants');
                setMobileMenuOpen(false);
              }}
              className={`mt-1.5 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                isSuperAdminRoute
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Shield className="h-4 w-4 shrink-0" />
              <span>Super Admin Plane</span>
            </button>
          </div>
        )}
      </nav>

      <div className="border-t border-slate-800 p-4 space-y-2">
        <div className="text-xs font-medium text-white truncate">{session.user.name}</div>
        <div className="text-[11px] text-slate-400 truncate">{session.user.roleName}</div>
        <div className="pt-1 flex items-center gap-2">
          <button
            type="button"
            onClick={onGoToLanding}
            className="flex-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            Public Site
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3 w-3" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[264px] shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[272px] max-w-[85vw] h-full shadow-xl">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Dismiss menu backdrop"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-slate-900/50 cursor-pointer"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Audited Impersonation Notice Banner */}
        {session.impersonation && (
          <div className="bg-amber-100 border-b border-amber-300 px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
            <span>
              Audited Support Impersonation Active: Viewing <strong>{session.impersonation.tenantName}</strong> as {session.impersonation.superAdminEmail}
            </span>
            <button
              type="button"
              onClick={onStopImpersonation}
              className="rounded-md bg-amber-900 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-950 cursor-pointer"
            >
              Exit Impersonation
            </button>
          </div>
        )}

        {/* Contextual Top Navbar */}
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="truncate font-medium text-slate-700">
                {data ? navCrumb.parent : 'SaaS Control Plane'}
              </span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">
                {navCrumb.child}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {data && !isSuperAdminRoute && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/pos')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    activePath.startsWith('/admin/pos')
                      ? 'bg-teal-700 text-white'
                      : 'bg-teal-50 text-teal-900 border border-teal-200 hover:bg-teal-100'
                  }`}
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                  POS Screen
                </button>
                <button
                  type="button"
                  onClick={onOpenQuickCollect}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  Quick Due Collect
                </button>
              </>
            )}

            {data && data.branches.length > 0 && !isSuperAdminRoute && (
              <>
                <div
                  role="group"
                  aria-label="Panel scope"
                  className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => onChangePanelScope('all_branches')}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      panelScope === 'all_branches'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Main Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangePanelScope('branch')}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      panelScope === 'branch'
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Branch View
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-slate-400" />
                  <label htmlFor="branch-selector" className="sr-only">
                    Active Branch
                  </label>
                  <select
                    id="branch-selector"
                    value={session.user.branchId || data.branches[0].id}
                    onChange={(e) => onSwitchBranch(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
                  >
                    {data.branches.map((br) => (
                      <option key={br.id} value={br.id}>
                        {br.name} ({br.code})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {data && !isSuperAdminRoute && (
              <button
                type="button"
                onClick={onLockPos}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                PIN Lock
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>

        <footer className="border-t border-slate-200 bg-white px-6 py-3 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>&copy; 2026 {APP_LABELS.brandName} &middot; {APP_LABELS.brandTagline}</span>
          <span className="font-mono text-slate-400">{activePath}</span>
        </footer>
      </div>
    </div>
  );
}
