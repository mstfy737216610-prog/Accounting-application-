-- ============================================================================
-- Al-Kahlani Accounting — Pesticides ERP System (v1.0)
-- Relational Database Schema (PostgreSQL 15+ / compatible with MySQL 8+ with minor syntax notes)
-- Location: نظام الكحلاني/database/schema.sql
-- ============================================================================

-- 1. الفروع (Branches)
CREATE TABLE IF NOT EXISTS branches (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  city VARCHAR(100),
  phone VARCHAR(40),
  address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. المستخدمون والصلاحيات (Users & Roles)
-- الصلاحيات الأربع: admin (مدير عام), branch_manager (مدير فرع), trusted (موثوق), junior (مبتدئ)
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL, -- bcrypt hash in production
  full_name VARCHAR(150) NOT NULL,
  role VARCHAR(24) NOT NULL CHECK (role IN ('admin', 'branch_manager', 'trusted', 'junior')),
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  phone VARCHAR(40),
  whatsapp_number VARCHAR(40),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. المناطق الجغرافية (Regions)
CREATE TABLE IF NOT EXISTS regions (
  id VARCHAR(64) PRIMARY KEY,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  name VARCHAR(120) NOT NULL,
  description TEXT
);

-- 4. مجموعات العملاء (Customer Groups)
CREATE TABLE IF NOT EXISTS customer_groups (
  id VARCHAR(64) PRIMARY KEY,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  name VARCHAR(120) NOT NULL,
  description TEXT
);

-- 5. العملاء (Customers)
CREATE TABLE IF NOT EXISTS customers (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(40) NOT NULL,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  name VARCHAR(160) NOT NULL,
  phone VARCHAR(40),
  region_id VARCHAR(64) REFERENCES regions(id),
  group_id VARCHAR(64) REFERENCES customer_groups(id),
  debt_limit NUMERIC(14, 2) DEFAULT 0,
  grace_period_days INTEGER DEFAULT 60,
  opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  current_balance NUMERIC(14, 2) NOT NULL DEFAULT 0, -- موجب = مدين (عليه)
  last_payment_date DATE,
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (branch_id, code)
);

-- 6. الموردون (Suppliers)
CREATE TABLE IF NOT EXISTS suppliers (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(40) NOT NULL,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  name VARCHAR(160) NOT NULL,
  phone VARCHAR(40),
  city VARCHAR(100),
  opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  current_balance NUMERIC(14, 2) NOT NULL DEFAULT 0, -- موجب = دائن (له)
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (branch_id, code)
);

-- 7. المخازن (Warehouses)
CREATE TABLE IF NOT EXISTS warehouses (
  id VARCHAR(64) PRIMARY KEY,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  name VARCHAR(120) NOT NULL,
  location VARCHAR(200),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE
);

-- 8. مجموعات الأصناف المميزة (Special Item Groups — الشروط الذكية)
CREATE TABLE IF NOT EXISTS special_item_groups (
  id VARCHAR(64) PRIMARY KEY,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  name VARCHAR(140) NOT NULL,
  description TEXT,
  grace_period_days INTEGER, -- NULL = الشرط معطل
  max_debt_limit NUMERIC(14, 2) -- NULL = الشرط معطل
);

-- 9. الأصناف / المبيدات (Products)
CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(40) NOT NULL,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  name VARCHAR(180) NOT NULL,
  active_ingredient VARCHAR(180),
  item_type VARCHAR(40) NOT NULL, -- فطري، حشري، عشبي، سائل...
  unit VARCHAR(32) NOT NULL, -- لتر، كيلوغرام، عبوة، كرتون، كيس
  cost_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(14, 2) NOT NULL DEFAULT 0,
  min_sell_price NUMERIC(14, 2),
  reorder_level NUMERIC(14, 3) NOT NULL DEFAULT 0,
  expiry_date DATE,
  is_special BOOLEAN NOT NULL DEFAULT FALSE,
  special_group_id VARCHAR(64) REFERENCES special_item_groups(id),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (branch_id, code)
);

-- 10. أرصدة المخزون لكل مخزن (Warehouse Stock)
CREATE TABLE IF NOT EXISTS warehouse_stock (
  warehouse_id VARCHAR(64) NOT NULL REFERENCES warehouses(id),
  product_id VARCHAR(64) NOT NULL REFERENCES products(id),
  quantity NUMERIC(14, 3) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (warehouse_id, product_id)
);

-- 11. شجرة الحسابات (Chart of Accounts)
CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(24) NOT NULL CHECK (category IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  parent_id VARCHAR(64) REFERENCES chart_of_accounts(id),
  branch_id VARCHAR(64) REFERENCES branches(id), -- NULL = حساب عام لكل الفروع
  balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_system BOOLEAN NOT NULL DEFAULT FALSE
);

-- 12. الصناديق والخزائن (Cashboxes)
CREATE TABLE IF NOT EXISTS cashboxes (
  id VARCHAR(64) PRIMARY KEY,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  name VARCHAR(120) NOT NULL,
  opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE
);

-- 13. الميزانيات التقديرية (Budgets)
CREATE TABLE IF NOT EXISTS budgets (
  id VARCHAR(64) PRIMARY KEY,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  account_id VARCHAR(64) NOT NULL REFERENCES chart_of_accounts(id),
  fiscal_year INTEGER NOT NULL,
  planned_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  UNIQUE (branch_id, account_id, fiscal_year)
);

-- 14. القيود اليومية والمستندات (Journal Entries / Invoices & Vouchers Header)
CREATE TABLE IF NOT EXISTS journal_entries (
  id VARCHAR(64) PRIMARY KEY,
  doc_number VARCHAR(64) NOT NULL,
  entry_date DATE NOT NULL,
  description TEXT,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  warehouse_id VARCHAR(64) REFERENCES warehouses(id),
  cashbox_id VARCHAR(64) REFERENCES cashboxes(id),
  user_id VARCHAR(64) NOT NULL REFERENCES users(id),
  customer_id VARCHAR(64) REFERENCES customers(id),
  supplier_id VARCHAR(64) REFERENCES suppliers(id),
  entry_type VARCHAR(32) NOT NULL CHECK (
    entry_type IN ('sale', 'purchase', 'sale_return', 'purchase_return', 'receipt', 'payment', 'expense', 'salary', 'bank_deposit', 'bank_withdrawal')
  ),
  payment_method VARCHAR(16) CHECK (payment_method IN ('cash', 'credit')),
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 15. تفاصيل القيد (Journal Details)
CREATE TABLE IF NOT EXISTS journal_details (
  id VARCHAR(64) PRIMARY KEY,
  entry_id VARCHAR(64) NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id VARCHAR(64) REFERENCES chart_of_accounts(id),
  product_id VARCHAR(64) REFERENCES products(id),
  quantity NUMERIC(14, 3) DEFAULT 0,
  unit_price NUMERIC(14, 2) DEFAULT 0,
  cost_price NUMERIC(14, 2) DEFAULT 0,
  debit NUMERIC(14, 2) NOT NULL DEFAULT 0,
  credit NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_special BOOLEAN NOT NULL DEFAULT FALSE,
  override_applied BOOLEAN NOT NULL DEFAULT FALSE,
  override_reason TEXT
);

-- 16. حركات المخزون (Inventory Movements)
CREATE TABLE IF NOT EXISTS inventory_movements (
  id VARCHAR(64) PRIMARY KEY,
  branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  warehouse_id VARCHAR(64) NOT NULL REFERENCES warehouses(id),
  product_id VARCHAR(64) NOT NULL REFERENCES products(id),
  movement_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  direction VARCHAR(10) NOT NULL CHECK (direction IN ('in', 'out')),
  quantity NUMERIC(14, 3) NOT NULL,
  reference_entry_id VARCHAR(64) REFERENCES journal_entries(id),
  notes TEXT
);

-- 17. التحويلات المخزنية بين الفروع (Stock Transfers)
CREATE TABLE IF NOT EXISTS stock_transfers (
  id VARCHAR(64) PRIMARY KEY,
  transfer_number VARCHAR(64) NOT NULL UNIQUE,
  transfer_date DATE NOT NULL,
  from_branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  from_warehouse_id VARCHAR(64) NOT NULL REFERENCES warehouses(id),
  to_branch_id VARCHAR(64) NOT NULL REFERENCES branches(id),
  to_warehouse_id VARCHAR(64) NOT NULL REFERENCES warehouses(id),
  product_id VARCHAR(64) NOT NULL REFERENCES products(id),
  quantity NUMERIC(14, 3) NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('pending', 'received', 'cancelled')),
  created_by_user_id VARCHAR(64) NOT NULL REFERENCES users(id),
  received_by_user_id VARCHAR(64) REFERENCES users(id),
  received_at TIMESTAMP,
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 18. التنبيهات الذكية (Alerts)
CREATE TABLE IF NOT EXISTS alerts (
  id VARCHAR(64) PRIMARY KEY,
  branch_id VARCHAR(64) REFERENCES branches(id),
  alert_type VARCHAR(32) NOT NULL CHECK (alert_type IN ('overdue_debt', 'low_stock', 'role_override', 'subscription_expiring')),
  user_id VARCHAR(64) REFERENCES users(id),
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 19. سجل التدقيق المحمي (Immutable Audit Log — يمنع الحذف أو التعديل)
CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  branch_id VARCHAR(64) REFERENCES branches(id),
  user_id VARCHAR(64) NOT NULL,
  user_name VARCHAR(150) NOT NULL,
  user_role VARCHAR(24) NOT NULL,
  action VARCHAR(32) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(64) NOT NULL,
  entity_label VARCHAR(180) NOT NULL,
  old_value TEXT,
  new_value TEXT,
  notes TEXT
);

-- 20. اشتراكات وتراخيص المكاتب العميلة (Client Offices Subscriptions)
CREATE TABLE IF NOT EXISTS subscriptions (
  id VARCHAR(64) PRIMARY KEY,
  license_key VARCHAR(40) NOT NULL UNIQUE,
  office_name VARCHAR(180) NOT NULL,
  owner_name VARCHAR(150) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  city VARCHAR(100),
  plan VARCHAR(20) NOT NULL CHECK (plan IN ('annual', 'semi_annual', 'monthly', 'trial')),
  max_branches INTEGER NOT NULL DEFAULT 1,
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('active', 'suspended', 'expired')),
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 21. إعدادات مالك النظام والتحصيل (Owner Subscription Settings)
CREATE TABLE IF NOT EXISTS owner_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  brand_name_ar VARCHAR(180) NOT NULL,
  brand_name_en VARCHAR(180) NOT NULL,
  owner_name VARCHAR(150) NOT NULL,
  owner_phone VARCHAR(40) NOT NULL,
  owner_whatsapp VARCHAR(40) NOT NULL,
  payment_account_name VARCHAR(160) NOT NULL,
  payment_account_number VARCHAR(100) NOT NULL,
  payment_bank_or_wallet VARCHAR(160) NOT NULL,
  default_annual_price NUMERIC(14, 2) NOT NULL DEFAULT 1200,
  default_semi_annual_price NUMERIC(14, 2) NOT NULL DEFAULT 700,
  default_monthly_price NUMERIC(14, 2) NOT NULL DEFAULT 150,
  renewal_reminder_days INTEGER NOT NULL DEFAULT 7,
  support_email VARCHAR(160),
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- فهارس لتحسين الأداء والاستعلامات حسب الفرع والتاريخ
CREATE INDEX IF NOT EXISTS idx_customers_branch_region ON customers(branch_id, region_id);
CREATE INDEX IF NOT EXISTS idx_products_branch ON products(branch_id);
CREATE INDEX IF NOT EXISTS idx_journal_branch_date ON journal_entries(branch_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_audit_branch_time ON audit_logs(branch_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status_end ON subscriptions(status, end_date);
