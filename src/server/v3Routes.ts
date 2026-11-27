import type { Router, Response } from 'express';
import {
  hashSecret,
  requireAuth,
  requirePermission,
  requireSuperAdminPermission,
  requireTenantContext,
  type AuthedRequest,
} from './auth.ts';
import {
  erpDb,
  nextPurchaseNo,
  nextVoucherNo,
  seedChartOfAccountsForTenant,
  todayIso,
  uid,
  type ErpDatabaseState,
} from './db/store.ts';
import {
  buildReversalDraft,
  buildValidatedJournalVoucher,
  type JournalDraft,
} from '../shared/accountingEngine.ts';
import {
  applyDrawerDueCollection,
  applyShiftCorrectionsToSnapshot,
  calculateNetSalaryStructure,
  calculatePurchaseOrderTotals,
  computeWeightedAverageCost,
  normalizeDrawerDues,
  resolveExpenseCreditAccount,
  roundMoney,
} from '../shared/commissionEngine.ts';
import type {
  Branch,
  CategoryDrawer,
  CategoryType,
  CustomerCreditEntry,
  DrawerHead,
  DueCollectionRecord,
  ExpenseCategory,
  ExpensePaymentSource,
  ExpenseRecord,
  PackageFeatureFlags,
  PlatformAccountingEntry,
  PosShiftCorrection,
  PosShiftSession,
  ProductCategory,
  ProductVariant,
  PurchaseOrder,
  PurchaseOrderItem,
  SalaryComponentLine,
  ShiftBalanceSnapshot,
  StaffPayrollPayment,
  StaffSalaryStructure,
  SubscriptionPackage,
  SuperAdminPermission,
  SuperAdminRole,
  SuperAdminUser,
  Tenant,
  TenantStatus,
} from '../shared/types.ts';

function activeTenantId(req: AuthedRequest): string {
  const s = req.session!;
  return (s.impersonation ? s.impersonation.tenantId : s.tenantId)!;
}

function resolveBranchId(
  req: AuthedRequest,
  draft: ErpDatabaseState,
  tenantId: string,
  requestedBranchId?: string
): string {
  const headerBranch = typeof req.headers['x-branch-id'] === 'string' ? req.headers['x-branch-id'].trim() : undefined;
  const preferred = requestedBranchId || headerBranch || req.session?.branchId || undefined;
  const branch =
    draft.branches.find((b) => b.tenantId === tenantId && b.id === preferred) ||
    draft.branches.find((b) => b.tenantId === tenantId && b.isDefault) ||
    draft.branches.find((b) => b.tenantId === tenantId);
  if (!branch) throw new Error('No active branch configured for workspace.');
  return branch.id;
}

function getOrCreateDrawer(
  draft: ErpDatabaseState,
  tenantId: string,
  branchId: string,
  head: DrawerHead
): CategoryDrawer {
  let drawer = draft.categoryDrawers.find(
    (d) => d.tenantId === tenantId && d.branchId === branchId && d.head === head
  );
  if (!drawer) {
    const labels: Record<DrawerHead, string> = {
      product_service: 'Product & Service Drawer',
      mfs: 'MFS & Bangla QR Drawer',
      flexiload: 'Flexiload Drawer',
    };
    drawer = {
      id: uid('drw'),
      tenantId,
      branchId,
      head,
      label: labels[head],
      cashBalance: 0,
      digitalBalance: 0,
      totalDueOutstanding: 0,
      totalDueCollected: 0,
      updatedAt: new Date().toISOString(),
    };
    draft.categoryDrawers.push(drawer);
  }
  return drawer;
}

function ensureDefaultExpenseCategories(draft: ErpDatabaseState, tenantId: string): ExpenseCategory[] {
  const existing = draft.expenseCategories.filter((c) => c.tenantId === tenantId);
  if (existing.length > 0) return existing;
  const defaults: Array<{ name: string; accountCode: string; description: string }> = [
    { name: 'Shop Rent', accountCode: '5110', description: 'Monthly counter & store rent' },
    { name: 'Electricity & Internet', accountCode: '5120', description: 'Power, broadband & utilities' },
    { name: 'Staff Tea & Snacks', accountCode: '5140', description: 'Daily counter refreshment' },
    { name: 'Maintenance', accountCode: '5140', description: 'Repairs, AC & fixtures' },
    { name: 'Transport', accountCode: '5140', description: 'Courier & local delivery' },
  ];
  const created = defaults.map((d) => ({
    id: uid('ecat'),
    tenantId,
    name: d.name,
    accountCode: d.accountCode,
    description: d.description,
    isActive: true,
  }));
  draft.expenseCategories.push(...created);
  return created;
}

function ensureExpenseCoaAccount(draft: ErpDatabaseState, tenantId: string, code: string): string {
  const found = draft.chartOfAccounts.find((a) => a.tenantId === tenantId && a.code === code && a.active);
  if (found) return found.code;
  const fallback = draft.chartOfAccounts.find((a) => a.tenantId === tenantId && a.code === '5110' && a.active);
  if (fallback) return fallback.code;
  draft.chartOfAccounts.push({
    id: uid('coa'),
    tenantId,
    code: '5110',
    name: 'General Operating Expenses',
    type: 'expense',
    isSystem: true,
    active: true,
  });
  return '5110';
}

function postJournal(draft: ErpDatabaseState, tenantId: string, journalDraft: JournalDraft) {
  const tenant = draft.tenants.find((t) => t.id === tenantId);
  if (!tenant) throw new Error('Tenant not found.');
  const tenantAccounts = draft.chartOfAccounts.filter((a) => a.tenantId === tenantId);
  const voucherNo = nextVoucherNo(draft, tenantId);
  const voucher = buildValidatedJournalVoucher(
    journalDraft,
    tenantAccounts,
    tenant.lockedFiscalPeriods,
    uid('jv'),
    voucherNo
  );
  draft.journalVouchers.unshift(voucher);
  return voucher;
}

function recordAudit(
  draft: ErpDatabaseState,
  req: AuthedRequest,
  tenantId: string | null,
  branchId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  summary: string
): void {
  draft.auditLogs.unshift({
    id: uid('aud'),
    tenantId,
    branchId,
    actorName: req.session?.name || 'System',
    actorRole: req.session?.roleName || 'System',
    impersonatedBy: req.session?.impersonation?.superAdminEmail,
    action,
    entityType,
    entityId,
    summary,
    createdAt: new Date().toISOString(),
  });
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `item-${Date.now().toString().slice(-4)}`;
}

function handleError(res: Response, err: unknown, statusCode = 400): void {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(statusCode).json({ error: message });
}

function toSafeSuperAdminUser(u: SuperAdminUser, roles: SuperAdminRole[]) {
  const role = roles.find((r) => r.id === u.superRoleId);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    superRoleId: u.superRoleId,
    superRoleName: role?.name || 'Unassigned',
    status: u.status,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

export function registerV3Routes(router: Router): void {
  // =========================================================================
  // 1. DUAL-TYPE CATEGORIES (PRODUCT vs SERVICE)
  // =========================================================================

  router.get('/v1/categories', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const typeParam = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : 'ALL';
      const state = erpDb.getReadOnlyState();
      let categories = state.productCategories.filter((c) => c.tenantId === tId);
      if (typeParam === 'PRODUCT' || typeParam === 'SERVICE') {
        categories = categories.filter((c) => (c.type || 'PRODUCT') === typeParam);
      }
      res.json({ categories });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/categories', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      const rawType = String(b.type || '').toUpperCase();
      if (!name) throw new Error('Category name is required.');
      if (rawType !== 'PRODUCT' && rawType !== 'SERVICE') {
        throw new Error('Category type must be PRODUCT or SERVICE.');
      }
      const type = rawType as CategoryType;
      const parentId = b.parentId ? String(b.parentId).trim() : undefined;
      const description = b.description ? String(b.description).trim() : undefined;
      const isActive = b.isActive !== false && b.active !== false;

      const category = erpDb.withTransaction((draft) => {
        if (parentId) {
          const parent = draft.productCategories.find((c) => c.tenantId === tId && c.id === parentId);
          if (!parent) throw new Error('Selected parent category does not exist.');
          if ((parent.type || 'PRODUCT') !== type) {
            throw new Error(`Parent category must also be of type ${type}.`);
          }
        }
        const baseSlug = slugify(b.slug ? String(b.slug) : name);
        let slug = baseSlug;
        let suffix = 2;
        while (draft.productCategories.some((c) => c.tenantId === tId && c.slug === slug)) {
          slug = `${baseSlug}-${suffix++}`;
        }
        const created: ProductCategory = {
          id: uid('cat'),
          tenantId: tId,
          name,
          slug,
          type,
          parentId: parentId || undefined,
          description,
          isActive,
          active: isActive,
        };
        draft.productCategories.push(created);
        recordAudit(draft, req, tId, null, 'CATEGORY_CREATED', 'ProductCategory', created.id, `Created ${type} category "${name}".`);
        return created;
      });
      res.status(201).json({ category });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/v1/categories/:id', requireAuth, requireTenantContext, requirePermission('products:edit'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const category = erpDb.withTransaction((draft) => {
        const found = draft.productCategories.find((c) => c.tenantId === tId && c.id === req.params.id);
        if (!found) throw new Error('Category not found.');

        const nextType: CategoryType =
          b.type !== undefined
            ? String(b.type).toUpperCase() === 'SERVICE'
              ? 'SERVICE'
              : 'PRODUCT'
            : found.type || 'PRODUCT';

        const nextParentId = b.parentId !== undefined ? (b.parentId ? String(b.parentId).trim() : undefined) : found.parentId;
        if (nextParentId) {
          if (nextParentId === found.id) throw new Error('A category cannot be its own parent.');
          const parent = draft.productCategories.find((c) => c.tenantId === tId && c.id === nextParentId);
          if (!parent) throw new Error('Parent category not found.');
          if ((parent.type || 'PRODUCT') !== nextType) {
            throw new Error(`Parent category must match type ${nextType}.`);
          }
        }

        if (b.name !== undefined) {
          const trimmed = String(b.name).trim();
          if (!trimmed) throw new Error('Category name cannot be empty.');
          found.name = trimmed;
          found.slug = slugify(b.slug ? String(b.slug) : trimmed);
        }
        found.type = nextType;
        found.parentId = nextParentId;
        if (b.description !== undefined) found.description = String(b.description).trim() || undefined;
        if (b.isActive !== undefined || b.active !== undefined) {
          const act = b.isActive !== undefined ? Boolean(b.isActive) : Boolean(b.active);
          found.isActive = act;
          found.active = act;
        }
        recordAudit(draft, req, tId, null, 'CATEGORY_UPDATED', 'ProductCategory', found.id, `Updated ${found.type} category "${found.name}".`);
        return found;
      });
      res.json({ category });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 2. ISOLATED SUPER ADMIN INTERNAL USERS & CUSTOM RBAC ROLES
  // =========================================================================

  router.get('/v1/super-admin/roles', requireAuth, requireSuperAdminPermission('super_roles.manage'), (_req, res) => {
    const state = erpDb.getReadOnlyState();
    res.json({ roles: state.superAdminRoles });
  });

  router.post('/v1/super-admin/roles', requireAuth, requireSuperAdminPermission('super_roles.manage'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const name = String(b.name || '').trim();
      const permissions = (Array.isArray(b.permissions) ? b.permissions : []) as SuperAdminPermission[];
      if (!name) throw new Error('Platform role name is required.');
      if (permissions.length === 0) throw new Error('Select at least one platform permission.');

      const role = erpDb.withTransaction((draft) => {
        if (draft.superAdminRoles.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
          throw new Error(`Platform role "${name}" already exists.`);
        }
        const now = new Date().toISOString();
        const created: SuperAdminRole = {
          id: uid('srole'),
          name,
          description: b.description ? String(b.description).trim() : undefined,
          permissions,
          isSystem: false,
          createdAt: now,
          updatedAt: now,
        };
        draft.superAdminRoles.push(created);
        recordAudit(draft, req, null, null, 'SUPER_ROLE_CREATED', 'SuperAdminRole', created.id, `Created Super Admin role "${name}".`);
        return created;
      });
      res.status(201).json({ role });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/v1/super-admin/roles/:id', requireAuth, requireSuperAdminPermission('super_roles.manage'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const role = erpDb.withTransaction((draft) => {
        const found = draft.superAdminRoles.find((r) => r.id === req.params.id);
        if (!found) throw new Error('Super Admin role not found.');
        if (b.name !== undefined) {
          const trimmed = String(b.name).trim();
          if (!trimmed) throw new Error('Role name cannot be empty.');
          found.name = trimmed;
        }
        if (b.description !== undefined) found.description = String(b.description).trim() || undefined;
        if (Array.isArray(b.permissions) && b.permissions.length > 0 && !found.isSystem) {
          found.permissions = b.permissions as SuperAdminPermission[];
        }
        found.updatedAt = new Date().toISOString();
        recordAudit(draft, req, null, null, 'SUPER_ROLE_UPDATED', 'SuperAdminRole', found.id, `Updated Super Admin role "${found.name}".`);
        return found;
      });
      res.json({ role });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete('/v1/super-admin/roles/:id', requireAuth, requireSuperAdminPermission('super_roles.manage'), (req: AuthedRequest, res) => {
    try {
      erpDb.withTransaction((draft) => {
        const idx = draft.superAdminRoles.findIndex((r) => r.id === req.params.id);
        if (idx === -1) throw new Error('Super Admin role not found.');
        const target = draft.superAdminRoles[idx];
        if (target.isSystem) throw new Error('System Platform Super Admin role cannot be deleted.');
        if (draft.superAdminUsers.some((u) => u.superRoleId === target.id)) {
          throw new Error('Reassign platform users from this role before deleting it.');
        }
        draft.superAdminRoles.splice(idx, 1);
        recordAudit(draft, req, null, null, 'SUPER_ROLE_DELETED', 'SuperAdminRole', target.id, `Deleted Super Admin role "${target.name}".`);
      });
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/v1/super-admin/users', requireAuth, requireSuperAdminPermission('super_users.manage'), (_req, res) => {
    const state = erpDb.getReadOnlyState();
    res.json({
      users: state.superAdminUsers.map((u) => toSafeSuperAdminUser(u, state.superAdminRoles)),
    });
  });

  router.post('/v1/super-admin/users', requireAuth, requireSuperAdminPermission('super_users.manage'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const name = String(b.name || '').trim();
      const email = String(b.email || '').trim().toLowerCase();
      const phone = b.phone ? String(b.phone).trim() : undefined;
      const superRoleId = String(b.superRoleId || '').trim();
      const password = String(b.password || '');
      if (!name || !email) throw new Error('Full name and email address are required.');
      if (password.length < 6) throw new Error('Password must be at least 6 characters.');

      const result = erpDb.withTransaction((draft) => {
        if (
          draft.superAdminUsers.some((u) => u.email.toLowerCase() === email) ||
          draft.users.some((u) => u.email.toLowerCase() === email)
        ) {
          throw new Error(`An account with email "${email}" already exists.`);
        }
        const role = draft.superAdminRoles.find((r) => r.id === superRoleId) || draft.superAdminRoles[1] || draft.superAdminRoles[0];
        if (!role) throw new Error('Select a valid platform role.');
        const hashed = hashSecret(password);
        const created: SuperAdminUser = {
          id: uid('susr'),
          name,
          email,
          phone,
          superRoleId: role.id,
          status: b.status === 'disabled' ? 'disabled' : 'active',
          passwordSalt: hashed.salt,
          passwordHash: hashed.hash,
          createdAt: new Date().toISOString(),
        };
        draft.superAdminUsers.push(created);
        recordAudit(draft, req, null, null, 'SUPER_USER_CREATED', 'SuperAdminUser', created.id, `Created Super Admin user ${name} (${email}) with role ${role.name}.`);
        return toSafeSuperAdminUser(created, draft.superAdminRoles);
      });
      res.status(201).json({ user: result });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/v1/super-admin/users/:id', requireAuth, requireSuperAdminPermission('super_users.manage'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const result = erpDb.withTransaction((draft) => {
        const user = draft.superAdminUsers.find((u) => u.id === req.params.id);
        if (!user) throw new Error('Platform user not found.');
        if (b.name !== undefined) user.name = String(b.name).trim() || user.name;
        if (b.phone !== undefined) user.phone = String(b.phone).trim() || undefined;
        if (b.status === 'active' || b.status === 'disabled') user.status = b.status;
        if (b.superRoleId) {
          const role = draft.superAdminRoles.find((r) => r.id === String(b.superRoleId));
          if (!role) throw new Error('Selected Super Admin role not found.');
          user.superRoleId = role.id;
        }
        if (b.password && String(b.password).length >= 6) {
          const hashed = hashSecret(String(b.password));
          user.passwordSalt = hashed.salt;
          user.passwordHash = hashed.hash;
        }
        recordAudit(draft, req, null, null, 'SUPER_USER_UPDATED', 'SuperAdminUser', user.id, `Updated Super Admin user ${user.email}.`);
        return toSafeSuperAdminUser(user, draft.superAdminRoles);
      });
      res.json({ user: result });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/super-admin/roles/assign', requireAuth, requireSuperAdminPermission('super_roles.manage'), (req: AuthedRequest, res) => {
    try {
      const userId = String(req.body?.userId || '').trim();
      const superRoleId = String(req.body?.superRoleId || '').trim();
      if (!userId || !superRoleId) throw new Error('Select both a platform user and a platform role.');

      const result = erpDb.withTransaction((draft) => {
        const user = draft.superAdminUsers.find((u) => u.id === userId);
        if (!user) throw new Error('Platform user not found.');
        const role = draft.superAdminRoles.find((r) => r.id === superRoleId);
        if (!role) throw new Error('Platform role not found.');
        user.superRoleId = role.id;
        recordAudit(draft, req, null, null, 'SUPER_ROLE_ASSIGNED', 'SuperAdminUser', user.id, `Assigned platform role "${role.name}" to ${user.name}.`);
        return toSafeSuperAdminUser(user, draft.superAdminRoles);
      });
      res.json({ user: result });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 3. SUPER ADMIN TENANT CONTROL PLANE & 100% DYNAMIC PACKAGES
  // =========================================================================

  router.get('/v1/super-admin/tenants', requireAuth, requireSuperAdminPermission('tenants.view'), (_req, res) => {
    const state = erpDb.getReadOnlyState();
    const tenants = state.tenants.map((t) => {
      const pkg = state.packages.find((p) => p.id === t.packageId) || state.packages[0];
      return {
        ...t,
        packageName: pkg?.name || 'Custom',
        packageQuotas: pkg?.quotas || { maxUsers: 5, maxBranches: 1, maxMonthlyTransactions: 1000, maxProducts: 500 },
        branchCount: state.branches.filter((b) => b.tenantId === t.id).length,
        userCount: state.users.filter((u) => u.tenantId === t.id).length,
        productCount: state.products.filter((p) => p.tenantId === t.id).length,
        salesCount: state.posSales.filter((s) => s.tenantId === t.id).length,
        voucherCount: state.journalVouchers.filter((v) => v.tenantId === t.id).length,
      };
    });
    res.json({ tenants });
  });

  router.post('/v1/super-admin/tenants', requireAuth, requireSuperAdminPermission('tenants.view'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const businessName = String(b.businessName || b.name || '').trim();
      const ownerName = String(b.ownerName || '').trim();
      const ownerEmail = String(b.ownerEmail || '').trim().toLowerCase();
      const ownerPhone = String(b.ownerPhone || '').trim();
      const ownerPassword = String(b.ownerPassword || 'Demo@2026');
      const packageId = String(b.packageId || 'pkg_growth');
      const billingCycle = (b.billingCycle || 'trial') as Tenant['billingCycle'];
      const status = (b.status || (billingCycle === 'trial' ? 'trial' : 'active')) as TenantStatus;

      if (!businessName || !ownerName || !ownerEmail) {
        throw new Error('Business name, owner name, and owner email are required.');
      }
      if (ownerPassword.length < 6) throw new Error('Owner password must be at least 6 characters.');

      const result = erpDb.withTransaction((draft) => {
        if (draft.users.some((u) => u.email.toLowerCase() === ownerEmail)) {
          throw new Error(`Email "${ownerEmail}" is already registered.`);
        }
        const pkg = draft.packages.find((p) => p.id === packageId) || draft.packages[0];
        if (!pkg) throw new Error('Subscription package not found.');

        const baseSlug = slugify(b.slug ? String(b.slug) : businessName);
        let slug = baseSlug;
        let suffix = 2;
        while (draft.tenants.some((t) => t.slug === slug)) {
          slug = `${baseSlug}-${suffix++}`;
        }

        const now = new Date().toISOString();
        const tenantId = uid('ten');
        const branchId = uid('br');
        const ownerRoleId = uid('role');
        const ownerUserId = uid('usr');
        const trialDays = Math.max(7, pkg.trialDays || 14);
        const expiryDate = new Date(Date.now() + (billingCycle === 'yearly' ? 365 : billingCycle === 'quarterly' ? 90 : billingCycle === 'monthly' ? 30 : trialDays) * 86400000)
          .toISOString()
          .slice(0, 10);

        const tenant: Tenant = {
          id: tenantId,
          name: businessName,
          slug,
          status,
          packageId: pkg.id,
          billingCycle,
          ownerName,
          ownerEmail,
          ownerPhone: ownerPhone || '+880 1700-000000',
          trialEndsAt: billingCycle === 'trial' ? expiryDate : undefined,
          subscriptionEndsAt: expiryDate,
          branding: {
            businessName,
            workspaceSlug: slug,
            tagline: 'Multi-Channel Retail, Service & Digital Payments',
            phone: ownerPhone || '+880 1700-000000',
            address: String(b.address || 'Dhaka, Bangladesh').trim(),
            currency: 'BDT',
            currencySymbol: '৳',
            printTemplate: 'thermal_80mm',
            vatRatePercent: 0,
            receiptFooter: `Thank you for shopping with ${businessName}.`,
          },
          lockedFiscalPeriods: [],
          approvalThresholds: {
            maxDiscountPercent: 15,
            highExpenseAmount: 10000,
            requireApprovalForVoid: true,
            requireApprovalForCreditOverride: true,
          },
          createdAt: now,
          updatedAt: now,
        };
        draft.tenants.unshift(tenant);

        const branch: Branch = {
          id: branchId,
          tenantId,
          name: 'Main Counter Branch',
          code: `${slug.slice(0, 3).toUpperCase()}-HQ`,
          address: tenant.branding.address,
          phone: tenant.branding.phone,
          managerUserId: ownerUserId,
          managerName: ownerName,
          managerPhone: ownerPhone || undefined,
          isDefault: true,
          status: 'active',
        };
        draft.branches.push(branch);

        // Initialize 3 branch drawers
        (['product_service', 'mfs', 'flexiload'] as DrawerHead[]).forEach((head) => {
          getOrCreateDrawer(draft, tenantId, branchId, head);
        });

        draft.roles.push({
          id: ownerRoleId,
          tenantId,
          name: 'Business Owner',
          permissions: ['*'],
          isSystem: true,
        });

        const hashed = hashSecret(ownerPassword);
        const pin = hashSecret('1234');
        draft.users.push({
          id: ownerUserId,
          tenantId,
          branchId,
          name: ownerName,
          email: ownerEmail,
          phone: ownerPhone || undefined,
          roleId: ownerRoleId,
          isSuperAdmin: false,
          passwordSalt: hashed.salt,
          passwordHash: hashed.hash,
          cashierPinSalt: pin.salt,
          cashierPinHash: pin.hash,
          status: 'active',
        });

        draft.chartOfAccounts.push(...seedChartOfAccountsForTenant(tenantId));
        ensureDefaultExpenseCategories(draft, tenantId);

        // Seed starter dual-type categories
        draft.productCategories.push(
          { id: uid('cat'), tenantId, name: 'General Products', slug: 'general-products', type: 'PRODUCT', isActive: true, active: true },
          { id: uid('cat'), tenantId, name: 'Repair & Support', slug: 'repair-support', type: 'SERVICE', isActive: true, active: true }
        );

        recordAudit(draft, req, tenantId, branchId, 'TENANT_CREATED', 'Tenant', tenantId, `Super Admin provisioned tenant "${businessName}" on ${pkg.name}.`);
        return tenant;
      });
      res.status(201).json({ tenant: result });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/v1/super-admin/tenants/:id', requireAuth, requireSuperAdminPermission('tenants.view'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const tenant = erpDb.withTransaction((draft) => {
        const t = draft.tenants.find((x) => x.id === req.params.id);
        if (!t) throw new Error('Tenant not found.');

        if (b.name !== undefined) {
          const name = String(b.name).trim();
          if (name) {
            t.name = name;
            t.branding.businessName = name;
          }
        }
        if (b.ownerName !== undefined) t.ownerName = String(b.ownerName).trim();
        if (b.ownerEmail !== undefined) t.ownerEmail = String(b.ownerEmail).trim().toLowerCase();
        if (b.ownerPhone !== undefined) {
          t.ownerPhone = String(b.ownerPhone).trim();
          t.branding.phone = t.ownerPhone;
        }
        if (b.status !== undefined) {
          const st = String(b.status) as TenantStatus;
          if (!['active', 'trial', 'grace', 'suspended'].includes(st)) throw new Error('Invalid tenant status.');
          t.status = st;
        }
        if (b.packageId !== undefined) {
          const pkg = draft.packages.find((p) => p.id === String(b.packageId));
          if (!pkg) throw new Error('Package not found.');
          t.packageId = pkg.id;
        }
        if (b.billingCycle !== undefined) {
          t.billingCycle = b.billingCycle;
        }
        if (b.trialEndsAt !== undefined) t.trialEndsAt = String(b.trialEndsAt).slice(0, 10) || undefined;
        if (b.subscriptionEndsAt !== undefined) t.subscriptionEndsAt = String(b.subscriptionEndsAt).slice(0, 10) || undefined;
        if (b.extendDays !== undefined && Number(b.extendDays) > 0) {
          const base = t.subscriptionEndsAt || t.trialEndsAt || todayIso();
          const dt = new Date(`${base.slice(0, 10)}T00:00:00Z`);
          dt.setUTCDate(dt.getUTCDate() + Math.floor(Number(b.extendDays)));
          const nextIso = dt.toISOString().slice(0, 10);
          t.subscriptionEndsAt = nextIso;
          if (t.status === 'trial') t.trialEndsAt = nextIso;
        }

        t.updatedAt = new Date().toISOString();
        recordAudit(draft, req, t.id, null, 'TENANT_UPDATED', 'Tenant', t.id, `Updated tenant ${t.name} (status: ${t.status}, plan: ${t.packageId}).`);
        return t;
      });
      res.json({ tenant });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/super-admin/tenants/:id/reset-owner-password', requireAuth, requireSuperAdminPermission('tenants.suspend'), (req: AuthedRequest, res) => {
    try {
      const newPassword = String(req.body?.newPassword || '');
      if (newPassword.length < 6) throw new Error('New password must be at least 6 characters.');

      const result = erpDb.withTransaction((draft) => {
        const tenant = draft.tenants.find((t) => t.id === req.params.id);
        if (!tenant) throw new Error('Tenant not found.');
        const owner =
          draft.users.find((u) => u.tenantId === tenant.id && u.email.toLowerCase() === (tenant.ownerEmail || '').toLowerCase()) ||
          draft.users.find((u) => u.tenantId === tenant.id);
        if (!owner) throw new Error('Tenant owner account not found.');

        const hashed = hashSecret(newPassword);
        owner.passwordSalt = hashed.salt;
        owner.passwordHash = hashed.hash;
        recordAudit(draft, req, tenant.id, null, 'TENANT_OWNER_PASSWORD_RESET', 'UserAccount', owner.id, `Super Admin reset password for ${owner.email} (${tenant.name}).`);
        return { ownerEmail: owner.email, ownerName: owner.name };
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/v1/super-admin/packages', requireAuth, requireSuperAdminPermission('packages.manage'), (_req, res) => {
    const state = erpDb.getReadOnlyState();
    res.json({ packages: [...state.packages].sort((a, b) => a.sortOrder - b.sortOrder) });
  });

  router.post('/v1/super-admin/packages', requireAuth, requireSuperAdminPermission('packages.manage'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const name = String(b.name || '').trim();
      if (!name) throw new Error('Package name is required.');

      const pkg = erpDb.withTransaction((draft) => {
        const now = new Date().toISOString();
        const created: SubscriptionPackage = {
          id: uid('pkg'),
          name,
          slug: slugify(b.slug ? String(b.slug) : name),
          audience: String(b.audience || 'For growing shops & dealers').trim(),
          description: String(b.description || 'Complete multi-tenant business ERP package.').trim(),
          sortOrder: Number(b.sortOrder || draft.packages.length + 1),
          status: b.status === 'inactive' || b.status === 'archived' ? b.status : 'active',
          trialDays: Math.max(0, Number(b.trialDays ?? 14)),
          graceDays: Math.max(0, Number(b.graceDays ?? 7)),
          prices: {
            monthly: Math.max(0, Number(b.monthlyPrice ?? b.prices?.monthly ?? 1990)),
            quarterly: Math.max(0, Number(b.quarterlyPrice ?? b.prices?.quarterly ?? 5490)),
            yearly: Math.max(0, Number(b.yearlyPrice ?? b.prices?.yearly ?? 19900)),
          },
          quotas: {
            maxUsers: Math.max(1, Number(b.maxUsers ?? b.quotas?.maxUsers ?? 10)),
            maxBranches: Math.max(1, Number(b.maxBranches ?? b.quotas?.maxBranches ?? 3)),
            maxMonthlyTransactions: Math.max(100, Number(b.maxMonthlyTransactions ?? b.quotas?.maxMonthlyTransactions ?? 10000)),
            maxProducts: Math.max(50, Number(b.maxProducts ?? b.quotas?.maxProducts ?? 5000)),
          },
          features: {
            unifiedPos: b.features?.unifiedPos !== false,
            products: b.features?.products !== false,
            services: b.features?.services !== false,
            flexiload: b.features?.flexiload ?? (b.features?.mfsFlexiloadQr !== false && b.mfsFlexiloadQr !== false),
            mfs: b.features?.mfs ?? (b.features?.mfsFlexiloadQr !== false && b.mfsFlexiloadQr !== false),
            banglaQr: b.features?.banglaQr ?? (b.features?.mfsFlexiloadQr !== false && b.mfsFlexiloadQr !== false),
            mfsFlexiloadQr: b.features?.mfsFlexiloadQr !== false && b.mfsFlexiloadQr !== false,
            dynamicBanks: b.features?.dynamicBanks !== false && b.dynamicBanks !== false,
            denaPawnaLedger: b.features?.denaPawnaLedger !== false && b.denaPawnaLedger !== false,
            doubleEntryAccounting: b.features?.doubleEntryAccounting !== false,
            multiBranch: Boolean(b.features?.multiBranch ?? b.multiBranch),
            staffPayroll: b.features?.staffPayroll !== false,
            apiWebhooks: Boolean(b.features?.apiWebhooks ?? b.apiWebhooks),
            whiteLabelBranding: Boolean(b.features?.whiteLabelBranding ?? b.whiteLabelBranding),
          },
          createdAt: now,
          updatedAt: now,
        };
        draft.packages.push(created);
        recordAudit(draft, req, null, null, 'PACKAGE_CREATED', 'SubscriptionPackage', created.id, `Created package "${created.name}".`);
        return created;
      });
      res.status(201).json({ package: pkg });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/v1/super-admin/packages/:id', requireAuth, requireSuperAdminPermission('packages.manage'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const pkg = erpDb.withTransaction((draft) => {
        const found = draft.packages.find((p) => p.id === req.params.id);
        if (!found) throw new Error('Package not found.');
        if (b.name !== undefined) found.name = String(b.name).trim() || found.name;
        if (b.audience !== undefined) found.audience = String(b.audience).trim();
        if (b.description !== undefined) found.description = String(b.description).trim();
        if (b.status === 'active' || b.status === 'inactive' || b.status === 'archived') found.status = b.status;
        if (b.sortOrder !== undefined) found.sortOrder = Number(b.sortOrder);
        if (b.trialDays !== undefined) found.trialDays = Math.max(0, Number(b.trialDays));
        if (b.graceDays !== undefined) found.graceDays = Math.max(0, Number(b.graceDays));
        if (b.monthlyPrice !== undefined || b.prices?.monthly !== undefined) {
          found.prices.monthly = Math.max(0, Number(b.monthlyPrice ?? b.prices?.monthly));
        }
        if (b.quarterlyPrice !== undefined || b.prices?.quarterly !== undefined) {
          found.prices.quarterly = Math.max(0, Number(b.quarterlyPrice ?? b.prices?.quarterly));
        }
        if (b.yearlyPrice !== undefined || b.prices?.yearly !== undefined) {
          found.prices.yearly = Math.max(0, Number(b.yearlyPrice ?? b.prices?.yearly));
        }
        if (b.maxUsers !== undefined || b.quotas?.maxUsers !== undefined) {
          found.quotas.maxUsers = Math.max(1, Number(b.maxUsers ?? b.quotas?.maxUsers));
        }
        if (b.maxBranches !== undefined || b.quotas?.maxBranches !== undefined) {
          found.quotas.maxBranches = Math.max(1, Number(b.maxBranches ?? b.quotas?.maxBranches));
        }
        if (b.maxProducts !== undefined || b.quotas?.maxProducts !== undefined) {
          found.quotas.maxProducts = Math.max(50, Number(b.maxProducts ?? b.quotas?.maxProducts));
        }
        if (b.maxMonthlyTransactions !== undefined || b.quotas?.maxMonthlyTransactions !== undefined) {
          found.quotas.maxMonthlyTransactions = Math.max(100, Number(b.maxMonthlyTransactions ?? b.quotas?.maxMonthlyTransactions));
        }
        if (b.features && typeof b.features === 'object') {
          found.features = { ...found.features, ...b.features };
        }
        found.updatedAt = new Date().toISOString();
        recordAudit(draft, req, null, null, 'PACKAGE_UPDATED', 'SubscriptionPackage', found.id, `Updated package "${found.name}" (${found.status}).`);
        return found;
      });
      res.json({ package: pkg });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 4. SHOP EXPENSES CREATION, EDITING, DRAWER/BANK ROUTING & DOUBLE-ENTRY
  // =========================================================================

  router.get('/v1/expenses', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const data = erpDb.withTransaction((draft) => {
        const categories = ensureDefaultExpenseCategories(draft, tId);
        let list = draft.expenses.filter((e) => e.tenantId === tId);
        const category = typeof req.query.category === 'string' ? req.query.category : '';
        const paymentSource = typeof req.query.paymentSource === 'string' ? req.query.paymentSource : '';
        const from = typeof req.query.from === 'string' ? req.query.from : '';
        const to = typeof req.query.to === 'string' ? req.query.to : '';
        if (category && category !== 'all') list = list.filter((e) => e.category === category);
        if (paymentSource && paymentSource !== 'all') list = list.filter((e) => (e.paymentSource || 'CASH_DRAWER') === paymentSource);
        if (from) list = list.filter((e) => e.date >= from);
        if (to) list = list.filter((e) => e.date <= to);
        return { expenses: list, expenseCategories: categories };
      });
      res.json(data);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/expense-categories', requireAuth, requireTenantContext, requirePermission('accounting:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const name = String(req.body?.name || '').trim();
      const accountCode = String(req.body?.accountCode || '5140').trim();
      const description = req.body?.description ? String(req.body.description).trim() : undefined;
      if (!name) throw new Error('Expense category name is required.');

      const category = erpDb.withTransaction((draft) => {
        ensureDefaultExpenseCategories(draft, tId);
        if (draft.expenseCategories.some((c) => c.tenantId === tId && c.name.toLowerCase() === name.toLowerCase())) {
          throw new Error(`Expense category "${name}" already exists.`);
        }
        const safeCode = ensureExpenseCoaAccount(draft, tId, accountCode);
        const created: ExpenseCategory = {
          id: uid('ecat'),
          tenantId: tId,
          name,
          accountCode: safeCode,
          description,
          isActive: true,
        };
        draft.expenseCategories.push(created);
        return created;
      });
      res.status(201).json({ category });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/expenses', requireAuth, requireTenantContext, requirePermission('accounting:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const amount = roundMoney(Number(b.amount || 0));
      const date = String(b.date || todayIso()).slice(0, 10);
      const paymentSource = (String(b.paymentSource || 'CASH_DRAWER').toUpperCase()) as ExpensePaymentSource;
      const bankAccountId = b.bankAccountId ? String(b.bankAccountId).trim() : undefined;
      const note = String(b.note || '').trim();

      if (amount <= 0) throw new Error('Expense amount must be greater than zero.');
      if (!['CASH_DRAWER', 'BANK_ACCOUNT', 'PRODUCT_DRAWER', 'MFS_DRAWER', 'FLEXILOAD_DRAWER'].includes(paymentSource)) {
        throw new Error('Invalid payment source selected.');
      }
      if (paymentSource === 'BANK_ACCOUNT' && !bankAccountId) {
        throw new Error('Select a bank account when paying an expense via Bank Account.');
      }

      const result = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const branch = draft.branches.find((br) => br.id === branchId);
        const categories = ensureDefaultExpenseCategories(draft, tId);

        const matchedCat =
          categories.find((c) => c.id === String(b.expenseCategoryId || '')) ||
          categories.find((c) => c.name.toLowerCase() === String(b.category || '').trim().toLowerCase());

        const categoryName = matchedCat?.name || String(b.category || 'Shop Rent').trim();
        const expenseAccountCode = ensureExpenseCoaAccount(
          draft,
          tId,
          String(b.accountCode || matchedCat?.accountCode || '5110')
        );

        const routing = resolveExpenseCreditAccount(paymentSource);
        let paymentSourceLabel = routing.label;
        let creditAccCode = routing.accountCode;

        if (paymentSource === 'BANK_ACCOUNT') {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId && bk.status === 'active');
          if (!bank) throw new Error('Selected bank account was not found or is inactive.');
          bank.currentBalance = roundMoney(bank.currentBalance - amount);
          paymentSourceLabel = `${bank.bankName} (${bank.accountNumber.slice(-4)})`;
          creditAccCode = bank.coaAccountCode || '1020';
        } else if (routing.drawerHead) {
          const drawer = getOrCreateDrawer(draft, tId, branchId, routing.drawerHead);
          drawer.cashBalance = roundMoney(drawer.cashBalance - amount);
          drawer.updatedAt = new Date().toISOString();
        }

        const refNo = `EXP-${Date.now().toString().slice(-6)}`;
        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'EXPENSE',
          date,
          referenceNo: refNo,
          narration: `${categoryName}${note ? ` — ${note}` : ''} (${paymentSourceLabel})`,
          lines: [
            { accountCode: expenseAccountCode, debit: amount, credit: 0, memo: categoryName },
            { accountCode: creditAccCode, debit: 0, credit: amount, memo: `Paid from ${paymentSourceLabel}` },
          ],
          createdBy: req.session!.name,
        });

        const now = new Date().toISOString();
        const expense: ExpenseRecord = {
          id: uid('exp'),
          tenantId: tId,
          branchId,
          expenseCategoryId: matchedCat?.id,
          category: categoryName,
          accountCode: expenseAccountCode,
          amount,
          paymentMethod: paymentSource === 'BANK_ACCOUNT' ? 'bank' : 'cash',
          paymentSource,
          paymentSourceLabel,
          bankAccountId: paymentSource === 'BANK_ACCOUNT' ? bankAccountId : undefined,
          note: note || `${categoryName} paid from ${paymentSourceLabel}`,
          date,
          isRecurring: Boolean(b.isRecurring),
          recurringFrequency: b.isRecurring ? (b.recurringFrequency === 'weekly' ? 'weekly' : 'monthly') : undefined,
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: now,
        };
        draft.expenses.unshift(expense);

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          date,
          createdAt: now,
          referenceNo: refNo,
          type: 'expense',
          drawerHead: routing.drawerHead,
          summary: `Expense: ${categoryName}${note ? ` (${note})` : ''}`,
          amount,
          paymentDestinationType: paymentSource === 'BANK_ACCOUNT' ? 'bank_account' : 'cash_drawer',
          paymentDestinationLabel: paymentSourceLabel,
          bankAccountId: paymentSource === 'BANK_ACCOUNT' ? bankAccountId : undefined,
          partyType: 'internal',
          partyName: categoryName,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'EXPENSE_CREATED', 'ExpenseRecord', expense.id, `Recorded shop expense "${categoryName}" for ৳${amount} from ${paymentSourceLabel}.`);
        return { expense, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/v1/expenses/:id', requireAuth, requireTenantContext, requirePermission('accounting:edit'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};

      const result = erpDb.withTransaction((draft) => {
        const expense = draft.expenses.find((e) => e.tenantId === tId && e.id === req.params.id);
        if (!expense) throw new Error('Expense record not found.');

        const nextAmount = b.amount !== undefined ? roundMoney(Number(b.amount)) : expense.amount;
        if (nextAmount <= 0) throw new Error('Expense amount must be greater than zero.');
        const nextSource = (b.paymentSource ? String(b.paymentSource).toUpperCase() : expense.paymentSource || (expense.paymentMethod === 'bank' ? 'BANK_ACCOUNT' : 'CASH_DRAWER')) as ExpensePaymentSource;
        const nextBankId = nextSource === 'BANK_ACCOUNT' ? String(b.bankAccountId || expense.bankAccountId || '') : undefined;
        if (nextSource === 'BANK_ACCOUNT' && !nextBankId) {
          throw new Error('Select a bank account for Bank Account payment source.');
        }

        const categories = ensureDefaultExpenseCategories(draft, tId);
        const matchedCat =
          categories.find((c) => c.id === String(b.expenseCategoryId || '')) ||
          categories.find((c) => c.name.toLowerCase() === String(b.category || expense.category).trim().toLowerCase());
        const nextCategory = matchedCat?.name || String(b.category || expense.category).trim();
        const nextAccountCode = ensureExpenseCoaAccount(draft, tId, String(b.accountCode || matchedCat?.accountCode || expense.accountCode));
        const nextDate = String(b.date || expense.date).slice(0, 10);
        const nextNote = b.note !== undefined ? String(b.note).trim() : expense.note;

        // 1. Reverse previous drawer/bank deduction & previous journal voucher cleanly
        const prevSource = (expense.paymentSource || (expense.paymentMethod === 'bank' ? 'BANK_ACCOUNT' : 'CASH_DRAWER')) as ExpensePaymentSource;
        const prevRouting = resolveExpenseCreditAccount(prevSource);
        if (prevSource === 'BANK_ACCOUNT' && expense.bankAccountId) {
          const prevBank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === expense.bankAccountId);
          if (prevBank) prevBank.currentBalance = roundMoney(prevBank.currentBalance + expense.amount);
        } else if (prevRouting.drawerHead) {
          const prevDrawer = getOrCreateDrawer(draft, tId, expense.branchId, prevRouting.drawerHead);
          prevDrawer.cashBalance = roundMoney(prevDrawer.cashBalance + expense.amount);
        }

        const prevVoucher = draft.journalVouchers.find((v) => v.tenantId === tId && v.id === expense.journalVoucherId);
        if (prevVoucher && prevVoucher.status === 'posted') {
          const revDraft = buildReversalDraft(prevVoucher, `Expense edited: ${nextCategory}`, req.session!.name, todayIso());
          const revVoucher = postJournal(draft, tId, revDraft);
          prevVoucher.status = 'reversed';
          prevVoucher.reversedByVoucherId = revVoucher.id;
        }

        // 2. Apply updated drawer/bank deduction & post fresh balanced voucher
        const nextRouting = resolveExpenseCreditAccount(nextSource);
        let paymentSourceLabel = nextRouting.label;
        let creditAccCode = nextRouting.accountCode;
        if (nextSource === 'BANK_ACCOUNT') {
          const nextBank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === nextBankId);
          if (!nextBank) throw new Error('Selected bank account not found.');
          nextBank.currentBalance = roundMoney(nextBank.currentBalance - nextAmount);
          paymentSourceLabel = `${nextBank.bankName} (${nextBank.accountNumber.slice(-4)})`;
          creditAccCode = nextBank.coaAccountCode || '1020';
        } else if (nextRouting.drawerHead) {
          const nextDrawer = getOrCreateDrawer(draft, tId, expense.branchId, nextRouting.drawerHead);
          nextDrawer.cashBalance = roundMoney(nextDrawer.cashBalance - nextAmount);
          nextDrawer.updatedAt = new Date().toISOString();
        }

        const newVoucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId: expense.branchId,
          voucherType: 'EXPENSE',
          date: nextDate,
          referenceNo: `EXP-UPD-${expense.id.slice(-4).toUpperCase()}`,
          narration: `Updated Expense: ${nextCategory}${nextNote ? ` — ${nextNote}` : ''}`,
          lines: [
            { accountCode: nextAccountCode, debit: nextAmount, credit: 0, memo: nextCategory },
            { accountCode: creditAccCode, debit: 0, credit: nextAmount, memo: `Paid from ${paymentSourceLabel}` },
          ],
          createdBy: req.session!.name,
        });

        expense.expenseCategoryId = matchedCat?.id;
        expense.category = nextCategory;
        expense.accountCode = nextAccountCode;
        expense.amount = nextAmount;
        expense.paymentMethod = nextSource === 'BANK_ACCOUNT' ? 'bank' : 'cash';
        expense.paymentSource = nextSource;
        expense.paymentSourceLabel = paymentSourceLabel;
        expense.bankAccountId = nextBankId;
        expense.date = nextDate;
        expense.note = nextNote;
        expense.isRecurring = b.isRecurring !== undefined ? Boolean(b.isRecurring) : expense.isRecurring;
        expense.journalVoucherId = newVoucher.id;
        expense.updatedAt = new Date().toISOString();

        recordAudit(draft, req, tId, expense.branchId, 'EXPENSE_UPDATED', 'ExpenseRecord', expense.id, `Updated expense "${nextCategory}" to ৳${nextAmount}.`);
        return { expense, voucher: newVoucher };
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 5. DEDICATED PURCHASES MODULE (MULTI-ITEM PO + WAC + STOCK-IN + PAY DUE)
  // =========================================================================

  router.get('/v1/purchases', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    const tId = activeTenantId(req);
    const state = erpDb.getReadOnlyState();
    res.json({ purchases: state.purchaseOrders.filter((p) => p.tenantId === tId) });
  });

  router.get('/v1/purchases/:id', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    const tId = activeTenantId(req);
    const state = erpDb.getReadOnlyState();
    const purchase = state.purchaseOrders.find((p) => p.tenantId === tId && p.id === req.params.id);
    if (!purchase) {
      res.status(404).json({ error: 'Purchase invoice not found.' });
      return;
    }
    res.json({ purchase });
  });

  router.post('/v1/purchases', requireAuth, requireTenantContext, requirePermission('suppliers:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const supplierId = String(b.supplierId || '').trim();
      const date = String(b.date || todayIso()).slice(0, 10);
      const challanNo = b.challanNo ? String(b.challanNo).trim() : undefined;
      const discountAmount = Math.max(0, roundMoney(Number(b.discountAmount || 0)));
      const shippingCost = Math.max(0, roundMoney(Number(b.shippingCost || 0)));
      const paymentSource = (b.paymentSource === 'bank_account' || b.paymentSource === 'supplier_credit'
        ? b.paymentSource
        : 'cash_drawer') as PurchaseOrder['paymentSource'];
      const bankAccountId = paymentSource === 'bank_account' && b.bankAccountId ? String(b.bankAccountId).trim() : undefined;
      const notes = String(b.notes || '').trim();
      const rawItems = Array.isArray(b.items) ? b.items : [];

      if (!supplierId) throw new Error('Select a supplier for this purchase.');
      if (rawItems.length === 0) throw new Error('Add at least one product item to the purchase bill.');

      const result = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const branch = draft.branches.find((br) => br.id === branchId);
        const supplier = draft.suppliers.find((s) => s.tenantId === tId && s.id === supplierId);
        if (!supplier) throw new Error('Supplier not found.');

        const parsedItems: PurchaseOrderItem[] = [];
        for (const raw of rawItems) {
          const prod = draft.products.find((p) => p.tenantId === tId && p.id === String(raw.productId || ''));
          if (!prod) throw new Error('One of the selected products does not exist.');
          const qty = Math.max(1, Math.floor(Number(raw.qty || 0)));
          const unitCost = roundMoney(Math.max(0.01, Number(raw.unitCost || prod.costPrice || 0)));
          const prevQty = Math.max(0, prod.stockQty);
          const prevCost = prod.costPrice;
          const nextWac = computeWeightedAverageCost(prevQty, prevCost, qty, unitCost);
          const serials: string[] = Array.isArray(raw.serials)
            ? raw.serials.map((s: unknown) => String(s || '').trim()).filter(Boolean)
            : typeof raw.serialsText === 'string'
            ? raw.serialsText.split(/[\n,]+/).map((s: string) => s.trim()).filter(Boolean)
            : [];

          parsedItems.push({
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            qty,
            unitCost,
            lineTotal: roundMoney(qty * unitCost),
            previousCost: prevCost,
            newWeightedCost: nextWac,
            serials: serials.length > 0 ? serials : undefined,
          });
        }

        const requestedPaid = paymentSource === 'supplier_credit' ? 0 : roundMoney(Math.max(0, Number(b.paidAmount ?? 0)));
        const totals = calculatePurchaseOrderTotals({
          items: parsedItems,
          discountAmount,
          shippingCost,
          paidAmount: requestedPaid,
        });

        const purchaseNo = nextPurchaseNo(draft, tId);
        const now = new Date().toISOString();

        // Update stock, branch stock, WAC, serials & stock movements
        for (const item of parsedItems) {
          const prod = draft.products.find((p) => p.tenantId === tId && p.id === item.productId)!;
          prod.stockQty += item.qty;
          prod.costPrice = item.newWeightedCost ?? item.unitCost;
          if (!prod.assignedBranchIds) prod.assignedBranchIds = [prod.branchId];
          if (!prod.assignedBranchIds.includes(branchId)) prod.assignedBranchIds.push(branchId);
          if (!prod.branchStocks) prod.branchStocks = { [prod.branchId]: prod.stockQty - item.qty };
          prod.branchStocks[branchId] = (prod.branchStocks[branchId] || 0) + item.qty;

          draft.stockMovements.unshift({
            id: uid('smv'),
            tenantId: tId,
            branchId,
            productId: prod.id,
            productName: prod.name,
            type: 'purchase',
            qtyDelta: item.qty,
            unitCost: item.unitCost,
            referenceNo: purchaseNo,
            note: `Purchase from ${supplier.company}${challanNo ? ` (Challan: ${challanNo})` : ''}`,
            createdBy: req.session!.name,
            createdAt: now,
          });

          if (item.serials && item.serials.length > 0) {
            for (const sn of item.serials) {
              if (!draft.productSerialImeis.some((x) => x.tenantId === tId && x.serialOrImei === sn)) {
                draft.productSerialImeis.unshift({
                  id: uid('ser'),
                  tenantId: tId,
                  branchId,
                  productId: prod.id,
                  productName: prod.name,
                  serialOrImei: sn,
                  status: 'in_stock',
                  warrantyMonths: 12,
                  purchaseRef: purchaseNo,
                  createdAt: now,
                });
              }
            }
          }
        }

        // Handle payment deduction (Cash Drawer or Bank Account)
        let paymentLabel = 'Supplier Credit / Due';
        let paidCreditAcc = '1010';
        if (totals.paidAmount > 0) {
          if (paymentSource === 'bank_account') {
            const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId && bk.status === 'active');
            if (!bank) throw new Error('Select a valid active bank account for bank purchase payment.');
            bank.currentBalance = roundMoney(bank.currentBalance - totals.paidAmount);
            paidCreditAcc = bank.coaAccountCode || '1020';
            paymentLabel = `${bank.bankName} (${bank.accountNumber.slice(-4)})`;
          } else {
            const drawer = getOrCreateDrawer(draft, tId, branchId, 'product_service');
            drawer.cashBalance = roundMoney(drawer.cashBalance - totals.paidAmount);
            drawer.updatedAt = now;
            paymentLabel = 'Cash Drawer';
          }
        }

        // Balanced Double-Entry Journal Posting
        const inventoryNet = roundMoney(totals.subtotal - totals.discountAmount);
        const jLines: JournalDraft['lines'] = [];
        if (inventoryNet > 0) {
          jLines.push({ accountCode: '1100', debit: inventoryNet, credit: 0, memo: `Inventory stock-in (${purchaseNo})` });
        }
        if (totals.shippingCost > 0) {
          const shipCode = ensureExpenseCoaAccount(draft, tId, '5140');
          jLines.push({ accountCode: shipCode, debit: totals.shippingCost, credit: 0, memo: `Purchase freight & shipping (${purchaseNo})` });
        }
        if (totals.paidAmount > 0) {
          jLines.push({ accountCode: paidCreditAcc, debit: 0, credit: totals.paidAmount, memo: `Paid via ${paymentLabel}` });
        }
        if (totals.dueAmount > 0) {
          jLines.push({ accountCode: '2010', debit: 0, credit: totals.dueAmount, memo: `Accounts Payable — ${supplier.company}` });
        }

        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'PURCHASE',
          date,
          referenceNo: purchaseNo,
          narration: `Purchase ${purchaseNo} from ${supplier.company} (${parsedItems.length} item line(s))`,
          lines: jLines,
          createdBy: req.session!.name,
        });

        // Update Supplier payable & ledger
        if (totals.dueAmount > 0 || totals.grandTotal > 0) {
          supplier.payableBalance = roundMoney(supplier.payableBalance + totals.dueAmount);
          supplier.ledger.unshift({
            id: uid('sled'),
            date,
            type: 'purchase',
            paymentDestination: paymentLabel,
            bankAccountId,
            referenceNo: purchaseNo,
            note: `Purchase ${purchaseNo} (${parsedItems.length} items) — Grand Total ৳${totals.grandTotal}, Paid ৳${totals.paidAmount}`,
            payableDelta: totals.dueAmount,
            advanceDelta: 0,
            resultingPayable: supplier.payableBalance,
            journalVoucherId: voucher.id,
          });
        }

        const po: PurchaseOrder = {
          id: uid('po'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          purchaseNo,
          challanNo,
          supplierId: supplier.id,
          supplierName: supplier.company || supplier.name,
          date,
          items: parsedItems,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          shippingCost: totals.shippingCost,
          grandTotal: totals.grandTotal,
          paidAmount: totals.paidAmount,
          dueAmount: totals.dueAmount,
          paymentStatus: totals.paymentStatus,
          paymentSource,
          bankAccountId,
          notes: notes || undefined,
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: now,
        };
        draft.purchaseOrders.unshift(po);

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          date,
          createdAt: now,
          referenceNo: purchaseNo,
          type: 'supplier_purchase',
          drawerHead: 'product_service',
          summary: `Purchase ${purchaseNo} from ${supplier.company} (${parsedItems.length} items)`,
          amount: totals.grandTotal,
          paymentDestinationType:
            totals.paidAmount <= 0 ? 'due_credit' : paymentSource === 'bank_account' ? 'bank_account' : 'cash_drawer',
          paymentDestinationLabel: paymentLabel,
          bankAccountId,
          partyType: 'supplier',
          partyId: supplier.id,
          partyName: supplier.company,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'PURCHASE_CREATED', 'PurchaseOrder', po.id, `Created purchase ${purchaseNo} from ${supplier.company} for ৳${totals.grandTotal} (${totals.paymentStatus}).`);
        return { purchase: po, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/purchases/:id/pay-due', requireAuth, requireTenantContext, requirePermission('suppliers:edit'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const amount = roundMoney(Number(req.body?.amount || 0));
      const paymentSource = req.body?.paymentSource === 'bank_account' ? 'bank_account' : 'cash_drawer';
      const bankAccountId = paymentSource === 'bank_account' && req.body?.bankAccountId ? String(req.body.bankAccountId) : undefined;
      const note = String(req.body?.note || '').trim();
      if (amount <= 0) throw new Error('Payment amount must be greater than zero.');

      const result = erpDb.withTransaction((draft) => {
        const po = draft.purchaseOrders.find((p) => p.tenantId === tId && p.id === req.params.id);
        if (!po) throw new Error('Purchase invoice not found.');
        if (po.dueAmount <= 0) throw new Error('This purchase invoice is already fully paid.');

        const payAmt = roundMoney(Math.min(amount, po.dueAmount));
        const supplier = draft.suppliers.find((s) => s.tenantId === tId && s.id === po.supplierId);
        const branch = draft.branches.find((b) => b.id === po.branchId);
        const now = new Date().toISOString();
        const date = todayIso();

        let creditAcc = '1010';
        let paymentLabel = 'Cash Drawer';
        if (paymentSource === 'bank_account') {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId && bk.status === 'active');
          if (!bank) throw new Error('Select a valid active bank account.');
          bank.currentBalance = roundMoney(bank.currentBalance - payAmt);
          creditAcc = bank.coaAccountCode || '1020';
          paymentLabel = `${bank.bankName} (${bank.accountNumber.slice(-4)})`;
        } else {
          const drawer = getOrCreateDrawer(draft, tId, po.branchId, 'product_service');
          drawer.cashBalance = roundMoney(drawer.cashBalance - payAmt);
          drawer.updatedAt = now;
        }

        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId: po.branchId,
          voucherType: 'PURCHASE',
          date,
          referenceNo: `PAY-${po.purchaseNo}`,
          narration: `Supplier due payment against ${po.purchaseNo} (${po.supplierName})`,
          lines: [
            { accountCode: '2010', debit: payAmt, credit: 0, memo: `Settle AP for ${po.purchaseNo}` },
            { accountCode: creditAcc, debit: 0, credit: payAmt, memo: `Paid via ${paymentLabel}` },
          ],
          createdBy: req.session!.name,
        });

        po.paidAmount = roundMoney(po.paidAmount + payAmt);
        po.dueAmount = roundMoney(Math.max(0, po.grandTotal - po.paidAmount));
        po.paymentStatus = po.dueAmount <= 0 ? 'paid' : 'partial';

        if (supplier) {
          supplier.payableBalance = roundMoney(Math.max(0, supplier.payableBalance - payAmt));
          supplier.ledger.unshift({
            id: uid('sled'),
            date,
            type: 'payment',
            paymentDestination: paymentLabel,
            bankAccountId,
            referenceNo: `PAY-${po.purchaseNo}`,
            note: note || `Due payment against ${po.purchaseNo}`,
            payableDelta: -payAmt,
            advanceDelta: 0,
            resultingPayable: supplier.payableBalance,
            journalVoucherId: voucher.id,
          });
        }

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId: po.branchId,
          branchName: branch?.name || po.branchName,
          date,
          createdAt: now,
          referenceNo: `PAY-${po.purchaseNo}`,
          type: 'supplier_payment',
          drawerHead: 'product_service',
          summary: `Paid ৳${payAmt} supplier due for ${po.purchaseNo} (${po.supplierName})`,
          amount: payAmt,
          paymentDestinationType: paymentSource,
          paymentDestinationLabel: paymentLabel,
          bankAccountId,
          partyType: 'supplier',
          partyId: po.supplierId,
          partyName: po.supplierName,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, po.branchId, 'PURCHASE_DUE_PAID', 'PurchaseOrder', po.id, `Paid ৳${payAmt} against ${po.purchaseNo}.`);
        return { purchase: po, voucher };
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 6. STRUCTURED BRANCHES (CREATE, EDIT, DETAILS, ALLOCATE PRODUCTS)
  // =========================================================================

  router.post('/v1/branches', requireAuth, requireTenantContext, requirePermission('branches:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const name = String(b.name || '').trim();
      const code = String(b.code || '').trim().toUpperCase();
      if (!name || !code) throw new Error('Branch name and code are required.');

      const result = erpDb.withTransaction((draft) => {
        const tenant = draft.tenants.find((t) => t.id === tId);
        const pkg = draft.packages.find((p) => p.id === tenant?.packageId);
        const currentBranches = draft.branches.filter((br) => br.tenantId === tId);
        if (pkg && currentBranches.length >= pkg.quotas.maxBranches) {
          throw new Error(`Your "${pkg.name}" plan allows up to ${pkg.quotas.maxBranches} branch(es). Upgrade to add more.`);
        }
        if (currentBranches.some((br) => br.code.toUpperCase() === code)) {
          throw new Error(`Branch code "${code}" already exists.`);
        }

        const managerUser = b.managerUserId
          ? draft.users.find((u) => u.tenantId === tId && u.id === String(b.managerUserId))
          : undefined;

        const branch: Branch = {
          id: uid('br'),
          tenantId: tId,
          name,
          code,
          address: String(b.address || '').trim(),
          phone: String(b.phone || '').trim(),
          managerUserId: managerUser?.id,
          managerName: managerUser?.name || (b.managerName ? String(b.managerName).trim() : undefined),
          managerPhone: managerUser?.phone || (b.managerPhone ? String(b.managerPhone).trim() : undefined),
          isDefault: currentBranches.length === 0,
          status: b.status === 'inactive' ? 'inactive' : 'active',
        };
        draft.branches.push(branch);

        const openingPs = Math.max(0, roundMoney(Number(b.openingProductDrawer || 0)));
        const openingMfs = Math.max(0, roundMoney(Number(b.openingMfsDrawer || 0)));
        const openingFlx = Math.max(0, roundMoney(Number(b.openingFlexiloadDrawer || 0)));

        const dPs = getOrCreateDrawer(draft, tId, branch.id, 'product_service');
        dPs.cashBalance = openingPs;
        const dMfs = getOrCreateDrawer(draft, tId, branch.id, 'mfs');
        dMfs.cashBalance = openingMfs;
        const dFlx = getOrCreateDrawer(draft, tId, branch.id, 'flexiload');
        dFlx.cashBalance = openingFlx;

        recordAudit(draft, req, tId, branch.id, 'BRANCH_CREATED', 'Branch', branch.id, `Created branch "${branch.name}" (${branch.code}) with 3 category drawers.`);
        return { branch, drawers: [dPs, dMfs, dFlx] };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/v1/branches/:id', requireAuth, requireTenantContext, requirePermission('branches:edit'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const branch = erpDb.withTransaction((draft) => {
        const found = draft.branches.find((br) => br.tenantId === tId && br.id === req.params.id);
        if (!found) throw new Error('Branch not found.');
        if (b.name !== undefined) found.name = String(b.name).trim() || found.name;
        if (b.code !== undefined) found.code = String(b.code).trim().toUpperCase() || found.code;
        if (b.address !== undefined) found.address = String(b.address).trim();
        if (b.phone !== undefined) found.phone = String(b.phone).trim();
        if (b.status === 'active' || b.status === 'inactive') found.status = b.status;
        if (b.managerUserId !== undefined) {
          if (!b.managerUserId) {
            found.managerUserId = undefined;
            found.managerName = undefined;
            found.managerPhone = undefined;
          } else {
            const mgr = draft.users.find((u) => u.tenantId === tId && u.id === String(b.managerUserId));
            if (!mgr) throw new Error('Selected manager user does not exist in this workspace.');
            found.managerUserId = mgr.id;
            found.managerName = mgr.name;
            found.managerPhone = mgr.phone;
          }
        }
        recordAudit(draft, req, tId, found.id, 'BRANCH_UPDATED', 'Branch', found.id, `Updated branch "${found.name}" (${found.code}).`);
        return found;
      });
      res.json({ branch });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/v1/branches/:id/details', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const state = erpDb.getReadOnlyState();
      const branch = state.branches.find((br) => br.tenantId === tId && br.id === req.params.id);
      if (!branch) {
        res.status(404).json({ error: 'Branch not found.' });
        return;
      }
      const drawers = state.categoryDrawers.filter((d) => d.tenantId === tId && d.branchId === branch.id);
      const assignedProducts = state.products.filter(
        (p) => p.tenantId === tId && ((p.assignedBranchIds && p.assignedBranchIds.includes(branch.id)) || p.branchId === branch.id)
      );
      const lowStockProducts = assignedProducts.filter((p) => {
        const qty = p.branchStocks?.[branch.id] ?? p.stockQty;
        return qty <= p.reorderLevel;
      });
      const staff = state.users
        .filter((u) => u.tenantId === tId && (u.branchId === branch.id || u.id === branch.managerUserId))
        .map(({ passwordHash: _ph, passwordSalt: _ps, cashierPinHash: _ch, cashierPinSalt: _cs, ...safe }) => ({
          ...safe,
          roleName: state.roles.find((r) => r.id === safe.roleId)?.name || 'Staff',
        }));
      const recentTransactions = state.unifiedTransactions
        .filter((t) => t.tenantId === tId && t.branchId === branch.id)
        .slice(0, 20);

      res.json({ branch, drawers, assignedProducts, lowStockProducts, staff, recentTransactions });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/branches/:id/allocate-products', requireAuth, requireTenantContext, requirePermission('branches:edit'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const productIds = Array.isArray(req.body?.productIds) ? req.body.productIds.map(String) : [];
      const result = erpDb.withTransaction((draft) => {
        const branch = draft.branches.find((br) => br.tenantId === tId && br.id === req.params.id);
        if (!branch) throw new Error('Branch not found.');

        let allocated = 0;
        for (const p of draft.products.filter((x) => x.tenantId === tId)) {
          const shouldAssign = productIds.includes(p.id);
          if (!p.assignedBranchIds) p.assignedBranchIds = [p.branchId];
          if (!p.branchStocks) p.branchStocks = { [p.branchId]: p.stockQty };

          if (shouldAssign) {
            if (!p.assignedBranchIds.includes(branch.id)) {
              p.assignedBranchIds.push(branch.id);
            }
            if (p.branchStocks[branch.id] === undefined) {
              p.branchStocks[branch.id] = 0;
            }
            allocated += 1;
          } else if (p.branchId !== branch.id && p.assignedBranchIds.length > 1) {
            p.assignedBranchIds = p.assignedBranchIds.filter((id) => id !== branch.id);
          }
        }
        recordAudit(draft, req, tId, branch.id, 'BRANCH_PRODUCTS_ALLOCATED', 'Branch', branch.id, `Allocated ${allocated} product(s) to branch "${branch.name}".`);
        return { allocatedCount: allocated };
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 7. UNIVERSAL CREDIT ENTRY & QUICK DUE COLLECTION ENDPOINTS
  // =========================================================================

  router.post('/v1/credit-due/entry', requireAuth, requireTenantContext, requirePermission('customers:settle'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const customerId = String(b.customerId || '').trim();
      const drawerHead = (['product_service', 'mfs', 'flexiload'].includes(String(b.drawerHead))
        ? String(b.drawerHead)
        : 'product_service') as DrawerHead;
      const amount = roundMoney(Number(b.amount || 0));
      const promisedPaymentDate = b.promisedPaymentDate ? String(b.promisedPaymentDate).slice(0, 10) : undefined;
      const note = String(b.note || '').trim();

      if (!customerId) throw new Error('Select a customer.');
      if (amount <= 0) throw new Error('Credit amount must be greater than zero.');

      const result = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const branch = draft.branches.find((br) => br.id === branchId);
        const customer = draft.customers.find((c) => c.tenantId === tId && c.id === customerId);
        if (!customer) throw new Error('Customer not found.');

        const now = new Date().toISOString();
        const date = todayIso();
        const refNo = `DUE-${Date.now().toString().slice(-6)}`;

        const dues = normalizeDrawerDues(customer.drawerDues, customer.receivableDue);
        dues[drawerHead] = roundMoney((dues[drawerHead] || 0) + amount);
        customer.drawerDues = dues;
        customer.receivableDue = roundMoney(dues.product_service + dues.mfs + dues.flexiload);
        if (promisedPaymentDate) customer.promisedPaymentDate = promisedPaymentDate;

        const drawer = getOrCreateDrawer(draft, tId, branchId, drawerHead);
        drawer.totalDueOutstanding = roundMoney(drawer.totalDueOutstanding + amount);
        drawer.updatedAt = now;

        const creditAcc = drawerHead === 'product_service' ? '4010' : '1030';
        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'DENA_PAWNA',
          date,
          referenceNo: refNo,
          narration: `Credit entry (${drawerHead}) for ${customer.name}${note ? ` — ${note}` : ''}`,
          lines: [
            { accountCode: '1200', debit: amount, credit: 0, memo: `Receivable Due — ${customer.name}` },
            { accountCode: creditAcc, debit: 0, credit: amount, memo: `Credit issued (${drawerHead})` },
          ],
          createdBy: req.session!.name,
        });

        customer.ledger.unshift({
          id: uid('cled'),
          date,
          type: 'direct_due',
          drawerHead,
          referenceNo: refNo,
          note: note || `Credit entry added (${drawerHead})`,
          receivableDelta: amount,
          payableDelta: 0,
          resultingNetBalance: roundMoney(customer.receivableDue - customer.payableAdvance),
          journalVoucherId: voucher.id,
        });

        const entry: CustomerCreditEntry = {
          id: uid('cce'),
          tenantId: tId,
          branchId,
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone,
          drawerHead,
          amount,
          referenceNo: refNo,
          promisedPaymentDate,
          note: note || 'Direct credit entry',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: now,
        };
        draft.customerCreditEntries.unshift(entry);

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          date,
          createdAt: now,
          referenceNo: refNo,
          type: 'dar_due',
          drawerHead,
          summary: `Credit Entry (${drawerHead}): ${customer.name}`,
          amount,
          paymentDestinationType: 'due_credit',
          paymentDestinationLabel: 'Customer Credit / Due',
          partyType: 'customer',
          partyId: customer.id,
          partyName: customer.name,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'CREDIT_ENTRY_CREATED', 'Customer', customer.id, `Added ৳${amount} credit due (${drawerHead}) for ${customer.name}.`);
        return { entry, customer, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/credit-due/collect', requireAuth, requireTenantContext, requirePermission('customers:settle'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const customerId = String(b.customerId || '').trim();
      const drawerHead = (['product_service', 'mfs', 'flexiload'].includes(String(b.drawerHead))
        ? String(b.drawerHead)
        : 'product_service') as DrawerHead;
      const amount = roundMoney(Number(b.amount || 0));
      const paymentDestination = b.paymentDestination === 'bank_account' ? 'bank_account' : 'cash_drawer';
      const bankAccountId = paymentDestination === 'bank_account' && b.bankAccountId ? String(b.bankAccountId) : undefined;
      const nextPromisedDate = b.nextPromisedDate ? String(b.nextPromisedDate).slice(0, 10) : undefined;
      const note = String(b.note || '').trim();

      if (!customerId) throw new Error('Select a customer.');
      if (amount <= 0) throw new Error('Collection amount must be greater than zero.');

      const result = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const branch = draft.branches.find((br) => br.id === branchId);
        const customer = draft.customers.find((c) => c.tenantId === tId && c.id === customerId);
        if (!customer) throw new Error('Customer not found.');

        const now = new Date().toISOString();
        const date = todayIso();
        const refNo = `COL-${Date.now().toString().slice(-6)}`;

        const currentDues = normalizeDrawerDues(customer.drawerDues, customer.receivableDue);
        const currentCollected = normalizeDrawerDues(customer.drawerCollected, 0);
        const applied = applyDrawerDueCollection(currentDues, currentCollected, drawerHead, amount);

        customer.drawerDues = applied.nextDues;
        customer.drawerCollected = applied.nextCollected;
        customer.receivableDue = roundMoney(
          applied.nextDues.product_service + applied.nextDues.mfs + applied.nextDues.flexiload
        );
        customer.payableAdvance = roundMoney(customer.payableAdvance + applied.overflowToAdvance);
        if (nextPromisedDate) customer.promisedPaymentDate = nextPromisedDate;

        const drawer = getOrCreateDrawer(draft, tId, branchId, drawerHead);
        drawer.totalDueOutstanding = roundMoney(Math.max(0, drawer.totalDueOutstanding - applied.appliedToDue));
        drawer.totalDueCollected = roundMoney(drawer.totalDueCollected + applied.appliedToDue);
        drawer.updatedAt = now;

        let debitAcc = '1010';
        let destLabel = 'Cash Drawer';
        if (paymentDestination === 'bank_account') {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId && bk.status === 'active');
          if (!bank) throw new Error('Select a valid active bank account.');
          bank.currentBalance = roundMoney(bank.currentBalance + amount);
          debitAcc = bank.coaAccountCode || '1020';
          destLabel = `${bank.bankName} (${bank.accountNumber.slice(-4)})`;
        } else {
          drawer.cashBalance = roundMoney(drawer.cashBalance + amount);
        }

        const jLines: JournalDraft['lines'] = [
          { accountCode: debitAcc, debit: amount, credit: 0, memo: `Due collected into ${destLabel}` },
        ];
        if (applied.appliedToDue > 0) {
          jLines.push({ accountCode: '1200', debit: 0, credit: applied.appliedToDue, memo: `AR settled (${drawerHead}) — ${customer.name}` });
        }
        if (applied.overflowToAdvance > 0) {
          jLines.push({ accountCode: '2020', debit: 0, credit: applied.overflowToAdvance, memo: `Customer advance overflow — ${customer.name}` });
        }

        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'DENA_PAWNA',
          date,
          referenceNo: refNo,
          narration: `Due collection from ${customer.name} (${drawerHead}) via ${destLabel}`,
          lines: jLines,
          createdBy: req.session!.name,
        });

        customer.ledger.unshift({
          id: uid('cled'),
          date,
          type: 'due_collection',
          drawerHead,
          paymentDestination: destLabel,
          bankAccountId,
          referenceNo: refNo,
          note: note || `Collected via ${destLabel}`,
          receivableDelta: -applied.appliedToDue,
          payableDelta: applied.overflowToAdvance,
          resultingNetBalance: roundMoney(customer.receivableDue - customer.payableAdvance),
          journalVoucherId: voucher.id,
        });

        const record: DueCollectionRecord = {
          id: uid('dcr'),
          tenantId: tId,
          branchId,
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone,
          drawerHead,
          amount,
          appliedToDue: applied.appliedToDue,
          overflowToAdvance: applied.overflowToAdvance,
          paymentDestination,
          paymentDestinationLabel: destLabel,
          bankAccountId,
          nextPromisedDate,
          referenceNo: refNo,
          note: note || `Due collection via ${destLabel}`,
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: now,
        };
        draft.dueCollectionRecords.unshift(record);

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          date,
          createdAt: now,
          referenceNo: refNo,
          type: 'due_collection',
          drawerHead,
          summary: `Due Collected (${drawerHead}): ${customer.name} via ${destLabel}`,
          amount,
          paymentDestinationType: paymentDestination,
          paymentDestinationLabel: destLabel,
          bankAccountId,
          partyType: 'customer',
          partyId: customer.id,
          partyName: customer.name,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'DUE_COLLECTED', 'Customer', customer.id, `Collected ৳${amount} (${drawerHead}) from ${customer.name} via ${destLabel}.`);
        return { record, customer, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 8. MULTI-HEAD QUICK DUE COLLECTION (Product/Service + MFS + Flexiload)
  // =========================================================================

  router.post('/v1/credit-due/collect-multi', requireAuth, requireTenantContext, requirePermission('customers:settle'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const customerId = String(b.customerId || '').trim();
      const rawAllocs = Array.isArray(b.allocations) ? b.allocations : [];
      const allocations: Array<{ drawerHead: DrawerHead; amount: number }> = rawAllocs
        .map((a: { drawerHead?: string; amount?: number }) => ({
          drawerHead: (['product_service', 'mfs', 'flexiload'].includes(String(a.drawerHead))
            ? String(a.drawerHead)
            : 'product_service') as DrawerHead,
          amount: roundMoney(Number(a.amount || 0)),
        }))
        .filter((a: { drawerHead: DrawerHead; amount: number }) => a.amount > 0);

      if (!customerId) throw new Error('Select a customer.');
      if (allocations.length === 0) throw new Error('Enter a collection amount for at least one due head.');

      const paymentDestination = b.paymentDestination === 'bank_account' ? 'bank_account' : 'cash_drawer';
      const bankAccountId = paymentDestination === 'bank_account' && b.bankAccountId ? String(b.bankAccountId) : undefined;
      const nextPromisedDate = b.nextPromisedDate ? String(b.nextPromisedDate).slice(0, 10) : undefined;
      const note = String(b.note || '').trim();

      const result = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const branch = draft.branches.find((br) => br.id === branchId);
        const customer = draft.customers.find((c) => c.tenantId === tId && c.id === customerId);
        if (!customer) throw new Error('Customer not found.');

        const now = new Date().toISOString();
        const date = todayIso();
        const refNo = `COLM-${Date.now().toString().slice(-6)}`;
        const totalCollected = roundMoney(allocations.reduce((s: number, a: { amount: number }) => s + a.amount, 0));

        let debitAcc = '1010';
        let destLabel = 'Cash Drawer';
        let bank = undefined;
        if (paymentDestination === 'bank_account') {
          bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId && bk.status === 'active');
          if (!bank) throw new Error('Select a valid active bank account.');
          bank.currentBalance = roundMoney(bank.currentBalance + totalCollected);
          debitAcc = bank.coaAccountCode || '1020';
          destLabel = `${bank.bankName} (${bank.accountNumber.slice(-4)})`;
        }

        let currentDues = normalizeDrawerDues(customer.drawerDues, customer.receivableDue);
        let currentCollected = normalizeDrawerDues(customer.drawerCollected, 0);
        let totalAppliedToDue = 0;
        let totalOverflowToAdvance = 0;
        const createdRecords: DueCollectionRecord[] = [];
        const headSummaryParts: string[] = [];

        for (const alloc of allocations) {
          const applied = applyDrawerDueCollection(currentDues, currentCollected, alloc.drawerHead, alloc.amount);
          currentDues = applied.nextDues;
          currentCollected = applied.nextCollected;
          totalAppliedToDue = roundMoney(totalAppliedToDue + applied.appliedToDue);
          totalOverflowToAdvance = roundMoney(totalOverflowToAdvance + applied.overflowToAdvance);

          const drawer = getOrCreateDrawer(draft, tId, branchId, alloc.drawerHead);
          drawer.totalDueOutstanding = roundMoney(Math.max(0, drawer.totalDueOutstanding - applied.appliedToDue));
          drawer.totalDueCollected = roundMoney(drawer.totalDueCollected + applied.appliedToDue);
          if (paymentDestination === 'cash_drawer') {
            drawer.cashBalance = roundMoney(drawer.cashBalance + alloc.amount);
          }
          drawer.updatedAt = now;

          headSummaryParts.push(`${alloc.drawerHead}: ৳${alloc.amount.toLocaleString()}`);
          createdRecords.push({
            id: uid('dcr'),
            tenantId: tId,
            branchId,
            customerId: customer.id,
            customerName: customer.name,
            customerPhone: customer.phone,
            drawerHead: alloc.drawerHead,
            amount: alloc.amount,
            appliedToDue: applied.appliedToDue,
            overflowToAdvance: applied.overflowToAdvance,
            paymentDestination,
            paymentDestinationLabel: destLabel,
            bankAccountId,
            nextPromisedDate,
            referenceNo: refNo,
            note: note || `Head-wise collection via ${destLabel}`,
            createdBy: req.session!.name,
            createdAt: now,
          });
        }

        customer.drawerDues = currentDues;
        customer.drawerCollected = currentCollected;
        customer.receivableDue = roundMoney(currentDues.product_service + currentDues.mfs + currentDues.flexiload);
        customer.payableAdvance = roundMoney(customer.payableAdvance + totalOverflowToAdvance);
        if (nextPromisedDate) customer.promisedPaymentDate = nextPromisedDate;

        const jLines: JournalDraft['lines'] = [
          { accountCode: debitAcc, debit: totalCollected, credit: 0, memo: `Head-wise due collected into ${destLabel}` },
        ];
        if (totalAppliedToDue > 0) {
          jLines.push({ accountCode: '1100', debit: 0, credit: totalAppliedToDue, memo: `AR settled (${headSummaryParts.join(', ')}) — ${customer.name}` });
        }
        if (totalOverflowToAdvance > 0) {
          jLines.push({ accountCode: '2020', debit: 0, credit: totalOverflowToAdvance, memo: `Advance overflow — ${customer.name}` });
        }

        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'DENA_PAWNA',
          date,
          referenceNo: refNo,
          narration: `Head-wise Due Collection from ${customer.name} (${headSummaryParts.join(' | ')}) via ${destLabel}`,
          lines: jLines,
          createdBy: req.session!.name,
        });

        for (const rec of createdRecords) {
          rec.journalVoucherId = voucher.id;
          draft.dueCollectionRecords.unshift(rec);
        }

        customer.ledger.unshift({
          id: uid('cled'),
          date,
          type: 'due_collection',
          drawerHead: allocations[0].drawerHead,
          paymentDestination: destLabel,
          bankAccountId,
          referenceNo: refNo,
          note: `${note ? `${note} — ` : ''}${headSummaryParts.join(', ')}`,
          receivableDelta: -totalAppliedToDue,
          payableDelta: totalOverflowToAdvance,
          resultingNetBalance: roundMoney(customer.receivableDue - customer.payableAdvance),
          journalVoucherId: voucher.id,
        });

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          date,
          createdAt: now,
          referenceNo: refNo,
          type: 'due_collection',
          drawerHead: allocations[0].drawerHead,
          summary: `Head-Wise Due Collected (${headSummaryParts.join(', ')}): ${customer.name}`,
          amount: totalCollected,
          paymentDestinationType: paymentDestination,
          paymentDestinationLabel: destLabel,
          bankAccountId,
          partyType: 'customer',
          partyId: customer.id,
          partyName: customer.name,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'DUE_COLLECTED_MULTI', 'Customer', customer.id, `Collected ৳${totalCollected} across ${allocations.length} heads from ${customer.name}.`);
        return {
          referenceNo: refNo,
          totalCollected,
          appliedToDue: totalAppliedToDue,
          overflowToAdvance: totalOverflowToAdvance,
          paymentDestinationLabel: destLabel,
          records: createdRecords,
          customer,
          voucher,
        };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 9. PRODUCT VARIANT MATRIX BATCH SAVE (Size × Color Editable Rows)
  // =========================================================================

  router.post('/v1/products/:productId/variants/batch', requireAuth, requireTenantContext, requirePermission('products:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const rawVariants = Array.isArray(req.body?.variants) ? req.body.variants : [];
      if (rawVariants.length === 0) throw new Error('Provide at least one variant row.');

      const result = erpDb.withTransaction((draft) => {
        const product = draft.products.find((p) => p.tenantId === tId && p.id === req.params.productId);
        if (!product) throw new Error('Product not found.');
        const branchId = resolveBranchId(req, draft, tId);

        // Replace existing variants for this product when replaceExisting is true, or upsert by SKU
        if (req.body?.replaceExisting) {
          draft.productVariants = draft.productVariants.filter(
            (v) => !(v.tenantId === tId && v.productId === product.id)
          );
        }

        const saved: ProductVariant[] = [];
        for (const row of rawVariants) {
          const sku = String(row.sku || '').trim();
          if (!sku) continue;
          const barcode = String(row.barcode || `894${Math.floor(100000000 + Math.random() * 899999999)}`).trim();
          const costPrice = roundMoney(Math.max(0, Number(row.costPrice ?? product.costPrice)));
          const retailPrice = roundMoney(Math.max(0, Number(row.retailPrice ?? row.sellingPrice ?? product.sellingPrice)));
          const wholesalePrice = roundMoney(Math.max(0, Number(row.wholesalePrice ?? retailPrice)));
          const stockQty = roundMoney(Math.max(0, Number(row.stockQty ?? 0)));

          const existing = draft.productVariants.find(
            (v) => v.tenantId === tId && v.productId === product.id && v.sku.toLowerCase() === sku.toLowerCase()
          );
          if (existing) {
            existing.barcode = barcode;
            existing.sizeName = row.sizeName ? String(row.sizeName).trim() : existing.sizeName;
            existing.colorName = row.colorName ? String(row.colorName).trim() : existing.colorName;
            existing.colorHex = row.colorHex ? String(row.colorHex).trim() : existing.colorHex;
            existing.costPrice = costPrice;
            existing.retailPrice = retailPrice;
            existing.wholesalePrice = wholesalePrice;
            existing.stockQty = stockQty;
            existing.branchStocks = { ...(existing.branchStocks || {}), [branchId]: stockQty };
            saved.push(existing);
          } else {
            const created: ProductVariant = {
              id: uid('var'),
              tenantId: tId,
              productId: product.id,
              productName: product.name,
              sku,
              barcode,
              sizeName: row.sizeName ? String(row.sizeName).trim() : undefined,
              colorName: row.colorName ? String(row.colorName).trim() : undefined,
              colorHex: row.colorHex ? String(row.colorHex).trim() : undefined,
              attributeSummary: [row.sizeName, row.colorName].filter(Boolean).join(' / '),
              costPrice,
              retailPrice,
              wholesalePrice,
              stockQty,
              branchStocks: { [branchId]: stockQty },
              active: true,
            };
            draft.productVariants.unshift(created);
            saved.push(created);
          }
        }

        // Sync product total stockQty with sum of variant stocks if requested
        const allProductVariants = draft.productVariants.filter((v) => v.tenantId === tId && v.productId === product.id);
        if (allProductVariants.length > 0 && req.body?.syncProductStock !== false) {
          product.stockQty = roundMoney(allProductVariants.reduce((sum, v) => sum + v.stockQty, 0));
        }

        recordAudit(draft, req, tId, branchId, 'PRODUCT_VARIANTS_BATCH_SAVED', 'Product', product.id, `Saved ${saved.length} variant matrix rows for ${product.name}.`);
        return { product, variants: saved };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 10. MFS REFILL AS PURCHASE (Updates MFS Float + Creates PurchaseOrder + Journal)
  // =========================================================================

  router.post('/v1/mfs/refill', requireAuth, requireTenantContext, requirePermission('mfs_qr:create'), (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const operatorId = String(b.operatorId || '').trim();
      const amount = roundMoney(Number(b.amount || 0));
      const dsrCommissionAmount = roundMoney(Math.max(0, Number(b.commissionAmount || 0)));
      const paymentSource = (b.paymentSource === 'bank_account'
        ? 'bank_account'
        : b.paymentSource === 'supplier_credit'
        ? 'supplier_credit'
        : 'cash_drawer') as 'cash_drawer' | 'bank_account' | 'supplier_credit';
      const bankAccountId = paymentSource === 'bank_account' && b.bankAccountId ? String(b.bankAccountId) : undefined;
      const supplierId = b.supplierId ? String(b.supplierId).trim() : '';
      const dsrName = String(b.dsrName || '').trim();
      const note = String(b.note || '').trim();

      if (!operatorId) throw new Error('Select an MFS operator wallet to refill.');
      if (amount <= 0) throw new Error('Refill amount must be greater than zero.');

      const result = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId, b.branchId ? String(b.branchId) : undefined);
        const branch = draft.branches.find((br) => br.id === branchId);
        const op = draft.mfsOperators.find((o) => o.tenantId === tId && o.id === operatorId);
        if (!op) throw new Error('MFS operator not found.');

        const supplier = supplierId
          ? draft.suppliers.find((s) => s.tenantId === tId && s.id === supplierId)
          : draft.suppliers.find((s) => s.tenantId === tId);
        const supplierLabel = dsrName || supplier?.company || `${op.name} Distributor / DSR`;
        const totalFloatAdded = roundMoney(amount + dsrCommissionAmount);
        const now = new Date().toISOString();
        const date = todayIso();
        const purchaseNo = nextPurchaseNo(draft, tId);

        let creditAcc = '1010';
        let destLabel = 'Cash Drawer';
        if (paymentSource === 'bank_account') {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId && bk.status === 'active');
          if (!bank) throw new Error('Select a valid active bank account.');
          bank.currentBalance = roundMoney(bank.currentBalance - amount);
          creditAcc = bank.coaAccountCode || '1020';
          destLabel = `${bank.bankName} (${bank.accountNumber.slice(-4)})`;
        } else if (paymentSource === 'supplier_credit') {
          creditAcc = '2010';
          destLabel = `Supplier Credit (${supplierLabel})`;
          if (supplier) {
            supplier.payableBalance = roundMoney(supplier.payableBalance + amount);
          }
        } else {
          const mfsDrawer = getOrCreateDrawer(draft, tId, branchId, 'mfs');
          mfsDrawer.cashBalance = roundMoney(mfsDrawer.cashBalance - amount);
          mfsDrawer.updatedAt = now;
        }

        // Update MFS operator float balance
        op.floatBalance = roundMoney(op.floatBalance + totalFloatAdded);
        op.updatedAt = now;

        const floatAcc = op.coaAccountCode || '1030';
        const jLines: JournalDraft['lines'] = [
          { accountCode: floatAcc, debit: totalFloatAdded, credit: 0, memo: `MFS Refill (Purchase) into ${op.name}` },
          { accountCode: creditAcc, debit: 0, credit: amount, memo: `Paid via ${destLabel}` },
        ];
        if (dsrCommissionAmount > 0) {
          jLines.push({ accountCode: '4030', debit: 0, credit: dsrCommissionAmount, memo: `MFS Refill distributor commission (${op.name})` });
        }

        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'PURCHASE',
          date,
          referenceNo: purchaseNo,
          narration: `MFS Refill (Purchase) ${purchaseNo}: ${op.name} ৳${amount.toLocaleString()} via ${destLabel}`,
          lines: jLines,
          createdBy: req.session!.name,
        });

        const purchaseOrder: PurchaseOrder = {
          id: uid('po'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          purchaseNo,
          purchaseType: 'mfs_refill',
          mfsOperatorId: op.id,
          mfsOperatorName: op.name,
          challanNo: b.referenceNo ? String(b.referenceNo).trim() : undefined,
          supplierId: supplier?.id || 'mfs_distributor',
          supplierName: supplierLabel,
          date,
          items: [
            {
              productId: op.id,
              productName: `MFS Refill (Purchase): ${op.name} (${op.simOrWalletNumber})`,
              sku: `MFS-${op.id.slice(-4).toUpperCase()}`,
              qty: 1,
              unitCost: amount,
              lineTotal: amount,
            },
          ],
          subtotal: amount,
          discountAmount: 0,
          shippingCost: 0,
          grandTotal: amount,
          paidAmount: paymentSource === 'supplier_credit' ? 0 : amount,
          dueAmount: paymentSource === 'supplier_credit' ? amount : 0,
          paymentStatus: paymentSource === 'supplier_credit' ? 'due' : 'paid',
          paymentSource,
          bankAccountId,
          notes: note || `MFS wallet float refill for ${op.name}${dsrCommissionAmount > 0 ? ` (+৳${dsrCommissionAmount} bonus)` : ''}`,
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: now,
        };
        draft.purchaseOrders.unshift(purchaseOrder);

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          date,
          createdAt: now,
          referenceNo: purchaseNo,
          type: 'supplier_purchase',
          drawerHead: 'mfs',
          summary: `MFS Refill (Purchase): ${op.name} (+৳${totalFloatAdded.toLocaleString()} float)`,
          amount,
          netProfit: dsrCommissionAmount > 0 ? dsrCommissionAmount : undefined,
          paymentDestinationType: paymentSource === 'bank_account' ? 'bank_account' : paymentSource === 'supplier_credit' ? 'due_credit' : 'cash_drawer',
          paymentDestinationLabel: destLabel,
          bankAccountId,
          partyType: 'supplier',
          partyId: supplier?.id,
          partyName: supplierLabel,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'MFS_REFILL_PURCHASE', 'PurchaseOrder', purchaseOrder.id, `MFS Refill (Purchase) ${purchaseNo}: +৳${totalFloatAdded} float on ${op.name}.`);
        return { purchaseOrder, operator: op, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 11. POS OPENING & CLOSING WITH CARRY-FORWARD & PRE-OPEN / PRE-CLOSE CORRECTIONS
  // =========================================================================

  function computeLiveSnapshot(draft: ErpDatabaseState, tenantId: string, branchId: string): ShiftBalanceSnapshot {
    const drawers = draft.categoryDrawers.filter((d) => d.tenantId === tenantId && d.branchId === branchId);
    const prod = drawers.find((d) => d.head === 'product_service')?.cashBalance || 0;
    const mfs = drawers.find((d) => d.head === 'mfs')?.cashBalance || 0;
    const flexi = drawers.find((d) => d.head === 'flexiload')?.cashBalance || 0;
    const ops = draft.mfsOperators.filter((o) => o.tenantId === tenantId && o.active);
    const simWallets: Record<string, number> = {};
    for (const op of ops) {
      simWallets[op.id] = roundMoney(op.floatBalance);
    }
    return {
      cashDrawer: roundMoney(prod + mfs + flexi),
      productServiceDrawer: roundMoney(prod),
      mfsDrawer: roundMoney(mfs),
      flexiloadDrawer: roundMoney(flexi),
      simWallets,
    };
  }

  router.get('/v1/shifts/state', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const state = erpDb.getReadOnlyState();
      const branchId = resolveBranchId(req, state, tId);
      const sessions = (state.posShiftSessions || []).filter((s) => s.tenantId === tId && s.branchId === branchId);
      const activeShift = sessions.find((s) => s.status === 'open') || null;
      const lastClosedShift = sessions.find((s) => s.status === 'closed') || null;
      const liveSnapshot = computeLiveSnapshot(state, tId, branchId);
      const carriedForwardBalances = lastClosedShift?.closingBalances || liveSnapshot;
      res.json({
        activeShift,
        lastClosedShift,
        carriedForwardBalances,
        liveSnapshot,
        history: sessions,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/shifts/open', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const rawCorrections = Array.isArray(b.corrections) ? b.corrections : [];
      const notes = String(b.notes || '').trim();

      const shift = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId);
        if (!Array.isArray(draft.posShiftSessions)) draft.posShiftSessions = [];
        const alreadyOpen = draft.posShiftSessions.find(
          (s) => s.tenantId === tId && s.branchId === branchId && s.status === 'open'
        );
        if (alreadyOpen) throw new Error(`Shift ${alreadyOpen.shiftNo} is already open. Close it before opening a new shift.`);

        const lastClosed = draft.posShiftSessions.find(
          (s) => s.tenantId === tId && s.branchId === branchId && s.status === 'closed'
        );
        const live = computeLiveSnapshot(draft, tId, branchId);
        const carriedForward: ShiftBalanceSnapshot = lastClosed?.closingBalances
          ? structuredClone(lastClosed.closingBalances)
          : live;

        const now = new Date().toISOString();
        const corrections: PosShiftCorrection[] = rawCorrections.map((c: Record<string, unknown>) => {
          const targetType = String(c.targetType || 'cashDrawer') as PosShiftCorrection['targetType'];
          const targetKey = String(c.targetKey || targetType);
          const prevBal =
            targetType === 'simWallet'
              ? Number(carriedForward.simWallets[targetKey] ?? 0)
              : Number(carriedForward[targetType] ?? 0);
          const nextBal = roundMoney(Math.max(0, Number(c.correctedBalance ?? prevBal)));
          return {
            id: uid('cor'),
            stage: 'before_open',
            targetType,
            targetKey,
            targetLabel: String(c.targetLabel || targetKey),
            previousBalance: roundMoney(prevBal),
            correctedBalance: nextBal,
            delta: roundMoney(nextBal - prevBal),
            reason: String(c.reason || 'Pre-opening balance correction').trim(),
            correctedBy: req.session!.name,
            createdAt: now,
          };
        });

        const openingBalances = applyShiftCorrectionsToSnapshot(carriedForward, corrections);

        // Sync corrected SIM wallet floats onto live operators so counter starts clean
        for (const cor of corrections) {
          if (cor.targetType === 'simWallet') {
            const op = draft.mfsOperators.find((o) => o.tenantId === tId && o.id === cor.targetKey);
            if (op) op.floatBalance = cor.correctedBalance;
          } else if (cor.targetType === 'productServiceDrawer') {
            getOrCreateDrawer(draft, tId, branchId, 'product_service').cashBalance = cor.correctedBalance;
          } else if (cor.targetType === 'mfsDrawer') {
            getOrCreateDrawer(draft, tId, branchId, 'mfs').cashBalance = cor.correctedBalance;
          } else if (cor.targetType === 'flexiloadDrawer') {
            getOrCreateDrawer(draft, tId, branchId, 'flexiload').cashBalance = cor.correctedBalance;
          }
        }

        const shiftCount = draft.posShiftSessions.filter((s) => s.tenantId === tId).length + 1;
        const created: PosShiftSession = {
          id: uid('shf'),
          tenantId: tId,
          branchId,
          shiftNo: `SHF-2611-${String(shiftCount).padStart(3, '0')}`,
          status: 'open',
          openedBy: req.session!.name,
          openedAt: now,
          carriedForwardFromShiftId: lastClosed?.id,
          carriedForwardBalances: carriedForward,
          openingBalances,
          corrections,
          notes: notes || undefined,
        };
        draft.posShiftSessions.unshift(created);
        recordAudit(draft, req, tId, branchId, 'POS_SHIFT_OPENED', 'PosShiftSession', created.id, `Opened POS shift ${created.shiftNo} with ${corrections.length} pre-open correction(s).`);
        return created;
      });
      res.status(201).json({ shift });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/shifts/correction', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const targetType = String(b.targetType || 'cashDrawer') as PosShiftCorrection['targetType'];
      const targetKey = String(b.targetKey || targetType);
      const targetLabel = String(b.targetLabel || targetKey);
      const correctedBalance = roundMoney(Math.max(0, Number(b.correctedBalance ?? 0)));
      const reason = String(b.reason || '').trim();
      if (!reason) throw new Error('Enter a clear reason for the balance correction.');

      const result = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId);
        if (!Array.isArray(draft.posShiftSessions)) draft.posShiftSessions = [];
        const activeShift = draft.posShiftSessions.find(
          (s) => s.tenantId === tId && s.branchId === branchId && s.status === 'open'
        );
        if (!activeShift) throw new Error('No open POS shift found. Apply pre-open corrections when opening a shift.');

        const live = computeLiveSnapshot(draft, tId, branchId);
        const prevBal =
          targetType === 'simWallet'
            ? Number(live.simWallets[targetKey] ?? 0)
            : Number(live[targetType] ?? 0);

        const correction: PosShiftCorrection = {
          id: uid('cor'),
          stage: 'before_close',
          targetType,
          targetKey,
          targetLabel,
          previousBalance: roundMoney(prevBal),
          correctedBalance,
          delta: roundMoney(correctedBalance - prevBal),
          reason,
          correctedBy: req.session!.name,
          createdAt: new Date().toISOString(),
        };

        activeShift.corrections.unshift(correction);

        if (targetType === 'simWallet') {
          const op = draft.mfsOperators.find((o) => o.tenantId === tId && o.id === targetKey);
          if (op) op.floatBalance = correctedBalance;
        } else if (targetType === 'productServiceDrawer') {
          getOrCreateDrawer(draft, tId, branchId, 'product_service').cashBalance = correctedBalance;
        } else if (targetType === 'mfsDrawer') {
          getOrCreateDrawer(draft, tId, branchId, 'mfs').cashBalance = correctedBalance;
        } else if (targetType === 'flexiloadDrawer') {
          getOrCreateDrawer(draft, tId, branchId, 'flexiload').cashBalance = correctedBalance;
        }

        recordAudit(draft, req, tId, branchId, 'POS_SHIFT_CORRECTION', 'PosShiftSession', activeShift.id, `Applied correction on ${targetLabel}: ৳${prevBal} → ৳${correctedBalance} (${reason}).`);
        return { shift: activeShift, correction };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/shifts/close', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const notes = String(b.notes || '').trim();

      const shift = erpDb.withTransaction((draft) => {
        const branchId = resolveBranchId(req, draft, tId);
        if (!Array.isArray(draft.posShiftSessions)) draft.posShiftSessions = [];
        const activeShift = draft.posShiftSessions.find(
          (s) => s.tenantId === tId && s.branchId === branchId && s.status === 'open'
        );
        if (!activeShift) throw new Error('No open POS shift to close.');

        const live = computeLiveSnapshot(draft, tId, branchId);
        const closingBalances: ShiftBalanceSnapshot = {
          cashDrawer: roundMoney(Number(b.closingBalances?.cashDrawer ?? live.cashDrawer)),
          productServiceDrawer: roundMoney(Number(b.closingBalances?.productServiceDrawer ?? live.productServiceDrawer)),
          mfsDrawer: roundMoney(Number(b.closingBalances?.mfsDrawer ?? live.mfsDrawer)),
          flexiloadDrawer: roundMoney(Number(b.closingBalances?.flexiloadDrawer ?? live.flexiloadDrawer)),
          simWallets: { ...live.simWallets, ...(b.closingBalances?.simWallets || {}) },
        };

        activeShift.expectedClosingBalances = live;
        activeShift.closingBalances = closingBalances;
        activeShift.status = 'closed';
        activeShift.closedBy = req.session!.name;
        activeShift.closedAt = new Date().toISOString();
        if (notes) activeShift.notes = notes;

        recordAudit(draft, req, tId, branchId, 'POS_SHIFT_CLOSED', 'PosShiftSession', activeShift.id, `Closed POS shift ${activeShift.shiftNo} (Closing Cash Drawer: ৳${closingBalances.cashDrawer.toLocaleString()}).`);
        return activeShift;
      });
      res.json({ shift });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 12. SUPER ADMIN PER-TENANT FEATURE OVERRIDES & PLATFORM ACCOUNTING
  // =========================================================================

  router.patch('/v1/super-admin/tenants/:id/features', requireAuth, requireSuperAdminPermission('tenants.view'), (req: AuthedRequest, res) => {
    try {
      const raw = req.body?.featureOverrides;
      if (!raw || typeof raw !== 'object') throw new Error('Provide featureOverrides map.');

      const tenant = erpDb.withTransaction((draft) => {
        const t = draft.tenants.find((x) => x.id === req.params.id);
        if (!t) throw new Error('Tenant not found.');
        const clean: Partial<Record<keyof PackageFeatureFlags, boolean>> = {};
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
          if (typeof v === 'boolean') {
            clean[k as keyof PackageFeatureFlags] = v;
          }
        }
        t.featureOverrides = clean;
        t.updatedAt = new Date().toISOString();
        recordAudit(draft, req, t.id, null, 'TENANT_FEATURES_OVERRIDDEN', 'Tenant', t.id, `Updated feature overrides for ${t.name} (${Object.keys(clean).length} override(s)).`);
        return t;
      });
      res.json({ tenant });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.get('/v1/super-admin/accounting', requireAuth, requireSuperAdminPermission('billing.manage'), (_req, res) => {
    const state = erpDb.getReadOnlyState();
    const entries = state.platformAccountingEntries || [];
    const totalIncome = roundMoney(entries.filter((e) => e.type === 'income').reduce((s, e) => s + e.amount, 0));
    const totalExpense = roundMoney(entries.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount, 0));
    res.json({
      entries,
      summary: { totalIncome, totalExpense, netProfit: roundMoney(totalIncome - totalExpense) },
    });
  });

  router.post('/v1/super-admin/accounting', requireAuth, requireSuperAdminPermission('billing.manage'), (req: AuthedRequest, res) => {
    try {
      const b = req.body || {};
      const type = b.type === 'expense' ? 'expense' : 'income';
      const category = String(b.category || (type === 'income' ? 'Tenant Subscriptions' : 'Cloud Infrastructure')).trim();
      const description = String(b.description || '').trim();
      const amount = roundMoney(Number(b.amount || 0));
      const date = String(b.date || todayIso()).slice(0, 10);
      const paymentMethod = String(b.paymentMethod || 'Bank Transfer').trim();
      if (!description || amount <= 0) throw new Error('Description and positive amount are required.');

      const entry = erpDb.withTransaction((draft) => {
        if (!Array.isArray(draft.platformAccountingEntries)) draft.platformAccountingEntries = [];
        const tenant = b.tenantId ? draft.tenants.find((t) => t.id === String(b.tenantId)) : undefined;
        const created: PlatformAccountingEntry = {
          id: uid('placc'),
          date,
          type,
          category,
          description,
          amount,
          paymentMethod,
          referenceNo: String(b.referenceNo || `${type === 'income' ? 'INC' : 'EXP'}-${Date.now().toString().slice(-5)}`).trim(),
          tenantId: tenant?.id,
          tenantName: tenant?.name,
          createdBy: req.session!.name,
          createdAt: new Date().toISOString(),
        };
        draft.platformAccountingEntries.unshift(created);
        recordAudit(draft, req, null, null, 'PLATFORM_ACCOUNTING_POSTED', 'PlatformAccountingEntry', created.id, `Recorded platform ${type} ৳${amount.toLocaleString()} (${category}).`);
        return created;
      });
      res.status(201).json({ entry });
    } catch (err) {
      handleError(res, err);
    }
  });

  // =========================================================================
  // 13. DYNAMIC STAFF SALARY STRUCTURE & PAYROLL DISBURSEMENT
  // =========================================================================

  router.get('/v1/staff/salary-structures', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    const tId = activeTenantId(req);
    const state = erpDb.getReadOnlyState();
    res.json({
      structures: (state.staffSalaryStructures || []).filter((s) => s.tenantId === tId),
      payments: (state.staffPayrollPayments || []).filter((p) => p.tenantId === tId),
    });
  });

  router.post('/v1/staff/salary-structures', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const userId = String(b.userId || '').trim();
      const baseSalary = roundMoney(Math.max(0, Number(b.baseSalary || 0)));
      if (!userId || baseSalary <= 0) throw new Error('Select a staff member and enter a positive base salary.');

      const normalizeLines = (raw: unknown): SalaryComponentLine[] => {
        if (!Array.isArray(raw)) return [];
        return raw
          .map((item: Record<string, unknown>) => ({
            id: String(item.id || uid('salc')),
            label: String(item.label || '').trim(),
            type: (item.type === 'percent_of_base' ? 'percent_of_base' : 'fixed') as 'fixed' | 'percent_of_base',
            value: roundMoney(Math.max(0, Number(item.value || 0))),
          }))
          .filter((item) => item.label && item.value > 0);
      };

      const structure = erpDb.withTransaction((draft) => {
        if (!Array.isArray(draft.staffSalaryStructures)) draft.staffSalaryStructures = [];
        const user = draft.users.find((u) => u.tenantId === tId && u.id === userId);
        if (!user) throw new Error('Staff user not found in workspace.');

        // Optional branch & role update right from staff salary setup
        if (b.roleId) {
          const role = draft.roles.find((r) => r.tenantId === tId && r.id === String(b.roleId));
          if (role) user.roleId = role.id;
        }
        if (b.branchId !== undefined) {
          user.branchId = b.branchId ? String(b.branchId) : null;
        }

        const role = draft.roles.find((r) => r.id === user.roleId);
        const branch = draft.branches.find((br) => br.id === user.branchId);
        const allowances = normalizeLines(b.allowances);
        const deductions = normalizeLines(b.deductions);
        const now = new Date().toISOString();

        const existing = draft.staffSalaryStructures.find((s) => s.tenantId === tId && s.userId === userId);
        if (existing) {
          existing.staffName = user.name;
          existing.roleName = role?.name || existing.roleName;
          existing.branchId = user.branchId;
          existing.branchName = branch?.name || 'All Branches';
          existing.baseSalary = baseSalary;
          existing.allowances = allowances;
          existing.deductions = deductions;
          existing.commissionPercent = roundMoney(Math.max(0, Math.min(50, Number(b.commissionPercent || 0))));
          existing.payFrequency = b.payFrequency === 'weekly' || b.payFrequency === 'biweekly' ? b.payFrequency : 'monthly';
          existing.effectiveFrom = String(b.effectiveFrom || existing.effectiveFrom || todayIso()).slice(0, 10);
          existing.status = b.status === 'paused' ? 'paused' : 'active';
          existing.notes = b.notes ? String(b.notes).trim() : undefined;
          existing.updatedAt = now;
          recordAudit(draft, req, tId, user.branchId, 'SALARY_STRUCTURE_UPDATED', 'StaffSalaryStructure', existing.id, `Updated salary structure for ${user.name} (Base ৳${baseSalary.toLocaleString()}).`);
          return existing;
        }

        const created: StaffSalaryStructure = {
          id: uid('sal'),
          tenantId: tId,
          userId: user.id,
          staffName: user.name,
          roleName: role?.name || 'Staff',
          branchId: user.branchId,
          branchName: branch?.name || 'All Branches',
          baseSalary,
          allowances,
          deductions,
          commissionPercent: roundMoney(Math.max(0, Math.min(50, Number(b.commissionPercent || 0)))),
          payFrequency: b.payFrequency === 'weekly' || b.payFrequency === 'biweekly' ? b.payFrequency : 'monthly',
          effectiveFrom: String(b.effectiveFrom || todayIso()).slice(0, 10),
          status: b.status === 'paused' ? 'paused' : 'active',
          notes: b.notes ? String(b.notes).trim() : undefined,
          updatedAt: now,
        };
        draft.staffSalaryStructures.unshift(created);
        recordAudit(draft, req, tId, user.branchId, 'SALARY_STRUCTURE_CREATED', 'StaffSalaryStructure', created.id, `Created salary structure for ${user.name} (Base ৳${baseSalary.toLocaleString()}).`);
        return created;
      });
      res.status(201).json({ structure });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/v1/staff/payroll/pay', requireAuth, requireTenantContext, (req: AuthedRequest, res) => {
    try {
      const tId = activeTenantId(req);
      const b = req.body || {};
      const userId = String(b.userId || '').trim();
      const payPeriod = String(b.payPeriod || todayIso().slice(0, 7)).trim();
      const bonus = roundMoney(Math.max(0, Number(b.commissionBonus || 0)));
      const paymentSource = b.paymentSource === 'BANK_ACCOUNT' ? 'BANK_ACCOUNT' : 'CASH_DRAWER';
      const bankAccountId = paymentSource === 'BANK_ACCOUNT' && b.bankAccountId ? String(b.bankAccountId) : undefined;
      if (!userId) throw new Error('Select a staff member to pay.');

      const result = erpDb.withTransaction((draft) => {
        if (!Array.isArray(draft.staffPayrollPayments)) draft.staffPayrollPayments = [];
        const structure = (draft.staffSalaryStructures || []).find((s) => s.tenantId === tId && s.userId === userId);
        if (!structure) throw new Error('Configure a salary structure for this staff member first.');

        const branchId = resolveBranchId(req, draft, tId, structure.branchId || undefined);
        const branch = draft.branches.find((br) => br.id === branchId);
        const calc = calculateNetSalaryStructure({
          baseSalary: structure.baseSalary,
          allowances: structure.allowances,
          deductions: structure.deductions,
          bonus,
        });
        if (calc.netPay <= 0) throw new Error('Calculated net salary must be greater than zero.');

        let creditAcc = '1010';
        let destLabel = 'Cash Drawer';
        if (paymentSource === 'BANK_ACCOUNT') {
          const bank = draft.bankAccounts.find((bk) => bk.tenantId === tId && bk.id === bankAccountId && bk.status === 'active');
          if (!bank) throw new Error('Select a valid active bank account.');
          bank.currentBalance = roundMoney(bank.currentBalance - calc.netPay);
          creditAcc = bank.coaAccountCode || '1020';
          destLabel = `${bank.bankName} (${bank.accountNumber.slice(-4)})`;
        } else {
          const drawer = getOrCreateDrawer(draft, tId, branchId, 'product_service');
          drawer.cashBalance = roundMoney(drawer.cashBalance - calc.netPay);
          drawer.updatedAt = new Date().toISOString();
        }

        const salaryExpenseCode = ensureExpenseCoaAccount(draft, tId, '5130');
        const date = todayIso();
        const refNo = `PAY-${Date.now().toString().slice(-6)}`;
        const voucher = postJournal(draft, tId, {
          tenantId: tId,
          branchId,
          voucherType: 'EXPENSE',
          date,
          referenceNo: refNo,
          narration: `Staff Salary Paid (${payPeriod}) — ${structure.staffName} via ${destLabel}`,
          lines: [
            { accountCode: salaryExpenseCode, debit: calc.netPay, credit: 0, memo: `Payroll ${payPeriod} — ${structure.staffName}` },
            { accountCode: creditAcc, debit: 0, credit: calc.netPay, memo: `Paid from ${destLabel}` },
          ],
          createdBy: req.session!.name,
        });

        const now = new Date().toISOString();
        const payment: StaffPayrollPayment = {
          id: uid('pay'),
          tenantId: tId,
          branchId,
          userId: structure.userId,
          staffName: structure.staffName,
          payPeriod,
          baseSalary: calc.baseSalary,
          totalAllowances: calc.totalAllowances,
          totalDeductions: calc.totalDeductions,
          commissionBonus: calc.bonus,
          netPaid: calc.netPay,
          paymentSource,
          bankAccountId,
          paymentSourceLabel: destLabel,
          journalVoucherId: voucher.id,
          paidBy: req.session!.name,
          paidAt: now,
        };
        draft.staffPayrollPayments.unshift(payment);
        structure.lastPaidAt = now;
        structure.lastPaidNetAmount = calc.netPay;

        // Also record as an ExpenseRecord so Profit & Expense reports include payroll cleanly
        draft.expenses.unshift({
          id: uid('exp'),
          tenantId: tId,
          branchId,
          category: 'Staff Salary & Payroll',
          accountCode: salaryExpenseCode,
          amount: calc.netPay,
          paymentMethod: paymentSource === 'BANK_ACCOUNT' ? 'bank' : 'cash',
          paymentSource,
          paymentSourceLabel: destLabel,
          bankAccountId,
          note: `Salary (${payPeriod}) — ${structure.staffName}`,
          date,
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
          createdAt: now,
        });

        draft.unifiedTransactions.unshift({
          id: uid('utxn'),
          tenantId: tId,
          branchId,
          branchName: branch?.name || 'Main Branch',
          date,
          createdAt: now,
          referenceNo: refNo,
          type: 'expense',
          drawerHead: 'product_service',
          summary: `Staff Salary Paid (${payPeriod}): ${structure.staffName}`,
          amount: calc.netPay,
          paymentDestinationType: paymentSource === 'BANK_ACCOUNT' ? 'bank_account' : 'cash_drawer',
          paymentDestinationLabel: destLabel,
          bankAccountId,
          partyType: 'internal',
          partyName: structure.staffName,
          status: 'completed',
          journalVoucherId: voucher.id,
          createdBy: req.session!.name,
        });

        recordAudit(draft, req, tId, branchId, 'STAFF_SALARY_PAID', 'StaffPayrollPayment', payment.id, `Paid ৳${calc.netPay.toLocaleString()} salary (${payPeriod}) to ${structure.staffName}.`);
        return { payment, voucher };
      });
      res.status(201).json(result);
    } catch (err) {
      handleError(res, err);
    }
  });
}
