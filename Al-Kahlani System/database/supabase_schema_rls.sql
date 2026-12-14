-- ============================================================================
-- Al-Kahlani Accounting ERP — Supabase PostgreSQL + Auth + RLS Schema
-- Offline-First Multi-Tenant SaaS Synchronization & Branch Join Key Engine
-- Tenant Isolation via user_id / tenant_id + Platform Super Admin Overrides
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 0. Identity & Security Helpers (Tenant Isolation + Platform Admin)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.platform_admins (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  auth_uid TEXT UNIQUE,
  email TEXT UNIQUE NOT NULL,
  phone TEXT DEFAULT '',
  full_name TEXT NOT NULL DEFAULT 'Platform Owner',
  role TEXT NOT NULL DEFAULT 'super_admin',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.platform_admins (id, email, phone, full_name, role, is_active)
VALUES (
  'platform-owner-1',
  'mstfyahmed737@gmail.com',
  '737216610',
  'مصطفى احمد سيف عبده',
  'super_admin',
  TRUE
)
ON CONFLICT (email) DO NOTHING;

CREATE OR REPLACE FUNCTION public.current_merchant_user_id()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.sub', true), ''),
    auth.uid()::text,
    ''
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT LOWER(
    COALESCE(
      NULLIF(current_setting('request.jwt.claim.email', true), ''),
      NULLIF((auth.jwt() ->> 'email'), ''),
      ''
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_phone()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT RIGHT(
    REGEXP_REPLACE(
      COALESCE(
        NULLIF(current_setting('request.jwt.claim.phone', true), ''),
        NULLIF((auth.jwt() ->> 'phone'), ''),
        ''
      ),
      '[^0-9]',
      '',
      'g'
    ),
    9
  );
$$;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.is_active = TRUE
      AND (
        (pa.auth_uid IS NOT NULL AND pa.auth_uid <> '' AND pa.auth_uid = public.current_merchant_user_id())
        OR (pa.email IS NOT NULL AND LOWER(pa.email) = public.current_user_email() AND public.current_user_email() <> '')
        OR (
          pa.phone IS NOT NULL
          AND pa.phone <> ''
          AND public.current_user_phone() <> ''
          AND RIGHT(REGEXP_REPLACE(pa.phone, '[^0-9]', '', 'g'), 9) = public.current_user_phone()
        )
      )
  );
$$;

CREATE TABLE IF NOT EXISTS public.branch_devices (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  auth_uid TEXT UNIQUE NOT NULL,
  staff_user_id TEXT NOT NULL DEFAULT '',
  device_label TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_branch_devices_auth_uid ON public.branch_devices (auth_uid);
CREATE INDEX IF NOT EXISTS idx_branch_devices_tenant ON public.branch_devices (tenant_id, branch_id);

CREATE OR REPLACE FUNCTION public.set_server_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := public.current_merchant_user_id();
  v_tenant TEXT := '';
BEGIN
  IF v_uid = '' THEN
    RETURN '';
  END IF;

  SELECT bd.tenant_id
  INTO v_tenant
  FROM public.branch_devices bd
  WHERE bd.auth_uid = v_uid
    AND bd.is_active = TRUE
    AND bd.tenant_id <> ''
  ORDER BY bd.updated_at DESC
  LIMIT 1;

  IF COALESCE(v_tenant, '') <> '' THEN
    RETURN v_tenant;
  END IF;

  SELECT u.tenant_id
  INTO v_tenant
  FROM public.users u
  WHERE (u.auth_uid = v_uid OR u.id = v_uid OR u.user_id = v_uid)
    AND u.is_active = 1
    AND u.tenant_id <> ''
  ORDER BY CASE WHEN u.role = 'admin' THEN 0 ELSE 1 END, u.updated_at DESC
  LIMIT 1;

  RETURN COALESCE(NULLIF(v_tenant, ''), v_uid);
END;
$$;

ALTER TABLE public.branch_devices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS branch_devices_select_policy ON public.branch_devices;
CREATE POLICY branch_devices_select_policy ON public.branch_devices
  FOR SELECT USING (
    public.is_platform_admin()
    OR auth_uid = public.current_merchant_user_id()
    OR (tenant_id <> '' AND tenant_id = public.current_tenant_id())
  );
DROP POLICY IF EXISTS branch_devices_manage_policy ON public.branch_devices;
CREATE POLICY branch_devices_manage_policy ON public.branch_devices
  FOR ALL USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- ============================================================================
-- 1. Subscriptions & Tenant Governance
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  office_name TEXT NOT NULL DEFAULT '',
  owner_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT '+967',
  plan TEXT NOT NULL DEFAULT 'annual',
  max_branches INTEGER NOT NULL DEFAULT 3,
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT NOT NULL DEFAULT '',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sub_select_policy ON public.subscriptions;
CREATE POLICY sub_select_policy ON public.subscriptions
  FOR SELECT USING (
    public.is_platform_admin()
    OR user_id = public.current_merchant_user_id()
    OR (tenant_id <> '' AND tenant_id = public.current_tenant_id())
  );

DROP POLICY IF EXISTS sub_insert_policy ON public.subscriptions;
CREATE POLICY sub_insert_policy ON public.subscriptions
  FOR INSERT WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS sub_update_policy ON public.subscriptions;
CREATE POLICY sub_update_policy ON public.subscriptions
  FOR UPDATE USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS sub_delete_policy ON public.subscriptions;
CREATE POLICY sub_delete_policy ON public.subscriptions
  FOR DELETE USING (public.is_platform_admin());

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_admins_self ON public.platform_admins;
CREATE POLICY platform_admins_self ON public.platform_admins
  FOR SELECT USING (
    public.is_platform_admin()
    OR LOWER(email) = public.current_user_email()
    OR (
      phone <> ''
      AND public.current_user_phone() <> ''
      AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 9) = public.current_user_phone()
    )
    OR auth_uid = public.current_merchant_user_id()
  );

-- ============================================================================
-- 2. Core Identity & Organization Tables (Safe NOT NULL Defaults)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  auth_uid TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  username TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT '+967',
  phone TEXT,
  email TEXT NOT NULL DEFAULT '',
  employee_number TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'owner',
  role_id TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.branches (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  branch_prefix TEXT NOT NULL DEFAULT 'B1',
  branch_join_key TEXT UNIQUE,
  one_time_join_token TEXT,
  doc_number_range_start INTEGER NOT NULL DEFAULT 1000,
  doc_number_range_end INTEGER NOT NULL DEFAULT 199999,
  name TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  is_main BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.warehouses (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.cashboxes (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  opening_balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.roles (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  base_role TEXT NOT NULL DEFAULT 'trusted',
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.employees (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  role_id TEXT NOT NULL DEFAULT '',
  employee_number TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ============================================================================
-- 3. Commercial, Parties, Inventory & Ledger Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.customers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  next_payment_due_date TEXT,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  balance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  cost_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.product_ledger (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  warehouse_id TEXT NOT NULL DEFAULT '',
  item_id TEXT NOT NULL DEFAULT '',
  movement_type TEXT NOT NULL DEFAULT 'sale',
  reference_number TEXT NOT NULL DEFAULT '',
  qty_in NUMERIC(18, 3) NOT NULL DEFAULT 0,
  qty_out NUMERIC(18, 3) NOT NULL DEFAULT 0,
  balance_after NUMERIC(18, 3) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  invoice_number TEXT NOT NULL DEFAULT '',
  invoice_type TEXT NOT NULL DEFAULT 'sale',
  party_id TEXT NOT NULL DEFAULT '',
  party_name TEXT NOT NULL DEFAULT '',
  net_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.returns (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  invoice_number TEXT NOT NULL DEFAULT '',
  return_type TEXT NOT NULL DEFAULT 'sale_return',
  party_id TEXT NOT NULL DEFAULT '',
  party_name TEXT NOT NULL DEFAULT '',
  net_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  voucher_number TEXT NOT NULL DEFAULT '',
  voucher_type TEXT NOT NULL DEFAULT 'general_expense',
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ============================================================================
-- 4. Multi-Branch Transfers, Reconciliations, Approvals & Shift Closings
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  transfer_number TEXT NOT NULL DEFAULT '',
  from_branch_id TEXT NOT NULL DEFAULT '',
  to_branch_id TEXT NOT NULL DEFAULT '',
  item_id TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(18, 3) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.cash_transfers (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  transfer_number TEXT NOT NULL DEFAULT '',
  from_branch_id TEXT NOT NULL DEFAULT '',
  to_branch_id TEXT NOT NULL DEFAULT '',
  from_cashbox_id TEXT NOT NULL DEFAULT '',
  to_cashbox_id TEXT NOT NULL DEFAULT '',
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.transfer_reconciliations (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  reconciliation_number TEXT NOT NULL DEFAULT '',
  transfer_kind TEXT NOT NULL DEFAULT 'stock',
  transfer_id TEXT NOT NULL DEFAULT '',
  expected_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
  actual_value NUMERIC(18, 2) NOT NULL DEFAULT 0,
  discrepancy NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'reconciled',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.branch_approvals (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  target_branch_id TEXT NOT NULL DEFAULT '',
  request_number TEXT NOT NULL DEFAULT '',
  request_type TEXT NOT NULL DEFAULT 'discount_override',
  reference_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.daily_shift_closings (
  id TEXT PRIMARY KEY,
  global_id UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  cashbox_id TEXT NOT NULL DEFAULT '',
  shift_number TEXT NOT NULL DEFAULT '',
  expected_cash NUMERIC(18, 2) NOT NULL DEFAULT 0,
  actual_cash NUMERIC(18, 2) NOT NULL DEFAULT 0,
  variance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'closed',
  sync_flag INTEGER NOT NULL DEFAULT 1,
  last_sync_time BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ============================================================================
-- 5. Safe Schema Evolution for Existing Installations (Idempotent ALTER)
-- ============================================================================

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS branch_prefix TEXT NOT NULL DEFAULT 'B1',
  ADD COLUMN IF NOT EXISTS branch_join_key TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS one_time_join_token TEXT,
  ADD COLUMN IF NOT EXISTS doc_number_range_start INTEGER NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS doc_number_range_end INTEGER NOT NULL DEFAULT 199999;

CREATE UNIQUE INDEX IF NOT EXISTS idx_branches_one_time_join_token
  ON public.branches (one_time_join_token)
  WHERE one_time_join_token IS NOT NULL AND one_time_join_token <> '';

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS auth_uid TEXT NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS password_hash TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_users_auth_uid ON public.users (auth_uid);
CREATE INDEX IF NOT EXISTS idx_users_username_lower ON public.users (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON public.users (LOWER(email));
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.warehouses ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.cashboxes ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS daily_expense_limit NUMERIC(18, 2);
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS next_payment_due_date TEXT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS suspended_at TEXT;
ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.inventory_items ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.product_ledger ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.returns ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_transfers ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.cash_transfers ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.transfer_reconciliations ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.branch_approvals ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.daily_shift_closings ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT '';

-- ============================================================================
-- 6. Differential Pull Indexes + Server Timestamps + Multi-Tenant RLS
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'users', 'branches', 'warehouses', 'cashboxes', 'roles', 'employees',
    'customers', 'suppliers', 'inventory_items', 'product_ledger',
    'invoices', 'returns', 'expenses',
    'stock_transfers', 'cash_transfers', 'transfer_reconciliations',
    'branch_approvals', 'daily_shift_closings'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_user_updated ON public.%I (user_id, updated_at);', tbl, tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_tenant_updated ON public.%I (tenant_id, updated_at);', tbl, tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_user_sync_time ON public.%I (user_id, last_sync_time);', tbl, tbl);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE INSERT OR UPDATE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.set_server_updated_at();',
      tbl, tbl
    );
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);

    EXECUTE format('DROP POLICY IF EXISTS tenant_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_select_%I ON public.%I FOR SELECT USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_insert_%I ON public.%I FOR INSERT WITH CHECK (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_update_%I ON public.%I FOR UPDATE USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      ) WITH CHECK (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_delete_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_delete_%I ON public.%I FOR DELETE USING (
        public.is_platform_admin()
        OR user_id = public.current_merchant_user_id()
        OR (tenant_id <> '''' AND tenant_id = public.current_tenant_id())
      );',
      tbl, tbl
    );
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at BEFORE INSERT OR UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_server_updated_at();

DROP TRIGGER IF EXISTS trg_branch_devices_updated_at ON public.branch_devices;
CREATE TRIGGER trg_branch_devices_updated_at BEFORE INSERT OR UPDATE ON public.branch_devices
  FOR EACH ROW EXECUTE FUNCTION public.set_server_updated_at();

-- ============================================================================
-- 7. Secure Branch Onboarding, Device Auth Binding & Multi-Device Cloud Login
-- ============================================================================

CREATE OR REPLACE FUNCTION public.bind_branch_device_session(
  p_join_key TEXT,
  p_device_label TEXT DEFAULT '',
  p_staff_user_id TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid TEXT := public.current_merchant_user_id();
  v_raw TEXT := TRIM(COALESCE(p_join_key, ''));
  v_key_upper TEXT := UPPER(v_raw);
  v_key_lower TEXT := LOWER(v_raw);
  v_branch public.branches%ROWTYPE;
  v_tenant TEXT := '';
BEGIN
  IF v_uid = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'يتطلب ربط الجهاز جلسة مصادقة سحابية صالحة.');
  END IF;
  IF v_raw = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'مفتاح ربط الفرع مطلوب.');
  END IF;

  SELECT *
  INTO v_branch
  FROM public.branches b
  WHERE (
    TRIM(COALESCE(b.branch_join_key, '')) <> ''
    AND UPPER(TRIM(b.branch_join_key)) = v_key_upper
  )
  OR (
    TRIM(COALESCE(b.one_time_join_token, '')) <> ''
    AND LOWER(TRIM(b.one_time_join_token)) = v_key_lower
  )
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'مفتاح ربط الفرع غير صحيح أو غير موجود.');
  END IF;

  IF v_branch.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'هذا الفرع موقوف حالياً.');
  END IF;

  v_tenant := COALESCE(NULLIF(v_branch.tenant_id, ''), v_branch.user_id);

  INSERT INTO public.branch_devices (
    id, tenant_id, branch_id, auth_uid, staff_user_id, device_label, is_active, created_at, updated_at
  )
  VALUES (
    gen_random_uuid()::text,
    v_tenant,
    v_branch.id,
    v_uid,
    COALESCE(p_staff_user_id, ''),
    COALESCE(p_device_label, ''),
    TRUE,
    NOW(),
    NOW()
  )
  ON CONFLICT (auth_uid) DO UPDATE SET
    tenant_id = EXCLUDED.tenant_id,
    branch_id = EXCLUDED.branch_id,
    staff_user_id = CASE WHEN EXCLUDED.staff_user_id <> '' THEN EXCLUDED.staff_user_id ELSE public.branch_devices.staff_user_id END,
    device_label = CASE WHEN EXCLUDED.device_label <> '' THEN EXCLUDED.device_label ELSE public.branch_devices.device_label END,
    is_active = TRUE,
    updated_at = NOW();

  RETURN jsonb_build_object(
    'ok', TRUE,
    'tenant_id', v_tenant,
    'branch_id', v_branch.id,
    'bound_uid', v_uid
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bind_branch_device_session(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bind_branch_device_session(TEXT, TEXT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.verify_and_join_branch(p_join_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw TEXT := TRIM(COALESCE(p_join_key, ''));
  v_key_upper TEXT := UPPER(v_raw);
  v_key_lower TEXT := LOWER(v_raw);
  v_uid TEXT := public.current_merchant_user_id();
  v_branch public.branches%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_has_sub BOOLEAN := FALSE;
  v_used_one_time BOOLEAN := FALSE;
  v_today TEXT := TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD');
  v_tenant TEXT := '';
BEGIN
  IF v_raw = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'يرجى إدخال رمز الدخول المؤقت أو مفتاح ربط الفرع.');
  END IF;

  SELECT *
  INTO v_branch
  FROM public.branches b
  WHERE (
    TRIM(COALESCE(b.one_time_join_token, '')) <> ''
    AND LOWER(TRIM(b.one_time_join_token)) = v_key_lower
  )
  OR (
    TRIM(COALESCE(b.branch_join_key, '')) <> ''
    AND UPPER(TRIM(b.branch_join_key)) = v_key_upper
  )
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'مفتاح ربط الفرع أو الرمز المؤقت غير صحيح أو منتهي الاستخدام.');
  END IF;

  IF v_branch.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'هذا الفرع موقوف حالياً من قِبل مدير الشركة.');
  END IF;

  v_tenant := COALESCE(NULLIF(v_branch.tenant_id, ''), v_branch.user_id);

  SELECT *
  INTO v_sub
  FROM public.subscriptions s
  WHERE (
    (v_tenant <> '' AND s.tenant_id = v_tenant)
    OR (v_branch.user_id <> '' AND s.user_id = v_branch.user_id)
  )
  ORDER BY s.updated_at DESC
  LIMIT 1;

  v_has_sub := FOUND;

  IF v_has_sub THEN
    IF v_sub.status <> 'active' THEN
      RETURN jsonb_build_object('ok', FALSE, 'error', 'اشتراك الشركة موقوف أو غير مفعّل حالياً.');
    END IF;
    IF v_sub.end_date <> '' AND v_sub.end_date < v_today THEN
      RETURN jsonb_build_object('ok', FALSE, 'error', 'انتهت صلاحية اشتراك الشركة بتاريخ ' || v_sub.end_date || '.');
    END IF;
  END IF;

  v_used_one_time := (
    TRIM(COALESCE(v_branch.one_time_join_token, '')) <> ''
    AND LOWER(TRIM(v_branch.one_time_join_token)) = v_key_lower
  );

  IF v_uid <> '' AND v_tenant <> '' THEN
    INSERT INTO public.branch_devices (
      id, tenant_id, branch_id, auth_uid, is_active, created_at, updated_at
    )
    VALUES (
      gen_random_uuid()::text, v_tenant, v_branch.id, v_uid, TRUE, NOW(), NOW()
    )
    ON CONFLICT (auth_uid) DO UPDATE SET
      tenant_id = EXCLUDED.tenant_id,
      branch_id = EXCLUDED.branch_id,
      is_active = TRUE,
      updated_at = NOW();
  END IF;

  IF v_used_one_time THEN
    UPDATE public.branches
    SET
      one_time_join_token = NULL,
      updated_at = NOW(),
      payload_json = (COALESCE(payload_json, '{}'::jsonb) - 'oneTimeJoinToken' - 'oneTimeJoinTokenCreatedAt')
    WHERE id = v_branch.id;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'used_one_time', v_used_one_time,
    'bound_uid', NULLIF(v_uid, ''),
    'tenant_id', v_tenant,
    'user_id', v_branch.user_id,
    'company', jsonb_build_object(
      'companyName', COALESCE(NULLIF(v_sub.office_name, ''), NULLIF(v_branch.name, ''), 'مؤسسة الكحلاني'),
      'phone', COALESCE(NULLIF(v_sub.phone, ''), v_branch.phone, '')
    ),
    'branch', (COALESCE(v_branch.payload_json, '{}'::jsonb) - 'oneTimeJoinToken' - 'oneTimeJoinTokenCreatedAt') || jsonb_build_object(
      'id', v_branch.id,
      'globalId', v_branch.global_id,
      'tenantId', v_tenant,
      'userId', v_branch.user_id,
      'code', v_branch.code,
      'branchPrefix', v_branch.branch_prefix,
      'branchJoinKey', v_branch.branch_join_key,
      'docNumberRangeStart', v_branch.doc_number_range_start,
      'docNumberRangeEnd', v_branch.doc_number_range_end,
      'name', v_branch.name,
      'address', v_branch.address,
      'phone', v_branch.phone,
      'isMain', v_branch.is_main,
      'isActive', v_branch.is_active
    ),
    'subscription', CASE WHEN v_has_sub THEN to_jsonb(v_sub) ELSE NULL END,
    'branches', COALESCE((
      SELECT jsonb_agg(COALESCE(b2.payload_json, to_jsonb(b2)) - 'oneTimeJoinToken' - 'oneTimeJoinTokenCreatedAt')
      FROM public.branches b2
      WHERE (v_branch.tenant_id <> '' AND b2.tenant_id = v_branch.tenant_id)
         OR (v_branch.user_id <> '' AND b2.user_id = v_branch.user_id)
    ), '[]'::jsonb),
    'warehouses', COALESCE((
      SELECT jsonb_agg(COALESCE(w.payload_json, to_jsonb(w)))
      FROM public.warehouses w
      WHERE ((v_branch.tenant_id <> '' AND w.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND w.user_id = v_branch.user_id))
        AND (w.branch_id = v_branch.id OR w.branch_id = '')
    ), '[]'::jsonb),
    'cashboxes', COALESCE((
      SELECT jsonb_agg(COALESCE(cb.payload_json, to_jsonb(cb)))
      FROM public.cashboxes cb
      WHERE ((v_branch.tenant_id <> '' AND cb.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND cb.user_id = v_branch.user_id))
        AND (cb.branch_id = v_branch.id OR cb.branch_id = '')
    ), '[]'::jsonb),
    'customers', COALESCE((
      SELECT jsonb_agg(COALESCE(c.payload_json, to_jsonb(c)))
      FROM public.customers c
      WHERE ((v_branch.tenant_id <> '' AND c.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND c.user_id = v_branch.user_id))
        AND (c.branch_id = v_branch.id OR c.branch_id = '')
    ), '[]'::jsonb),
    'suppliers', COALESCE((
      SELECT jsonb_agg(COALESCE(sp.payload_json, to_jsonb(sp)))
      FROM public.suppliers sp
      WHERE ((v_branch.tenant_id <> '' AND sp.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND sp.user_id = v_branch.user_id))
        AND (sp.branch_id = v_branch.id OR sp.branch_id = '')
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(COALESCE(it.payload_json, to_jsonb(it)))
      FROM public.inventory_items it
      WHERE ((v_branch.tenant_id <> '' AND it.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND it.user_id = v_branch.user_id))
        AND (it.branch_id = v_branch.id OR it.branch_id = '')
    ), '[]'::jsonb),
    'roles', COALESCE((
      SELECT jsonb_agg(COALESCE(r.payload_json, to_jsonb(r)))
      FROM public.roles r
      WHERE (v_branch.tenant_id <> '' AND r.tenant_id = v_branch.tenant_id)
         OR (v_branch.user_id <> '' AND r.user_id = v_branch.user_id)
    ), '[]'::jsonb),
    'employees', COALESCE((
      SELECT jsonb_agg(
        COALESCE(e.payload_json, to_jsonb(e))
        - ARRAY['password', 'passwordHash', 'password_hash', 'pin', 'pinHash']
      )
      FROM public.employees e
      WHERE ((v_branch.tenant_id <> '' AND e.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND e.user_id = v_branch.user_id))
        AND (e.branch_id = v_branch.id OR e.branch_id = '')
    ), '[]'::jsonb),
    'users', COALESCE((
      SELECT jsonb_agg(
        (COALESCE(u.payload_json, to_jsonb(u)) - ARRAY['password', 'pin', 'pinHash'])
        || CASE WHEN COALESCE(u.password_hash, '') <> '' THEN jsonb_build_object('passwordHash', u.password_hash) ELSE '{}'::jsonb END
      )
      FROM public.users u
      WHERE ((v_branch.tenant_id <> '' AND u.tenant_id = v_branch.tenant_id)
          OR (v_branch.user_id <> '' AND u.user_id = v_branch.user_id))
        AND (u.branch_id = v_branch.id OR u.role = 'admin' OR u.branch_id = '')
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_and_join_branch(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_and_join_branch(TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.verify_cloud_user_login(
  p_identifier TEXT,
  p_password_hash TEXT,
  p_phone_digits TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw TEXT := TRIM(COALESCE(p_identifier, ''));
  v_lower TEXT := LOWER(v_raw);
  v_digits TEXT := REGEXP_REPLACE(COALESCE(NULLIF(p_phone_digits, ''), v_raw), '[^0-9]', '', 'g');
  v_digits_tail TEXT := RIGHT(v_digits, 9);
  v_uid TEXT := public.current_merchant_user_id();
  v_user public.users%ROWTYPE;
  v_branch public.branches%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_has_sub BOOLEAN := FALSE;
  v_tenant TEXT := '';
  v_user_hash TEXT := '';
  v_today TEXT := TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD');
BEGIN
  IF v_raw = '' OR COALESCE(p_password_hash, '') = '' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'يرجى إدخال اسم المستخدم/الهاتف/البريد وكلمة المرور.');
  END IF;

  SELECT u.*
  INTO v_user
  FROM public.users u
  WHERE (
    LOWER(TRIM(COALESCE(u.email, ''))) = v_lower
    OR LOWER(TRIM(COALESCE(u.username, ''))) = v_lower
    OR LOWER(TRIM(COALESCE(u.full_name, ''))) = v_lower
    OR LOWER(TRIM(COALESCE(u.employee_number, ''))) = v_lower
    OR (
      v_digits <> ''
      AND (
        REGEXP_REPLACE(COALESCE(u.phone, ''), '[^0-9]', '', 'g') = v_digits
        OR (
          LENGTH(v_digits_tail) >= 7
          AND LENGTH(REGEXP_REPLACE(COALESCE(u.phone, ''), '[^0-9]', '', 'g')) >= 7
          AND RIGHT(REGEXP_REPLACE(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = v_digits_tail
        )
        OR (
          LENGTH(v_digits_tail) >= 7
          AND RIGHT(REGEXP_REPLACE(COALESCE(u.country_code, '') || COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 9) = v_digits_tail
        )
      )
    )
  )
  ORDER BY CASE WHEN COALESCE(NULLIF(u.password_hash, ''), NULLIF((u.payload_json ->> 'passwordHash'), ''), '') = p_password_hash THEN 0 ELSE 1 END,
           CASE WHEN LOWER(TRIM(COALESCE(u.email, ''))) = v_lower THEN 0 ELSE 1 END,
           CASE WHEN u.is_active = 1 THEN 0 ELSE 1 END,
           u.updated_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'not_found', 'error', 'اسم المستخدم أو كلمة المرور غير صحيحة.');
  END IF;

  IF v_user.is_active <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'هذا الحساب موقوف حالياً من قِبل الإدارة.');
  END IF;

  v_user_hash := COALESCE(
    NULLIF(v_user.password_hash, ''),
    NULLIF((v_user.payload_json ->> 'passwordHash'), ''),
    ''
  );

  IF v_user_hash = '' THEN
    IF COALESCE(v_user.email, '') <> '' THEN
      RETURN jsonb_build_object(
        'ok', FALSE,
        'code', 'auth_fallback',
        'fallback_email', v_user.email,
        'error', 'جاري التحقق عبر بريد الحساب.'
      );
    END IF;
    RETURN jsonb_build_object('ok', FALSE, 'error', 'اسم المستخدم أو كلمة المرور غير صحيحة.');
  END IF;

  IF v_user_hash <> p_password_hash THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'اسم المستخدم أو كلمة المرور غير صحيحة.');
  END IF;

  v_tenant := COALESCE(NULLIF(v_user.tenant_id, ''), v_user.user_id, v_user.id);

  SELECT *
  INTO v_branch
  FROM public.branches b
  WHERE (b.id = v_user.branch_id AND (b.tenant_id = v_tenant OR b.user_id = v_user.user_id))
     OR (b.tenant_id = v_tenant OR b.user_id = v_user.user_id)
  ORDER BY CASE WHEN b.id = v_user.branch_id THEN 0 ELSE 1 END, b.is_main DESC
  LIMIT 1;

  IF v_user.role <> 'admin' AND FOUND AND v_branch.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'الفرع التابع له هذا المستخدم موقوف حالياً.');
  END IF;

  SELECT *
  INTO v_sub
  FROM public.subscriptions s
  WHERE (v_tenant <> '' AND s.tenant_id = v_tenant)
     OR (v_user.user_id <> '' AND s.user_id = v_user.user_id)
  ORDER BY s.updated_at DESC
  LIMIT 1;
  v_has_sub := FOUND;

  IF v_has_sub AND v_sub.status <> 'active' AND v_user.role <> 'admin' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'اشتراك المؤسسة موقوف حالياً.');
  END IF;
  IF v_has_sub AND v_sub.end_date <> '' AND v_sub.end_date < v_today AND v_user.role <> 'admin' THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'انتهت صلاحية اشتراك المؤسسة بتاريخ ' || v_sub.end_date || '.');
  END IF;

  IF v_uid <> '' AND v_tenant <> '' THEN
    INSERT INTO public.branch_devices (
      id, tenant_id, branch_id, auth_uid, staff_user_id, device_label, is_active, created_at, updated_at
    )
    VALUES (
      gen_random_uuid()::text, v_tenant, COALESCE(NULLIF(v_user.branch_id, ''), v_branch.id, ''), v_uid, v_user.id, 'cloud-login', TRUE, NOW(), NOW()
    )
    ON CONFLICT (auth_uid) DO UPDATE SET
      tenant_id = EXCLUDED.tenant_id,
      branch_id = EXCLUDED.branch_id,
      staff_user_id = EXCLUDED.staff_user_id,
      is_active = TRUE,
      updated_at = NOW();
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'tenant_id', v_tenant,
    'user_id', COALESCE(NULLIF(v_user.user_id, ''), v_tenant),
    'branch_id', COALESCE(NULLIF(v_user.branch_id, ''), v_branch.id, ''),
    'bound_uid', NULLIF(v_uid, ''),
    'company', jsonb_build_object(
      'companyName', COALESCE(NULLIF(v_sub.office_name, ''), NULLIF(v_branch.name, ''), 'مؤسسة الكحلاني'),
      'phone', COALESCE(NULLIF(v_sub.phone, ''), v_user.phone, '')
    ),
    'user', (COALESCE(v_user.payload_json, to_jsonb(v_user)) - ARRAY['password', 'pin', 'pinHash'])
      || jsonb_build_object(
        'id', v_user.id,
        'globalId', v_user.global_id,
        'tenantId', v_tenant,
        'userId', COALESCE(NULLIF(v_user.user_id, ''), v_tenant),
        'branchId', COALESCE(NULLIF(v_user.branch_id, ''), v_branch.id, ''),
        'fullName', v_user.full_name,
        'username', v_user.username,
        'phone', v_user.phone,
        'countryCode', v_user.country_code,
        'email', v_user.email,
        'role', v_user.role,
        'roleId', v_user.role_id,
        'isActive', (v_user.is_active = 1),
        'passwordHash', v_user_hash
      ),
    'branch', CASE WHEN v_branch.id IS NOT NULL THEN (
      COALESCE(v_branch.payload_json, to_jsonb(v_branch)) - 'oneTimeJoinToken' - 'oneTimeJoinTokenCreatedAt'
    ) ELSE NULL END,
    'subscription', CASE WHEN v_has_sub THEN to_jsonb(v_sub) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_cloud_user_login(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_cloud_user_login(TEXT, TEXT, TEXT) TO anon, authenticated;
