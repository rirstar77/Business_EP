import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  ExternalLink,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  apiRequest,
  formatBDT,
  type AdminOverviewPayload,
  type SafeSuperAdminUser,
  type SessionInfo,
} from '../lib/api';
import { DataTable, type DataTableColumn } from './ui/DataTable';
import { FormModal } from './ui/FormModal';
import { resolveEffectiveTenantFeatures } from '../shared/commissionEngine';
import type {
  BillingCycle,
  PackageFeatureFlags,
  PlatformAccountingEntry,
  SubscriptionPackage,
  SuperAdminPermission,
  SuperAdminRole,
  TenantStatus,
} from '../shared/types';

const PACKAGE_FEATURE_DEFINITIONS: Array<{
  key: keyof PackageFeatureFlags;
  label: string;
  desc: string;
}> = [
  { key: 'unifiedPos', label: 'Unified POS Screen', desc: 'Single-screen checkout, drafts, returns & shifts' },
  { key: 'products', label: 'Products & Inventory', desc: 'Catalog, variant matrix, barcodes & stock purchases' },
  { key: 'services', label: 'Services & Repair Jobs', desc: 'Service list, job cards & technician tracking' },
  { key: 'flexiload', label: 'Flexiload & Operator SIMs', desc: 'Telecom operators, commissions, refills & tips' },
  { key: 'mfs', label: 'MFS (bKash / Nagad / Rocket)', desc: 'Cash-in, cash-out, send money & MFS refills' },
  { key: 'banglaQr', label: 'Bangla QR & MDR Split', desc: 'Receive-only Bangla QR settlements & bank MDR' },
  { key: 'dynamicBanks', label: 'Dynamic Bank Accounts', desc: 'Bank registry, statements & settlement routing' },
  { key: 'denaPawnaLedger', label: 'Customer Dar / Due Ledger', desc: 'Credit desk, 3-head due collection & reminders' },
  { key: 'doubleEntryAccounting', label: 'Double-Entry Accounting', desc: 'Chart of Accounts, journals & fiscal locks' },
  { key: 'multiBranch', label: 'Multi-Branch Operations', desc: 'Multiple shop branches & inter-branch transfers' },
  { key: 'staffPayroll', label: 'Staff Salary & Payroll', desc: 'Salary structure, allowances & payroll payouts' },
  { key: 'apiWebhooks', label: 'API Keys & Webhooks', desc: 'External integrations & workspace backup exports' },
  { key: 'whiteLabelBranding', label: 'White-Label Branding', desc: 'Custom header, thermal & A4 receipt branding' },
];

const DEFAULT_PACKAGE_FEATURES: Required<PackageFeatureFlags> = {
  unifiedPos: true,
  mfsFlexiloadQr: true,
  dynamicBanks: true,
  denaPawnaLedger: true,
  doubleEntryAccounting: true,
  multiBranch: true,
  apiWebhooks: false,
  whiteLabelBranding: true,
  products: true,
  services: true,
  flexiload: true,
  mfs: true,
  banglaQr: true,
  staffPayroll: true,
};

interface SuperAdminControlPlaneProps {
  activePath: string;
  onNavigate: (path: string) => void;
  onImpersonated: (session: SessionInfo) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const SUPER_PERMISSION_LIST: Array<{ key: SuperAdminPermission; label: string; desc: string }> = [
  { key: 'tenants.view', label: 'View & Edit Tenants', desc: 'Inspect workspaces, edit info, extend trials' },
  { key: 'tenants.suspend', label: 'Suspend & Reset Passwords', desc: 'Activate/suspend tenants and reset owner credentials' },
  { key: 'tenants.impersonate', label: 'Audited Impersonation', desc: 'Sign into tenant workspaces with audit trail' },
  { key: 'packages.manage', label: 'Manage Packages', desc: 'Create, edit, reorder, and archive SaaS plans' },
  { key: 'billing.manage', label: 'Manage Billing', desc: 'Inspect invoices and override tenant subscriptions' },
  { key: 'coupons.manage', label: 'Manage Coupons', desc: 'Create and deactivate promo/referral codes' },
  { key: 'super_users.manage', label: 'Manage Platform Users', desc: 'Create and edit internal Super Admin team' },
  { key: 'super_roles.manage', label: 'Manage Platform Roles', desc: 'Define internal RBAC roles and assignments' },
  { key: 'platform_logs.view', label: 'View Platform Logs', desc: 'Audit platform-wide security events' },
];

const TENANT_STATUS_BADGE: Record<TenantStatus, string> = {
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  trial: 'bg-sky-50 text-sky-800 border-sky-200',
  grace: 'bg-amber-50 text-amber-800 border-amber-200',
  suspended: 'bg-red-50 text-red-800 border-red-200',
};

export function SuperAdminControlPlane({
  activePath,
  onNavigate,
  onImpersonated,
  onToast,
}: SuperAdminControlPlaneProps) {
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  // Tenant Create / Edit Modals
  const [createTenantOpen, setCreateTenantOpen] = useState(false);
  const [tBizName, setTBizName] = useState('');
  const [tOwnerName, setTOwnerName] = useState('');
  const [tOwnerEmail, setTOwnerEmail] = useState('');
  const [tOwnerPhone, setTOwnerPhone] = useState('');
  const [tOwnerPass, setTOwnerPass] = useState('Demo@2026');
  const [tPackageId, setTPackageId] = useState('pkg_growth');
  const [tCycle, setTCycle] = useState<BillingCycle>('trial');

  const [editTenant, setEditTenant] = useState<AdminOverviewPayload['tenants'][number] | null>(null);
  const [etName, setEtName] = useState('');
  const [etOwnerName, setEtOwnerName] = useState('');
  const [etOwnerPhone, setEtOwnerPhone] = useState('');
  const [etStatus, setEtStatus] = useState<TenantStatus>('active');
  const [etPackageId, setEtPackageId] = useState('');
  const [etExpiry, setEtExpiry] = useState('');
  const [etExtendDays, setEtExtendDays] = useState('0');

  const [resetTenant, setResetTenant] = useState<AdminOverviewPayload['tenants'][number] | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  // Package Modal
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<SubscriptionPackage | null>(null);
  const [pName, setPName] = useState('');
  const [pAudience, setPAudience] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pSort, setPSort] = useState('1');
  const [pStatus, setPStatus] = useState<'active' | 'inactive' | 'archived'>('active');
  const [pTrial, setPTrial] = useState('14');
  const [pGrace, setPGrace] = useState('7');
  const [pMonthly, setPMonthly] = useState('1990');
  const [pQuarterly, setPQuarterly] = useState('5490');
  const [pYearly, setPYearly] = useState('19900');
  const [pMaxUsers, setPMaxUsers] = useState('10');
  const [pMaxBranches, setPMaxBranches] = useState('3');
  const [pMaxProducts, setPMaxProducts] = useState('5000');
  const [pMaxTxns, setPMaxTxns] = useState('15000');
  const [pFeatures, setPFeatures] = useState<Required<PackageFeatureFlags>>(DEFAULT_PACKAGE_FEATURES);

  // Per-Tenant Feature Override Modal
  const [featureTenant, setFeatureTenant] = useState<AdminOverviewPayload['tenants'][number] | null>(null);
  const [tenantOverridesDraft, setTenantOverridesDraft] = useState<
    Record<string, 'inherit' | 'enable' | 'disable'>
  >({});

  // Platform Accounting Modal & Filter
  const [acctTypeFilter, setAcctTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [acctModalOpen, setAcctModalOpen] = useState(false);
  const [acctType, setAcctType] = useState<'income' | 'expense'>('income');
  const [acctCategory, setAcctCategory] = useState('Subscription Renewal');
  const [acctDesc, setAcctDesc] = useState('');
  const [acctAmount, setAcctAmount] = useState('');
  const [acctDate, setAcctDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [acctMethod, setAcctMethod] = useState('Bank Transfer');
  const [acctRef, setAcctRef] = useState('');
  const [acctTenantId, setAcctTenantId] = useState('');

  // Coupon Modal
  const [couponModalOpen, setCouponModalOpen] = useState(false);
  const [cCode, setCCode] = useState('');
  const [cType, setCType] = useState<'percent' | 'flat'>('percent');
  const [cValue, setCValue] = useState('15');
  const [cMin, setCMin] = useState('1000');
  const [cMaxUses, setCMaxUses] = useState('200');
  const [cExpires, setCExpires] = useState('2027-12-31');

  // Platform Users Modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<SafeSuperAdminUser | null>(null);
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRoleId, setURoleId] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uStatus, setUStatus] = useState<'active' | 'disabled'>('active');

  // Platform Roles Modal
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<SuperAdminRole | null>(null);
  const [rName, setRName] = useState('');
  const [rDesc, setRDesc] = useState('');
  const [rPerms, setRPerms] = useState<SuperAdminPermission[]>(['tenants.view']);

  // Assign Platform Role state
  const [assignUserId, setAssignUserId] = useState('');
  const [assignRoleId, setAssignRoleId] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<AdminOverviewPayload>('/api/admin/overview');
      setOverview(data);
      if (data.superAdminUsers.length > 0 && !assignUserId) {
        setAssignUserId(data.superAdminUsers[0].id);
        setAssignRoleId(data.superAdminUsers[0].superRoleId);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Super Admin data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [assignUserId, onToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const section: 'tenants' | 'packages' | 'coupons' | 'accounting' | 'users' | 'roles' | 'assign_role' =
    activePath === '/super-admin/packages'
      ? 'packages'
      : activePath === '/super-admin/coupons'
      ? 'coupons'
      : activePath === '/super-admin/accounting'
      ? 'accounting'
      : activePath === '/super-admin/users'
      ? 'users'
      : activePath === '/super-admin/roles/assign'
      ? 'assign_role'
      : activePath === '/super-admin/roles'
      ? 'roles'
      : 'tenants';

  useEffect(() => {
    setSearch('');
  }, [section]);

  // Tenant actions
  async function handleCreateTenant(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/v1/super-admin/tenants', {
        method: 'POST',
        body: {
          businessName: tBizName,
          ownerName: tOwnerName,
          ownerEmail: tOwnerEmail,
          ownerPhone: tOwnerPhone,
          ownerPassword: tOwnerPass,
          packageId: tPackageId,
          billingCycle: tCycle,
        },
      });
      setCreateTenantOpen(false);
      setTBizName('');
      setTOwnerName('');
      setTOwnerEmail('');
      setTOwnerPhone('');
      await loadOverview();
      onToast(`Tenant "${tBizName}" provisioned with default branch, drawers, and COA.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create tenant.', 'error');
    } finally {
      setBusy(false);
    }
  }

  function openEditTenant(t: AdminOverviewPayload['tenants'][number]) {
    setEditTenant(t);
    setEtName(t.name);
    setEtOwnerName(t.ownerName || '');
    setEtOwnerPhone(t.ownerPhone || t.branding.phone || '');
    setEtStatus(t.status);
    setEtPackageId(t.packageId);
    setEtExpiry(t.subscriptionEndsAt || t.trialEndsAt || '');
    setEtExtendDays('0');
  }

  async function handleUpdateTenant(e: React.FormEvent) {
    e.preventDefault();
    if (!editTenant) return;
    setBusy(true);
    try {
      await apiRequest(`/api/v1/super-admin/tenants/${editTenant.id}`, {
        method: 'PATCH',
        body: {
          name: etName,
          ownerName: etOwnerName,
          ownerPhone: etOwnerPhone,
          status: etStatus,
          packageId: etPackageId,
          subscriptionEndsAt: etExpiry || undefined,
          extendDays: Number(etExtendDays) || 0,
        },
      });
      setEditTenant(null);
      await loadOverview();
      onToast(`Updated tenant "${etName}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update tenant.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleTenantStatus(t: AdminOverviewPayload['tenants'][number]) {
    const nextStatus: TenantStatus = t.status === 'suspended' ? 'active' : 'suspended';
    setBusy(true);
    try {
      await apiRequest(`/api/v1/super-admin/tenants/${t.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await loadOverview();
      onToast(`${t.name} is now ${nextStatus}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update tenant status.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetOwnerPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTenant) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ ownerEmail: string }>(
        `/api/v1/super-admin/tenants/${resetTenant.id}/reset-owner-password`,
        { method: 'POST', body: { newPassword: resetPassword } }
      );
      setResetTenant(null);
      setResetPassword('');
      onToast(`Password securely reset for ${res.ownerEmail}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to reset owner password.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleImpersonate(tenantId: string) {
    setBusy(true);
    try {
      const res = await apiRequest<{ session: SessionInfo }>('/api/admin/impersonate', {
        method: 'POST',
        body: { tenantId },
      });
      await onImpersonated(res.session);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Impersonation failed.', 'error');
    } finally {
      setBusy(false);
    }
  }

  function openTenantFeatures(t: AdminOverviewPayload['tenants'][number]) {
    const draft: Record<string, 'inherit' | 'enable' | 'disable'> = {};
    for (const def of PACKAGE_FEATURE_DEFINITIONS) {
      const ov = t.featureOverrides?.[def.key];
      draft[def.key] = ov === true ? 'enable' : ov === false ? 'disable' : 'inherit';
    }
    setTenantOverridesDraft(draft);
    setFeatureTenant(t);
  }

  async function handleSaveTenantFeatures(e: React.FormEvent) {
    e.preventDefault();
    if (!featureTenant) return;
    setBusy(true);
    try {
      const overrides: Partial<Record<keyof PackageFeatureFlags, boolean>> = {};
      for (const def of PACKAGE_FEATURE_DEFINITIONS) {
        const mode = tenantOverridesDraft[def.key];
        if (mode === 'enable') overrides[def.key] = true;
        else if (mode === 'disable') overrides[def.key] = false;
      }
      await apiRequest(`/api/v1/super-admin/tenants/${featureTenant.id}/features`, {
        method: 'PATCH',
        body: { featureOverrides: overrides },
      });
      setFeatureTenant(null);
      await loadOverview();
      onToast(`Saved module overrides for "${featureTenant.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save tenant feature overrides.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePlatformAccounting(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/v1/super-admin/accounting', {
        method: 'POST',
        body: {
          type: acctType,
          category: acctCategory.trim() || (acctType === 'income' ? 'Subscription Payment' : 'Server & Operations'),
          description: acctDesc.trim(),
          amount: Number(acctAmount) || 0,
          date: acctDate,
          paymentMethod: acctMethod,
          referenceNo: acctRef.trim() || undefined,
          tenantId: acctTenantId || undefined,
        },
      });
      setAcctModalOpen(false);
      setAcctDesc('');
      setAcctAmount('');
      setAcctRef('');
      setAcctTenantId('');
      await loadOverview();
      onToast(`Recorded platform ${acctType} entry.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to record accounting entry.', 'error');
    } finally {
      setBusy(false);
    }
  }

  // Package actions
  function openCreatePackage() {
    setEditingPkg(null);
    setPName('');
    setPAudience('For multi-counter retail & MFS hubs');
    setPDesc('Full POS, MFS, Flexiload, dynamic banks, and double-entry ledger.');
    setPSort(String((overview?.packages.length || 0) + 1));
    setPStatus('active');
    setPTrial('14');
    setPGrace('7');
    setPMonthly('2490');
    setPQuarterly('6990');
    setPYearly('24900');
    setPMaxUsers('10');
    setPMaxBranches('3');
    setPMaxProducts('5000');
    setPMaxTxns('15000');
    setPFeatures({ ...DEFAULT_PACKAGE_FEATURES });
    setPkgModalOpen(true);
  }

  function openEditPackage(pkg: SubscriptionPackage) {
    setEditingPkg(pkg);
    setPName(pkg.name);
    setPAudience(pkg.audience);
    setPDesc(pkg.description);
    setPSort(String(pkg.sortOrder));
    setPStatus(pkg.status);
    setPTrial(String(pkg.trialDays));
    setPGrace(String(pkg.graceDays ?? 7));
    setPMonthly(String(pkg.prices.monthly));
    setPQuarterly(String(pkg.prices.quarterly));
    setPYearly(String(pkg.prices.yearly));
    setPMaxUsers(String(pkg.quotas.maxUsers));
    setPMaxBranches(String(pkg.quotas.maxBranches));
    setPMaxProducts(String(pkg.quotas.maxProducts));
    setPMaxTxns(String(pkg.quotas.maxMonthlyTransactions));
    setPFeatures(resolveEffectiveTenantFeatures(pkg.features));
    setPkgModalOpen(true);
  }

  async function handleSavePackage(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const normalizedFeatures: Required<PackageFeatureFlags> = {
        ...pFeatures,
        mfsFlexiloadQr: Boolean(pFeatures.flexiload || pFeatures.mfs || pFeatures.banglaQr),
      };
      const payload = {
        name: pName,
        audience: pAudience,
        description: pDesc,
        sortOrder: Number(pSort) || 1,
        status: pStatus,
        trialDays: Number(pTrial) || 0,
        graceDays: Number(pGrace) || 0,
        monthlyPrice: Number(pMonthly) || 0,
        quarterlyPrice: Number(pQuarterly) || 0,
        yearlyPrice: Number(pYearly) || 0,
        maxUsers: Number(pMaxUsers) || 1,
        maxBranches: Number(pMaxBranches) || 1,
        maxProducts: Number(pMaxProducts) || 50,
        maxMonthlyTransactions: Number(pMaxTxns) || 100,
        features: normalizedFeatures,
      };
      if (editingPkg) {
        await apiRequest(`/api/v1/super-admin/packages/${editingPkg.id}`, {
          method: 'PATCH',
          body: payload,
        });
        onToast(`Updated package "${pName}" — live on landing page & tenant plans.`);
      } else {
        await apiRequest('/api/v1/super-admin/packages', { method: 'POST', body: payload });
        onToast(`Created dynamic package "${pName}".`);
      }
      setPkgModalOpen(false);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save package.', 'error');
    } finally {
      setBusy(false);
    }
  }

  // Coupon action
  async function handleCreateCoupon(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/admin/coupons', {
        method: 'POST',
        body: {
          code: cCode.trim().toUpperCase(),
          type: cType,
          value: Number(cValue) || 10,
          minAmount: Number(cMin) || 0,
          maxUses: Number(cMaxUses) || 100,
          expiresAt: cExpires,
        },
      });
      setCouponModalOpen(false);
      setCCode('');
      await loadOverview();
      onToast(`Promo code "${cCode.toUpperCase()}" created.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create coupon.', 'error');
    } finally {
      setBusy(false);
    }
  }

  // Platform User actions
  function openCreateUser() {
    setEditingUser(null);
    setUName('');
    setUEmail('');
    setUPhone('');
    setURoleId(overview?.superAdminRoles[1]?.id || overview?.superAdminRoles[0]?.id || '');
    setUPassword('');
    setUStatus('active');
    setUserModalOpen(true);
  }

  function openEditUser(u: SafeSuperAdminUser) {
    setEditingUser(u);
    setUName(u.name);
    setUEmail(u.email);
    setUPhone(u.phone || '');
    setURoleId(u.superRoleId);
    setUPassword('');
    setUStatus(u.status);
    setUserModalOpen(true);
  }

  async function handleSaveSuperUser(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingUser) {
        await apiRequest(`/api/v1/super-admin/users/${editingUser.id}`, {
          method: 'PATCH',
          body: {
            name: uName,
            phone: uPhone,
            superRoleId: uRoleId,
            status: uStatus,
            password: uPassword || undefined,
          },
        });
        onToast(`Updated platform user "${uName}".`);
      } else {
        await apiRequest('/api/v1/super-admin/users', {
          method: 'POST',
          body: {
            name: uName,
            email: uEmail,
            phone: uPhone,
            superRoleId: uRoleId,
            password: uPassword,
            status: uStatus,
          },
        });
        onToast(`Added platform user "${uName}".`);
      }
      setUserModalOpen(false);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save platform user.', 'error');
    } finally {
      setBusy(false);
    }
  }

  // Platform Role actions
  function openCreateRole() {
    setEditingRole(null);
    setRName('');
    setRDesc('');
    setRPerms(['tenants.view', 'platform_logs.view']);
    setRoleModalOpen(true);
  }

  function openEditRole(role: SuperAdminRole) {
    setEditingRole(role);
    setRName(role.name);
    setRDesc(role.description || '');
    setRPerms(role.permissions);
    setRoleModalOpen(true);
  }

  function togglePerm(perm: SuperAdminPermission) {
    setRPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  }

  async function handleSaveSuperRole(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingRole) {
        await apiRequest(`/api/v1/super-admin/roles/${editingRole.id}`, {
          method: 'PATCH',
          body: { name: rName, description: rDesc, permissions: rPerms },
        });
        onToast(`Updated platform role "${rName}".`);
      } else {
        await apiRequest('/api/v1/super-admin/roles', {
          method: 'POST',
          body: { name: rName, description: rDesc, permissions: rPerms },
        });
        onToast(`Created platform role "${rName}".`);
      }
      setRoleModalOpen(false);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save platform role.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRole(role: SuperAdminRole) {
    setBusy(true);
    try {
      await apiRequest(`/api/v1/super-admin/roles/${role.id}`, { method: 'DELETE' });
      await loadOverview();
      onToast(`Deleted platform role "${role.name}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete role.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignRole(e: React.FormEvent) {
    e.preventDefault();
    if (!assignUserId || !assignRoleId) return;
    setBusy(true);
    try {
      await apiRequest('/api/v1/super-admin/roles/assign', {
        method: 'POST',
        body: { userId: assignUserId, superRoleId: assignRoleId },
      });
      await loadOverview();
      onToast('Platform role assigned successfully.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to assign role.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const filteredTenants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (overview?.tenants || []).filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        (t.ownerName || '').toLowerCase().includes(q) ||
        (t.ownerEmail || '').toLowerCase().includes(q) ||
        t.packageName.toLowerCase().includes(q)
    );
  }, [overview?.tenants, search]);

  if (loading || !overview) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading Super Admin Control Plane...
      </div>
    );
  }

  // =========================================================================
  // SECTION 1: TENANTS CONTROL PLANE (/super-admin/tenants)
  // =========================================================================
  if (section === 'tenants') {
    const tenantColumns: DataTableColumn<AdminOverviewPayload['tenants'][number]>[] = [
      {
        key: 'business',
        header: 'Business & Workspace Slug',
        render: (t) => (
          <div>
            <div className="font-semibold text-slate-900">{t.name}</div>
            <div className="font-mono text-[11px] text-slate-500">{t.slug}</div>
          </div>
        ),
      },
      {
        key: 'owner',
        header: 'Owner & Contact',
        render: (t) => (
          <div>
            <div className="font-medium text-slate-800">{t.ownerName || 'Workspace Owner'}</div>
            <div className="text-[11px] text-slate-500">
              {t.ownerEmail || '—'} · {t.ownerPhone || t.branding.phone}
            </div>
          </div>
        ),
      },
      {
        key: 'plan',
        header: 'Active Plan & Expiry',
        render: (t) => {
          const overrideCount = Object.keys(t.featureOverrides || {}).length;
          return (
            <div>
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <span>{t.packageName}</span>
                {overrideCount > 0 && (
                  <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                    {overrideCount} custom
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                {t.billingCycle} · Exp: {t.subscriptionEndsAt || t.trialEndsAt || '—'}
              </div>
            </div>
          );
        },
      },
      {
        key: 'usage',
        header: 'Usage vs Quota',
        render: (t) => (
          <div className="font-mono text-[11px] text-slate-700 space-y-0.5">
            <div>
              Branches: <strong>{t.branchCount}</strong>/{t.packageQuotas.maxBranches} · Users:{' '}
              <strong>{t.userCount}</strong>/{t.packageQuotas.maxUsers}
            </div>
            <div>
              Products: <strong>{t.productCount}</strong>/{t.packageQuotas.maxProducts}
            </div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        align: 'center',
        render: (t) => (
          <span
            className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${TENANT_STATUS_BADGE[t.status]}`}
          >
            {t.status}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Control Actions',
        align: 'right',
        render: (t) => (
          <div className="inline-flex flex-wrap justify-end items-center gap-1">
            <button
              type="button"
              onClick={() => openEditTenant(t)}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => openTenantFeatures(t)}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
              title="Enable or disable modules for this tenant"
            >
              <SlidersHorizontal className="h-3 w-3" />
              Features
            </button>
            <button
              type="button"
              onClick={() => handleToggleTenantStatus(t)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              title={t.status === 'suspended' ? 'Activate tenant' : 'Suspend tenant'}
            >
              {t.status === 'suspended' ? <PlayCircle className="h-3 w-3 text-emerald-600" /> : <PauseCircle className="h-3 w-3 text-amber-600" />}
              {t.status === 'suspended' ? 'Activate' : 'Suspend'}
            </button>
            <button
              type="button"
              onClick={() => {
                setResetTenant(t);
                setResetPassword('');
              }}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Reset Pass
            </button>
            <button
              type="button"
              onClick={() => handleImpersonate(t.id)}
              className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <ExternalLink className="h-3 w-3" />
              Impersonate
            </button>
          </div>
        ),
      },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">Tenant Workspaces Control Plane</h1>
            <p className="text-xs text-slate-600">
              Provision isolated tenants, override plans, monitor quota usage, reset owner passwords, and launch audited support sessions.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadOverview}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setCreateTenantOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Tenant
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Total Tenants</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900">{overview.tenants.length}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Active / Trial</div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-700">
              {overview.tenants.filter((t) => t.status === 'active' || t.status === 'trial').length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Active SaaS Packages</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900">
              {overview.packages.filter((p) => p.status === 'active').length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Platform Staff</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900">{overview.superAdminUsers.length}</div>
          </div>
        </div>

        <DataTable
          rows={filteredTenants}
          columns={tenantColumns}
          getRowKey={(t) => t.id}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search business name, slug, owner email, or plan..."
        />

        {/* Create Tenant Modal */}
        <FormModal
          open={createTenantOpen}
          onClose={() => setCreateTenantOpen(false)}
          title="Provision New Tenant Workspace"
          subtitle="Creates an isolated tenant with default branch, 3 drawers, owner account, and Chart of Accounts."
          size="md"
          onSubmit={handleCreateTenant}
          submitLabel="Create Tenant"
          submitting={busy}
        >
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business Name *</label>
              <input
                type="text"
                required
                value={tBizName}
                onChange={(e) => setTBizName(e.target.value)}
                placeholder="e.g. Sylhet Digital Telecom"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Full Name *</label>
                <input
                  type="text"
                  required
                  value={tOwnerName}
                  onChange={(e) => setTOwnerName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Phone</label>
                <input
                  type="text"
                  value={tOwnerPhone}
                  onChange={(e) => setTOwnerPhone(e.target.value)}
                  placeholder="+880 17..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Email *</label>
                <input
                  type="email"
                  required
                  value={tOwnerEmail}
                  onChange={(e) => setTOwnerEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Password *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={tOwnerPass}
                  onChange={(e) => setTOwnerPass(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subscription Package</label>
                <select
                  value={tPackageId}
                  onChange={(e) => setTPackageId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {overview.packages
                    .filter((p) => p.status !== 'archived')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatBDT(p.prices.monthly)}/mo)
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Billing Cycle</label>
                <select
                  value={tCycle}
                  onChange={(e) => setTCycle(e.target.value as BillingCycle)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="trial">Trial</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
            </div>
          </div>
        </FormModal>

        {/* Edit Tenant Modal */}
        <FormModal
          open={Boolean(editTenant)}
          onClose={() => setEditTenant(null)}
          title={`Manage Tenant — ${editTenant?.name || ''}`}
          subtitle="Update business profile, override subscription package, extend trial/expiry, or change status."
          size="md"
          onSubmit={handleUpdateTenant}
          submitLabel="Save Changes"
          submitting={busy}
        >
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business Name</label>
              <input
                type="text"
                required
                value={etName}
                onChange={(e) => setEtName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Name</label>
                <input
                  type="text"
                  value={etOwnerName}
                  onChange={(e) => setEtOwnerName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Phone</label>
                <input
                  type="text"
                  value={etOwnerPhone}
                  onChange={(e) => setEtOwnerPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subscription Package</label>
                <select
                  value={etPackageId}
                  onChange={(e) => setEtPackageId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {overview.packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={etStatus}
                  onChange={(e) => setEtStatus(e.target.value as TenantStatus)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="active">Active</option>
                  <option value="trial">Trial</option>
                  <option value="grace">Grace Period</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subscription / Trial Expiry</label>
                <input
                  type="date"
                  value={etExpiry}
                  onChange={(e) => setEtExpiry(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Quick Extend (+ Days)</label>
                <input
                  type="number"
                  min="0"
                  value={etExtendDays}
                  onChange={(e) => setEtExtendDays(e.target.value)}
                  placeholder="e.g. 14"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>
          </div>
        </FormModal>

        {/* Reset Owner Password Modal */}
        <FormModal
          open={Boolean(resetTenant)}
          onClose={() => setResetTenant(null)}
          title={`Reset Owner Password — ${resetTenant?.name || ''}`}
          subtitle="Sets a new scrypt-hashed password for the workspace owner and writes an audit log entry."
          size="sm"
          onSubmit={handleResetOwnerPassword}
          submitLabel="Reset Password"
          submitVariant="danger"
          submitting={busy}
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">New Owner Password (min 6 chars) *</label>
            <input
              type="password"
              required
              minLength={6}
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="Enter new strong password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </FormModal>

        {/* Per-Tenant Feature Overrides Modal */}
        <FormModal
          open={Boolean(featureTenant)}
          onClose={() => setFeatureTenant(null)}
          title={`Tenant Module Overrides — ${featureTenant?.name || ''}`}
          subtitle={`Customize enabled modules for this shop independently of their "${featureTenant?.packageName || ''}" plan. Changes apply immediately in the tenant sidebar.`}
          size="lg"
          onSubmit={handleSaveTenantFeatures}
          submitLabel="Save Module Overrides"
          submitting={busy}
        >
          {(() => {
            const tenantPkg = overview.packages.find((p) => p.id === featureTenant?.packageId);
            const planDefaults = tenantPkg
              ? resolveEffectiveTenantFeatures(tenantPkg.features)
              : DEFAULT_PACKAGE_FEATURES;
            return (
              <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                {PACKAGE_FEATURE_DEFINITIONS.map((def) => {
                  const planOn = planDefaults[def.key];
                  const mode = tenantOverridesDraft[def.key] || 'inherit';
                  return (
                    <div
                      key={def.key}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900">{def.label}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              planOn
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            Plan: {planOn ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">{def.desc}</div>
                      </div>
                      <select
                        aria-label={`${def.label} override`}
                        value={mode}
                        onChange={(e) =>
                          setTenantOverridesDraft((prev) => ({
                            ...prev,
                            [def.key]: e.target.value as 'inherit' | 'enable' | 'disable',
                          }))
                        }
                        className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold ${
                          mode === 'enable'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : mode === 'disable'
                            ? 'border-red-300 bg-red-50 text-red-900'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        <option value="inherit">Inherit Plan ({planOn ? 'ON' : 'OFF'})</option>
                        <option value="enable">Force Enable</option>
                        <option value="disable">Force Disable</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </FormModal>
      </div>
    );
  }

  // =========================================================================
  // SECTION 2: 100% DYNAMIC PACKAGES (/super-admin/packages)
  // =========================================================================
  if (section === 'packages') {
    const pkgColumns: DataTableColumn<SubscriptionPackage>[] = [
      {
        key: 'order',
        header: 'Order',
        align: 'center',
        render: (p) => <span className="font-mono font-bold text-slate-700">#{p.sortOrder}</span>,
      },
      {
        key: 'name',
        header: 'Package Name & Audience',
        render: (p) => (
          <div>
            <div className="font-semibold text-slate-900">{p.name}</div>
            <div className="text-[11px] text-slate-500">{p.audience}</div>
          </div>
        ),
      },
      {
        key: 'pricing',
        header: 'Monthly / Quarterly / Yearly',
        render: (p) => (
          <div className="font-mono text-[11px] text-slate-800">
            <strong>{formatBDT(p.prices.monthly)}</strong> / {formatBDT(p.prices.quarterly)} / {formatBDT(p.prices.yearly)}
          </div>
        ),
      },
      {
        key: 'quotas',
        header: 'Quotas (Br / Usr / Prod)',
        render: (p) => (
          <span className="font-mono text-[11px] text-slate-700">
            {p.quotas.maxBranches} br · {p.quotas.maxUsers} usr · {p.quotas.maxProducts.toLocaleString()} prod
          </span>
        ),
      },
      {
        key: 'trial',
        header: 'Modules & Trial',
        align: 'center',
        render: (p) => {
          const eff = resolveEffectiveTenantFeatures(p.features);
          const enabledCount = PACKAGE_FEATURE_DEFINITIONS.filter((d) => eff[d.key]).length;
          return (
            <div className="font-mono text-[11px] text-slate-600">
              <div className="font-semibold text-teal-800">
                {enabledCount}/{PACKAGE_FEATURE_DEFINITIONS.length} modules
              </div>
              <div>
                {p.trialDays}d trial · {p.graceDays ?? 7}d grace
              </div>
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        align: 'center',
        render: (p) => (
          <span
            className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
              p.status === 'active'
                ? 'bg-emerald-50 text-emerald-800'
                : p.status === 'inactive'
                ? 'bg-amber-50 text-amber-800'
                : 'bg-slate-200 text-slate-600'
            }`}
          >
            {p.status}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (p) => (
          <button
            type="button"
            onClick={() => openEditPackage(p)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Edit3 className="h-3 w-3" />
            Edit Plan
          </button>
        ),
      },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">100% Dynamic Subscription Packages</h1>
            <p className="text-xs text-slate-600">
              Create, edit, reorder, activate/deactivate, or archive SaaS plans. Changes reflect live on the public landing page and tenant upgrade flows.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreatePackage}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Package
          </button>
        </div>

        <DataTable
          rows={overview.packages}
          columns={pkgColumns}
          getRowKey={(p) => p.id}
        />

        <FormModal
          open={pkgModalOpen}
          onClose={() => setPkgModalOpen(false)}
          title={editingPkg ? `Edit Package — ${editingPkg.name}` : 'Create Dynamic SaaS Package'}
          size="lg"
          onSubmit={handleSavePackage}
          submitLabel={editingPkg ? 'Save Package' : 'Create Package'}
          submitting={busy}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Package Name *</label>
                <input
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={pStatus}
                  onChange={(e) => setPStatus(e.target.value as 'active' | 'inactive' | 'archived')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="active">Active (Live on Landing)</option>
                  <option value="inactive">Inactive (Hidden)</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Target Audience</label>
                <input
                  type="text"
                  value={pAudience}
                  onChange={(e) => setPAudience(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Display Sort Order</label>
                <input
                  type="number"
                  min="1"
                  value={pSort}
                  onChange={(e) => setPSort(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Monthly (৳)</label>
                <input type="number" value={pMonthly} onChange={(e) => setPMonthly(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Quarterly (৳)</label>
                <input type="number" value={pQuarterly} onChange={(e) => setPQuarterly(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Yearly (৳)</label>
                <input type="number" value={pYearly} onChange={(e) => setPYearly(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Trial Days</label>
                <input type="number" value={pTrial} onChange={(e) => setPTrial(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Grace Days</label>
                <input type="number" value={pGrace} onChange={(e) => setPGrace(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Max Branches</label>
                <input type="number" min="1" value={pMaxBranches} onChange={(e) => setPMaxBranches(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Max Users</label>
                <input type="number" min="1" value={pMaxUsers} onChange={(e) => setPMaxUsers(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Max Products</label>
                <input type="number" min="50" value={pMaxProducts} onChange={(e) => setPMaxProducts(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Monthly Txns</label>
                <input type="number" min="100" value={pMaxTxns} onChange={(e) => setPMaxTxns(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs" />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-800">
                  Included Modules & Features ({PACKAGE_FEATURE_DEFINITIONS.filter((d) => pFeatures[d.key]).length}/{PACKAGE_FEATURE_DEFINITIONS.length})
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const allOn = { ...DEFAULT_PACKAGE_FEATURES };
                      for (const d of PACKAGE_FEATURE_DEFINITIONS) allOn[d.key] = true;
                      setPFeatures(allOn);
                    }}
                    className="text-teal-700 font-semibold hover:underline cursor-pointer"
                  >
                    Enable All
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[260px] overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                {PACKAGE_FEATURE_DEFINITIONS.map((def) => {
                  const checked = Boolean(pFeatures[def.key]);
                  return (
                    <label
                      key={def.key}
                      className={`flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                        checked ? 'border-teal-500 bg-white' : 'border-slate-200 bg-slate-100/70 opacity-80'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setPFeatures((prev) => ({ ...prev, [def.key]: e.target.checked }))
                        }
                        className="mt-0.5 rounded border-slate-300 text-teal-700"
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold text-slate-900">{def.label}</span>
                        <span className="block text-[10px] text-slate-500 leading-snug">{def.desc}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </FormModal>
      </div>
    );
  }

  // =========================================================================
  // SECTION 3: COUPONS & BILLING (/super-admin/coupons)
  // =========================================================================
  if (section === 'coupons') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">Coupons & Platform Billing</h1>
            <p className="text-xs text-slate-600">Manage referral/promo codes and inspect tenant subscription invoices.</p>
          </div>
          <button
            type="button"
            onClick={() => setCouponModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Promo Coupon
          </button>
        </div>

        <DataTable
          rows={overview.coupons}
          getRowKey={(c) => c.id}
          columns={[
            { key: 'code', header: 'Promo Code', render: (c) => <span className="font-mono font-bold text-slate-900">{c.code}</span> },
            { key: 'discount', header: 'Discount', render: (c) => <span className="font-mono">{c.type === 'percent' ? `${c.value}%` : formatBDT(c.value)}</span> },
            { key: 'min', header: 'Min Plan Value', align: 'right', render: (c) => <span className="font-mono">{formatBDT(c.minAmount)}</span> },
            { key: 'uses', header: 'Redemptions', align: 'center', render: (c) => <span className="font-mono">{c.usedCount} / {c.maxUses}</span> },
            { key: 'exp', header: 'Expires', render: (c) => <span className="font-mono text-slate-600">{c.expiresAt}</span> },
          ]}
        />

        <FormModal
          open={couponModalOpen}
          onClose={() => setCouponModalOpen(false)}
          title="Add Promo / Referral Coupon"
          size="sm"
          onSubmit={handleCreateCoupon}
          submitLabel="Create Coupon"
          submitting={busy}
        >
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Coupon Code *</label>
              <input type="text" required value={cCode} onChange={(e) => setCCode(e.target.value.toUpperCase())} placeholder="e.g. EID25" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
                <select value={cType} onChange={(e) => setCType(e.target.value as 'percent' | 'flat')} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                  <option value="percent">Percent (%)</option>
                  <option value="flat">Flat (৳)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Value</label>
                <input type="number" min="1" value={cValue} onChange={(e) => setCValue(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Min Order (৳)</label>
                <input type="number" min="0" value={cMin} onChange={(e) => setCMin(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Max Uses</label>
                <input type="number" min="1" value={cMaxUses} onChange={(e) => setCMaxUses(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date</label>
              <input type="date" value={cExpires} onChange={(e) => setCExpires(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
          </div>
        </FormModal>
      </div>
    );
  }

  // =========================================================================
  // SECTION 3B: PLATFORM ACCOUNTING (/super-admin/accounting)
  // =========================================================================
  if (section === 'accounting') {
    const entries = overview.platformAccountingEntries || [];
    const totalIncome = entries
      .filter((e) => e.type === 'income')
      .reduce((sum, e) => sum + e.amount, 0);
    const totalExpense = entries
      .filter((e) => e.type === 'expense')
      .reduce((sum, e) => sum + e.amount, 0);
    const netProfit = totalIncome - totalExpense;

    const filteredEntries = entries.filter((e) => {
      if (acctTypeFilter !== 'all' && e.type !== acctTypeFilter) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        e.category.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.referenceNo.toLowerCase().includes(q) ||
        (e.tenantName || '').toLowerCase().includes(q)
      );
    });

    const acctCols: DataTableColumn<PlatformAccountingEntry>[] = [
      {
        key: 'date',
        header: 'Date & Ref',
        render: (e) => (
          <div>
            <div className="font-mono text-xs font-semibold text-slate-900">{e.date}</div>
            <div className="font-mono text-[10px] text-slate-500">{e.referenceNo}</div>
          </div>
        ),
      },
      {
        key: 'type',
        header: 'Type',
        align: 'center',
        render: (e) => (
          <span
            className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
              e.type === 'income'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {e.type}
          </span>
        ),
      },
      {
        key: 'details',
        header: 'Category & Description',
        render: (e) => (
          <div>
            <div className="font-semibold text-slate-900">{e.category}</div>
            <div className="text-[11px] text-slate-600">{e.description}</div>
          </div>
        ),
      },
      {
        key: 'tenant',
        header: 'Tenant / Method',
        render: (e) => (
          <div>
            <div className="text-xs font-medium text-slate-800">{e.tenantName || 'Platform General'}</div>
            <div className="text-[11px] text-slate-500">{e.paymentMethod}</div>
          </div>
        ),
      },
      {
        key: 'amount',
        header: 'Amount',
        align: 'right',
        render: (e) => (
          <span
            className={`font-mono text-xs font-bold ${
              e.type === 'income' ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {e.type === 'income' ? '+' : '-'}
            {formatBDT(e.amount)}
          </span>
        ),
      },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Platform Accounting (SaaS Income & Expenses)
            </h1>
            <p className="text-xs text-slate-600">
              Track subscription revenue, onboarding fees, cloud server bills, SMS costs, and overall SaaS profit in one place.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setAcctType('income');
              setAcctCategory('Subscription Payment');
              setAcctDesc('');
              setAcctAmount('');
              setAcctRef('');
              setAcctTenantId('');
              setAcctModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Record Income / Expense
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <div className="text-xs font-medium text-emerald-900">Total Platform Income</div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-700">
              {formatBDT(totalIncome)}
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
            <div className="text-xs font-medium text-rose-900">Total Platform Expenses</div>
            <div className="mt-1 font-mono text-2xl font-bold text-rose-700">
              {formatBDT(totalExpense)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-600">Net Platform Profit</div>
            <div
              className={`mt-1 font-mono text-2xl font-bold ${
                netProfit >= 0 ? 'text-teal-700' : 'text-rose-700'
              }`}
            >
              {formatBDT(netProfit)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-600">Ledger Entries</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900">
              {entries.length}
            </div>
          </div>
        </div>

        <DataTable
          rows={filteredEntries}
          columns={acctCols}
          getRowKey={(e) => e.id}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search category, tenant, description, or reference..."
          toolbarLeft={
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              {(['all', 'income', 'expense'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAcctTypeFilter(t)}
                  className={`rounded-md px-3 py-1 font-semibold capitalize cursor-pointer ${
                    acctTypeFilter === t
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t === 'all' ? 'All Entries' : t === 'income' ? 'Income' : 'Expenses'}
                </button>
              ))}
            </div>
          }
        />

        <FormModal
          open={acctModalOpen}
          onClose={() => setAcctModalOpen(false)}
          title="Record Platform Income or Expense"
          subtitle="Adds an entry directly to the SaaS Platform Accounting ledger."
          size="md"
          onSubmit={handleCreatePlatformAccounting}
          submitLabel="Save Ledger Entry"
          submitting={busy}
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Entry Type *</label>
                <select
                  value={acctType}
                  onChange={(e) => {
                    const next = e.target.value as 'income' | 'expense';
                    setAcctType(next);
                    setAcctCategory(next === 'income' ? 'Subscription Payment' : 'Cloud & Server Hosting');
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="income">Income (Revenue)</option>
                  <option value="expense">Expense (Cost)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date *</label>
                <input
                  type="date"
                  required
                  value={acctDate}
                  onChange={(e) => setAcctDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category *</label>
                <select
                  value={acctCategory}
                  onChange={(e) => setAcctCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {acctType === 'income' ? (
                    <>
                      <option value="Subscription Payment">Subscription Payment</option>
                      <option value="Onboarding & Setup Fee">Onboarding & Setup Fee</option>
                      <option value="Custom Feature Add-on">Custom Feature Add-on</option>
                      <option value="SMS / API Credit Top-Up">SMS / API Credit Top-Up</option>
                      <option value="Other Income">Other Income</option>
                    </>
                  ) : (
                    <>
                      <option value="Cloud & Server Hosting">Cloud & Server Hosting</option>
                      <option value="SMS & OTP Gateway">SMS & OTP Gateway</option>
                      <option value="Support & Engineering Staff">Support & Engineering Staff</option>
                      <option value="Marketing & Ads">Marketing & Ads</option>
                      <option value="Office & Operations">Office & Operations</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Amount (৳) *</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={acctAmount}
                  onChange={(e) => setAcctAmount(e.target.value)}
                  placeholder="e.g. 5490"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Description *</label>
              <input
                type="text"
                required
                value={acctDesc}
                onChange={(e) => setAcctDesc(e.target.value)}
                placeholder="e.g. Quarterly Growth plan renewal via bKash Merchant"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Method</label>
                <select
                  value={acctMethod}
                  onChange={(e) => setAcctMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="bKash Merchant">bKash Merchant</option>
                  <option value="Nagad Merchant">Nagad Merchant</option>
                  <option value="Card / Gateway">Card / Gateway</option>
                  <option value="Cash">Cash</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reference No</label>
                <input
                  type="text"
                  value={acctRef}
                  onChange={(e) => setAcctRef(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Linked Tenant (Optional)</label>
              <select
                value={acctTenantId}
                onChange={(e) => setAcctTenantId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">Platform General (No specific tenant)</option>
                {overview.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.slug})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </FormModal>
      </div>
    );
  }

  // =========================================================================
  // SECTION 4: PLATFORM INTERNAL USERS (/super-admin/users)
  // =========================================================================
  if (section === 'users') {
    const userCols: DataTableColumn<SafeSuperAdminUser>[] = [
      {
        key: 'name',
        header: 'Platform Staff Member',
        render: (u) => (
          <div>
            <div className="font-semibold text-slate-900">{u.name}</div>
            <div className="text-[11px] text-slate-500">{u.email}</div>
          </div>
        ),
      },
      { key: 'phone', header: 'Phone', render: (u) => <span className="text-slate-600">{u.phone || '—'}</span> },
      {
        key: 'role',
        header: 'Platform Role',
        render: (u) => (
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-teal-300">
            <ShieldCheck className="h-3 w-3" />
            {u.superRoleName}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        align: 'center',
        render: (u) => (
          <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${u.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
            {u.status}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        render: (u) => (
          <button
            type="button"
            onClick={() => openEditUser(u)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Edit3 className="h-3 w-3" />
            Edit
          </button>
        ),
      },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">Super Admin Platform Users</h1>
            <p className="text-xs text-slate-600">
              Internal SaaS operations team completely isolated from tenant-level staff accounts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/super-admin/roles/assign')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Assign Role
            </button>
            <button
              type="button"
              onClick={openCreateUser}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Platform User
            </button>
          </div>
        </div>

        <DataTable rows={overview.superAdminUsers} columns={userCols} getRowKey={(u) => u.id} />

        <FormModal
          open={userModalOpen}
          onClose={() => setUserModalOpen(false)}
          title={editingUser ? `Edit Platform User — ${editingUser.name}` : 'Add Platform User'}
          size="md"
          onSubmit={handleSaveSuperUser}
          submitLabel={editingUser ? 'Save User' : 'Create Platform User'}
          submitting={busy}
        >
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input type="text" required value={uName} onChange={(e) => setUName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                <input type="text" value={uPhone} onChange={(e) => setUPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Work Email *</label>
              <input
                type="email"
                required
                disabled={Boolean(editingUser)}
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-100"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Platform Role *</label>
                <select value={uRoleId} onChange={(e) => setURoleId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                  {overview.superAdminRoles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Account Status</label>
                <select value={uStatus} onChange={(e) => setUStatus(e.target.value as 'active' | 'disabled')} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {editingUser ? 'Reset Password (Optional)' : 'Password (min 6 chars) *'}
              </label>
              <input
                type="password"
                required={!editingUser}
                minLength={editingUser ? undefined : 6}
                value={uPassword}
                onChange={(e) => setUPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </FormModal>
      </div>
    );
  }

  // =========================================================================
  // SECTION 5: ASSIGN PLATFORM ROLE (/super-admin/roles/assign)
  // =========================================================================
  if (section === 'assign_role') {
    const selectedRole = overview.superAdminRoles.find((r) => r.id === assignRoleId);
    return (
      <div className="space-y-5 max-w-2xl">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Assign Platform Role</h1>
          <p className="text-xs text-slate-600">
            Select from created Super Admin platform users and assign an internal platform RBAC role.
          </p>
        </div>

        <form onSubmit={handleAssignRole} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Select Platform User (from Super Admin Users) *
            </label>
            <select
              value={assignUserId}
              onChange={(e) => {
                setAssignUserId(e.target.value);
                const found = overview.superAdminUsers.find((u) => u.id === e.target.value);
                if (found) setAssignRoleId(found.superRoleId);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            >
              {overview.superAdminUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email}) — Current: {u.superRoleName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Target Platform Role *</label>
            <select
              value={assignRoleId}
              onChange={(e) => setAssignRoleId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            >
              {overview.superAdminRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {selectedRole && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
              <div className="font-semibold text-slate-900">Granted Permissions for "{selectedRole.name}"</div>
              <div className="flex flex-wrap gap-1.5">
                {selectedRole.permissions.map((p) => (
                  <span key={p} className="rounded bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] text-teal-800">
                    {p === '*' ? 'ALL PLATFORM PERMISSIONS (*)' : p}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-60"
            >
              <UserCheck className="h-3.5 w-3.5" />
              Save Role Assignment
            </button>
          </div>
        </form>
      </div>
    );
  }

  // =========================================================================
  // SECTION 6: PLATFORM ROLES (/super-admin/roles)
  // =========================================================================
  const roleCols: DataTableColumn<SuperAdminRole>[] = [
    {
      key: 'name',
      header: 'Platform Role',
      render: (r) => (
        <div>
          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
            <span>{r.name}</span>
            {r.isSystem && (
              <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-teal-300">System</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500">{r.description || 'Custom platform RBAC role'}</div>
        </div>
      ),
    },
    {
      key: 'perms',
      header: 'Permissions',
      render: (r) => (
        <div className="flex flex-wrap gap-1 max-w-md">
          {r.permissions.map((p) => (
            <span key={p} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
              {p === '*' ? 'Full Access (*)' : p}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'users',
      header: 'Assigned Users',
      align: 'center',
      render: (r) => (
        <span className="font-mono font-semibold text-slate-800">
          {overview.superAdminUsers.filter((u) => u.superRoleId === r.id).length}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openEditRole(r)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Edit3 className="h-3 w-3" />
            Edit
          </button>
          {!r.isSystem && (
            <button
              type="button"
              onClick={() => handleDeleteRole(r)}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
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
          <h1 className="font-display text-xl font-bold text-slate-900">Super Admin Platform Roles (RBAC)</h1>
          <p className="text-xs text-slate-600">
            Define isolated internal roles with granular platform permissions completely separate from tenant RBAC.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/super-admin/roles/assign')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Assign Role
          </button>
          <button
            type="button"
            onClick={openCreateRole}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Platform Role
          </button>
        </div>
      </div>

      <DataTable rows={overview.superAdminRoles} columns={roleCols} getRowKey={(r) => r.id} />

      <FormModal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        title={editingRole ? `Edit Platform Role — ${editingRole.name}` : 'Create Platform Role'}
        size="lg"
        onSubmit={handleSaveSuperRole}
        submitLabel={editingRole ? 'Save Role' : 'Create Role'}
        submitting={busy}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Role Name *</label>
              <input type="text" required value={rName} onChange={(e) => setRName(e.target.value)} placeholder="e.g. Support Agent" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
              <input type="text" value={rDesc} onChange={(e) => setRDesc(e.target.value)} placeholder="Role scope" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
          </div>

          {!editingRole?.isSystem ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">Platform Permissions Matrix</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SUPER_PERMISSION_LIST.map((p) => {
                  const checked = rPerms.includes(p.key);
                  return (
                    <label
                      key={p.key}
                      className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs cursor-pointer ${
                        checked ? 'border-teal-600 bg-teal-50/70' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePerm(p.key)}
                        className="mt-0.5 rounded border-slate-300 text-teal-700"
                      />
                      <span>
                        <span className="block font-semibold text-slate-900">{p.label}</span>
                        <span className="block text-[11px] text-slate-500">{p.desc}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-teal-700" />
              System Platform Super Admin retains unrestricted wildcard permissions (*).
            </div>
          )}
        </div>
      </FormModal>
    </div>
  );
}
