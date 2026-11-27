/**
 * Central RBAC-aware collapsible multi-level Sidebar navigation tree
 * paired with clean REST-inspired /admin/* URL paths.
 */

export interface NavChildItem {
  id: string;
  label: string;
  path: string;
  permissionModule?: string;
}

export interface NavParentItem {
  id: string;
  label: string;
  iconKey:
    | 'dashboard'
    | 'pos'
    | 'credit'
    | 'products'
    | 'services'
    | 'customers'
    | 'suppliers'
    | 'telecom'
    | 'banks'
    | 'branches'
    | 'accounts'
    | 'reports'
    | 'users'
    | 'roles'
    | 'settings';
  permissionModule?: string;
  children: NavChildItem[];
}

export interface NavGroupConfig {
  group: string;
  items: NavParentItem[];
}

export const SIDEBAR_NAVIGATION_TREE: NavGroupConfig[] = [
  {
    group: 'Overview',
    items: [
      {
        id: 'nav_dashboard',
        label: 'Dashboard',
        iconKey: 'dashboard',
        children: [
          { id: 'dash_admin', label: 'Admin Overview', path: '/admin/dashboard' },
          { id: 'dash_branch', label: 'Branch View', path: '/admin/dashboard/branch' },
        ],
      },
    ],
  },
  {
    group: 'Sales & Credit Desk',
    items: [
      {
        id: 'nav_pos',
        label: 'POS & Billing',
        iconKey: 'pos',
        permissionModule: 'pos',
        children: [
          { id: 'pos_screen', label: 'POS Screen', path: '/admin/pos', permissionModule: 'pos' },
          { id: 'pos_sales', label: 'All Sales', path: '/admin/sales', permissionModule: 'pos' },
          { id: 'pos_drafts', label: 'Draft Carts', path: '/admin/pos/drafts', permissionModule: 'pos' },
          { id: 'pos_quotations', label: 'Quotations', path: '/admin/quotations', permissionModule: 'pos' },
          { id: 'pos_returns', label: 'Sales Returns', path: '/admin/pos/returns', permissionModule: 'pos' },
          { id: 'pos_shift', label: 'Opening & Closing', path: '/admin/pos/shift', permissionModule: 'pos' },
        ],
      },
      {
        id: 'nav_credit',
        label: 'Credit & Due',
        iconKey: 'credit',
        permissionModule: 'customers',
        children: [
          { id: 'credit_hub', label: 'Credit & Due Hub', path: '/admin/credit-due', permissionModule: 'customers' },
          { id: 'credit_new', label: 'New Credit Entry', path: '/admin/credit-due/new', permissionModule: 'customers' },
          { id: 'credit_collect', label: 'Due Collection', path: '/admin/credit-due/collect', permissionModule: 'customers' },
          { id: 'credit_followups', label: 'Follow-Up List', path: '/admin/credit-due/follow-ups', permissionModule: 'customers' },
          { id: 'credit_txns', label: 'All Transactions', path: '/admin/transactions', permissionModule: 'transactions' },
        ],
      },
    ],
  },
  {
    group: 'Catalog & Inventory',
    items: [
      {
        id: 'nav_products',
        label: 'Products',
        iconKey: 'products',
        permissionModule: 'products',
        children: [
          { id: 'prod_all', label: 'All Products', path: '/admin/products', permissionModule: 'products' },
          { id: 'prod_add', label: 'Add Product', path: '/admin/products/new', permissionModule: 'products' },
          { id: 'prod_variants', label: 'Variants', path: '/admin/variants', permissionModule: 'products' },
          { id: 'prod_sizes', label: 'Sizes', path: '/admin/sizes', permissionModule: 'products' },
          { id: 'prod_colors', label: 'Colors', path: '/admin/colors', permissionModule: 'products' },
          { id: 'prod_attributes', label: 'Attributes', path: '/admin/attributes', permissionModule: 'products' },
          { id: 'prod_categories', label: 'Categories', path: '/admin/categories', permissionModule: 'products' },
          { id: 'prod_brands', label: 'Brands', path: '/admin/brands', permissionModule: 'products' },
          { id: 'prod_units', label: 'Units', path: '/admin/units', permissionModule: 'products' },
          { id: 'prod_serial', label: 'Serial & Warranty', path: '/admin/serial-warranty', permissionModule: 'products' },
          { id: 'prod_barcode', label: 'Barcode Print', path: '/admin/barcode-print', permissionModule: 'products' },
          { id: 'prod_adjust', label: 'Stock Adjustments', path: '/admin/stock-adjustments', permissionModule: 'products' },
          { id: 'prod_alerts', label: 'Stock Alerts', path: '/admin/reports/low-stock', permissionModule: 'products' },
        ],
      },
      {
        id: 'nav_services',
        label: 'Services',
        iconKey: 'services',
        permissionModule: 'services',
        children: [
          { id: 'svc_jobs', label: 'All Jobs', path: '/admin/services', permissionModule: 'services' },
          { id: 'svc_new', label: 'New Job', path: '/admin/services/new', permissionModule: 'services' },
          { id: 'svc_catalog', label: 'Service List', path: '/admin/service-catalog', permissionModule: 'services' },
          { id: 'svc_techs', label: 'Technicians', path: '/admin/reports/staff', permissionModule: 'services' },
        ],
      },
    ],
  },
  {
    group: 'Parties & Purchases',
    items: [
      {
        id: 'nav_customers',
        label: 'Customers',
        iconKey: 'customers',
        permissionModule: 'customers',
        children: [
          { id: 'cust_all', label: 'All Customers', path: '/admin/customers', permissionModule: 'customers' },
          { id: 'cust_add', label: 'Add Customer', path: '/admin/customers/new', permissionModule: 'customers' },
          { id: 'cust_groups', label: 'Customer Groups', path: '/admin/customer-groups', permissionModule: 'customers' },
          { id: 'cust_slips', label: 'Credit Slips', path: '/admin/credit-due/collect', permissionModule: 'customers' },
          { id: 'cust_reminders', label: 'Reminder Logs', path: '/admin/credit-due/follow-ups', permissionModule: 'customers' },
        ],
      },
      {
        id: 'nav_suppliers',
        label: 'Suppliers',
        iconKey: 'suppliers',
        permissionModule: 'suppliers',
        children: [
          { id: 'sup_all', label: 'All Suppliers', path: '/admin/suppliers', permissionModule: 'suppliers' },
          { id: 'sup_add', label: 'Add Supplier', path: '/admin/suppliers/new', permissionModule: 'suppliers' },
          { id: 'sup_purchases', label: 'Purchases', path: '/admin/purchases', permissionModule: 'suppliers' },
          { id: 'sup_returns', label: 'Purchase Returns', path: '/admin/purchases/returns', permissionModule: 'suppliers' },
          { id: 'sup_payments', label: 'Supplier Payments', path: '/admin/suppliers/payments', permissionModule: 'suppliers' },
        ],
      },
    ],
  },
  {
    group: 'Telecom, MFS & Banking',
    items: [
      {
        id: 'nav_telecom',
        label: 'Flexiload & MFS',
        iconKey: 'telecom',
        permissionModule: 'flexiload',
        children: [
          { id: 'flx_ops', label: 'Operators', path: '/admin/flexiload/operators', permissionModule: 'flexiload' },
          { id: 'flx_comm', label: 'Operator Commissions', path: '/admin/flexiload/commissions', permissionModule: 'flexiload' },
          { id: 'flx_refills', label: 'Refill Stock (DSR)', path: '/admin/flexiload/refills', permissionModule: 'flexiload' },
          { id: 'mfs_svc', label: 'MFS Services', path: '/admin/mfs-qr/services', permissionModule: 'mfs_qr' },
          { id: 'mfs_refill', label: 'MFS Refill (Purchase)', path: '/admin/mfs-qr/refills', permissionModule: 'mfs_qr' },
          { id: 'mfs_bqr', label: 'Bangla QR & MDR', path: '/admin/mfs-qr/bangla-qr-mdr', permissionModule: 'mfs_qr' },
          { id: 'mfs_recon', label: 'Daily Sheet', path: '/admin/reports/mfs-qr', permissionModule: 'mfs_qr' },
        ],
      },
      {
        id: 'nav_banks',
        label: 'Drawers & Banks',
        iconKey: 'banks',
        permissionModule: 'drawers',
        children: [
          { id: 'drw_all', label: 'Drawers', path: '/admin/drawers', permissionModule: 'drawers' },
          { id: 'drw_check', label: 'Drawer Check', path: '/admin/drawer-checks', permissionModule: 'drawers' },
          { id: 'drw_transfer', label: 'Drawer Transfers', path: '/admin/drawer-transfers', permissionModule: 'drawers' },
          { id: 'bnk_all', label: 'All Banks', path: '/admin/banks', permissionModule: 'banks' },
          { id: 'bnk_add', label: 'Add Bank', path: '/admin/banks/new', permissionModule: 'banks' },
          { id: 'bnk_stmt', label: 'Bank Statements', path: '/admin/reports/cash-bank', permissionModule: 'banks' },
        ],
      },
    ],
  },
  {
    group: 'Branches, Accounts & Reports',
    items: [
      {
        id: 'nav_branches',
        label: 'Branches',
        iconKey: 'branches',
        permissionModule: 'branches',
        children: [
          { id: 'br_all', label: 'All Branches', path: '/admin/branches', permissionModule: 'branches' },
          { id: 'br_add', label: 'Add Branch', path: '/admin/branches/new', permissionModule: 'branches' },
          { id: 'br_products', label: 'Branch Products', path: '/admin/branches/products', permissionModule: 'branches' },
          { id: 'br_transfers', label: 'Stock Transfers', path: '/admin/stock-transfers', permissionModule: 'branches' },
        ],
      },
      {
        id: 'nav_accounts',
        label: 'Accounts',
        iconKey: 'accounts',
        permissionModule: 'accounting',
        children: [
          { id: 'acc_expenses', label: 'All Expenses', path: '/admin/expenses', permissionModule: 'accounting' },
          { id: 'acc_add_exp', label: 'Add Expense', path: '/admin/expenses/new', permissionModule: 'accounting' },
          { id: 'acc_rec_exp', label: 'Recurring Expenses', path: '/admin/expenses/recurring', permissionModule: 'accounting' },
          { id: 'acc_coa', label: 'Chart of Accounts', path: '/admin/accounting/coa', permissionModule: 'accounting' },
          { id: 'acc_journals', label: 'Journal Vouchers', path: '/admin/accounting/journals', permissionModule: 'accounting' },
          { id: 'acc_locks', label: 'Period Lock', path: '/admin/accounting/fiscal-locks', permissionModule: 'accounting' },
        ],
      },
      {
        id: 'nav_reports',
        label: 'Reports',
        iconKey: 'reports',
        permissionModule: 'accounting',
        children: [
          { id: 'rep_all', label: 'All Reports', path: '/admin/reports' },
          { id: 'rep_daily', label: 'Daily Summary', path: '/admin/reports/daily-summary' },
          { id: 'rep_sales', label: 'Sales Report', path: '/admin/reports/sales' },
          { id: 'rep_profit', label: 'Profit Report', path: '/admin/reports/profit' },
          { id: 'rep_due', label: 'Due Report', path: '/admin/reports/due' },
          { id: 'rep_due_col', label: 'Due Collection Report', path: '/admin/reports/due-collection' },
          { id: 'rep_purch', label: 'Purchase Report', path: '/admin/reports/purchases' },
          { id: 'rep_sup_due', label: 'Supplier Due Report', path: '/admin/reports/supplier-due' },
          { id: 'rep_stock', label: 'Stock Report', path: '/admin/reports/stock' },
          { id: 'rep_low_stock', label: 'Low Stock Report', path: '/admin/reports/low-stock' },
          { id: 'rep_flexiload', label: 'Flexiload Report', path: '/admin/reports/flexiload' },
          { id: 'rep_mfs_qr', label: 'MFS & QR Report', path: '/admin/reports/mfs-qr' },
          { id: 'rep_cash_bank', label: 'Cash & Bank Report', path: '/admin/reports/cash-bank' },
          { id: 'rep_drawer', label: 'Drawer Report', path: '/admin/reports/drawer' },
          { id: 'rep_expense', label: 'Expense Report', path: '/admin/reports/expense' },
          { id: 'rep_staff', label: 'Staff Report', path: '/admin/reports/staff' },
          { id: 'rep_pl', label: 'Profit & Loss', path: '/admin/reports/profit-loss' },
          { id: 'rep_bs', label: 'Balance Sheet', path: '/admin/reports/balance-sheet' },
          { id: 'rep_tb', label: 'Trial Balance', path: '/admin/reports/trial-balance' },
          { id: 'rep_daybook', label: 'Day Book', path: '/admin/reports/day-book' },
          { id: 'rep_tax', label: 'Tax Report', path: '/admin/reports/tax' },
        ],
      },
      {
        id: 'nav_users',
        label: 'Users',
        iconKey: 'users',
        permissionModule: 'staff_roles',
        children: [
          { id: 'usr_all', label: 'All Users', path: '/admin/users', permissionModule: 'staff_roles' },
          { id: 'usr_add', label: 'Add User', path: '/admin/users/new', permissionModule: 'staff_roles' },
          { id: 'usr_payroll', label: 'Salary Structure', path: '/admin/staff/payroll', permissionModule: 'staff_roles' },
          { id: 'usr_att', label: 'Attendance & Commissions', path: '/admin/reports/staff', permissionModule: 'staff_roles' },
        ],
      },
      {
        id: 'nav_roles',
        label: 'Roles',
        iconKey: 'roles',
        permissionModule: 'staff_roles',
        children: [
          { id: 'rol_all', label: 'All Roles', path: '/admin/roles', permissionModule: 'staff_roles' },
          { id: 'rol_add', label: 'Add Role', path: '/admin/roles/new', permissionModule: 'staff_roles' },
          { id: 'rol_assign', label: 'Assign Role', path: '/admin/roles/assign', permissionModule: 'staff_roles' },
        ],
      },
      {
        id: 'nav_settings',
        label: 'Settings',
        iconKey: 'settings',
        children: [
          { id: 'set_biz', label: 'Business Settings', path: '/admin/settings/business' },
          { id: 'set_sub', label: 'Subscription', path: '/admin/settings/subscription' },
          { id: 'set_app', label: 'Approvals', path: '/admin/settings/approvals' },
          { id: 'set_aud', label: 'Audit Logs', path: '/admin/settings/audit-logs' },
          { id: 'set_api', label: 'API & Backup', path: '/admin/settings/api-backup' },
        ],
      },
    ],
  },
];

export function findNavPathLabel(path: string): { parent: string; child: string } {
  for (const grp of SIDEBAR_NAVIGATION_TREE) {
    for (const item of grp.items) {
      for (const ch of item.children) {
        if (ch.path === path) {
          return { parent: item.label, child: ch.label };
        }
      }
    }
  }
  if (path.startsWith('/super-admin') || path.startsWith('/admin/super-admin')) {
    return { parent: 'Super Admin', child: 'Platform Control Plane' };
  }
  if (path === '/admin/sales') return { parent: 'POS & Billing', child: 'All Sales' };
  if (path.startsWith('/admin/sales/')) return { parent: 'POS & Billing', child: 'Sale Details' };
  if (path === '/admin/pos/shift' || path === '/admin/pos/open-close' || path === '/admin/settings/shift-close') {
    return { parent: 'POS & Billing', child: 'Opening & Closing' };
  }
  if (path === '/admin/staff/payroll') return { parent: 'Users', child: 'Salary Structure' };
  if (path === '/admin/purchases/new') return { parent: 'Suppliers', child: 'New Stock Purchase' };
  if (path.startsWith('/admin/purchases/')) return { parent: 'Suppliers', child: 'Purchase Details' };
  if (path.endsWith('/edit') && path.startsWith('/admin/branches/')) {
    return { parent: 'Branches', child: 'Edit Branch' };
  }
  if (path.startsWith('/admin/branches/')) return { parent: 'Branches', child: 'Branch Details' };
  if (path.startsWith('/admin/customers/')) return { parent: 'Customers', child: 'Customer Profile' };
  if (path.startsWith('/admin/suppliers/')) return { parent: 'Suppliers', child: 'Supplier Profile' };
  if (path.startsWith('/admin/products/')) return { parent: 'Products', child: 'Product Details' };
  if (path.startsWith('/admin/users/')) return { parent: 'Users', child: 'User Profile' };
  return { parent: 'Workspace', child: 'Overview' };
}
