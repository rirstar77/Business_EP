import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, X, AlertCircle } from 'lucide-react';
import {
  apiRequest,
  setAuthToken,
  type ErpBootstrapPayload,
  type SessionInfo,
} from './lib/api';
import { LandingPage } from './components/LandingPage';
import { OnboardingWizard } from './components/OnboardingWizard';
import { ErpShell } from './components/ErpShell';
import { SuperAdminShell } from './components/SuperAdminShell';
import { SuperAdminControlPlane } from './components/SuperAdminControlPlane';
import { DashboardOverviewView } from './components/DashboardOverviewView';
import { UnifiedPosView } from './components/UnifiedPosView';
import { CreditDueHubView } from './components/CreditDueHubView';
import { CatalogMastersView } from './components/CatalogMastersView';
import { QuotationsView } from './components/QuotationsView';
import { ReportsCenterView } from './components/ReportsCenterView';
import { TransactionsView } from './components/TransactionsView';
import { DrawersView } from './components/DrawersView';
import { FlexiloadOperatorsView } from './components/FlexiloadOperatorsView';
import { MfsQrView } from './components/MfsQrView';
import { BanksView } from './components/BanksView';
import { ProductsView } from './components/ProductsView';
import { ServicesView } from './components/ServicesView';
import { CustomersView } from './components/CustomersView';
import { SuppliersView } from './components/SuppliersView';
import { PurchasesView } from './components/PurchasesView';
import { ExpensesView } from './components/ExpensesView';
import { BranchesView } from './components/BranchesView';
import { BranchesTeamView, type BranchesTeamTab } from './components/BranchesTeamView';
import { AccountingView } from './components/AccountingView';
import { OperationsView } from './components/OperationsView';
import { SalesView } from './components/SalesView';
import { PosShiftView } from './components/PosShiftView';
import { StaffSalaryView } from './components/StaffSalaryView';
import { QuickDueCollectionModal } from './components/modals/QuickDueCollectionModal';
import type { BillingCycle, SubscriptionPackage } from './shared/types';

function normalizeWorkspacePath(pathname: string): string {
  if (!pathname) return '/admin/dashboard';
  const clean = pathname.replace(/\/+$/, '');
  if (clean === '/super-admin' || clean === '/admin/super-admin') {
    return '/super-admin/tenants';
  }
  if (clean.startsWith('/super-admin/')) {
    return clean;
  }
  if (clean.startsWith('/admin')) {
    return clean || '/admin/dashboard';
  }
  return '/admin/dashboard';
}

export default function App() {
  const [view, setView] = useState<'landing' | 'workspace'>('landing');
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [erpData, setErpData] = useState<ErpBootstrapPayload | null>(null);
  const [activePath, setActivePath] = useState<string>(() =>
    normalizeWorkspacePath(window.location.pathname)
  );
  const [panelScope, setPanelScope] = useState<'all_branches' | 'branch'>('all_branches');
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  // Global Quick Due Collection Modal state
  const [quickCollectState, setQuickCollectState] = useState<{
    open: boolean;
    customerId?: string;
  }>({ open: false });

  const openQuickCollect = useCallback((customerId?: string) => {
    setQuickCollectState({ open: true, customerId });
  }, []);

  // Global floating toast notification
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);
  const showToast = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Onboarding wizard modal state
  const [publicPackages, setPublicPackages] = useState<SubscriptionPackage[]>([]);
  const [onboardingState, setOnboardingState] = useState<{
    open: boolean;
    packageId: string;
    cycle: BillingCycle;
    couponCode?: string;
  }>({ open: false, packageId: 'pkg_growth', cycle: 'trial' });

  // Cashier PIN lock screen state
  const [pinLocked, setPinLocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const navigateTo = useCallback((nextPath: string) => {
    const clean = normalizeWorkspacePath(nextPath);
    setActivePath(clean);
    if (clean === '/admin/dashboard/branch') {
      setPanelScope('branch');
    } else if (clean === '/admin/dashboard') {
      setPanelScope('all_branches');
    }
    if (window.location.pathname !== clean) {
      window.history.pushState({}, '', clean);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (
        window.location.pathname.startsWith('/admin') ||
        window.location.pathname.startsWith('/super-admin')
      ) {
        setActivePath(normalizeWorkspacePath(window.location.pathname));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoadingWorkspace(true);
    try {
      const payload = await apiRequest<ErpBootstrapPayload>('/api/erp/bootstrap');
      setErpData(payload);
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  const handleAuthenticated = useCallback(
    async (newSession: SessionInfo, openAdmin = false) => {
      setAuthToken(newSession.token);
      setSession(newSession);
      setView('workspace');
      if (openAdmin || !newSession.user.tenantId) {
        setErpData(null);
        const saTarget = window.location.pathname.startsWith('/super-admin')
          ? normalizeWorkspacePath(window.location.pathname)
          : '/super-admin/tenants';
        navigateTo(saTarget);
      } else {
        const target = window.location.pathname.startsWith('/admin')
          ? normalizeWorkspacePath(window.location.pathname)
          : '/admin/dashboard';
        navigateTo(target);
        await loadBootstrap();
      }
    },
    [loadBootstrap, navigateTo]
  );

  // Support `?autostart=1` (tenant owner) or `?autostart=super_admin` query parameters
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart');
    if (autostart === '1' || autostart === 'super_admin') {
      const isSa = autostart === 'super_admin';
      apiRequest<{ session: SessionInfo }>('/api/auth/demo-session', {
        method: 'POST',
        body: { preset: isSa ? 'super_admin' : 'dhaka_owner' },
      })
        .then((res) => handleAuthenticated(res.session, isSa))
        .catch(() => {});
    }
  }, [handleAuthenticated]);

  async function handleStartOnboarding(packageId: string, cycle: BillingCycle, couponCode?: string) {
    try {
      const res = await apiRequest<{ packages: SubscriptionPackage[] }>('/api/public/packages');
      setPublicPackages(res.packages);
    } catch {
      setPublicPackages([]);
    }
    setOnboardingState({ open: true, packageId, cycle, couponCode });
  }

  async function handleSwitchBranch(branchId: string) {
    const res = await apiRequest<{ session: SessionInfo }>('/api/auth/switch-branch', {
      method: 'POST',
      body: { branchId },
    });
    setSession(res.session);
    await loadBootstrap();
  }

  async function handleStopImpersonation() {
    const res = await apiRequest<{ session: SessionInfo }>('/api/admin/stop-impersonation', {
      method: 'POST',
    });
    setSession(res.session);
    setErpData(null);
    navigateTo('/super-admin/tenants');
  }

  async function handleImpersonated(updatedSession: SessionInfo) {
    setAuthToken(updatedSession.token);
    setSession(updatedSession);
    navigateTo('/admin/dashboard');
    await loadBootstrap();
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setSession(null);
    setErpData(null);
    setPinLocked(false);
    setQuickCollectState({ open: false });
    setView('landing');
    window.history.pushState({}, '', '/');
  }

  async function handleUnlockPin(e: React.FormEvent) {
    e.preventDefault();
    setPinError(null);
    try {
      await apiRequest('/api/auth/verify-pin', {
        method: 'POST',
        body: { pin: pinInput },
      });
      setPinLocked(false);
      setPinInput('');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Invalid PIN');
    }
  }

  if (view === 'landing' || !session) {
    return (
      <>
        <LandingPage
          onAuthenticated={handleAuthenticated}
          onStartOnboarding={handleStartOnboarding}
        />
        {onboardingState.open && (
          <OnboardingWizard
            packages={publicPackages}
            initialPackageId={onboardingState.packageId}
            initialCycle={onboardingState.cycle}
            initialCoupon={onboardingState.couponCode}
            onClose={() => setOnboardingState((s) => ({ ...s, open: false }))}
            onComplete={(newSess) => {
              setOnboardingState((s) => ({ ...s, open: false }));
              handleAuthenticated(newSess, false);
            }}
          />
        )}
      </>
    );
  }

  const toastNode = toast && (
    <div
      role="status"
      className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium shadow-lg max-w-md ${
        toast.tone === 'error'
          ? 'border-red-200 bg-red-50 text-red-900'
          : 'border-teal-200 bg-teal-900 text-white'
      }`}
    >
      {toast.tone === 'error' ? (
        <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
      ) : (
        <CheckCircle2 className="h-4 w-4 text-teal-300 shrink-0" />
      )}
      <span className="flex-1">{toast.msg}</span>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => setToast(null)}
        className="opacity-70 hover:opacity-100 cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  // Isolated Super Admin Control Plane Shell (/super-admin/*)
  if (activePath.startsWith('/super-admin') && session.user.isSuperAdmin) {
    return (
      <>
        <SuperAdminShell
          session={session}
          activePath={activePath}
          onNavigate={navigateTo}
          onLogout={handleLogout}
          onGoToLanding={() => {
            setView('landing');
            window.history.pushState({}, '', '/');
          }}
        >
          <SuperAdminControlPlane
            activePath={activePath}
            onNavigate={navigateTo}
            onImpersonated={handleImpersonated}
            onToast={showToast}
          />
        </SuperAdminShell>
        {toastNode}
      </>
    );
  }

  const activeBranchId = session.user.branchId || erpData?.branches[0]?.id || '';

  const renderRouteContent = () => {
    if (loadingWorkspace && !erpData) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading tenant workspace and business ledger...
        </div>
      );
    }

    if (!erpData) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Select a tenant from the Super Admin Control Plane to inspect its workspace.
        </div>
      );
    }

    // 1. Dashboard Overview / Branch View
    if (activePath === '/admin/dashboard' || activePath === '/admin/dashboard/branch') {
      return (
        <DashboardOverviewView
          data={erpData}
          viewMode={panelScope === 'branch' ? 'branch_view' : 'main_admin'}
          activeBranchId={activeBranchId}
          onNavigate={navigateTo}
        />
      );
    }

    // 2a. POS Opening & Closing (Carry-Forward + Pre-Open / Pre-Close Corrections)
    if (
      activePath === '/admin/pos/shift' ||
      activePath === '/admin/pos/open-close' ||
      activePath === '/admin/settings/shift-close'
    ) {
      return (
        <PosShiftView
          data={erpData}
          activeBranchId={activeBranchId}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      );
    }

    // 2b. All Sales & Sale Details (with Cashier / Staff attribution)
    if (activePath.startsWith('/admin/sales')) {
      return (
        <SalesView
          data={erpData}
          activePath={activePath}
          onNavigate={navigateTo}
          onToast={showToast}
        />
      );
    }

    // 2c. Unified POS
    if (activePath.startsWith('/admin/pos')) {
      return (
        <UnifiedPosView
          data={erpData}
          panelScope={panelScope}
          activeBranchId={activeBranchId}
          onRefresh={loadBootstrap}
          onNavigate={navigateTo}
        />
      );
    }

    // 3. Quotations
    if (activePath.startsWith('/admin/quotations')) {
      return (
        <QuotationsView
          data={erpData}
          activeBranchId={activeBranchId}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      );
    }

    // 4. Dedicated Smart Credit & Due Hub
    if (activePath.startsWith('/admin/credit-due')) {
      return (
        <CreditDueHubView
          data={erpData}
          activePath={activePath}
          activeBranchId={activeBranchId}
          onNavigate={navigateTo}
          onRefresh={loadBootstrap}
          onToast={showToast}
          onOpenQuickCollect={openQuickCollect}
        />
      );
    }

    // 5. Transactions History
    if (activePath.startsWith('/admin/transactions')) {
      return (
        <TransactionsView
          data={erpData}
          panelScope={panelScope}
          activeBranchId={activeBranchId}
        />
      );
    }

    // 6. Catalog Masters (Dual-Type Categories, Variants, Sizes, Colors, Attributes, Brands, Units, Serial/IMEI, Barcodes, Adjustments)
    const catalogMasterPaths = [
      '/admin/variants',
      '/admin/sizes',
      '/admin/colors',
      '/admin/attributes',
      '/admin/categories',
      '/admin/brands',
      '/admin/units',
      '/admin/serial-warranty',
      '/admin/barcode-print',
      '/admin/stock-adjustments',
    ];
    if (catalogMasterPaths.some((p) => activePath.startsWith(p))) {
      return (
        <CatalogMastersView
          data={erpData}
          activePath={activePath}
          activeBranchId={activeBranchId}
          onNavigate={navigateTo}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      );
    }

    // 7. Products & Branch Products
    if (activePath.startsWith('/admin/products') || activePath === '/admin/branches/products') {
      return (
        <ProductsView
          data={erpData}
          panelScope={panelScope}
          activeBranchId={activeBranchId}
          initialMode={activePath === '/admin/products/new' ? 'form' : 'list'}
          onRefresh={loadBootstrap}
        />
      );
    }

    // 8. Services (All Jobs, New Job, Service List)
    if (activePath.startsWith('/admin/services') || activePath === '/admin/service-catalog') {
      return (
        <ServicesView
          data={erpData}
          activePath={activePath}
          onNavigate={navigateTo}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      );
    }

    // 9. Customers & Customer Groups
    if (activePath.startsWith('/admin/customers') || activePath === '/admin/customer-groups') {
      const custDetailMatch = activePath.match(/^\/admin\/customers\/([^/]+)$/);
      const isKnownSub = custDetailMatch && custDetailMatch[1] !== 'new';
      const initialMode =
        activePath === '/admin/customer-groups'
          ? 'groups'
          : activePath === '/admin/customers/new'
          ? 'form'
          : isKnownSub
          ? 'details'
          : 'list';
      return (
        <CustomersView
          data={erpData}
          activeBranchId={activeBranchId}
          initialMode={initialMode}
          initialCustomerId={isKnownSub ? custDetailMatch[1] : undefined}
          onRefresh={loadBootstrap}
          onOpenQuickCollect={openQuickCollect}
        />
      );
    }

    // 10. Dedicated Purchases Module (/admin/purchases, /admin/purchases/new, /admin/purchases/:purchaseId)
    if (activePath.startsWith('/admin/purchases')) {
      return (
        <PurchasesView
          data={erpData}
          activePath={activePath}
          activeBranchId={activeBranchId}
          onNavigate={navigateTo}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      );
    }

    // 11. Suppliers
    if (activePath.startsWith('/admin/suppliers')) {
      return <SuppliersView data={erpData} onRefresh={loadBootstrap} />;
    }

    // 12. Flexiload Operators, Commissions & DSR Stock Refills
    if (activePath.startsWith('/admin/flexiload')) {
      const initialSubPage = activePath.includes('refills')
        ? 'refills'
        : activePath.includes('commissions')
        ? 'commission'
        : 'setup';
      return (
        <FlexiloadOperatorsView
          data={erpData}
          panelScope={panelScope}
          activeBranchId={activeBranchId}
          initialSubPage={initialSubPage}
          onRefresh={loadBootstrap}
        />
      );
    }

    // 13. MFS & Multi-Channel Bangla QR MDR
    if (activePath.startsWith('/admin/mfs-qr')) {
      return (
        <MfsQrView
          data={erpData}
          activeBranchId={activeBranchId}
          onRefresh={loadBootstrap}
        />
      );
    }

    // 14. Drawers, Drawer Checks & Drawer Transfers
    if (activePath.startsWith('/admin/drawer')) {
      const initialTab = activePath.includes('transfer')
        ? 'transfers'
        : activePath.includes('check')
        ? 'check'
        : 'drawers';
      return (
        <DrawersView
          data={erpData}
          panelScope={panelScope}
          activeBranchId={activeBranchId}
          initialTab={initialTab}
          onRefresh={loadBootstrap}
        />
      );
    }

    // 15. Banks
    if (activePath.startsWith('/admin/banks')) {
      return <BanksView data={erpData} onRefresh={loadBootstrap} />;
    }

    // 16. Dedicated Structured Branches Module (/admin/branches, /new, /:id, /:id/edit)
    if (activePath.startsWith('/admin/branches')) {
      return (
        <BranchesView
          data={erpData}
          activePath={activePath}
          onNavigate={navigateTo}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      );
    }

    // 17a. Staff Salary Structure & Payroll
    if (activePath.startsWith('/admin/staff/payroll')) {
      return (
        <StaffSalaryView
          data={erpData}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      );
    }

    // 17b. Stock Transfers, Users & Roles (with Assign Role)
    if (
      activePath.startsWith('/admin/stock-transfers') ||
      activePath.startsWith('/admin/users') ||
      activePath.startsWith('/admin/roles')
    ) {
      let initialTab: BranchesTeamTab = 'users';
      if (activePath.startsWith('/admin/stock-transfers')) initialTab = 'stock_transfers';
      else if (activePath.startsWith('/admin/users')) initialTab = 'users';
      else if (activePath === '/admin/roles/assign') initialTab = 'assign_role';
      else if (activePath.startsWith('/admin/roles')) initialTab = 'roles';
      return (
        <BranchesTeamView
          data={erpData}
          initialTab={initialTab}
          onRefresh={loadBootstrap}
        />
      );
    }

    // 18. Comprehensive All-in-One Reports Center
    if (activePath.startsWith('/admin/reports')) {
      return (
        <ReportsCenterView
          data={erpData}
          activePath={activePath}
          onNavigate={navigateTo}
          onToast={showToast}
        />
      );
    }

    // 19. Dedicated Shop Expenses Module (/admin/expenses, /admin/expenses/new, /admin/expenses/recurring)
    if (activePath.startsWith('/admin/expenses')) {
      return (
        <ExpensesView
          data={erpData}
          activePath={activePath}
          activeBranchId={activeBranchId}
          onNavigate={navigateTo}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      );
    }

    // 20. Accounting (Chart of Accounts, Journals, Fiscal Locks)
    if (activePath.startsWith('/admin/accounting')) {
      return <AccountingView data={erpData} onRefresh={loadBootstrap} />;
    }

    // 21. Settings, Shift Close, Approvals, Audit Logs, API & Backup
    if (activePath.startsWith('/admin/settings')) {
      return <OperationsView data={erpData} onRefresh={loadBootstrap} />;
    }

    // Fallback to Dashboard Overview
    return (
      <DashboardOverviewView
        data={erpData}
        viewMode={panelScope === 'branch' ? 'branch_view' : 'main_admin'}
        activeBranchId={activeBranchId}
        onNavigate={navigateTo}
      />
    );
  };

  return (
    <>
      <ErpShell
        session={session}
        data={erpData}
        activePath={activePath}
        panelScope={panelScope}
        onChangePanelScope={(nextScope) => {
          setPanelScope(nextScope);
          if (activePath === '/admin/dashboard' && nextScope === 'branch') {
            navigateTo('/admin/dashboard/branch');
          } else if (activePath === '/admin/dashboard/branch' && nextScope === 'all_branches') {
            navigateTo('/admin/dashboard');
          }
        }}
        onNavigate={navigateTo}
        onSwitchBranch={handleSwitchBranch}
        onOpenQuickCollect={() => openQuickCollect()}
        onLockPos={() => {
          setPinInput('');
          setPinError(null);
          setPinLocked(true);
        }}
        onStopImpersonation={handleStopImpersonation}
        onLogout={handleLogout}
        onGoToLanding={() => {
          setView('landing');
          window.history.pushState({}, '', '/');
        }}
      >
        {renderRouteContent()}
      </ErpShell>

      {/* Global Universal Quick Due Collection Modal */}
      {erpData && (
        <QuickDueCollectionModal
          open={quickCollectState.open}
          onClose={() => setQuickCollectState({ open: false })}
          data={erpData}
          activeBranchId={activeBranchId}
          initialCustomerId={quickCollectState.customerId}
          onRefresh={loadBootstrap}
          onToast={showToast}
        />
      )}

      {toastNode}

      {/* Cashier Quick PIN Lock Screen Overlay */}
      {pinLocked && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pin-lock-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleUnlockPin}
            className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-6 text-white space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-2 text-teal-400">
              <Lock className="h-5 w-5" />
              <span className="text-xs font-semibold">POS Counter Locked</span>
            </div>
            <h2 id="pin-lock-title" className="font-display text-lg font-bold">
              Enter Cashier PIN to Resume
            </h2>
            <p className="text-xs text-slate-400">
              Active Cashier: {session.user.name} (Demo PIN: 1234)
            </p>
            <div>
              <label htmlFor="cashier-pin" className="sr-only">Cashier PIN</label>
              <input
                id="cashier-pin"
                type="password"
                inputMode="numeric"
                autoFocus
                required
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="••••"
                className="w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-center font-mono text-xl tracking-[0.4em] text-white focus:border-teal-500 focus:outline-none"
              />
            </div>
            {pinError && <p className="text-xs text-red-400">{pinError}</p>}
            <button
              type="submit"
              className="w-full rounded-lg bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-500 cursor-pointer"
            >
              Unlock Counter
            </button>
          </form>
        </div>
      )}
    </>
  );
}
