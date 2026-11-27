export type BillingCycle = 'trial' | 'monthly' | 'quarterly' | 'yearly';
export type TenantStatus = 'active' | 'trial' | 'grace' | 'suspended';
export type PrintTemplate = 'thermal_80mm' | 'thermal_58mm' | 'a4_invoice';
export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type CommissionMode = 'flat_percent' | 'flat_fee' | 'combo' | 'slab';
export type FeeDirection = 'earned_commission' | 'incurred_charge';
export type MfsCategory = 'flexiload' | 'mfs_cash_in' | 'mfs_cash_out' | 'mfs_send_money' | 'bangla_qr';
export type MfsTxnStatus = 'pending' | 'completed' | 'failed' | 'disputed';
export type ServiceJobStatus = 'queued' | 'in_progress' | 'completed' | 'billed';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface PackageQuota {
  maxUsers: number;
  maxBranches: number;
  maxMonthlyTransactions: number;
  maxProducts: number;
}

export interface PackageFeatureFlags {
  unifiedPos: boolean;
  mfsFlexiloadQr: boolean;
  dynamicBanks: boolean;
  denaPawnaLedger: boolean;
  doubleEntryAccounting: boolean;
  multiBranch: boolean;
  apiWebhooks: boolean;
  whiteLabelBranding: boolean;
  products?: boolean;
  services?: boolean;
  flexiload?: boolean;
  mfs?: boolean;
  banglaQr?: boolean;
  staffPayroll?: boolean;
}

export interface SubscriptionPackage {
  id: string;
  name: string;
  slug: string;
  audience: string;
  description: string;
  sortOrder: number;
  status: 'active' | 'inactive' | 'archived';
  trialDays: number;
  graceDays?: number;
  prices: {
    monthly: number;
    quarterly: number;
    yearly: number;
  };
  quotas: PackageQuota;
  features: PackageFeatureFlags;
  createdAt: string;
  updatedAt: string;
}

export interface CouponCode {
  id: string;
  code: string;
  type: 'percent' | 'flat';
  value: number;
  minAmount: number;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAt: string;
  referralPartner?: string;
}

export interface TenantBranding {
  businessName: string;
  workspaceSlug: string;
  tagline: string;
  phone: string;
  address: string;
  currency: string;
  currencySymbol: string;
  printTemplate: PrintTemplate;
  vatRatePercent: number;
  receiptFooter: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  packageId: string;
  billingCycle: BillingCycle;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  trialEndsAt?: string;
  subscriptionEndsAt?: string;
  graceEndsAt?: string;
  referralCodeUsed?: string;
  couponCodeUsed?: string;
  branding: TenantBranding;
  lockedFiscalPeriods: string[]; // e.g. ["2026-09", "2026-10"]
  approvalThresholds: {
    maxDiscountPercent: number;
    highExpenseAmount: number;
    requireApprovalForVoid: boolean;
    requireApprovalForCreditOverride: boolean;
  };
  featureOverrides?: Partial<Record<keyof PackageFeatureFlags, boolean>>;
  createdAt: string;
  updatedAt: string;
}

export interface Branch {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  managerUserId?: string;
  managerName?: string;
  managerPhone?: string;
  isDefault: boolean;
  status: 'active' | 'inactive';
}

export interface RbacRole {
  id: string;
  tenantId: string;
  name: string;
  permissions: string[];
  isSystem?: boolean;
}

export interface UserAccount {
  id: string;
  tenantId: string | null; // null for platform super admin
  branchId: string | null;
  name: string;
  email: string;
  phone?: string;
  roleId: string;
  isSuperAdmin: boolean;
  passwordSalt: string;
  passwordHash: string;
  cashierPinHash: string;
  cashierPinSalt: string;
  status: 'active' | 'disabled';
  lastLoginAt?: string;
}

export interface BillingInvoice {
  id: string;
  tenantId: string;
  packageName: string;
  billingCycle: BillingCycle;
  grossAmount: number;
  discountAmount: number;
  netAmount: number;
  couponCode?: string;
  status: 'paid' | 'trial' | 'due';
  issuedAt: string;
}

export interface ChartOfAccount {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  type: AccountType;
  parentCode?: string;
  systemKey?: string;
  isSystem: boolean;
  active: boolean;
}

export interface JournalLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  memo?: string;
}

export interface JournalVoucher {
  id: string;
  tenantId: string;
  branchId: string;
  voucherNo: string;
  voucherType:
    | 'SALE'
    | 'SERVICE'
    | 'MFS_FLEXILOAD'
    | 'BANGLA_QR'
    | 'PURCHASE'
    | 'PURCHASE_RETURN'
    | 'SALES_RETURN'
    | 'DENA_PAWNA'
    | 'BANK'
    | 'EXPENSE'
    | 'STOCK_ADJUSTMENT'
    | 'COMMISSION'
    | 'OPENING'
    | 'REVERSAL'
    | 'MANUAL';
  date: string; // ISO YYYY-MM-DD
  fiscalPeriod: string; // YYYY-MM
  referenceNo?: string;
  narration: string;
  lines: JournalLine[];
  totalDebit: number;
  totalCredit: number;
  status: 'posted' | 'reversed';
  reversedByVoucherId?: string;
  reversesVoucherId?: string;
  createdBy: string;
  createdAt: string;
}

export type DrawerHead = 'product_service' | 'mfs' | 'flexiload';

export interface CommissionSlab {
  minAmount: number;
  maxAmount: number;
  mode: 'flat_percent' | 'flat_fee';
  value: number;
}

export interface MfsOperator {
  id: string;
  tenantId: string;
  branchId: string;
  name: string;
  operatorCode?: string;
  numberPrefixes?: string[];
  category: MfsCategory;
  simOrWalletNumber: string;
  deviceLabel?: string;
  floatBalance: number;
  commissionMode: CommissionMode;
  flatPercent: number;
  flatFee: number;
  slabs: CommissionSlab[];
  feeDirection: FeeDirection;
  dailyLimit: number;
  monthlyLimit: number;
  warningThresholdPercent: number;
  todayVolume: number;
  monthVolume: number;
  defaultDsrCommissionType?: 'percent' | 'flat_per_1000';
  defaultDsrCommissionRate?: number;
  active: boolean;
  coaAccountCode: string;
  updatedAt?: string;
}

export interface BanglaQrMdrConfig {
  id: string;
  tenantId: string;
  branchId: string;
  label: string;
  channelName?: string;
  merchantTerminalId?: string;
  receiveOnly: true;
  customerChargeMode: 'percent' | 'flat';
  customerChargeValue: number; // e.g. 1.0 (%) -> 10 BDT on 1,000 BDT
  bankMdrMode: 'percent' | 'flat';
  bankMdrValue: number; // e.g. 0.8 (%) -> 8 BDT on 1,000 BDT
  settlementBankAccountId: string;
  autoSettleToBank?: boolean;
  active: boolean;
  updatedAt: string;
}

export interface CategoryDrawer {
  id: string;
  tenantId: string;
  branchId: string;
  head: DrawerHead;
  label: string;
  cashBalance: number;
  digitalBalance: number;
  totalDueOutstanding: number;
  totalDueCollected: number;
  updatedAt: string;
}

export interface MfsTransaction {
  id: string;
  tenantId: string;
  branchId: string;
  operatorId: string;
  operatorName: string;
  category: MfsCategory;
  targetNumber: string;
  amount: number;
  commissionOrFee: number;
  customerCharge?: number;
  bankMdr?: number;
  netProfit?: number;
  settlementBankAccountId?: string;
  feeDirection: FeeDirection;
  netCashImpact: number;
  status: MfsTxnStatus;
  referenceId: string;
  posSaleId?: string;
  journalVoucherId?: string;
  createdBy: string;
  createdAt: string;
}

export interface BankAccount {
  id: string;
  tenantId: string;
  branchId: string;
  bankName: string;
  accountType?: 'Current Account' | 'Savings Account' | 'Merchant Settlement Account' | 'Agent Banking Account' | string;
  branchName: string;
  routingNumber?: string;
  accountTitle: string;
  accountNumber: string;
  openingBalance: number;
  currentBalance: number;
  transferFeeFlat: number;
  status: 'active' | 'inactive';
  coaAccountCode: string;
  createdAt: string;
}

export interface BankTransaction {
  id: string;
  tenantId: string;
  branchId: string;
  bankAccountId: string;
  targetBankAccountId?: string;
  type: 'deposit' | 'withdrawal' | 'transfer' | 'charge' | 'pos_receipt' | 'settlement';
  amount: number;
  bankCharge: number;
  referenceNo: string;
  note: string;
  journalVoucherId: string;
  createdBy: string;
  createdAt: string;
}

export interface Product {
  id: string;
  tenantId: string;
  branchId: string;
  assignedBranchIds?: string[];
  branchStocks?: Record<string, number>;
  sku: string;
  barcode: string;
  name: string;
  brand?: string;
  category: string;
  unit: string;
  size?: string;
  color?: string;
  costPrice: number;
  sellingPrice: number;
  stockQty: number;
  reorderLevel: number;
  isFavorite: boolean;
  active: boolean;
}

export interface StockMovement {
  id: string;
  tenantId: string;
  branchId: string;
  productId: string;
  productName: string;
  type: 'opening' | 'sale' | 'purchase' | 'sales_return' | 'purchase_return' | 'damage' | 'wastage' | 'adjustment' | 'service_part';
  qtyDelta: number;
  unitCost: number;
  referenceNo: string;
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface ServiceItem {
  id: string;
  tenantId: string;
  name: string;
  category: string;
  description?: string;
  price: number;
  staffCommissionPercent: number;
  isFavorite: boolean;
  active: boolean;
}

export interface ServiceJob {
  id: string;
  tenantId: string;
  branchId: string;
  jobNo: string;
  serviceId: string;
  serviceName: string;
  customerId?: string;
  customerName: string;
  technicianName: string;
  status: ServiceJobStatus;
  fee: number;
  partsUsed: Array<{ productId: string; productName: string; qty: number; unitCost: number }>;
  staffCommissionAmount: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerLedgerEntry {
  id: string;
  date: string;
  type: 'opening' | 'pos_due' | 'direct_due' | 'due_collection' | 'advance_received' | 'advance_applied' | 'advance_refund' | 'sales_return';
  drawerHead?: DrawerHead;
  paymentDestination?: string; // 'Cash Drawer' or Bank Account label
  bankAccountId?: string;
  referenceNo: string;
  note: string;
  receivableDelta: number; // + increases customer owes business (Dar / Due)
  payableDelta: number; // + increases business owes customer (Pawna / Advance)
  resultingNetBalance: number;
  journalVoucherId?: string;
}

export interface CustomerReminder {
  id: string;
  date: string;
  channel: 'SMS' | 'WhatsApp' | 'Phone Call';
  message: string;
  createdBy: string;
}

export interface Customer {
  id: string;
  tenantId: string;
  branchId: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  nidOrKyc?: string;
  groupId?: string;
  groupName?: string;
  promisedPaymentDate?: string;
  creditLimit: number;
  receivableDue: number; // Dar / Due: customer owes business
  payableAdvance: number; // Pawna / Advance: business owes customer
  drawerDues?: Record<DrawerHead, number>;
  drawerCollected?: Record<DrawerHead, number>;
  ledger: CustomerLedgerEntry[];
  reminders: CustomerReminder[];
  createdAt: string;
}

export interface SupplierLedgerEntry {
  id: string;
  date: string;
  type: 'opening' | 'purchase' | 'purchase_return' | 'payment';
  paymentDestination?: string;
  bankAccountId?: string;
  referenceNo: string;
  note: string;
  payableDelta: number;
  advanceDelta: number;
  resultingPayable: number;
  journalVoucherId?: string;
}

export interface Supplier {
  id: string;
  tenantId: string;
  branchId: string;
  name: string;
  company: string;
  phone: string;
  email?: string;
  address?: string;
  payableBalance: number;
  advanceBalance: number;
  ledger: SupplierLedgerEntry[];
  createdAt: string;
}

export type UnifiedTxnType =
  | 'product_sale'
  | 'service_bill'
  | 'flexiload'
  | 'flexiload_refill'
  | 'mfs'
  | 'bangla_qr_receive'
  | 'dar_due'
  | 'due_collection'
  | 'bank_cash_transfer'
  | 'drawer_transfer'
  | 'stock_transfer'
  | 'supplier_purchase'
  | 'supplier_payment'
  | 'expense';

export interface UnifiedTransaction {
  id: string;
  tenantId: string;
  branchId: string;
  branchName: string;
  date: string; // YYYY-MM-DD
  createdAt: string;
  referenceNo: string;
  type: UnifiedTxnType;
  drawerHead?: DrawerHead;
  summary: string;
  amount: number;
  customerCharge?: number;
  bankMdr?: number;
  netProfit?: number;
  paymentDestinationType: 'cash_drawer' | 'bank_account' | 'due_credit' | 'mfs_wallet';
  paymentDestinationLabel: string;
  bankAccountId?: string;
  partyType?: 'customer' | 'supplier' | 'internal';
  partyId?: string;
  partyName?: string;
  status: 'completed' | 'pending' | 'failed' | 'disputed' | 'returned';
  journalVoucherId?: string;
  createdBy: string;
}

export interface PosCartLine {
  lineType: 'product' | 'service' | 'flexiload' | 'mfs' | 'bangla_qr';
  itemId: string;
  label: string;
  qty: number;
  unitPrice: number;
  costPrice?: number;
  targetNumber?: string;
  operatorId?: string;
  mfsCategory?: MfsCategory;
  commissionOrFee?: number;
  feeDirection?: FeeDirection;
  technicianName?: string;
  staffCommissionAmount?: number;
  customerPaidAmount?: number;
  extraTipAmount?: number;
  campaignCommissionAmount?: number;
}

export interface PosPaymentSplit {
  cash: number;
  bankAmount: number;
  bankAccountId?: string;
  mfsQrAmount: number;
  mfsOperatorId?: string;
  dueAmount: number; // Added to Customer Dena (Receivable)
  advanceUsed: number; // Deducted from Customer Pawna (Advance)
}

export interface PosSale {
  id: string;
  tenantId: string;
  branchId: string;
  invoiceNo: string;
  customerId?: string;
  customerName: string;
  lines: PosCartLine[];
  subtotal: number;
  discountAmount: number;
  vatAmount: number;
  commissionEarned: number;
  extraTipEarned?: number;
  campaignBonusEarned?: number;
  chargesIncurred: number;
  grandTotal: number;
  payment: PosPaymentSplit;
  status: 'completed' | 'returned' | 'partial_return';
  journalVoucherId: string;
  cashierUserId?: string;
  cashierName?: string;
  createdBy: string;
  createdAt: string;
}

export interface HeldCart {
  id: string;
  tenantId: string;
  branchId: string;
  label: string;
  customerId?: string;
  lines: PosCartLine[];
  discountPercent: number;
  createdAt: string;
}

export type ExpensePaymentSource =
  | 'CASH_DRAWER'
  | 'BANK_ACCOUNT'
  | 'PRODUCT_DRAWER'
  | 'MFS_DRAWER'
  | 'FLEXILOAD_DRAWER';

export interface ExpenseCategory {
  id: string;
  tenantId: string;
  name: string;
  accountCode: string;
  description?: string;
  isActive: boolean;
}

export interface ExpenseRecord {
  id: string;
  tenantId: string;
  branchId: string;
  expenseCategoryId?: string;
  category: string;
  accountCode: string;
  amount: number;
  paymentMethod: 'cash' | 'bank';
  paymentSource?: ExpensePaymentSource;
  paymentSourceLabel?: string;
  bankAccountId?: string;
  note: string;
  date: string;
  isRecurring?: boolean;
  recurringFrequency?: 'monthly' | 'weekly';
  journalVoucherId: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ApprovalRequest {
  id: string;
  tenantId: string;
  branchId: string;
  actionType: 'void_voucher' | 'large_discount' | 'credit_override' | 'high_expense' | 'stock_adjustment';
  summary: string;
  amount: number;
  requestedBy: string;
  status: ApprovalStatus;
  resolvedBy?: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface ShiftZReport {
  id: string;
  tenantId: string;
  branchId: string;
  closedAt: string;
  closedBy: string;
  expectedCash: number;
  actualCash: number;
  cashVariance: number;
  expectedBankTotal: number;
  actualBankTotal: number;
  expectedMfsFloatTotal: number;
  actualMfsFloatTotal: number;
  totalSalesCount: number;
  totalSalesValue: number;
  notes: string;
}

export interface AuditLog {
  id: string;
  tenantId: string | null;
  branchId: string | null;
  actorName: string;
  actorRole: string;
  impersonatedBy?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  tenantId: string;
  severity: 'info' | 'warning' | 'critical';
  category: 'low_stock' | 'subscription' | 'mfs_alert' | 'overdue_dena' | 'approval';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface ApiKeyWebhook {
  id: string;
  tenantId: string;
  label: string;
  keyPrefix: string;
  webhookUrl?: string;
  events: string[];
  active: boolean;
  createdAt: string;
}

export interface SessionInfo {
  token: string;
  user: {
    id: string;
    name: string;
    email: string;
    tenantId: string | null;
    branchId: string | null;
    roleName: string;
    permissions: string[];
    isSuperAdmin: boolean;
  };
  impersonation?: {
    superAdminEmail: string;
    tenantId: string;
    tenantName: string;
    startedAt: string;
  };
}

export interface FlexiloadRefillRecord {
  id: string;
  tenantId: string;
  branchId: string;
  operatorId: string;
  operatorName: string;
  operatorCode: string;
  refillAmount: number;
  dsrCommissionType: 'percent' | 'flat_per_1000';
  dsrCommissionRate: number;
  dsrCommissionAmount: number;
  totalFloatAdded: number;
  paymentSource: 'cash_drawer' | 'bank_account';
  bankAccountId?: string;
  bankLabel?: string;
  dsrName?: string;
  referenceNo: string;
  journalVoucherId: string;
  createdBy: string;
  createdAt: string;
}

export type CategoryType = 'PRODUCT' | 'SERVICE';

export interface ProductCategory {
  id: string;
  tenantId: string;
  name: string;
  slug?: string;
  type: CategoryType;
  parentId?: string;
  description?: string;
  isActive: boolean;
  active: boolean;
}

export interface Brand {
  id: string;
  tenantId: string;
  name: string;
  active: boolean;
}

export interface UnitItem {
  id: string;
  tenantId: string;
  name: string;
  shortCode: string;
  active: boolean;
}

export interface ProductSize {
  id: string;
  tenantId: string;
  name: string;
  shortCode: string;
  sortOrder: number;
  active: boolean;
}

export interface ProductColor {
  id: string;
  tenantId: string;
  name: string;
  shortCode: string;
  hexCode: string;
  active: boolean;
}

export interface ProductAttribute {
  id: string;
  tenantId: string;
  name: string;
  values: string[];
  active: boolean;
}

export interface ProductVariant {
  id: string;
  tenantId: string;
  productId: string;
  productName: string;
  sku: string;
  barcode: string;
  sizeName?: string;
  colorName?: string;
  colorHex?: string;
  attributeSummary?: string;
  costPrice: number;
  retailPrice: number;
  wholesalePrice: number;
  stockQty: number;
  branchStocks: Record<string, number>;
  active: boolean;
}

export interface ProductSerialImei {
  id: string;
  tenantId: string;
  branchId: string;
  productId: string;
  productName: string;
  serialOrImei: string;
  status: 'in_stock' | 'sold' | 'returned' | 'under_warranty';
  warrantyMonths: number;
  purchaseRef?: string;
  saleInvoiceNo?: string;
  customerName?: string;
  soldDate?: string;
  warrantyExpiryDate?: string;
  createdAt: string;
}

export interface CustomerGroup {
  id: string;
  tenantId: string;
  name: string;
  discountPercent: number;
  defaultCreditLimit: number;
  description: string;
}

export interface Quotation {
  id: string;
  tenantId: string;
  branchId: string;
  quoteNo: string;
  customerId?: string;
  customerName: string;
  validUntil: string;
  lines: PosCartLine[];
  subtotal: number;
  discountAmount: number;
  vatAmount: number;
  grandTotal: number;
  status: 'open' | 'converted' | 'expired';
  convertedInvoiceNo?: string;
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface StockTransfer {
  id: string;
  tenantId: string;
  transferNo: string;
  fromBranchId: string;
  fromBranchName: string;
  toBranchId: string;
  toBranchName: string;
  productId: string;
  productName: string;
  qty: number;
  note: string;
  status: 'completed';
  createdBy: string;
  createdAt: string;
}

export interface DrawerTransfer {
  id: string;
  tenantId: string;
  branchId: string;
  referenceNo: string;
  fromHead: DrawerHead | 'cash_drawer' | 'bank_account';
  toHead: DrawerHead | 'cash_drawer' | 'bank_account';
  bankAccountId?: string;
  amount: number;
  note: string;
  journalVoucherId?: string;
  createdBy: string;
  createdAt: string;
}

export interface DrawerCheckRecord {
  id: string;
  tenantId: string;
  branchId: string;
  drawerHead: DrawerHead;
  checkType: 'opening' | 'closing';
  expectedBalance: number;
  actualBalance: number;
  variance: number;
  note: string;
  checkedBy: string;
  createdAt: string;
}

export interface IdempotencyRecord {
  key: string;
  tenantId: string;
  method: string;
  path: string;
  statusCode: number;
  responseBody: unknown;
  createdAt: string;
}

export type SuperAdminPermission =
  | '*'
  | 'tenants.view'
  | 'tenants.suspend'
  | 'tenants.impersonate'
  | 'packages.manage'
  | 'billing.manage'
  | 'coupons.manage'
  | 'super_users.manage'
  | 'super_roles.manage'
  | 'platform_logs.view';

export interface SuperAdminRole {
  id: string;
  name: string;
  description?: string;
  permissions: SuperAdminPermission[];
  isSystem?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SuperAdminUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  superRoleId: string;
  status: 'active' | 'disabled';
  passwordSalt: string;
  passwordHash: string;
  lastLoginAt?: string;
  createdAt: string;
}

export interface PurchaseOrderItem {
  productId: string;
  productName: string;
  sku: string;
  qty: number;
  unitCost: number;
  lineTotal: number;
  previousCost?: number;
  newWeightedCost?: number;
  serials?: string[];
}

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  branchId: string;
  branchName: string;
  purchaseNo: string;
  purchaseType?: 'inventory' | 'mfs_refill';
  mfsOperatorId?: string;
  mfsOperatorName?: string;
  challanNo?: string;
  supplierId: string;
  supplierName: string;
  date: string;
  items: PurchaseOrderItem[];
  subtotal: number;
  discountAmount: number;
  shippingCost: number;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: 'paid' | 'partial' | 'due';
  paymentSource: 'cash_drawer' | 'bank_account' | 'supplier_credit';
  bankAccountId?: string;
  notes?: string;
  journalVoucherId?: string;
  createdBy: string;
  createdAt: string;
}

export interface CustomerCreditEntry {
  id: string;
  tenantId: string;
  branchId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  drawerHead: DrawerHead;
  amount: number;
  referenceNo: string;
  promisedPaymentDate?: string;
  note: string;
  journalVoucherId?: string;
  createdBy: string;
  createdAt: string;
}

export interface DueCollectionRecord {
  id: string;
  tenantId: string;
  branchId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  drawerHead: DrawerHead;
  amount: number;
  appliedToDue: number;
  overflowToAdvance: number;
  paymentDestination: 'cash_drawer' | 'bank_account';
  paymentDestinationLabel: string;
  bankAccountId?: string;
  nextPromisedDate?: string;
  referenceNo: string;
  note: string;
  journalVoucherId?: string;
  createdBy: string;
  createdAt: string;
}

export interface ShiftBalanceSnapshot {
  cashDrawer: number;
  productServiceDrawer: number;
  mfsDrawer: number;
  flexiloadDrawer: number;
  simWallets: Record<string, number>; // operatorId -> floatBalance
}

export interface PosShiftCorrection {
  id: string;
  stage: 'before_open' | 'before_close';
  targetType: 'cashDrawer' | 'productServiceDrawer' | 'mfsDrawer' | 'flexiloadDrawer' | 'simWallet';
  targetKey: string;
  targetLabel: string;
  previousBalance: number;
  correctedBalance: number;
  delta: number;
  reason: string;
  correctedBy: string;
  createdAt: string;
}

export interface PosShiftSession {
  id: string;
  tenantId: string;
  branchId: string;
  shiftNo: string;
  status: 'open' | 'closed';
  openedBy: string;
  openedAt: string;
  closedBy?: string;
  closedAt?: string;
  carriedForwardFromShiftId?: string;
  carriedForwardBalances: ShiftBalanceSnapshot;
  openingBalances: ShiftBalanceSnapshot;
  expectedClosingBalances?: ShiftBalanceSnapshot;
  closingBalances?: ShiftBalanceSnapshot;
  corrections: PosShiftCorrection[];
  notes?: string;
}

export interface PlatformAccountingEntry {
  id: string;
  date: string;
  type: 'income' | 'expense';
  category: string;
  description: string;
  amount: number;
  paymentMethod: string;
  referenceNo: string;
  tenantId?: string;
  tenantName?: string;
  createdBy: string;
  createdAt: string;
}

export interface SalaryComponentLine {
  id: string;
  label: string;
  type: 'fixed' | 'percent_of_base';
  value: number;
}

export interface StaffSalaryStructure {
  id: string;
  tenantId: string;
  userId: string;
  staffName: string;
  roleName: string;
  branchId: string | null;
  branchName: string;
  baseSalary: number;
  allowances: SalaryComponentLine[];
  deductions: SalaryComponentLine[];
  commissionPercent: number;
  payFrequency: 'monthly' | 'biweekly' | 'weekly';
  effectiveFrom: string;
  status: 'active' | 'paused';
  notes?: string;
  lastPaidAt?: string;
  lastPaidNetAmount?: number;
  updatedAt: string;
}

export interface StaffPayrollPayment {
  id: string;
  tenantId: string;
  branchId: string;
  userId: string;
  staffName: string;
  payPeriod: string;
  baseSalary: number;
  totalAllowances: number;
  totalDeductions: number;
  commissionBonus: number;
  netPaid: number;
  paymentSource: 'CASH_DRAWER' | 'BANK_ACCOUNT';
  bankAccountId?: string;
  paymentSourceLabel: string;
  journalVoucherId: string;
  paidBy: string;
  paidAt: string;
}

