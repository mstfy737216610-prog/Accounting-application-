CREATE TABLE employeesalse (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    employee_number TEXT UNIQUE,
    name TEXT,
    phone_number TEXT,
    password TEXT,
    role_id TEXT,
    is_active INTEGER,
    created_at TEXT,
    updated_at TEXT,
    employee_id TEXT,
    branch_id TEXT,
    sync_flag INTEGER,
    global_id TEXT UNIQUE,
    last_sync_time TEXT,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )

CREATE TABLE product_categories (
        id TEXT PRIMARY KEY,
        name TEXT,
        user_id TEXT,
        created_at TEXT,
        updated_at TEXT,
        sync_flag INTEGER,
        global_id TEXT UNIQUE,
        last_sync_time INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      )

CREATE TABLE product_units (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    user_id TEXT,                  
    name TEXT NOT NULL,
    abbreviation TEXT,
    conversion_factor REAL NOT NULL,
    selling_price REAL,  
    created_at TEXT,
    updated_at TEXT,
    sync_flag INTEGER DEFAULT 0,
    global_id TEXT UNIQUE,
    last_sync_time INTEGER,
    FOREIGN KEY(product_id) REFERENCES inventory_items(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

CREATE TABLE employee_salaries (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      month_year TEXT NOT NULL,
      base_salary REAL NOT NULL,
      total_paid REAL DEFAULT 0.0,
      is_fully_paid INTEGER DEFAULT 0,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
      FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE promotions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    discount_value REAL NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    sync_flag INTEGER DEFAULT 0,
    global_id TEXT,
    last_sync_time INTEGER
)

CREATE TABLE inventory_counts (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      system_quantity REAL NOT NULL,
      actual_quantity REAL NOT NULL,
      difference_qty REAL NOT NULL,
      employee_id TEXT,
      count_date TEXT NOT NULL,
      notes TEXT,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES inventory_items (id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE store_info (
        id INTEGER PRIMARY KEY,
        name TEXT,
        phone TEXT,
        address TEXT,
        logo_path TEXT,
        updated_at TEXT
      )

CREATE TABLE users (
        id TEXT PRIMARY KEY,
        full_name TEXT,
        phone_number TEXT UNIQUE,
        country_code TEXT,
        password TEXT,
        created_at TEXT,
        updated_at TEXT,
        global_id TEXT UNIQUE,
        last_sync_time TEXT,
        breachmach INTEGER,
        branch_id TEXT,
        role TEXT,
        FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE SET NULL
      )

CREATE TABLE product_ledger (
        id TEXT PRIMARY KEY,
        local_id INTEGER UNIQUE,
        product_id TEXT NOT NULL,
        movement_type TEXT NOT NULL,
        quantity REAL NOT NULL,
        pack_code TEXT,
        pack_qty REAL,
        unit_id TEXT,
        price REAL,
        total_amount REAL,
        invoice_id TEXT,
        branch_id TEXT,
        user_id TEXT,
        movement_date TEXT,
        notes TEXT,
        created_at TEXT,
        updated_at TEXT,
        sync_flag INTEGER DEFAULT 0,
        global_id TEXT,
        last_sync_time INTEGER,
        FOREIGN KEY (product_id) REFERENCES inventory_items (id) ON DELETE CASCADE,
        FOREIGN KEY (unit_id) REFERENCES product_units (id) ON DELETE SET NULL,
        FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE SET NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      )

CREATE TABLE employee_attendance (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT,
      work_hours REAL DEFAULT 0.0,
      status TEXT,
      notes TEXT,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
      FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE employees (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    employee_number TEXT UNIQUE,
    name TEXT,
    phone_number TEXT,
    password TEXT,
    role_id TEXT,
    is_active INTEGER,
    created_at TEXT,
    updated_at TEXT,
    employee_id TEXT,
    branch_id TEXT,
    sync_flag INTEGER,
    global_id TEXT UNIQUE,
    last_sync_time TEXT,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )

CREATE TABLE branch_budgets (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      period_type TEXT NOT NULL,
      budget_limit REAL NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE operation_item (
        id TEXT PRIMARY KEY,
        mach REAL
      )

CREATE TABLE roles (
        id TEXT PRIMARY KEY,
        name TEXT,
        permissions TEXT,
        user_id TEXT,
        created_at TEXT,
        updated_at TEXT,
        sync_flag INTEGER,
        global_id TEXT UNIQUE,
        last_sync_time INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      )

CREATE TABLE invoices (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    invoice_number TEXT UNIQUE,
    customer_id TEXT,
    customer_name TEXT,
    customer_phone TEXT,
    type TEXT,
    invoice_date TEXT,
    total_amount REAL,
    paid_amount REAL,
    remaining_amount REAL,
    notes TEXT,
    items TEXT,
    created_at TEXT,
    updated_at TEXT,
    employee_id TEXT,
    employeename TEXT,
    sync_flag INTEGER,
    global_id TEXT UNIQUE,
    last_sync_time INTEGER,
    subtotal REAL,
    discount REAL,
    tax REAL,
    paymentStatus TEXT,
    currency_id TEXT,
    payment_method TEXT DEFAULT 'cash',
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL
  )

CREATE TABLE price_lists (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      custom_price REAL NOT NULL,
      is_active INTEGER DEFAULT 1,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES inventory_items (id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE currencies (
        id TEXT PRIMARY KEY,
        name TEXT,
        symbol TEXT,
        is_base INTEGER,
        exchange_rate REAL,
        fraction_name TEXT,
        user_id TEXT,
        created_at TEXT,
        updated_at TEXT,
        sync_flag INTEGER,
        global_id TEXT UNIQUE,
        last_sync_time INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      )

CREATE TABLE transfer_reconciliations (
      id TEXT PRIMARY KEY,
      transfer_id TEXT NOT NULL,
      received_quantity REAL NOT NULL,
      damaged_quantity REAL DEFAULT 0.0,
      status TEXT NOT NULL,
      receiver_employee_id TEXT,
      received_at TEXT,
      notes TEXT,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (transfer_id) REFERENCES stock_transfers (id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE customers (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        name TEXT,
        phone_number TEXT,
        balance REAL,
        debt_limit REAL DEFAULT 5000,
        is_active INTEGER,
        notes TEXT,
        created_at TEXT,
        updated_at TEXT,
        employee_id TEXT,
        sync_flag INTEGER,
        global_id TEXT UNIQUE,
        last_sync_time INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      )

CREATE TABLE accont (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    notes TEXT,
    amount REAL,
    amounthm REAL,
    accont_date TEXT,
    employee_id TEXT,
    customer_id TEXT,
    created_at TEXT,
    updated_at TEXT,
    sync_flag INTEGER,
    global_id TEXT UNIQUE,
    last_sync_time INTEGER,
    currency_id TEXT,
    payment_method TEXT DEFAULT 'cash',
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )

CREATE TABLE retarn_invoices (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    return_number TEXT UNIQUE,
    customer_id TEXT,
    type TEXT,
    return_date TEXT,
    reason TEXT,
    subtotal REAL,
    discount REAL,
    tax REAL,
    paid_amount REAL,
    remaining_amount REAL,
    total_amount REAL,
    payment_status TEXT,
    notes TEXT,
    items TEXT,
    created_at TEXT,
    updated_at TEXT,
    employee_id TEXT,
    sync_flag INTEGER DEFAULT 0,
    global_id TEXT UNIQUE,
    last_sync_time INTEGER,
    currency_id TEXT,
    payment_method TEXT DEFAULT 'cash',
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL
  )
P

CREATE TABLE branch_approvals (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      requested_by_employee_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT,
      status TEXT DEFAULT 'PENDING',
      approved_by_user_id TEXT,
      rejection_reason TEXT,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE CASCADE,
      FOREIGN KEY (requested_by_employee_id) REFERENCES employees (id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE promotion_products (
    id TEXT PRIMARY KEY,
    promotion_id TEXT NOT NULL,
    product_id TEXT NOT NULL,
    last_sync_time INTEGER,
    FOREIGN KEY (promotion_id) REFERENCES promotions (id) ON DELETE CASCADE
)

CREATE TABLE expenses (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    title TEXT,
    description TEXT,
    amount REAL,
    expense_date TEXT,
    category TEXT,
    employee_id TEXT,
    created_at TEXT,
    updated_at TEXT,
    sync_flag INTEGER,
    global_id TEXT UNIQUE,
    last_sync_time INTEGER,
    currency_id TEXT,
    payment_method TEXT DEFAULT 'cash',
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )

CREATE TABLE suppliers (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        name TEXT,
        phone_number TEXT,
        address TEXT,
        notes TEXT,
        balance REAL,
        is_active INTEGER,
        created_at TEXT,
        updated_at TEXT,
        employee_id TEXT,
        sync_flag INTEGER,
        global_id TEXT UNIQUE,
        last_sync_time INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      )

CREATE TABLE daily_shift_closings (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      opening_balance REAL DEFAULT 0.0,
      system_cash REAL NOT NULL,
      actual_cash REAL NOT NULL,
      cash_difference REAL DEFAULT 0.0,
      closing_date TEXT NOT NULL,
      notes TEXT,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE CASCADE,
      FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE operation (
        id TEXT PRIMARY KEY,
        operation_type TEXT
      )

CREATE TABLE moven_money (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    inside REAL,
    outside REAL,
    notes TEXT,
    created_at TEXT,
    updated_at TEXT,
    employee_id TEXT,
    currency_id TEXT,
    type_move TEXT,
    payment_method TEXT DEFAULT 'cash',
    sync_flag INTEGER,
    global_id TEXT UNIQUE,
    last_sync_time INTEGER
  )

CREATE TABLE branches (
        id TEXT PRIMARY KEY,
        name TEXT,
        address TEXT,
        phone_number TEXT,
        user_id TEXT,
        created_at TEXT,
        updated_at TEXT,
        sync_flag INTEGER,
        global_id TEXT UNIQUE,
        last_sync_time INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      )

CREATE TABLE stock_transfers (
      id TEXT PRIMARY KEY,
      from_branch_id TEXT NOT NULL,
      to_branch_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      quantity REAL NOT NULL,
      transfer_date TEXT NOT NULL,
      notes TEXT,
      employee_id TEXT,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (from_branch_id) REFERENCES branches (id) ON DELETE SET NULL,
      FOREIGN KEY (to_branch_id) REFERENCES branches (id) ON DELETE SET NULL,
      FOREIGN KEY (product_id) REFERENCES inventory_items (id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

CREATE TABLE cash_transfers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    from_box_id TEXT NOT NULL,
    to_box_id TEXT NOT NULL,
    amount REAL NOT NULL,
    currency_id TEXT NOT NULL,
    exchange_rate REAL DEFAULT 1.0,
    transfer_date TEXT NOT NULL,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    sync_flag INTEGER DEFAULT 0,
    global_id TEXT,
    last_sync_time INTEGER
)

CREATE TABLE employee_salary_payments (
      id TEXT PRIMARY KEY,
      salary_id TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_date TEXT NOT NULL,
      notes TEXT,
      currency_id TEXT,
      user_id TEXT,
      created_at TEXT,
      updated_at TEXT,
      sync_flag INTEGER DEFAULT 0,
      global_id TEXT UNIQUE,
      last_sync_time INTEGER,
      FOREIGN KEY (salary_id) REFERENCES employee_salaries (id) ON DELETE CASCADE,
      FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
      FOREIGN KEY (branch_id) REFERENCES branches (id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )

