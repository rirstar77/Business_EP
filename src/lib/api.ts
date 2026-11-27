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
  SessionInfo,
  ShiftZReport,
  StaffPayrollPayment,
  StaffSalaryStructure,
  StockMovement,
  StockTransfer,
  SubscriptionPackage,
  SuperAdminRole,
  Supplier,
  Tenant,
  UnifiedTransaction,
  UnitItem,
} from '../shared/types';
import type {
  AgingBuckets,
  BalanceSheetReport,
  ProfitAndLossReport,
  TrialBalanceReport,
} from '../shared/accountingEngine';
import type { CollectionSchemaBlueprint } from '../server/db/schemas';

export interface ErpBootstrapPayload {
  tenant: Tenant;
  package: SubscriptionPackage;
  branches: Branch[];
  roles: RbacRole[];
  users: Array<{
    id: string;
    name: string;
    email: string;
    phone?: string;
    roleId: string;
    branchId: string | null;
    status: string;
  }>;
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
  staffSalaryStructures: StaffSalaryStructure[];
  staffPayrollPayments: StaffPayrollPayment[];
  auditLogs: AuditLog[];
  notifications: AppNotification[];
  apiKeys: ApiKeyWebhook[];
  reports: {
    trialBalance: TrialBalanceReport;
    profitAndLoss: ProfitAndLossReport;
    balanceSheet: BalanceSheetReport;
    cashFlow: {
      cashIn: number;
      cashOut: number;
      netCash: number;
      bankIn: number;
      bankOut: number;
      netBank: number;
      mfsIn: number;
      mfsOut: number;
      netMfs: number;
      totalLiquidNet: number;
    };
    customerAging: AgingBuckets;
    supplierAging: AgingBuckets;
  };
  schemaBlueprints: CollectionSchemaBlueprint[];
}

export interface SafeSuperAdminUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  superRoleId: string;
  superRoleName: string;
  status: 'active' | 'disabled';
  lastLoginAt?: string;
  createdAt: string;
}

export interface AdminOverviewPayload {
  packages: SubscriptionPackage[];
  coupons: CouponCode[];
  superAdminRoles: SuperAdminRole[];
  superAdminUsers: SafeSuperAdminUser[];
  tenants: Array<
    Tenant & {
      packageName: string;
      packageQuotas: SubscriptionPackage['quotas'];
      branchCount: number;
      userCount: number;
      productCount: number;
      salesCount: number;
      voucherCount: number;
    }
  >;
  billingInvoices: BillingInvoice[];
  platformAccountingEntries: PlatformAccountingEntry[];
  auditLogs: AuditLog[];
}

// Held strictly in JS memory — never persisted to localStorage or sessionStorage
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiRequest<T>(
  endpoint: string,
  options: { method?: string; body?: unknown; idempotencyKey?: string; branchId?: string } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (options.branchId) {
    headers['X-Branch-Id'] = options.branchId;
  }

  const res = await fetch(endpoint, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { error: text || 'Unexpected response format.' };
  }

  if (!res.ok) {
    throw new Error(String(data.error || `Request failed (${res.status})`));
  }
  return data as unknown as T;
}

export async function downloadTenantExport(format: 'json' | 'csv', slug: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const res = await fetch(`/api/erp/export?format=${format}`, { headers });
  if (!res.ok) throw new Error('Failed to export workspace data.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}-${format === 'csv' ? 'ledger.csv' : 'backup.json'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatBDT(amount: number, symbol = '৳'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  return `${sign}${symbol}${abs.toLocaleString('en-US', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export type { SessionInfo };
