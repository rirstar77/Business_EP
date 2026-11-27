import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  ApiKeyWebhook,
  AppNotification,
  ApprovalRequest,
  AuditLog,
  BanglaQrMdrConfig,
  BankAccount,
  BankTransaction,
  BillingInvoice,
  Branch,
  Brand,
  CategoryDrawer,
  ChartOfAccount,
  CouponCode,
  Customer,
  CustomerCreditEntry,
  CustomerGroup,
  DrawerCheckRecord,
  DrawerTransfer,
  DueCollectionRecord,
  ExpenseCategory,
  ExpenseRecord,
  FlexiloadRefillRecord,
  HeldCart,
  IdempotencyRecord,
  JournalVoucher,
  MfsOperator,
  MfsTransaction,
  PlatformAccountingEntry,
  PosSale,
  PosShiftSession,
  Product,
  ProductAttribute,
  ProductCategory,
  ProductColor,
  ProductSerialImei,
  ProductSize,
  ProductVariant,
  PurchaseOrder,
  Quotation,
  RbacRole,
  ServiceItem,
  ServiceJob,
  ShiftZReport,
  StaffPayrollPayment,
  StaffSalaryStructure,
  StockMovement,
  StockTransfer,
  SubscriptionPackage,
  SuperAdminRole,
  SuperAdminUser,
  Supplier,
  Tenant,
  UnifiedTransaction,
  UnitItem,
  UserAccount,
} from '../../shared/types.ts';
import {
  buildValidatedJournalVoucher,
  SYSTEM_COA_TEMPLATE,
  type JournalDraft,
} from '../../shared/accountingEngine.ts';
import { hashSecret } from '../auth.ts';

export interface ErpDatabaseState {
  version: number;
  packages: SubscriptionPackage[];
  coupons: CouponCode[];
  superAdminRoles: SuperAdminRole[];
  superAdminUsers: SuperAdminUser[];
  tenants: Tenant[];
  branches: Branch[];
  roles: RbacRole[];
  users: UserAccount[];
  billingInvoices: BillingInvoice[];
  chartOfAccounts: ChartOfAccount[];
  journalVouchers: JournalVoucher[];
  mfsOperators: MfsOperator[];
  mfsTransactions: MfsTransaction[];
  flexiloadRefills: FlexiloadRefillRecord[];
  banglaQrMdrConfigs: BanglaQrMdrConfig[];
  categoryDrawers: CategoryDrawer[];
  drawerTransfers: DrawerTransfer[];
  drawerChecks: DrawerCheckRecord[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  productCategories: ProductCategory[];
  brands: Brand[];
  units: UnitItem[];
  productSizes: ProductSize[];
  productColors: ProductColor[];
  productAttributes: ProductAttribute[];
  products: Product[];
  productVariants: ProductVariant[];
  productSerialImeis: ProductSerialImei[];
  stockMovements: StockMovement[];
  stockTransfers: StockTransfer[];
  services: ServiceItem[];
  serviceJobs: ServiceJob[];
  customerGroups: CustomerGroup[];
  customers: Customer[];
  customerCreditEntries: CustomerCreditEntry[];
  dueCollectionRecords: DueCollectionRecord[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  quotations: Quotation[];
  posSales: PosSale[];
  heldCarts: HeldCart[];
  unifiedTransactions: UnifiedTransaction[];
  expenseCategories: ExpenseCategory[];
  expenses: ExpenseRecord[];
  approvalRequests: ApprovalRequest[];
  shiftZReports: ShiftZReport[];
  posShiftSessions: PosShiftSession[];
  platformAccountingEntries: PlatformAccountingEntry[];
  staffSalaryStructures: StaffSalaryStructure[];
  staffPayrollPayments: StaffPayrollPayment[];
  auditLogs: AuditLog[];
  notifications: AppNotification[];
  apiKeys: ApiKeyWebhook[];
  idempotencyRecords: IdempotencyRecord[];
}

export function uid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function seedChartOfAccountsForTenant(tenantId: string): ChartOfAccount[] {
  return SYSTEM_COA_TEMPLATE.map((tpl) => ({
    ...tpl,
    id: uid('coa'),
    tenantId,
  }));
}

export function createInitialSeedState(): ErpDatabaseState {
  const now = new Date().toISOString();
  const today = todayIso();
  const demoPass = hashSecret('Demo@2026');
  const demoPin = hashSecret('1234');

  const pkgStarter: SubscriptionPackage = {
    id: 'pkg_starter',
    name: 'Starter Retail',
    slug: 'starter-retail',
    audience: 'For single-counter retail & telecom shops',
    description: 'Single-screen POS, Flexiload & MFS tracking, customer Dena-Pawna khata, and automated double-entry ledger.',
    sortOrder: 1,
    status: 'active',
    trialDays: 14,
    prices: { monthly: 1490, quarterly: 3990, yearly: 14900 },
    quotas: { maxUsers: 3, maxBranches: 1, maxMonthlyTransactions: 2500, maxProducts: 1000 },
    features: {
      unifiedPos: true,
      products: true,
      services: true,
      flexiload: true,
      mfs: true,
      banglaQr: true,
      mfsFlexiloadQr: true,
      dynamicBanks: true,
      denaPawnaLedger: true,
      doubleEntryAccounting: true,
      multiBranch: false,
      staffPayroll: false,
      apiWebhooks: false,
      whiteLabelBranding: false,
    },
    createdAt: now,
    updatedAt: now,
  };

  const pkgGrowth: SubscriptionPackage = {
    id: 'pkg_growth',
    name: 'Growth Commerce',
    slug: 'growth-commerce',
    audience: 'For multi-branch dealers, MFS agents & service hubs',
    description: 'Multi-branch isolation, dynamic slab commissions, technician service jobs, approval workflows, and thermal/A4 branding.',
    sortOrder: 2,
    status: 'active',
    trialDays: 14,
    prices: { monthly: 3490, quarterly: 9490, yearly: 34900 },
    quotas: { maxUsers: 15, maxBranches: 5, maxMonthlyTransactions: 25000, maxProducts: 15000 },
    features: {
      unifiedPos: true,
      products: true,
      services: true,
      flexiload: true,
      mfs: true,
      banglaQr: true,
      mfsFlexiloadQr: true,
      dynamicBanks: true,
      denaPawnaLedger: true,
      doubleEntryAccounting: true,
      multiBranch: true,
      staffPayroll: true,
      apiWebhooks: true,
      whiteLabelBranding: true,
    },
    createdAt: now,
    updatedAt: now,
  };

  const pkgEnterprise: SubscriptionPackage = {
    id: 'pkg_enterprise',
    name: 'Enterprise Network',
    slug: 'enterprise-network',
    audience: 'For high-volume distributors & wholesale groups',
    description: 'Unlimited dynamic bank accounts, custom RBAC matrices, fiscal period locks, API webhooks, and priority reconciliation.',
    sortOrder: 3,
    status: 'active',
    trialDays: 30,
    prices: { monthly: 7900, quarterly: 21900, yearly: 79000 },
    quotas: { maxUsers: 100, maxBranches: 50, maxMonthlyTransactions: 250000, maxProducts: 100000 },
    features: {
      unifiedPos: true,
      products: true,
      services: true,
      flexiload: true,
      mfs: true,
      banglaQr: true,
      mfsFlexiloadQr: true,
      dynamicBanks: true,
      denaPawnaLedger: true,
      doubleEntryAccounting: true,
      multiBranch: true,
      staffPayroll: true,
      apiWebhooks: true,
      whiteLabelBranding: true,
    },
    createdAt: now,
    updatedAt: now,
  };

  const coupons: CouponCode[] = [
    {
      id: 'cpn_launch20',
      code: 'LAUNCH20',
      type: 'percent',
      value: 20,
      minAmount: 1000,
      maxUses: 500,
      usedCount: 18,
      active: true,
      expiresAt: '2027-12-31',
      referralPartner: 'Dhaka Chamber SME Program',
    },
    {
      id: 'cpn_bd500',
      code: 'KHATA500',
      type: 'flat',
      value: 500,
      minAmount: 1490,
      maxUses: 200,
      usedCount: 7,
      active: true,
      expiresAt: '2027-06-30',
      referralPartner: 'Partner Referral Network',
    },
  ];

  // Tenant 1: Dhaka Electronics & MFS Hub (Primary Demo Tenant)
  const tenant1Id = 'ten_dhaka_hub';
  const branch1aId = 'br_gulshan';
  const branch1bId = 'br_mirpur';

  // Tenant 2: Chittagong Telecom Mart (Isolated Second Tenant for Strict Multi-Tenancy Proof)
  const tenant2Id = 'ten_ctg_mart';
  const branch2aId = 'br_agrabad';

  const tenants: Tenant[] = [
    {
      id: tenant1Id,
      name: 'Dhaka Electronics & MFS Hub',
      slug: 'dhaka-electronics-hub',
      status: 'active',
      packageId: pkgGrowth.id,
      billingCycle: 'yearly',
      ownerName: 'Tariqul Islam',
      ownerEmail: 'owner@dhakahub.bd',
      ownerPhone: '+880 1711-884422',
      subscriptionEndsAt: '2027-08-15',
      couponCodeUsed: 'LAUNCH20',
      branding: {
        businessName: 'Dhaka Electronics & MFS Hub',
        workspaceSlug: 'dhaka-electronics-hub',
        tagline: 'Retail, Repair, Flexiload & Digital Payments',
        phone: '+880 1711-884422',
        address: 'House 42, Road 11, Gulshan-1, Dhaka 1212',
        currency: 'BDT',
        currencySymbol: '৳',
        printTemplate: 'thermal_80mm',
        vatRatePercent: 5,
        receiptFooter: 'Thank you for transacting with Dhaka Electronics & MFS Hub. Keep receipt for warranty.',
      },
      lockedFiscalPeriods: ['2026-09'],
      approvalThresholds: {
        maxDiscountPercent: 15,
        highExpenseAmount: 10000,
        requireApprovalForVoid: true,
        requireApprovalForCreditOverride: true,
      },
      createdAt: '2026-08-15T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: tenant2Id,
      name: 'Chittagong Telecom Mart',
      slug: 'ctg-telecom-mart',
      status: 'trial',
      packageId: pkgStarter.id,
      billingCycle: 'trial',
      ownerName: 'Kamrul Hasan',
      ownerEmail: 'owner@ctgmart.bd',
      ownerPhone: '+880 1819-551100',
      trialEndsAt: '2026-12-10',
      subscriptionEndsAt: '2026-12-10',
      branding: {
        businessName: 'Chittagong Telecom Mart',
        workspaceSlug: 'ctg-telecom-mart',
        tagline: 'Authorized MFS & Mobile Accessories',
        phone: '+880 1819-551100',
        address: 'CDA Avenue, Agrabad, Chattogram',
        currency: 'BDT',
        currencySymbol: '৳',
        printTemplate: 'thermal_58mm',
        vatRatePercent: 0,
        receiptFooter: 'Chittagong Telecom Mart — Verified Digital Receipt.',
      },
      lockedFiscalPeriods: [],
      approvalThresholds: {
        maxDiscountPercent: 10,
        highExpenseAmount: 5000,
        requireApprovalForVoid: true,
        requireApprovalForCreditOverride: true,
      },
      createdAt: '2026-11-18T10:30:00.000Z',
      updatedAt: now,
    },
  ];

  const branches: Branch[] = [
    {
      id: branch1aId,
      tenantId: tenant1Id,
      name: 'Gulshan-1 Flagship Counter',
      code: 'DHK-GUL',
      address: 'Road 11, Gulshan-1, Dhaka',
      phone: '+880 1711-884422',
      managerUserId: 'usr_t1_owner',
      managerName: 'Tariqul Islam',
      managerPhone: '01711-884422',
      isDefault: true,
      status: 'active',
    },
    {
      id: branch1bId,
      tenantId: tenant1Id,
      name: 'Mirpur-10 Service & MFS Annex',
      code: 'DHK-MIR',
      address: 'Section 10 Circle, Mirpur, Dhaka',
      phone: '+880 1711-884499',
      managerUserId: 'usr_t1_cashier',
      managerName: 'Nusrat Jahan',
      managerPhone: '01819-442211',
      isDefault: false,
      status: 'active',
    },
    {
      id: branch2aId,
      tenantId: tenant2Id,
      name: 'Agrabad Main Counter',
      code: 'CTG-AGR',
      address: 'CDA Avenue, Agrabad, Chattogram',
      phone: '+880 1819-551100',
      managerUserId: 'usr_t2_owner',
      managerName: 'Kamrul Hasan',
      managerPhone: '+880 1819-551100',
      isDefault: true,
      status: 'active',
    },
  ];

  // Isolated Platform Super Admin Roles & Users (completely separate from Tenant Users & Roles)
  const superAdminRoles: SuperAdminRole[] = [
    {
      id: 'srole_root',
      name: 'Platform Super Admin',
      description: 'Full unrestricted control over tenants, dynamic SaaS packages, billing, and platform team.',
      permissions: ['*'],
      isSystem: true,
      createdAt: '2026-08-01T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'srole_support',
      name: 'Support & Onboarding Agent',
      description: 'Inspect tenant workspaces, reset owner credentials, extend trials, and run audited impersonation.',
      permissions: ['tenants.view', 'tenants.impersonate', 'platform_logs.view'],
      isSystem: false,
      createdAt: '2026-08-01T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'srole_billing',
      name: 'Billing & Packages Manager',
      description: 'Manage subscription plans, quotas, coupons, and tenant billing overrides.',
      permissions: ['tenants.view', 'packages.manage', 'billing.manage', 'coupons.manage', 'platform_logs.view'],
      isSystem: false,
      createdAt: '2026-08-01T09:00:00.000Z',
      updatedAt: now,
    },
  ];

  const superAdminUsers: SuperAdminUser[] = [
    {
      id: 'susr_root',
      name: 'Farhana Rahman',
      email: 'admin@khataledger.io',
      phone: '+880 1700-990001',
      superRoleId: 'srole_root',
      status: 'active',
      passwordSalt: demoPass.salt,
      passwordHash: demoPass.hash,
      lastLoginAt: now,
      createdAt: '2026-08-01T09:00:00.000Z',
    },
    {
      id: 'susr_support_1',
      name: 'Tanvir Ahmed',
      email: 'support@khataledger.io',
      phone: '+880 1700-990002',
      superRoleId: 'srole_support',
      status: 'active',
      passwordSalt: demoPass.salt,
      passwordHash: demoPass.hash,
      createdAt: '2026-09-12T10:00:00.000Z',
    },
    {
      id: 'susr_billing_1',
      name: 'Maliha Chowdhury',
      email: 'billing@khataledger.io',
      phone: '+880 1700-990003',
      superRoleId: 'srole_billing',
      status: 'active',
      passwordSalt: demoPass.salt,
      passwordHash: demoPass.hash,
      createdAt: '2026-10-05T10:00:00.000Z',
    },
  ];

  const roles: RbacRole[] = [
    {
      id: 'role_super',
      tenantId: 'saas_global',
      name: 'Super Admin',
      permissions: ['*'],
      isSystem: true,
    },
    {
      id: 'role_t1_owner',
      tenantId: tenant1Id,
      name: 'Owner & Financial Controller',
      permissions: ['*'],
      isSystem: true,
    },
    {
      id: 'role_t1_cashier',
      tenantId: tenant1Id,
      name: 'Counter Cashier & MFS Agent',
      permissions: [
        'pos:view',
        'pos:create',
        'transactions:view',
        'products:view',
        'services:view',
        'flexiload:view',
        'flexiload:create',
        'mfs_qr:view',
        'mfs_qr:create',
        'drawers:view',
        'drawers:create',
        'customers:view',
        'customers:create',
        'customers:edit',
      ],
      isSystem: false,
    },
    {
      id: 'role_t2_owner',
      tenantId: tenant2Id,
      name: 'Shop Owner',
      permissions: ['*'],
      isSystem: true,
    },
  ];

  const users: UserAccount[] = [
    {
      id: 'usr_super',
      tenantId: null,
      branchId: null,
      name: 'Farhana Rahman',
      email: 'admin@khataledger.io',
      roleId: 'role_super',
      isSuperAdmin: true,
      passwordSalt: demoPass.salt,
      passwordHash: demoPass.hash,
      cashierPinSalt: demoPin.salt,
      cashierPinHash: demoPin.hash,
      status: 'active',
      lastLoginAt: now,
    },
    {
      id: 'usr_t1_owner',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Tariqul Islam',
      email: 'owner@dhakahub.bd',
      phone: '01711-884422',
      roleId: 'role_t1_owner',
      isSuperAdmin: false,
      passwordSalt: demoPass.salt,
      passwordHash: demoPass.hash,
      cashierPinSalt: demoPin.salt,
      cashierPinHash: demoPin.hash,
      status: 'active',
      lastLoginAt: now,
    },
    {
      id: 'usr_t1_cashier',
      tenantId: tenant1Id,
      branchId: branch1bId,
      name: 'Nusrat Jahan',
      email: 'cashier@dhakahub.bd',
      phone: '01819-442211',
      roleId: 'role_t1_cashier',
      isSuperAdmin: false,
      passwordSalt: demoPass.salt,
      passwordHash: demoPass.hash,
      cashierPinSalt: demoPin.salt,
      cashierPinHash: demoPin.hash,
      status: 'active',
    },
    {
      id: 'usr_t2_owner',
      tenantId: tenant2Id,
      branchId: branch2aId,
      name: 'Kamrul Hasan',
      email: 'owner@ctgmart.bd',
      phone: '01819-551100',
      roleId: 'role_t2_owner',
      isSuperAdmin: false,
      passwordSalt: demoPass.salt,
      passwordHash: demoPass.hash,
      cashierPinSalt: demoPin.salt,
      cashierPinHash: demoPin.hash,
      status: 'active',
    },
  ];

  const coa1 = seedChartOfAccountsForTenant(tenant1Id);
  const coa2 = seedChartOfAccountsForTenant(tenant2Id);
  const chartOfAccounts = [...coa1, ...coa2];

  // Dynamic MFS, Flexiload & Bangla QR Operators for Tenant 1
  const mfsOperators: MfsOperator[] = [
    {
      id: 'mfs_gp_flexi',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Grameenphone',
      operatorCode: 'GP',
      numberPrefixes: ['017', '013'],
      category: 'flexiload',
      simOrWalletNumber: '01700-991100',
      deviceLabel: 'Counter SIM-1 (GP Flexiload)',
      floatBalance: 20000,
      commissionMode: 'flat_percent',
      flatPercent: 2.75,
      flatFee: 0,
      slabs: [],
      feeDirection: 'earned_commission',
      dailyLimit: 100000,
      monthlyLimit: 1800000,
      warningThresholdPercent: 80,
      todayVolume: 24500,
      monthVolume: 412000,
      active: true,
      coaAccountCode: '1030',
      updatedAt: now,
    },
    {
      id: 'mfs_robi_flexi',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Robi',
      operatorCode: 'ROBI',
      numberPrefixes: ['018'],
      category: 'flexiload',
      simOrWalletNumber: '01800-441122',
      deviceLabel: 'Counter SIM-2 (Robi Flexiload)',
      floatBalance: 10500,
      commissionMode: 'flat_percent',
      flatPercent: 2.8,
      flatFee: 0,
      slabs: [],
      feeDirection: 'earned_commission',
      dailyLimit: 80000,
      monthlyLimit: 1200000,
      warningThresholdPercent: 80,
      todayVolume: 11200,
      monthVolume: 198000,
      active: true,
      coaAccountCode: '1030',
      updatedAt: now,
    },
    {
      id: 'mfs_airtel_flexi',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Airtel',
      operatorCode: 'AIRTEL',
      numberPrefixes: ['016'],
      category: 'flexiload',
      simOrWalletNumber: '01600-778811',
      deviceLabel: 'Counter SIM-3 (Airtel Flexiload)',
      floatBalance: 7000,
      commissionMode: 'flat_percent',
      flatPercent: 2.8,
      flatFee: 0,
      slabs: [],
      feeDirection: 'earned_commission',
      dailyLimit: 60000,
      monthlyLimit: 900000,
      warningThresholdPercent: 80,
      todayVolume: 6400,
      monthVolume: 114000,
      active: true,
      coaAccountCode: '1030',
      updatedAt: now,
    },
    {
      id: 'mfs_bl_flexi',
      tenantId: tenant1Id,
      branchId: branch1bId,
      name: 'Banglalink',
      operatorCode: 'BL',
      numberPrefixes: ['019', '014'],
      category: 'flexiload',
      simOrWalletNumber: '01900-556677',
      deviceLabel: 'Mirpur SIM-1 (Banglalink)',
      floatBalance: 6500,
      commissionMode: 'slab',
      flatPercent: 2.7,
      flatFee: 0,
      slabs: [
        { minAmount: 20, maxAmount: 200, mode: 'flat_percent', value: 2.6 },
        { minAmount: 201, maxAmount: 5000, mode: 'flat_percent', value: 2.85 },
      ],
      feeDirection: 'earned_commission',
      dailyLimit: 60000,
      monthlyLimit: 900000,
      warningThresholdPercent: 80,
      todayVolume: 8200,
      monthVolume: 145000,
      active: true,
      coaAccountCode: '1030',
      updatedAt: now,
    },
    {
      id: 'mfs_tt_flexi',
      tenantId: tenant1Id,
      branchId: branch1bId,
      name: 'Teletalk',
      operatorCode: 'TT',
      numberPrefixes: ['015'],
      category: 'flexiload',
      simOrWalletNumber: '01500-223311',
      deviceLabel: 'Mirpur SIM-2 (Teletalk)',
      floatBalance: 4500,
      commissionMode: 'flat_percent',
      flatPercent: 3.0,
      flatFee: 0,
      slabs: [],
      feeDirection: 'earned_commission',
      dailyLimit: 40000,
      monthlyLimit: 600000,
      warningThresholdPercent: 80,
      todayVolume: 3100,
      monthVolume: 52000,
      active: true,
      coaAccountCode: '1030',
      updatedAt: now,
    },
    {
      id: 'mfs_bkash_in',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'bKash Agent Cash-In',
      category: 'mfs_cash_in',
      simOrWalletNumber: '01711-223344',
      deviceLabel: 'bKash Agent Phone #1',
      floatBalance: 165000,
      commissionMode: 'slab',
      flatPercent: 0.4,
      flatFee: 0,
      slabs: [
        { minAmount: 50, maxAmount: 999, mode: 'flat_fee', value: 4 },
        { minAmount: 1000, maxAmount: 5000, mode: 'flat_percent', value: 0.42 },
        { minAmount: 5001, maxAmount: 25000, mode: 'flat_percent', value: 0.45 },
      ],
      feeDirection: 'earned_commission',
      dailyLimit: 250000,
      monthlyLimit: 4500000,
      warningThresholdPercent: 80,
      todayVolume: 82000,
      monthVolume: 1450000,
      active: true,
      coaAccountCode: '1030',
    },
    {
      id: 'mfs_bkash_out',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'bKash Agent Cash-Out',
      category: 'mfs_cash_out',
      simOrWalletNumber: '01711-223344',
      deviceLabel: 'bKash Agent Phone #1',
      floatBalance: 165000,
      commissionMode: 'flat_percent',
      flatPercent: 0.41,
      flatFee: 0,
      slabs: [],
      feeDirection: 'earned_commission',
      dailyLimit: 250000,
      monthlyLimit: 4500000,
      warningThresholdPercent: 80,
      todayVolume: 64000,
      monthVolume: 1120000,
      active: true,
      coaAccountCode: '1030',
    },
    {
      id: 'mfs_nagad_in',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Nagad Agent Cash-In',
      category: 'mfs_cash_in',
      simOrWalletNumber: '01812-334455',
      deviceLabel: 'Nagad Uddokta Handset',
      floatBalance: 94000,
      commissionMode: 'combo',
      flatPercent: 0.35,
      flatFee: 2,
      slabs: [],
      feeDirection: 'earned_commission',
      dailyLimit: 200000,
      monthlyLimit: 3200000,
      warningThresholdPercent: 80,
      todayVolume: 48000,
      monthVolume: 890000,
      active: true,
      coaAccountCode: '1030',
    },
    {
      id: 'mfs_rocket_send',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Rocket & Upay Send Money',
      category: 'mfs_send_money',
      simOrWalletNumber: '01911-778899',
      deviceLabel: 'Counter SIM-2',
      floatBalance: 52500,
      commissionMode: 'flat_fee',
      flatPercent: 0,
      flatFee: 10,
      slabs: [],
      feeDirection: 'earned_commission',
      dailyLimit: 120000,
      monthlyLimit: 1800000,
      warningThresholdPercent: 85,
      todayVolume: 15000,
      monthVolume: 210000,
      active: true,
      coaAccountCode: '1030',
    },
    {
      id: 'mfs_bangla_qr',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Bangla QR Retail Merchant',
      category: 'bangla_qr',
      simOrWalletNumber: 'BQR-DHK-004192',
      deviceLabel: 'Counter Brass QR Standee',
      floatBalance: 35000,
      commissionMode: 'flat_percent',
      flatPercent: 0.75,
      flatFee: 0,
      slabs: [],
      feeDirection: 'incurred_charge',
      dailyLimit: 300000,
      monthlyLimit: 5000000,
      warningThresholdPercent: 85,
      todayVolume: 31500,
      monthVolume: 640000,
      active: true,
      coaAccountCode: '1035',
    },
    // Isolated Tenant 2 Operator
    {
      id: 'mfs_t2_bkash',
      tenantId: tenant2Id,
      branchId: branch2aId,
      name: 'bKash Agent Chattogram',
      category: 'mfs_cash_in',
      simOrWalletNumber: '01819-551100',
      floatBalance: 80000,
      commissionMode: 'flat_percent',
      flatPercent: 0.4,
      flatFee: 0,
      slabs: [],
      feeDirection: 'earned_commission',
      dailyLimit: 150000,
      monthlyLimit: 2500000,
      warningThresholdPercent: 80,
      todayVolume: 12000,
      monthVolume: 140000,
      active: true,
      coaAccountCode: '1030',
    },
  ];

  // Dynamic Bank Accounts
  const bankAccounts: BankAccount[] = [
    {
      id: 'bnk_city',
      tenantId: tenant1Id,
      branchId: branch1aId,
      bankName: 'The City Bank PLC',
      accountType: 'Current Account',
      branchName: 'Gulshan Avenue Branch',
      routingNumber: '225261729',
      accountTitle: 'Dhaka Electronics & MFS Hub',
      accountNumber: '1402981140001',
      openingBalance: 240000,
      currentBalance: 240000,
      transferFeeFlat: 15,
      status: 'active',
      coaAccountCode: '1020',
      createdAt: '2026-08-15T09:00:00.000Z',
    },
    {
      id: 'bnk_brac',
      tenantId: tenant1Id,
      branchId: branch1aId,
      bankName: 'BRAC Bank PLC',
      accountType: 'Merchant Settlement Account',
      branchName: 'Banani SME Branch',
      routingNumber: '060260434',
      accountTitle: 'Dhaka Electronics Settlement A/C',
      accountNumber: '1507204419002',
      openingBalance: 145000,
      currentBalance: 145000,
      transferFeeFlat: 10,
      status: 'active',
      coaAccountCode: '1020',
      createdAt: '2026-08-15T09:00:00.000Z',
    },
    {
      id: 'bnk_dbbl',
      tenantId: tenant1Id,
      branchId: branch1bId,
      bankName: 'Dutch-Bangla Bank PLC',
      accountType: 'Agent Banking Account',
      branchName: 'Mirpur-10 Branch',
      routingNumber: '090262987',
      accountTitle: 'Mirpur Annex Operating A/C',
      accountNumber: '1151100088412',
      openingBalance: 65000,
      currentBalance: 65000,
      transferFeeFlat: 10,
      status: 'active',
      coaAccountCode: '1020',
      createdAt: '2026-09-01T09:00:00.000Z',
    },
    {
      id: 'bnk_t2_ebl',
      tenantId: tenant2Id,
      branchId: branch2aId,
      bankName: 'Eastern Bank PLC',
      accountType: 'Current Account',
      branchName: 'Agrabad Branch',
      routingNumber: '095150134',
      accountTitle: 'Chittagong Telecom Mart',
      accountNumber: '2011060099123',
      openingBalance: 120000,
      currentBalance: 120000,
      transferFeeFlat: 15,
      status: 'active',
      coaAccountCode: '1020',
      createdAt: '2026-11-18T10:30:00.000Z',
    },
  ];

  // Products (with per-branch assignments & branch stock breakdown)
  const products: Product[] = [
    {
      id: 'prd_anker_65w',
      tenantId: tenant1Id,
      branchId: branch1aId,
      assignedBranchIds: [branch1aId, branch1bId],
      branchStocks: { [branch1aId]: 16, [branch1bId]: 8 },
      sku: 'ANK-65W-GAN',
      barcode: '880100100101',
      name: 'Anker 65W GaN Fast Charger',
      category: 'Power & Charging',
      unit: 'pcs',
      costPrice: 2100,
      sellingPrice: 2950,
      stockQty: 24,
      reorderLevel: 8,
      isFavorite: true,
      active: true,
    },
    {
      id: 'prd_baseus_pb',
      tenantId: tenant1Id,
      branchId: branch1aId,
      assignedBranchIds: [branch1aId],
      branchStocks: { [branch1aId]: 18 },
      sku: 'BAS-20K-PB',
      barcode: '880100100102',
      name: 'Baseus 20000mAh 22.5W Power Bank',
      category: 'Power & Charging',
      unit: 'pcs',
      costPrice: 1750,
      sellingPrice: 2450,
      stockQty: 18,
      reorderLevel: 6,
      isFavorite: true,
      active: true,
    },
    {
      id: 'prd_tp_router',
      tenantId: tenant1Id,
      branchId: branch1aId,
      assignedBranchIds: [branch1aId],
      branchStocks: { [branch1aId]: 12 },
      sku: 'TPL-AX1500',
      barcode: '880100100103',
      name: 'TP-Link Archer AX1500 Wi-Fi 6 Router',
      category: 'Networking',
      unit: 'pcs',
      costPrice: 3600,
      sellingPrice: 4650,
      stockQty: 12,
      reorderLevel: 5,
      isFavorite: true,
      active: true,
    },
    {
      id: 'prd_oraimo_buds',
      tenantId: tenant1Id,
      branchId: branch1aId,
      assignedBranchIds: [branch1aId],
      branchStocks: { [branch1aId]: 4 },
      sku: 'ORA-FP4-TWS',
      barcode: '880100100104',
      name: 'Oraimo FreePods 4 ANC Earbuds',
      category: 'Audio',
      unit: 'pcs',
      costPrice: 1900,
      sellingPrice: 2650,
      stockQty: 4,
      reorderLevel: 6,
      isFavorite: true,
      active: true,
    },
    {
      id: 'prd_usbc_cable',
      tenantId: tenant1Id,
      branchId: branch1aId,
      assignedBranchIds: [branch1aId, branch1bId],
      branchStocks: { [branch1aId]: 30, [branch1bId]: 15 },
      sku: 'UGN-100W-CBL',
      barcode: '880100100105',
      name: 'Ugreen 100W Braided USB-C Cable (2m)',
      category: 'Cables & Adapters',
      unit: 'pcs',
      costPrice: 420,
      sellingPrice: 750,
      stockQty: 45,
      reorderLevel: 15,
      isFavorite: true,
      active: true,
    },
    {
      id: 'prd_screen_guard',
      tenantId: tenant1Id,
      branchId: branch1aId,
      assignedBranchIds: [branch1aId, branch1bId],
      branchStocks: { [branch1aId]: 40, [branch1bId]: 20 },
      sku: 'SPG-9H-PRO',
      barcode: '880100100106',
      name: 'Tempered Matte Glass Guard (Universal Pro)',
      category: 'Protection',
      unit: 'pcs',
      costPrice: 160,
      sellingPrice: 450,
      stockQty: 60,
      reorderLevel: 20,
      isFavorite: false,
      active: true,
    },
    {
      id: 'prd_t2_sim_tray',
      tenantId: tenant2Id,
      branchId: branch2aId,
      assignedBranchIds: [branch2aId],
      branchStocks: { [branch2aId]: 30 },
      sku: 'CTG-PB-10K',
      barcode: '880200200201',
      name: 'Xiaomi 10000mAh Pocket Power Bank',
      category: 'Power',
      unit: 'pcs',
      costPrice: 1200,
      sellingPrice: 1650,
      stockQty: 30,
      reorderLevel: 10,
      isFavorite: true,
      active: true,
    },
  ];

  // Inventory value for Tenant 1 opening balance calculation:
  // 24*2100 (50400) + 18*1750 (31500) + 12*3600 (43200) + 4*1900 (7600) + 45*420 (18900) + 60*160 (9600) = 161,200
  const services: ServiceItem[] = [
    {
      id: 'srv_display',
      tenantId: tenant1Id,
      name: 'Smartphone OLED Display Replacement',
      category: 'Hardware Repair',
      price: 1800,
      staffCommissionPercent: 20,
      isFavorite: true,
      active: true,
    },
    {
      id: 'srv_battery',
      tenantId: tenant1Id,
      name: 'Battery Health Calibration & Swap',
      category: 'Hardware Repair',
      price: 850,
      staffCommissionPercent: 18,
      isFavorite: true,
      active: true,
    },
    {
      id: 'srv_router_cfg',
      tenantId: tenant1Id,
      name: 'Office Dual-Band Router & Mesh Setup',
      category: 'Network Setup',
      price: 1200,
      staffCommissionPercent: 25,
      isFavorite: true,
      active: true,
    },
    {
      id: 'srv_data_migrate',
      tenantId: tenant1Id,
      name: 'Encrypted Phone-to-Phone Data Migration',
      category: 'Software Service',
      price: 600,
      staffCommissionPercent: 15,
      isFavorite: false,
      active: true,
    },
  ];

  const serviceJobs: ServiceJob[] = [
    {
      id: 'job_1001',
      tenantId: tenant1Id,
      branchId: branch1aId,
      jobNo: 'SRV-2611-01',
      serviceId: 'srv_display',
      serviceName: 'Smartphone OLED Display Replacement',
      customerId: 'cus_mahmud',
      customerName: 'Mahmudul Hasan (Corporate)',
      technicianName: 'Rashedul Karim',
      status: 'in_progress',
      fee: 1800,
      partsUsed: [{ productId: 'prd_screen_guard', productName: 'Tempered Matte Glass Guard (Universal Pro)', qty: 1, unitCost: 160 }],
      staffCommissionAmount: 360,
      notes: 'Customer requested original adhesive seal and protective glass.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'job_1002',
      tenantId: tenant1Id,
      branchId: branch1aId,
      jobNo: 'SRV-2611-02',
      serviceId: 'srv_router_cfg',
      serviceName: 'Office Dual-Band Router & Mesh Setup',
      customerId: 'cus_sadia',
      customerName: 'Sadia Afrin Studio',
      technicianName: 'Imran Hossain',
      status: 'completed',
      fee: 1200,
      partsUsed: [],
      staffCommissionAmount: 300,
      notes: 'Configured VLAN and guest SSID at Gulshan studio.',
      createdAt: now,
      updatedAt: now,
    },
  ];

  // Customers with explicit Dena (Receivable Due) & Pawna (Payable Advance/Credit)
  // Tenant 1 total AR (Dena) = 18500 + 24000 = 42,500
  // Tenant 1 total Customer Advance (Pawna) = 6500
  const customers: Customer[] = [
    {
      id: 'cus_mahmud',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Mahmudul Hasan (Corporate)',
      phone: '01715-204411',
      email: 'mahmud@apexlogistics.bd',
      address: 'Niketan, Gulshan-1, Dhaka',
      nidOrKyc: 'NID-1991264810221',
      creditLimit: 35000,
      receivableDue: 18500,
      payableAdvance: 0,
      drawerDues: { product_service: 15000, mfs: 2000, flexiload: 1500 },
      drawerCollected: { product_service: 4000, mfs: 500, flexiload: 0 },
      ledger: [
        {
          id: 'cled_1',
          date: '2026-10-12',
          type: 'opening',
          drawerHead: 'product_service',
          referenceNo: 'OPEN-AR-01',
          note: 'Opening Dar / Due (Routers & Accessories + MFS/Flexiload credit)',
          receivableDelta: 18500,
          payableDelta: 0,
          resultingNetBalance: 18500,
        },
      ],
      reminders: [
        {
          id: 'rem_1',
          date: '2026-11-20',
          channel: 'WhatsApp',
          message: 'Friendly reminder: ৳18,500 Dar / Due open against October corporate supply.',
          createdBy: 'Tariqul Islam',
        },
      ],
      createdAt: '2026-08-20T09:00:00.000Z',
    },
    {
      id: 'cus_rafiq',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Rafiq Telecom Corner (Sub-Dealer)',
      phone: '01817-660099',
      email: 'rafiq.telecom@mail.bd',
      address: 'Badda Link Road, Dhaka',
      nidOrKyc: 'TRADE-DHK-98214',
      creditLimit: 30000,
      receivableDue: 24000,
      payableAdvance: 0,
      drawerDues: { product_service: 10000, mfs: 8000, flexiload: 6000 },
      drawerCollected: { product_service: 2500, mfs: 1500, flexiload: 1000 },
      ledger: [
        {
          id: 'cled_2',
          date: '2026-09-05',
          type: 'opening',
          drawerHead: 'flexiload',
          referenceNo: 'OPEN-AR-02',
          note: 'Overdue wholesale accessories, MFS & Flexiload Dar / Due',
          receivableDelta: 24000,
          payableDelta: 0,
          resultingNetBalance: 24000,
        },
      ],
      reminders: [],
      createdAt: '2026-08-22T09:00:00.000Z',
    },
    {
      id: 'cus_sadia',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Sadia Afrin Studio',
      phone: '01912-441188',
      email: 'accounts@sadiastudio.bd',
      address: 'Road 27, Banani, Dhaka',
      nidOrKyc: 'NID-1994112200334',
      creditLimit: 25000,
      receivableDue: 0,
      payableAdvance: 6500,
      drawerDues: { product_service: 0, mfs: 0, flexiload: 0 },
      drawerCollected: { product_service: 0, mfs: 0, flexiload: 0 },
      ledger: [
        {
          id: 'cled_3',
          date: '2026-11-10',
          type: 'opening',
          drawerHead: 'product_service',
          referenceNo: 'OPEN-PAWNA-01',
          note: 'Customer advance deposit (Pawna) for upcoming studio networking upgrade',
          receivableDelta: 0,
          payableDelta: 6500,
          resultingNetBalance: -6500,
        },
      ],
      reminders: [],
      createdAt: '2026-09-10T09:00:00.000Z',
    },
    {
      id: 'cus_t2_anwar',
      tenantId: tenant2Id,
      branchId: branch2aId,
      name: 'Anwar Mobile House',
      phone: '01811-773322',
      address: 'GEC Circle, Chattogram',
      creditLimit: 20000,
      receivableDue: 7500,
      payableAdvance: 0,
      drawerDues: { product_service: 5000, mfs: 2500, flexiload: 0 },
      drawerCollected: { product_service: 0, mfs: 0, flexiload: 0 },
      ledger: [
        {
          id: 'cled_t2_1',
          date: '2026-11-18',
          type: 'opening',
          drawerHead: 'product_service',
          referenceNo: 'OPEN-CTG-01',
          note: 'Opening due balance',
          receivableDelta: 7500,
          payableDelta: 0,
          resultingNetBalance: 7500,
        },
      ],
      reminders: [],
      createdAt: '2026-11-18T10:30:00.000Z',
    },
  ];

  // Suppliers (Tenant 1 AP = 58,000)
  const suppliers: Supplier[] = [
    {
      id: 'sup_star_dist',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Shafiqul Alam',
      company: 'StarTech Wholesale Distribution',
      phone: '01713-900112',
      email: 'billing@startechdist.bd',
      address: 'Multiplan Center, Elephant Road, Dhaka',
      payableBalance: 38000,
      advanceBalance: 0,
      ledger: [
        {
          id: 'sled_1',
          date: '2026-10-28',
          type: 'opening',
          referenceNo: 'OPEN-AP-01',
          note: 'Opening payable for TP-Link & Anker stock shipment',
          payableDelta: 38000,
          advanceDelta: 0,
          resultingPayable: 38000,
        },
      ],
      createdAt: '2026-08-15T09:00:00.000Z',
    },
    {
      id: 'sup_gadget_imp',
      tenantId: tenant1Id,
      branchId: branch1aId,
      name: 'Tanvir Ahmed',
      company: 'Metro Accessories Importers',
      phone: '01819-334411',
      email: 'supply@metroimp.bd',
      address: 'Motalib Plaza, Hatirpool, Dhaka',
      payableBalance: 20000,
      advanceBalance: 0,
      ledger: [
        {
          id: 'sled_2',
          date: '2026-11-05',
          type: 'opening',
          referenceNo: 'OPEN-AP-02',
          note: 'Opening payable for Baseus & Oraimo batch',
          payableDelta: 20000,
          advanceDelta: 0,
          resultingPayable: 20000,
        },
      ],
      createdAt: '2026-08-18T09:00:00.000Z',
    },
  ];

  // Balanced Opening Balance Journal Voucher for Tenant 1
  // Assets:
  //   Cash 1010 = 125,000
  //   Bank 1020 = 450,000 (240k + 145k + 65k)
  //   MFS Float 1030 = 360,000 (48.5k + 165k + 94k + 52.5k; note bKash shares 165k wallet across in/out so unique floats: 48500+165000+94000+52500 = 360,000)
  //   Bangla QR 1035 = 35,000
  //   AR Dena 1100 = 42,500
  //   Inventory 1200 = 161,200
  // Total Assets = 1,173,700
  // Liabilities:
  //   AP Suppliers 2010 = 58,000
  //   Customer Pawna 2020 = 6,500
  // Total Liabilities = 64,500
  // Opening Owner Capital 3010 = 1,109,200
  // Verify: 1,173,700 === 64,500 + 1,109,200 (1,173,700) — EXACT!
  const openingDraftT1: JournalDraft = {
    tenantId: tenant1Id,
    branchId: branch1aId,
    voucherType: 'OPENING',
    date: '2026-11-01',
    referenceNo: 'OPEN-2026-T1',
    narration: 'Opening balances migrated via onboarding wizard (Cash, Banks, MFS Floats, Bangla QR, Dena-Pawna, Inventory & Payables)',
    createdBy: 'Tariqul Islam',
    lines: [
      { accountCode: '1010', debit: 125000, credit: 0, memo: 'Opening POS cash drawer float' },
      { accountCode: '1020', debit: 450000, credit: 0, memo: 'City Bank + BRAC Bank + DBBL opening balances' },
      { accountCode: '1030', debit: 360000, credit: 0, memo: 'GP Flexiload, bKash, Nagad, Rocket/Upay agent floats' },
      { accountCode: '1035', debit: 35000, credit: 0, memo: 'Bangla QR merchant settlement balance' },
      { accountCode: '1100', debit: 42500, credit: 0, memo: 'Opening Customer Dena (Receivables)' },
      { accountCode: '1200', debit: 161200, credit: 0, memo: 'Opening merchandise inventory valuation' },
      { accountCode: '2010', debit: 0, credit: 58000, memo: 'Opening Supplier Accounts Payable' },
      { accountCode: '2020', debit: 0, credit: 6500, memo: 'Opening Customer Pawna (Advance Credit)' },
      { accountCode: '3010', debit: 0, credit: 1109200, memo: 'Owner Opening Equity Capital' },
    ],
  };

  // Sample Operational Journal Voucher for Tenant 1 (Today's morning sale)
  const sampleSaleDraftT1: JournalDraft = {
    tenantId: tenant1Id,
    branchId: branch1aId,
    voucherType: 'SALE',
    date: today,
    referenceNo: 'INV-2611-001',
    narration: 'POS Sale INV-2611-001: Anker 65W Charger (x1) + GP Flexiload ৳500 + VAT',
    createdBy: 'Tariqul Islam',
    lines: [
      { accountCode: '1010', debit: 3597.5, credit: 0, memo: 'Cash received at counter' },
      { accountCode: '1030', debit: 13.75, credit: 0, memo: 'GP Flexiload 2.75% commission earned' },
      { accountCode: '5010', debit: 2100, credit: 0, memo: 'COGS for Anker 65W GaN Charger' },
      { accountCode: '4010', debit: 0, credit: 2950, memo: 'Retail Product Sales Revenue' },
      { accountCode: '2100', debit: 0, credit: 147.5, memo: '5% Output VAT' },
      { accountCode: '1030', debit: 0, credit: 500, memo: 'GP Flexiload float disbursed' },
      { accountCode: '4030', debit: 0, credit: 13.75, memo: 'Flexiload Commission Income' },
      { accountCode: '1200', debit: 0, credit: 2100, memo: 'Inventory reduction' },
    ],
  };

  // Opening Balance for Tenant 2 (Isolated)
  // Cash 45,000 + Bank 120,000 + MFS 80,000 + AR 7,500 + Inv 36,000 (30*1200) = 288,500
  const openingDraftT2: JournalDraft = {
    tenantId: tenant2Id,
    branchId: branch2aId,
    voucherType: 'OPENING',
    date: '2026-11-18',
    referenceNo: 'OPEN-2026-T2',
    narration: 'Chittagong Telecom Mart opening balances',
    createdBy: 'Kamrul Hasan',
    lines: [
      { accountCode: '1010', debit: 45000, credit: 0, memo: 'Opening cash' },
      { accountCode: '1020', debit: 120000, credit: 0, memo: 'Eastern Bank opening balance' },
      { accountCode: '1030', debit: 80000, credit: 0, memo: 'bKash agent float' },
      { accountCode: '1100', debit: 7500, credit: 0, memo: 'Opening customer Dena' },
      { accountCode: '1200', debit: 36000, credit: 0, memo: 'Opening inventory' },
      { accountCode: '3010', debit: 0, credit: 288500, memo: 'Owner Equity' },
    ],
  };

  const jv1 = buildValidatedJournalVoucher(openingDraftT1, coa1, ['2026-09'], 'jv_open_t1', 'JV-2026-0001');
  const jv2 = buildValidatedJournalVoucher(sampleSaleDraftT1, coa1, ['2026-09'], 'jv_sale_t1', 'JV-2026-0002');
  const jv3 = buildValidatedJournalVoucher(openingDraftT2, coa2, [], 'jv_open_t2', 'JV-2026-0001');

  const posSales: PosSale[] = [
    {
      id: 'sale_seed_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      invoiceNo: 'INV-2611-001',
      customerName: 'Walk-in Counter Customer',
      lines: [
        {
          lineType: 'product',
          itemId: 'prd_anker_65w',
          label: 'Anker 65W GaN Fast Charger',
          qty: 1,
          unitPrice: 2950,
          costPrice: 2100,
        },
        {
          lineType: 'flexiload',
          itemId: 'mfs_gp_flexi',
          label: 'Grameenphone Flexiload (01711-000999)',
          qty: 1,
          unitPrice: 500,
          operatorId: 'mfs_gp_flexi',
          targetNumber: '01711-000999',
          mfsCategory: 'flexiload',
          commissionOrFee: 13.75,
          feeDirection: 'earned_commission',
        },
      ],
      subtotal: 3450,
      discountAmount: 0,
      vatAmount: 147.5,
      commissionEarned: 13.75,
      chargesIncurred: 0,
      grandTotal: 3597.5,
      payment: {
        cash: 3597.5,
        bankAmount: 0,
        mfsQrAmount: 0,
        dueAmount: 0,
        advanceUsed: 0,
      },
      status: 'completed',
      journalVoucherId: jv2.id,
      createdBy: 'Tariqul Islam',
      createdAt: now,
    },
  ];

  const mfsTransactions: MfsTransaction[] = [
    {
      id: 'mtxn_seed_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      operatorId: 'mfs_gp_flexi',
      operatorName: 'Grameenphone Flexiload',
      category: 'flexiload',
      targetNumber: '01711-000999',
      amount: 500,
      commissionOrFee: 13.75,
      feeDirection: 'earned_commission',
      netCashImpact: 500,
      status: 'completed',
      referenceId: 'GP-FLX-88210',
      posSaleId: 'sale_seed_1',
      journalVoucherId: jv2.id,
      createdBy: 'Tariqul Islam',
      createdAt: now,
    },
    {
      id: 'mtxn_seed_2',
      tenantId: tenant1Id,
      branchId: branch1aId,
      operatorId: 'mfs_bkash_in',
      operatorName: 'bKash Agent Cash-In',
      category: 'mfs_cash_in',
      targetNumber: '01755-882211',
      amount: 5000,
      commissionOrFee: 21,
      feeDirection: 'earned_commission',
      netCashImpact: 5000,
      status: 'pending',
      referenceId: 'BKS-PND-4419',
      createdBy: 'Nusrat Jahan',
      createdAt: now,
    },
  ];

  const approvalRequests: ApprovalRequest[] = [
    {
      id: 'apr_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      actionType: 'credit_override',
      summary: 'Rafiq Telecom Corner requested ৳8,000 extra credit above ৳30,000 limit',
      amount: 8000,
      requestedBy: 'Nusrat Jahan',
      status: 'pending',
      createdAt: now,
    },
    {
      id: 'apr_2',
      tenantId: tenant1Id,
      branchId: branch1aId,
      actionType: 'high_expense',
      summary: 'Gulshan showroom monthly AC maintenance & electrical overhaul',
      amount: 14500,
      requestedBy: 'Nusrat Jahan',
      status: 'pending',
      createdAt: now,
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'ntf_1',
      tenantId: tenant1Id,
      severity: 'warning',
      category: 'low_stock',
      title: 'Low stock alert: Oraimo FreePods 4 ANC Earbuds',
      message: 'Current stock is 4 pcs, below reorder threshold of 6 pcs.',
      read: false,
      createdAt: now,
    },
    {
      id: 'ntf_2',
      tenantId: tenant1Id,
      severity: 'critical',
      category: 'overdue_dena',
      title: 'Overdue Dena (60+ days): Rafiq Telecom Corner',
      message: '৳24,000 receivable open since 2026-09-05. Consider sending a settlement reminder.',
      read: false,
      createdAt: now,
    },
    {
      id: 'ntf_3',
      tenantId: tenant1Id,
      severity: 'warning',
      category: 'mfs_alert',
      title: 'Pending bKash Cash-In verification',
      message: 'Reference BKS-PND-4419 (৳5,000) awaits operator confirmation.',
      read: false,
      createdAt: now,
    },
  ];

  const billingInvoices: BillingInvoice[] = [
    {
      id: 'binv_1',
      tenantId: tenant1Id,
      packageName: pkgGrowth.name,
      billingCycle: 'yearly',
      grossAmount: 34900,
      discountAmount: 6980,
      netAmount: 27920,
      couponCode: 'LAUNCH20',
      status: 'paid',
      issuedAt: '2026-08-15',
    },
    {
      id: 'binv_2',
      tenantId: tenant2Id,
      packageName: pkgStarter.name,
      billingCycle: 'trial',
      grossAmount: 0,
      discountAmount: 0,
      netAmount: 0,
      status: 'trial',
      issuedAt: '2026-11-18',
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'aud_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      actorName: 'Tariqul Islam',
      actorRole: 'Owner & Financial Controller',
      action: 'TENANT_ONBOARDED',
      entityType: 'JournalVoucher',
      entityId: jv1.id,
      summary: 'Posted balanced opening balance migration voucher JV-2026-0001 (৳1,173,700).',
      createdAt: '2026-11-01T09:00:00.000Z',
    },
    {
      id: 'aud_2',
      tenantId: tenant1Id,
      branchId: branch1aId,
      actorName: 'Tariqul Islam',
      actorRole: 'Owner & Financial Controller',
      action: 'FISCAL_PERIOD_LOCKED',
      entityType: 'Tenant',
      entityId: tenant1Id,
      summary: 'Locked fiscal period 2026-09 after reconciliation.',
      before: { lockedFiscalPeriods: [] },
      after: { lockedFiscalPeriods: ['2026-09'] },
      createdAt: '2026-10-05T17:30:00.000Z',
    },
  ];

  const apiKeys: ApiKeyWebhook[] = [
    {
      id: 'key_t1_1',
      tenantId: tenant1Id,
      label: 'Primary POS & Accounting Webhook',
      keyPrefix: 'kl_live_8f3a••••',
      webhookUrl: 'https://hooks.dhakahub.example.com/erp-events',
      events: ['pos.sale.completed', 'journal.posted', 'dena_pawna.settled'],
      active: true,
      createdAt: '2026-10-01T12:00:00.000Z',
    },
  ];

  const banglaQrMdrConfigs: BanglaQrMdrConfig[] = [
    {
      id: 'bqr_cfg_t1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      label: 'City Bank Bangla QR',
      channelName: 'City Bank Bangla QR',
      merchantTerminalId: 'BQR-CITY-8841',
      receiveOnly: true,
      customerChargeMode: 'percent',
      customerChargeValue: 1.0, // 10 BDT on 1,000 BDT
      bankMdrMode: 'percent',
      bankMdrValue: 0.8, // 8 BDT on 1,000 BDT -> Net Profit = 2 BDT
      settlementBankAccountId: 'bnk_city',
      autoSettleToBank: true,
      active: true,
      updatedAt: now,
    },
    {
      id: 'bqr_cfg_t1_mtb',
      tenantId: tenant1Id,
      branchId: branch1aId,
      label: 'MTB Bangla QR',
      channelName: 'MTB Bangla QR',
      merchantTerminalId: 'BQR-MTB-4420',
      receiveOnly: true,
      customerChargeMode: 'percent',
      customerChargeValue: 1.0, // 10 BDT on 1,000 BDT
      bankMdrMode: 'percent',
      bankMdrValue: 0.75, // 7.5 BDT on 1,000 BDT -> Net Profit = 2.5 BDT
      settlementBankAccountId: 'bnk_brac',
      autoSettleToBank: true,
      active: true,
      updatedAt: now,
    },
    {
      id: 'bqr_cfg_t2',
      tenantId: tenant2Id,
      branchId: branch2aId,
      label: 'EBL Bangla QR',
      channelName: 'EBL Bangla QR',
      merchantTerminalId: 'BQR-EBL-2201',
      receiveOnly: true,
      customerChargeMode: 'percent',
      customerChargeValue: 1.0,
      bankMdrMode: 'percent',
      bankMdrValue: 0.75,
      settlementBankAccountId: 'bnk_t2_ebl',
      autoSettleToBank: true,
      active: true,
      updatedAt: now,
    },
  ];

  // Ensure every Flexiload operator carries a pre-configured DSR Refill Commission rate
  for (const op of mfsOperators) {
    if (op.category === 'flexiload') {
      op.defaultDsrCommissionType = 'percent';
      op.defaultDsrCommissionRate = op.operatorCode === 'TT' ? 3.0 : op.operatorCode === 'ROBI' || op.operatorCode === 'AIRTEL' ? 2.8 : 2.7;
    }
  }

  // Catalog Master Entities — Dual-Type Categories (PRODUCT vs SERVICE)
  const productCategories: ProductCategory[] = [
    { id: 'cat_elec', tenantId: tenant1Id, name: 'Power & Charging', slug: 'power-charging', type: 'PRODUCT', description: 'GaN chargers, power banks & adapters', isActive: true, active: true },
    { id: 'cat_chg', tenantId: tenant1Id, name: 'Fast Chargers', slug: 'fast-chargers', type: 'PRODUCT', parentId: 'cat_elec', description: 'USB-C PD & GaN wall adapters', isActive: true, active: true },
    { id: 'cat_cbl', tenantId: tenant1Id, name: 'Cables', slug: 'cables', type: 'PRODUCT', parentId: 'cat_elec', description: 'Braided USB-C and Lightning cables', isActive: true, active: true },
    { id: 'cat_net', tenantId: tenant1Id, name: 'Networking', slug: 'networking', type: 'PRODUCT', description: 'Wi-Fi 6 routers, mesh systems & LAN accessories', isActive: true, active: true },
    { id: 'cat_aud', tenantId: tenant1Id, name: 'Audio', slug: 'audio', type: 'PRODUCT', description: 'TWS earbuds, neckbands & portable speakers', isActive: true, active: true },
    { id: 'cat_acc', tenantId: tenant1Id, name: 'Accessories', slug: 'accessories', type: 'PRODUCT', description: 'Screen protectors, cases & daily counter accessories', isActive: true, active: true },
    { id: 'cat_svc_hw', tenantId: tenant1Id, name: 'Hardware Repair', slug: 'hardware-repair', type: 'SERVICE', description: 'Display replacement, battery swap & board diagnostics', isActive: true, active: true },
    { id: 'cat_svc_scr', tenantId: tenant1Id, name: 'Display & Glass Repair', slug: 'display-glass-repair', type: 'SERVICE', parentId: 'cat_svc_hw', description: 'OLED/LCD screen & back-glass replacement', isActive: true, active: true },
    { id: 'cat_svc_net', tenantId: tenant1Id, name: 'Network Setup', slug: 'network-setup', type: 'SERVICE', description: 'On-site Wi-Fi router, VLAN & mesh installation', isActive: true, active: true },
    { id: 'cat_svc_sw', tenantId: tenant1Id, name: 'Software Service', slug: 'software-service', type: 'SERVICE', description: 'OS flash, encrypted data migration & diagnostics', isActive: true, active: true },
  ];

  const brands: Brand[] = [
    { id: 'brd_anker', tenantId: tenant1Id, name: 'Anker', active: true },
    { id: 'brd_baseus', tenantId: tenant1Id, name: 'Baseus', active: true },
    { id: 'brd_tplink', tenantId: tenant1Id, name: 'TP-Link', active: true },
    { id: 'brd_oraimo', tenantId: tenant1Id, name: 'Oraimo', active: true },
    { id: 'brd_samsung', tenantId: tenant1Id, name: 'Samsung', active: true },
  ];

  const units: UnitItem[] = [
    { id: 'unt_pcs', tenantId: tenant1Id, name: 'Pieces', shortCode: 'pcs', active: true },
    { id: 'unt_box', tenantId: tenant1Id, name: 'Box', shortCode: 'box', active: true },
    { id: 'unt_set', tenantId: tenant1Id, name: 'Set', shortCode: 'set', active: true },
  ];

  const productSizes: ProductSize[] = [
    { id: 'sz_std', tenantId: tenant1Id, name: 'Standard', shortCode: 'STD', sortOrder: 1, active: true },
    { id: 'sz_1m', tenantId: tenant1Id, name: '1 Meter', shortCode: '1M', sortOrder: 2, active: true },
    { id: 'sz_2m', tenantId: tenant1Id, name: '2 Meter', shortCode: '2M', sortOrder: 3, active: true },
    { id: 'sz_pro', tenantId: tenant1Id, name: 'Pro Edition', shortCode: 'PRO', sortOrder: 4, active: true },
  ];

  const productColors: ProductColor[] = [
    { id: 'clr_blk', tenantId: tenant1Id, name: 'Matte Black', shortCode: 'BLK', hexCode: '#111827', active: true },
    { id: 'clr_wht', tenantId: tenant1Id, name: 'Pearl White', shortCode: 'WHT', hexCode: '#F8FAFC', active: true },
    { id: 'clr_tel', tenantId: tenant1Id, name: 'Deep Teal', shortCode: 'TEL', hexCode: '#0F766E', active: true },
    { id: 'clr_nvy', tenantId: tenant1Id, name: 'Midnight Navy', shortCode: 'NVY', hexCode: '#1E3A8A', active: true },
  ];

  const productAttributes: ProductAttribute[] = [
    { id: 'attr_watt', tenantId: tenant1Id, name: 'Power Output', values: ['25W', '45W', '65W', '100W'], active: true },
    { id: 'attr_conn', tenantId: tenant1Id, name: 'Connector', values: ['USB-C', 'Lightning', 'Dual-Port'], active: true },
    { id: 'attr_warr', tenantId: tenant1Id, name: 'Warranty Period', values: ['6 Months', '12 Months', '18 Months'], active: true },
  ];

  const productVariants: ProductVariant[] = [
    {
      id: 'var_ank_blk',
      tenantId: tenant1Id,
      productId: 'prd_anker_65w',
      productName: 'Anker 65W GaN Fast Charger',
      sku: 'ANK-65W-BLK-STD',
      barcode: '894001100221',
      sizeName: 'Standard',
      colorName: 'Matte Black',
      colorHex: '#111827',
      attributeSummary: '65W · USB-C',
      costPrice: 2100,
      retailPrice: 2950,
      wholesalePrice: 2650,
      stockQty: 14,
      branchStocks: { [branch1aId]: 10, [branch1bId]: 4 },
      active: true,
    },
    {
      id: 'var_ank_wht',
      tenantId: tenant1Id,
      productId: 'prd_anker_65w',
      productName: 'Anker 65W GaN Fast Charger',
      sku: 'ANK-65W-WHT-STD',
      barcode: '894001100222',
      sizeName: 'Standard',
      colorName: 'Pearl White',
      colorHex: '#F8FAFC',
      attributeSummary: '65W · USB-C',
      costPrice: 2100,
      retailPrice: 2950,
      wholesalePrice: 2650,
      stockQty: 10,
      branchStocks: { [branch1aId]: 7, [branch1bId]: 3 },
      active: true,
    },
  ];

  const productSerialImeis: ProductSerialImei[] = [
    {
      id: 'ser_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      productId: 'prd_tplink_ax23',
      productName: 'TP-Link Archer AX23 Wi-Fi 6 Router',
      serialOrImei: 'TPL-AX23-88291044',
      status: 'in_stock',
      warrantyMonths: 12,
      purchaseRef: 'PO-2026-011',
      createdAt: '2026-11-05T10:00:00.000Z',
    },
    {
      id: 'ser_2',
      tenantId: tenant1Id,
      branchId: branch1aId,
      productId: 'prd_anker_65w',
      productName: 'Anker 65W GaN Fast Charger',
      serialOrImei: 'ANK-65W-99401122',
      status: 'sold',
      warrantyMonths: 18,
      saleInvoiceNo: 'INV-2611-001',
      customerName: 'Walk-in Counter Customer',
      soldDate: today,
      warrantyExpiryDate: '2028-05-26',
      createdAt: now,
    },
  ];

  const customerGroups: CustomerGroup[] = [
    {
      id: 'cgrp_retail',
      tenantId: tenant1Id,
      name: 'Retail Counter',
      discountPercent: 0,
      defaultCreditLimit: 10000,
      description: 'Walk-in and regular neighborhood customers',
    },
    {
      id: 'cgrp_wholesale',
      tenantId: tenant1Id,
      name: 'Wholesale / Sub-Dealer',
      discountPercent: 5,
      defaultCreditLimit: 40000,
      description: 'Sub-dealers buying telecom accessories & MFS float in bulk',
    },
    {
      id: 'cgrp_vip',
      tenantId: tenant1Id,
      name: 'Corporate & VIP',
      discountPercent: 7.5,
      defaultCreditLimit: 60000,
      description: 'Office accounts with monthly invoice settlement',
    },
  ];

  // Attach customer groups & promised payment dates to seeded customers
  if (customers[0]) {
    customers[0].groupId = 'cgrp_vip';
    customers[0].groupName = 'Corporate & VIP';
    customers[0].promisedPaymentDate = '2026-12-02';
  }
  if (customers[1]) {
    customers[1].groupId = 'cgrp_wholesale';
    customers[1].groupName = 'Wholesale / Sub-Dealer';
    customers[1].promisedPaymentDate = '2026-11-24'; // overdue follow-up example
  }
  if (customers[2]) {
    customers[2].groupId = 'cgrp_retail';
    customers[2].groupName = 'Retail Counter';
  }

  const quotations: Quotation[] = [
    {
      id: 'quo_seed_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      quoteNo: 'QT-2611-001',
      customerId: 'cus_mahmud',
      customerName: 'Mahmudul Hasan (Corporate)',
      validUntil: '2026-12-10',
      lines: [
        {
          lineType: 'product',
          itemId: 'prd_tplink_ax23',
          label: 'TP-Link Archer AX23 Wi-Fi 6 Router',
          qty: 2,
          unitPrice: 5400,
          costPrice: 4100,
        },
        {
          lineType: 'service',
          itemId: 'svc_router_setup',
          label: 'Wi-Fi Router & Mesh Configuration',
          qty: 1,
          unitPrice: 700,
          staffCommissionAmount: 140,
        },
      ],
      subtotal: 11500,
      discountAmount: 500,
      vatAmount: 550,
      grandTotal: 11550,
      status: 'open',
      notes: 'Gulshan office Wi-Fi upgrade quotation — valid 14 days',
      createdBy: 'Tariqul Islam',
      createdAt: now,
    },
  ];

  const categoryDrawers: CategoryDrawer[] = [
    // Gulshan-1 Flagship Counter Drawers
    {
      id: 'drw_gul_ps',
      tenantId: tenant1Id,
      branchId: branch1aId,
      head: 'product_service',
      label: 'Product & Service Drawer',
      cashBalance: 64597.5,
      digitalBalance: 0,
      totalDueOutstanding: 25000,
      totalDueCollected: 6500,
      updatedAt: now,
    },
    {
      id: 'drw_gul_mfs',
      tenantId: tenant1Id,
      branchId: branch1aId,
      head: 'mfs',
      label: 'MFS & Bangla QR Drawer',
      cashBalance: 38000,
      digitalBalance: 346500,
      totalDueOutstanding: 10000,
      totalDueCollected: 2000,
      updatedAt: now,
    },
    {
      id: 'drw_gul_flx',
      tenantId: tenant1Id,
      branchId: branch1aId,
      head: 'flexiload',
      label: 'Flexiload Drawer',
      cashBalance: 14000,
      digitalBalance: 37500,
      totalDueOutstanding: 7500,
      totalDueCollected: 1000,
      updatedAt: now,
    },
    // Mirpur-10 Service & MFS Annex Drawers
    {
      id: 'drw_mir_ps',
      tenantId: tenant1Id,
      branchId: branch1bId,
      head: 'product_service',
      label: 'Product & Service Drawer',
      cashBalance: 6000,
      digitalBalance: 0,
      totalDueOutstanding: 0,
      totalDueCollected: 0,
      updatedAt: now,
    },
    {
      id: 'drw_mir_mfs',
      tenantId: tenant1Id,
      branchId: branch1bId,
      head: 'mfs',
      label: 'MFS & Bangla QR Drawer',
      cashBalance: 4000,
      digitalBalance: 0,
      totalDueOutstanding: 0,
      totalDueCollected: 0,
      updatedAt: now,
    },
    {
      id: 'drw_mir_flx',
      tenantId: tenant1Id,
      branchId: branch1bId,
      head: 'flexiload',
      label: 'Flexiload Drawer',
      cashBalance: 2000,
      digitalBalance: 11000,
      totalDueOutstanding: 0,
      totalDueCollected: 0,
      updatedAt: now,
    },
    // Tenant 2 Agrabad Drawers
    {
      id: 'drw_t2_ps',
      tenantId: tenant2Id,
      branchId: branch2aId,
      head: 'product_service',
      label: 'Product & Service Drawer',
      cashBalance: 25000,
      digitalBalance: 0,
      totalDueOutstanding: 5000,
      totalDueCollected: 0,
      updatedAt: now,
    },
    {
      id: 'drw_t2_mfs',
      tenantId: tenant2Id,
      branchId: branch2aId,
      head: 'mfs',
      label: 'MFS & Bangla QR Drawer',
      cashBalance: 15000,
      digitalBalance: 80000,
      totalDueOutstanding: 2500,
      totalDueCollected: 0,
      updatedAt: now,
    },
    {
      id: 'drw_t2_flx',
      tenantId: tenant2Id,
      branchId: branch2aId,
      head: 'flexiload',
      label: 'Flexiload Drawer',
      cashBalance: 5000,
      digitalBalance: 0,
      totalDueOutstanding: 0,
      totalDueCollected: 0,
      updatedAt: now,
    },
  ];

  const unifiedTransactions: UnifiedTransaction[] = [
    {
      id: 'utxn_seed_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      branchName: 'Gulshan-1 Flagship Counter',
      date: today,
      createdAt: now,
      referenceNo: 'INV-2611-001',
      type: 'product_sale',
      drawerHead: 'product_service',
      summary: 'Anker 65W GaN Fast Charger (x1) + GP Flexiload ৳500',
      amount: 3597.5,
      paymentDestinationType: 'cash_drawer',
      paymentDestinationLabel: 'Cash Drawer',
      partyType: 'customer',
      partyName: 'Walk-in Counter Customer',
      status: 'completed',
      journalVoucherId: jv2.id,
      createdBy: 'Tariqul Islam',
    },
    {
      id: 'utxn_seed_2',
      tenantId: tenant1Id,
      branchId: branch1aId,
      branchName: 'Gulshan-1 Flagship Counter',
      date: today,
      createdAt: now,
      referenceNo: 'GP-FLX-88210',
      type: 'flexiload',
      drawerHead: 'flexiload',
      summary: 'Grameenphone Flexiload to 01711-000999 (Earned ৳13.75)',
      amount: 500,
      netProfit: 13.75,
      paymentDestinationType: 'cash_drawer',
      paymentDestinationLabel: 'Cash Drawer',
      partyType: 'customer',
      partyName: 'Walk-in Counter Customer',
      status: 'completed',
      journalVoucherId: jv2.id,
      createdBy: 'Tariqul Islam',
    },
    {
      id: 'utxn_seed_3',
      tenantId: tenant1Id,
      branchId: branch1aId,
      branchName: 'Gulshan-1 Flagship Counter',
      date: today,
      createdAt: now,
      referenceNo: 'BKS-PND-4419',
      type: 'mfs',
      drawerHead: 'mfs',
      summary: 'bKash Agent Cash-In to 01755-882211 (Commission ৳21)',
      amount: 5000,
      netProfit: 21,
      paymentDestinationType: 'cash_drawer',
      paymentDestinationLabel: 'Cash Drawer',
      partyType: 'customer',
      partyName: 'Walk-in Customer',
      status: 'pending',
      createdBy: 'Nusrat Jahan',
    },
  ];

  const expenseCategories: ExpenseCategory[] = [
    { id: 'ecat_rent', tenantId: tenant1Id, name: 'Shop Rent', accountCode: '5110', description: 'Monthly counter & warehouse rent', isActive: true },
    { id: 'ecat_util', tenantId: tenant1Id, name: 'Electricity & Internet', accountCode: '5120', description: 'DESCO power, broadband & utility bills', isActive: true },
    { id: 'ecat_tea', tenantId: tenant1Id, name: 'Staff Tea & Snacks', accountCode: '5140', description: 'Daily counter refreshment & hospitality', isActive: true },
    { id: 'ecat_maint', tenantId: tenant1Id, name: 'Maintenance', accountCode: '5140', description: 'Shop fixtures, AC servicing & repair tools', isActive: true },
    { id: 'ecat_trans', tenantId: tenant1Id, name: 'Transport', accountCode: '5140', description: 'Local courier, delivery van & stock pickup', isActive: true },
  ];

  const purchaseOrders: PurchaseOrder[] = [
    {
      id: 'po_seed_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      branchName: 'Gulshan-1 Flagship Counter',
      purchaseNo: 'PO-2611-001',
      challanNo: 'CH-ST-8821',
      supplierId: 'sup_star_dist',
      supplierName: 'StarTech Wholesale Distribution',
      date: '2026-10-28',
      items: [
        {
          productId: 'prd_tp_router',
          productName: 'TP-Link Archer AX1500 Wi-Fi 6 Router',
          sku: 'TPL-AX1500',
          qty: 8,
          unitCost: 3600,
          lineTotal: 28800,
          previousCost: 3600,
          newWeightedCost: 3600,
        },
        {
          productId: 'prd_anker_65w',
          productName: 'Anker 65W GaN Fast Charger',
          sku: 'ANK-65W-GAN',
          qty: 10,
          unitCost: 2100,
          lineTotal: 21000,
          previousCost: 2100,
          newWeightedCost: 2100,
        },
      ],
      subtotal: 49800,
      discountAmount: 1800,
      shippingCost: 0,
      grandTotal: 48000,
      paidAmount: 10000,
      dueAmount: 38000,
      paymentStatus: 'partial',
      paymentSource: 'bank_account',
      bankAccountId: 'bnk_city',
      notes: 'Opening wholesale shipment — ৳10,000 paid via City Bank, balance ৳38,000 on 30-day credit.',
      journalVoucherId: jv1.id,
      createdBy: 'Tariqul Islam',
      createdAt: '2026-10-28T10:15:00.000Z',
    },
    {
      id: 'po_seed_2',
      tenantId: tenant1Id,
      branchId: branch1aId,
      branchName: 'Gulshan-1 Flagship Counter',
      purchaseNo: 'PO-2611-002',
      challanNo: 'CH-GD-4410',
      supplierId: 'sup_gadget_imp',
      supplierName: 'Dhaka Gadget & Cable Importers',
      date: '2026-11-12',
      items: [
        {
          productId: 'prd_baseus_pb',
          productName: 'Baseus 20000mAh 22.5W Power Bank',
          sku: 'BAS-20K-PB',
          qty: 12,
          unitCost: 1750,
          lineTotal: 21000,
          previousCost: 1750,
          newWeightedCost: 1750,
        },
      ],
      subtotal: 21000,
      discountAmount: 1000,
      shippingCost: 0,
      grandTotal: 20000,
      paidAmount: 0,
      dueAmount: 20000,
      paymentStatus: 'due',
      paymentSource: 'supplier_credit',
      notes: 'Monthly power bank restock on supplier credit.',
      journalVoucherId: jv1.id,
      createdBy: 'Tariqul Islam',
      createdAt: '2026-11-12T11:40:00.000Z',
    },
  ];

  const customerCreditEntries: CustomerCreditEntry[] = [
    {
      id: 'cce_seed_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      customerId: 'cus_mahmud',
      customerName: 'Mahmudul Hasan (Corporate)',
      customerPhone: '01715-204411',
      drawerHead: 'product_service',
      amount: 15000,
      referenceNo: 'DUE-2610-001',
      promisedPaymentDate: '2026-12-02',
      note: 'Corporate Wi-Fi routers & chargers credit invoice',
      createdBy: 'Tariqul Islam',
      createdAt: '2026-10-12T10:00:00.000Z',
    },
    {
      id: 'cce_seed_2',
      tenantId: tenant1Id,
      branchId: branch1aId,
      customerId: 'cus_rafiq',
      customerName: 'Rafiq Telecom Corner (Sub-Dealer)',
      customerPhone: '01817-660099',
      drawerHead: 'flexiload',
      amount: 6000,
      referenceNo: 'DUE-2609-002',
      promisedPaymentDate: '2026-11-24',
      note: 'Sub-dealer Flexiload float balance on credit',
      createdBy: 'Tariqul Islam',
      createdAt: '2026-09-05T14:20:00.000Z',
    },
  ];

  const dueCollectionRecords: DueCollectionRecord[] = [
    {
      id: 'dcr_seed_1',
      tenantId: tenant1Id,
      branchId: branch1aId,
      customerId: 'cus_mahmud',
      customerName: 'Mahmudul Hasan (Corporate)',
      customerPhone: '01715-204411',
      drawerHead: 'product_service',
      amount: 4000,
      appliedToDue: 4000,
      overflowToAdvance: 0,
      paymentDestination: 'cash_drawer',
      paymentDestinationLabel: 'Cash Drawer',
      nextPromisedDate: '2026-12-02',
      referenceNo: 'COL-2611-001',
      note: 'Partial settlement received at Gulshan counter',
      createdBy: 'Tariqul Islam',
      createdAt: '2026-11-18T15:30:00.000Z',
    },
    {
      id: 'dcr_seed_2',
      tenantId: tenant1Id,
      branchId: branch1aId,
      customerId: 'cus_rafiq',
      customerName: 'Rafiq Telecom Corner (Sub-Dealer)',
      customerPhone: '01817-660099',
      drawerHead: 'mfs',
      amount: 1500,
      appliedToDue: 1500,
      overflowToAdvance: 0,
      paymentDestination: 'bank_account',
      paymentDestinationLabel: 'The City Bank PLC',
      bankAccountId: 'bnk_city',
      nextPromisedDate: '2026-11-24',
      referenceNo: 'COL-2611-002',
      note: 'MFS due partial transfer via City Bank',
      createdBy: 'Nusrat Jahan',
      createdAt: '2026-11-19T12:15:00.000Z',
    },
  ];

  // Seed 1 closed prior POS Shift so carried-forward drawer & SIM wallet balances appear immediately
  const posShiftSessions: PosShiftSession[] = [
    {
      id: 'shf_seed_prev',
      tenantId: tenant1Id,
      branchId: branch1aId,
      shiftNo: 'SHF-2611-001',
      status: 'closed',
      openedBy: 'Tariqul Islam',
      openedAt: '2026-11-25T09:00:00.000Z',
      closedBy: 'Tariqul Islam',
      closedAt: '2026-11-25T21:30:00.000Z',
      carriedForwardBalances: {
        cashDrawer: 120000,
        productServiceDrawer: 55000,
        mfsDrawer: 45000,
        flexiloadDrawer: 20000,
        simWallets: {
          mfs_gp_flexi: 20000,
          mfs_robi_flexi: 10500,
          mfs_airtel_flexi: 7000,
          mfs_bkash_in: 165000,
          mfs_nagad_in: 94000,
          mfs_rocket_send: 52500,
        },
      },
      openingBalances: {
        cashDrawer: 120000,
        productServiceDrawer: 55000,
        mfsDrawer: 45000,
        flexiloadDrawer: 20000,
        simWallets: {
          mfs_gp_flexi: 20000,
          mfs_robi_flexi: 10500,
          mfs_airtel_flexi: 7000,
          mfs_bkash_in: 165000,
          mfs_nagad_in: 94000,
          mfs_rocket_send: 52500,
        },
      },
      expectedClosingBalances: {
        cashDrawer: 128597.5,
        productServiceDrawer: 61500,
        mfsDrawer: 46500,
        flexiloadDrawer: 20597.5,
        simWallets: {
          mfs_gp_flexi: 20000,
          mfs_robi_flexi: 10500,
          mfs_airtel_flexi: 7000,
          mfs_bkash_in: 165000,
          mfs_nagad_in: 94000,
          mfs_rocket_send: 52500,
        },
      },
      closingBalances: {
        cashDrawer: 128597.5,
        productServiceDrawer: 61500,
        mfsDrawer: 46500,
        flexiloadDrawer: 20597.5,
        simWallets: {
          mfs_gp_flexi: 20000,
          mfs_robi_flexi: 10500,
          mfs_airtel_flexi: 7000,
          mfs_bkash_in: 165000,
          mfs_nagad_in: 94000,
          mfs_rocket_send: 52500,
        },
      },
      corrections: [],
      notes: 'Yesterday evening shift closed cleanly — ready to carry forward to today.',
    },
  ];

  // Seed Super Admin Platform Accounting Entries
  const platformAccountingEntries: PlatformAccountingEntry[] = [
    {
      id: 'placc_1',
      date: '2026-11-01',
      type: 'income',
      category: 'Tenant Subscriptions',
      description: 'Annual Growth Commerce subscription — Dhaka Electronics & MFS Hub',
      amount: 27920,
      paymentMethod: 'Bank Settlement',
      referenceNo: 'SUB-2611-01',
      tenantId: tenant1Id,
      tenantName: 'Dhaka Electronics & MFS Hub',
      createdBy: 'Farhana Rahman',
      createdAt: '2026-11-01T10:00:00.000Z',
    },
    {
      id: 'placc_2',
      date: '2026-11-05',
      type: 'income',
      category: 'Onboarding & Setup',
      description: 'Dedicated thermal printer & barcode setup package',
      amount: 6500,
      paymentMethod: 'bKash Merchant',
      referenceNo: 'ONB-2611-02',
      tenantId: tenant1Id,
      tenantName: 'Dhaka Electronics & MFS Hub',
      createdBy: 'Maliha Chowdhury',
      createdAt: '2026-11-05T14:20:00.000Z',
    },
    {
      id: 'placc_3',
      date: '2026-11-10',
      type: 'expense',
      category: 'Cloud Hosting & Database',
      description: 'Monthly production servers, backups & CDN infrastructure',
      amount: 8400,
      paymentMethod: 'Corporate Card',
      referenceNo: 'INFRA-2611-01',
      createdBy: 'Farhana Rahman',
      createdAt: '2026-11-10T09:00:00.000Z',
    },
    {
      id: 'placc_4',
      date: '2026-11-15',
      type: 'expense',
      category: 'SMS & Support Tools',
      description: 'Bulk OTP/Due Reminder SMS gateway credit & helpdesk seats',
      amount: 3200,
      paymentMethod: 'Bank Transfer',
      referenceNo: 'SMS-2611-04',
      createdBy: 'Maliha Chowdhury',
      createdAt: '2026-11-15T11:30:00.000Z',
    },
  ];

  // Seed Dynamic Staff Salary Structures for Tenant 1
  const staffSalaryStructures: StaffSalaryStructure[] = [
    {
      id: 'sal_t1_owner',
      tenantId: tenant1Id,
      userId: 'usr_t1_owner',
      staffName: 'Tariqul Islam',
      roleName: 'Owner & Financial Controller',
      branchId: branch1aId,
      branchName: 'Gulshan-1 Flagship Counter',
      baseSalary: 45000,
      allowances: [
        { id: 'alw_1', label: 'House Rent', type: 'percent_of_base', value: 15 },
        { id: 'alw_2', label: 'Mobile & Internet', type: 'fixed', value: 2000 },
      ],
      deductions: [{ id: 'ded_1', label: 'Tax / TDS', type: 'fixed', value: 1500 }],
      commissionPercent: 0,
      payFrequency: 'monthly',
      effectiveFrom: '2026-08-15',
      status: 'active',
      notes: 'Director monthly draw & management allowance.',
      updatedAt: now,
    },
    {
      id: 'sal_t1_cashier',
      tenantId: tenant1Id,
      userId: 'usr_t1_cashier',
      staffName: 'Nusrat Jahan',
      roleName: 'Counter Cashier & MFS Agent',
      branchId: branch1bId,
      branchName: 'Mirpur-10 Service & MFS Annex',
      baseSalary: 18000,
      allowances: [
        { id: 'alw_3', label: 'Transport & Meal', type: 'fixed', value: 2500 },
        { id: 'alw_4', label: 'Attendance Bonus', type: 'fixed', value: 1000 },
      ],
      deductions: [{ id: 'ded_2', label: 'Advance Adjustment', type: 'fixed', value: 500 }],
      commissionPercent: 1.5,
      payFrequency: 'monthly',
      effectiveFrom: '2026-09-01',
      status: 'active',
      notes: 'Includes 1.5% bonus on monthly counter service sales.',
      updatedAt: now,
    },
  ];

  // Ensure seeded posSales have explicit cashierName & cashierUserId
  for (const s of posSales) {
    if (!s.cashierName) s.cashierName = s.createdBy;
    if (!s.cashierUserId) s.cashierUserId = 'usr_t1_owner';
  }

  return {
    version: 5,
    packages: [pkgStarter, pkgGrowth, pkgEnterprise],
    coupons,
    superAdminRoles,
    superAdminUsers,
    tenants,
    branches,
    roles,
    users,
    billingInvoices,
    chartOfAccounts,
    journalVouchers: [jv1, jv2, jv3],
    mfsOperators,
    mfsTransactions,
    flexiloadRefills: [],
    banglaQrMdrConfigs,
    categoryDrawers,
    drawerTransfers: [],
    drawerChecks: [],
    bankAccounts,
    bankTransactions: [],
    productCategories,
    brands,
    units,
    productSizes,
    productColors,
    productAttributes,
    products,
    productVariants,
    productSerialImeis,
    stockMovements: [
      {
        id: 'smv_seed_1',
        tenantId: tenant1Id,
        branchId: branch1aId,
        productId: 'prd_anker_65w',
        productName: 'Anker 65W GaN Fast Charger',
        type: 'sale',
        qtyDelta: -1,
        unitCost: 2100,
        referenceNo: 'INV-2611-001',
        note: 'POS Checkout',
        createdBy: 'Tariqul Islam',
        createdAt: now,
      },
    ],
    stockTransfers: [],
    services,
    serviceJobs,
    customerGroups,
    customers,
    customerCreditEntries,
    dueCollectionRecords,
    suppliers,
    purchaseOrders,
    quotations,
    posSales,
    heldCarts: [],
    unifiedTransactions,
    expenseCategories,
    expenses: [],
    approvalRequests,
    shiftZReports: [],
    posShiftSessions,
    platformAccountingEntries,
    staffSalaryStructures,
    staffPayrollPayments: [],
    auditLogs,
    notifications,
    apiKeys,
    idempotencyRecords: [],
  };
}

/**
 * ACID Multi-Document Transactional Store with atomic disk persistence
 * and strict TenantScopedRepo isolation.
 */
export class ErpDatabase {
  private state: ErpDatabaseState;
  private readonly filePath: string | null;

  constructor(persistFilePath?: string | null) {
    this.filePath = persistFilePath === undefined
      ? path.resolve(process.cwd(), 'data', 'erp-store.json')
      : persistFilePath;
    this.state = this.loadOrSeed();
  }

  private loadOrSeed(): ErpDatabaseState {
    if (!this.filePath) {
      return createInitialSeedState();
    }
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as ErpDatabaseState;
        if (parsed && parsed.version === 5 && Array.isArray(parsed.tenants)) {
          return parsed;
        }
      }
    } catch {
      // Fall back to fresh deterministic seed if corrupt
    }
    const seeded = createInitialSeedState();
    this.flushAtomic(seeded);
    return seeded;
  }

  private flushAtomic(snapshot: ErpDatabaseState): void {
    if (!this.filePath) return;
    const writeTo = (targetPath: string) => {
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf-8');
      fs.renameSync(tmp, targetPath);
    };
    try {
      writeTo(this.filePath);
    } catch {
      // Fallback to /tmp if app working directory is read-only in production container
      const fallbackPath = '/tmp/khata-erp-store.json';
      if (this.filePath !== fallbackPath) {
        this.filePath = fallbackPath;
        try {
          writeTo(fallbackPath);
        } catch {
          this.filePath = null;
        }
      } else {
        this.filePath = null;
      }
    }
  }

  public getReadOnlyState(): ErpDatabaseState {
    return this.state;
  }

  public withTransaction<T>(work: (draft: ErpDatabaseState) => T): T {
    const workingCopy = structuredClone(this.state);
    const result = work(workingCopy);
    this.flushAtomic(workingCopy);
    this.state = workingCopy;
    return result;
  }

  public forTenant(tenantId: string) {
    const s = this.state;
    const tenant = s.tenants.find((t) => t.id === tenantId);
    if (!tenant) {
      throw new Error('Tenant not found.');
    }
    return {
      tenant,
      package: s.packages.find((p) => p.id === tenant.packageId) || s.packages[0],
      branches: s.branches.filter((b) => b.tenantId === tenantId),
      roles: s.roles.filter((r) => r.tenantId === tenantId),
      users: s.users
        .filter((u) => u.tenantId === tenantId)
        .map(({ passwordHash: _ph, passwordSalt: _ps, cashierPinHash: _ch, cashierPinSalt: _cs, ...safe }) => safe),
      billingInvoices: s.billingInvoices.filter((b) => b.tenantId === tenantId),
      chartOfAccounts: s.chartOfAccounts.filter((a) => a.tenantId === tenantId),
      journalVouchers: s.journalVouchers.filter((v) => v.tenantId === tenantId),
      mfsOperators: s.mfsOperators.filter((m) => m.tenantId === tenantId),
      mfsTransactions: s.mfsTransactions.filter((t) => t.tenantId === tenantId),
      flexiloadRefills: s.flexiloadRefills.filter((r) => r.tenantId === tenantId),
      banglaQrMdrConfigs: s.banglaQrMdrConfigs.filter((c) => c.tenantId === tenantId),
      categoryDrawers: s.categoryDrawers.filter((d) => d.tenantId === tenantId),
      drawerTransfers: s.drawerTransfers.filter((t) => t.tenantId === tenantId),
      drawerChecks: s.drawerChecks.filter((c) => c.tenantId === tenantId),
      bankAccounts: s.bankAccounts.filter((b) => b.tenantId === tenantId),
      bankTransactions: s.bankTransactions.filter((t) => t.tenantId === tenantId),
      productCategories: s.productCategories.filter((c) => c.tenantId === tenantId),
      brands: s.brands.filter((b) => b.tenantId === tenantId),
      units: s.units.filter((u) => u.tenantId === tenantId),
      productSizes: s.productSizes.filter((sz) => sz.tenantId === tenantId),
      productColors: s.productColors.filter((cl) => cl.tenantId === tenantId),
      productAttributes: s.productAttributes.filter((at) => at.tenantId === tenantId),
      products: s.products.filter((p) => p.tenantId === tenantId),
      productVariants: s.productVariants.filter((v) => v.tenantId === tenantId),
      productSerialImeis: s.productSerialImeis.filter((sr) => sr.tenantId === tenantId),
      stockMovements: s.stockMovements.filter((m) => m.tenantId === tenantId),
      stockTransfers: s.stockTransfers.filter((st) => st.tenantId === tenantId),
      services: s.services.filter((sv) => sv.tenantId === tenantId),
      serviceJobs: s.serviceJobs.filter((j) => j.tenantId === tenantId),
      customerGroups: s.customerGroups.filter((g) => g.tenantId === tenantId),
      customers: s.customers.filter((c) => c.tenantId === tenantId),
      customerCreditEntries: s.customerCreditEntries.filter((e) => e.tenantId === tenantId),
      dueCollectionRecords: s.dueCollectionRecords.filter((r) => r.tenantId === tenantId),
      suppliers: s.suppliers.filter((sp) => sp.tenantId === tenantId),
      purchaseOrders: s.purchaseOrders.filter((po) => po.tenantId === tenantId),
      quotations: s.quotations.filter((q) => q.tenantId === tenantId),
      posSales: s.posSales.filter((sl) => sl.tenantId === tenantId),
      heldCarts: s.heldCarts.filter((h) => h.tenantId === tenantId),
      unifiedTransactions: s.unifiedTransactions.filter((u) => u.tenantId === tenantId),
      expenseCategories: s.expenseCategories.filter((ec) => ec.tenantId === tenantId),
      expenses: s.expenses.filter((e) => e.tenantId === tenantId),
      approvalRequests: s.approvalRequests.filter((a) => a.tenantId === tenantId),
      shiftZReports: s.shiftZReports.filter((z) => z.tenantId === tenantId),
      posShiftSessions: (s.posShiftSessions || []).filter((sh) => sh.tenantId === tenantId),
      staffSalaryStructures: (s.staffSalaryStructures || []).filter((st) => st.tenantId === tenantId),
      staffPayrollPayments: (s.staffPayrollPayments || []).filter((sp) => sp.tenantId === tenantId),
      auditLogs: s.auditLogs.filter((l) => l.tenantId === tenantId),
      notifications: s.notifications.filter((n) => n.tenantId === tenantId),
      apiKeys: s.apiKeys.filter((k) => k.tenantId === tenantId),
    };
  }
}

export const erpDb = new ErpDatabase();

export function nextVoucherNo(draft: ErpDatabaseState, tenantId: string): string {
  const count = draft.journalVouchers.filter((v) => v.tenantId === tenantId).length + 1;
  return `JV-2026-${String(count).padStart(4, '0')}`;
}

export function nextInvoiceNo(draft: ErpDatabaseState, tenantId: string): string {
  const count = draft.posSales.filter((s) => s.tenantId === tenantId).length + 1;
  return `INV-2611-${String(count).padStart(3, '0')}`;
}

export function nextPurchaseNo(draft: ErpDatabaseState, tenantId: string): string {
  const count = draft.purchaseOrders.filter((p) => p.tenantId === tenantId).length + 1;
  return `PO-2611-${String(count).padStart(3, '0')}`;
}
