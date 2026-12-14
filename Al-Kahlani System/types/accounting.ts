export type UserRole = 'admin' | 'branch_manager' | 'trusted' | 'junior';

export type NavSection =
  | 'dashboard'
  | 'sales'
  | 'purchases'
  | 'sales_return'
  | 'purchases_return'
  | 'vouchers'
  | 'warehouses'
  | 'transfers'
  | 'warehouse_entries'
  | 'inventory'
  | 'parties'
  | 'regions'
  | 'accounting'
  | 'reports'
  | 'customer_map'
  | 'finance_hub'
  | 'operations_hub'
  | 'workspace_hub'
  | 'admin'
  | 'sync_merge'
  | 'subscriptions'
  | 'settings';

export interface DeepLinkTarget {
  nav: NavSection;
  branchId?: string | 'all';
  tab?: string;
  recordId?: string;
  overdueOnly?: boolean;
  lowStockOnly?: boolean;
  nonce: number;
}

export interface GeoLocation {
  lat: number;
  lng: number;
  label?: string;
  placeId?: string;
  updatedAt: string;
}

export type ViewMode = 'form' | 'datasheet';

export type SyncFlag = 0 | 1 | 2; // 0 = unsynced, 1 = synced, 2 = deleted

export interface SyncEntityMetadata {
  globalId?: string;
  syncFlag?: SyncFlag;
  createdAt?: string;
  updatedAt?: string;
  lastSyncTime?: number;
  userId?: string;
  branchId?: string;
}

export interface Branch {
  id: string;
  globalId?: string;
  tenantId?: string;
  code: string;
  numericCode?: string;
  shortPrefix?: string;
  branchPrefix?: string;
  branchJoinKey?: string;
  oneTimeJoinToken?: string;
  oneTimeJoinTokenCreatedAt?: string;
  name: string;
  city: string;
  phone: string;
  phoneSecondary?: string;
  address: string;
  email?: string;
  taxNumber?: string;
  headerSubtitle?: string;
  logoDataUrl?: string;
  docNumberRangeStart?: number;
  docNumberRangeEnd?: number;
  isMain?: boolean;
  isActive: boolean;
  location?: GeoLocation | null;
  coverageRadiusKm?: number;
  /** جدول الدوام الرسمي الافتراضي للفرع (يحدده مدير النظام) */
  workSchedule?: WorkScheduleConfig;
  /** سقف الصرف اليومي للمصروفات العامة للفرع (null/undefined = بدون سقف) */
  dailyExpenseLimit?: number | null;
  userId?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface UserPermissions {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canEditInvoicePrices?: boolean;
  canDeleteInvoiceLines?: boolean;
  canManageWarehouses?: boolean;
  canManageItems?: boolean;
  canManageAttendance?: boolean;
  canManageBackups?: boolean;
  canViewAuditLogs: boolean;
  canViewAllBranches: boolean;
  canManageAccounts: boolean;
  canManageCashboxes: boolean;
  canManageOpeningBalances: boolean;
  canManageRegions: boolean;
  canManageSettings: boolean;
  canSendMessages: boolean;
  canExportReports: boolean;
  canApproveDiscounts: boolean;
  canApproveExpenseLimits?: boolean;
  // Granular screen access permissions (per-user & per-branch)
  canAccessSales?: boolean;
  canAccessPurchases?: boolean;
  canAccessReturns?: boolean;
  canAccessVouchers?: boolean;
  canAccessInventory?: boolean;
  canAccessParties?: boolean;
  canAccessRegions?: boolean;
  canAccessAccounting?: boolean;
  canAccessReports?: boolean;
  canAccessWarehouses?: boolean;
  canAccessOperations?: boolean;
  canAccessSettings?: boolean;
}

export interface BranchRoleAssignment {
  branchId: string;
  role: UserRole;
  customRoleId?: string;
  permissions: UserPermissions;
  maxDiscountPercent?: number;
  maxInvoiceAmount?: number | null;
  canViewCostPrice?: boolean;
  canPrintDocuments?: boolean;
  canTransferStock?: boolean;
  canPostLedgerTransferOpening?: boolean;
  restrictToAssignedCustomers?: boolean;
  assignedCustomerIds?: string[];
  isActive: boolean;
}

export interface CustomRoleTemplate {
  id: string;
  code: string;
  name: string;
  description?: string;
  baseRole: UserRole;
  color: string;
  permissions: UserPermissions;
  maxDiscountPercent: number;
  maxInvoiceAmount: number | null;
  canViewCostPrice: boolean;
  canPrintDocuments: boolean;
  canTransferStock: boolean;
  canPostLedgerTransferOpening: boolean;
  isSystem?: boolean;
}

export interface UserAccount {
  id: string;
  globalId?: string;
  tenantId?: string;
  userId?: string;
  authUid?: string;
  username: string;
  password: string;
  passwordHash?: string;
  fullName: string;
  employeeNumber?: string;
  countryCode?: string;
  email?: string;
  role: UserRole;
  roleId?: string;
  branchId: string;
  phone: string;
  isActive: boolean;
  isPlatformOwner?: boolean;
  permissions?: Partial<UserPermissions>;
  /** صلاحيات وأدوار متقدمة مستقلة لكل فرع يُسمح للمستخدم بالدخول إليه */
  branchAssignments?: Record<string, BranchRoleAssignment>;
  customRoleId?: string;
  maxDiscountPercent?: number;
  maxInvoiceAmount?: number | null;
  canViewCostPrice?: boolean;
  canPrintDocuments?: boolean;
  canTransferStock?: boolean;
  canPostLedgerTransferOpening?: boolean;
  restrictToAssignedCustomers?: boolean;
  assignedCustomerIds?: string[];
  notes?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface Region {
  id: string;
  branchId: string;
  code?: string;
  name: string;
  description?: string;
  supervisor?: string;
  centerLat?: number;
  centerLng?: number;
}

export interface CustomerGroup {
  id: string;
  branchId: string;
  code?: string;
  shortPrefix?: string;
  name: string;
  description?: string;
  defaultDiscountPercent?: number;
  defaultCreditLimit?: number;
  color?: string;
}

/** أصل الحساب: زبون/حساب جديد (بدون رصيد افتتاحي) أو نقل حساب من الدفاتر القديمة (برصيد افتتاحي مرحّل) */
export type AccountOrigin = 'new_account' | 'ledger_transfer';

export interface Customer {
  id: string;
  globalId?: string;
  userId?: string;
  code: string;
  branchId: string;
  name: string;
  farmName?: string;
  phone: string;
  regionId: string;
  groupId: string;
  accountOrigin?: AccountOrigin;
  ledgerBookRef?: string;
  ledgerTransferDate?: string;
  currencyCode?: string;
  openingBalance: number;
  balance: number; // Positive = customer owes us (debt / مدين)
  creditLimit?: number;
  lastPaymentDate: string | null; // ISO YYYY-MM-DD
  nextPaymentDueDate?: string | null; // ISO YYYY-MM-DD
  isSuspended?: boolean;
  suspendedAt?: string | null;
  suspendedReason?: string;
  notes?: string;
  location?: GeoLocation | null;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface Supplier {
  id: string;
  globalId?: string;
  userId?: string;
  code: string;
  branchId: string;
  name: string;
  phone: string;
  city: string;
  accountOrigin?: AccountOrigin;
  ledgerBookRef?: string;
  ledgerTransferDate?: string;
  currencyCode?: string;
  openingBalance: number;
  balance: number; // Positive = we owe supplier (دائن)
  notes?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface Warehouse {
  id: string;
  globalId?: string;
  tenantId?: string;
  userId?: string;
  branchId: string;
  name: string;
  location: string;
  isPrimary: boolean;
  syncFlag?: SyncFlag;
  createdAt?: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface SpecialItemGroup {
  id: string;
  branchId: string;
  name: string;
  description?: string;
  gracePeriodDays: number | null; // e.g., 90 days; null = condition disabled
  maxDebtLimit: number | null; // e.g., 1000 SAR; null = condition disabled
}

export type ItemUnit = 'لتر' | 'كيلوغرام' | 'عبوة' | 'كرتون' | 'كيس' | (string & {});
export type ItemType = 'فطري' | 'حشري' | 'عشبي' | 'سائل' | 'عناكبي' | 'سماد ورقي' | 'بذور' | (string & {});

export interface ItemExtraUnit {
  id: string;
  unitName: string;
  barcode?: string;
  packFactor: number; // عدد الوحدات الأساسية داخل هذه العبوة
  sellPrice: number;
  minPrice?: number;
  maxPrice?: number;
}

export interface InventoryItem {
  id: string;
  globalId?: string;
  userId?: string;
  code: string;
  barcode?: string;
  branchId: string;
  name: string;
  activeIngredient?: string;
  unit: ItemUnit;
  itemType: ItemType;
  costPrice: number;
  sellPrice: number;
  minSellPrice?: number;
  maxSellPrice?: number;
  reorderLevel: number;
  expiryDate?: string; // ISO YYYY-MM-DD
  specialGroupId: string | null;
  extraUnits?: ItemExtraUnit[];
  stockByWarehouse: Record<string, number>;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export type InvoiceType = 'sale' | 'purchase' | 'sale_return' | 'purchase_return';
export type PaymentMethod = 'cash' | 'credit';

export interface InvoiceLine {
  id: string;
  itemId: string;
  itemName: string;
  unit: ItemUnit;
  quantity: number;
  quantityInBaseUnit?: number;
  unitPrice: number;
  costPrice: number;
  lineTotal: number;
  isSpecial: boolean;
  specialGroupId: string | null;
  specialGroupName?: string;
  overrideApplied?: boolean;
  overrideReason?: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  type: InvoiceType;
  branchId: string;
  warehouseId: string;
  date: string; // ISO YYYY-MM-DD
  partyId: string; // customerId or supplierId (or 'cash_customer')
  partyName: string;
  regionId?: string;
  paymentMethod: PaymentMethod;
  cashboxId?: string;
  lines: InvoiceLine[];
  subtotal: number;
  discount: number;
  netTotal: number;
  totalCost: number;
  notes?: string;
  createdByUserId: string;
  createdByName: string;
  createdByRole: UserRole;
  createdAt: string;
  // Offline-First Sync & Audit Trail Versioning
  globalId?: string;
  userId?: string;
  syncFlag?: SyncFlag;
  lastSyncTime?: number;
  uuid?: string;
  updatedAt?: string;
  version?: number;
  isSynced?: boolean;
  syncedAt?: string;
  isModifiedAfterSync?: boolean;
  isDeletedAfterSync?: boolean;
  frozenForReview?: boolean;
}

export type VoucherType =
  | 'receipt_customer'
  | 'payment_supplier'
  | 'salary_payment'
  | 'general_expense'
  | 'bank_deposit'
  | 'bank_withdrawal';

export interface Voucher {
  id: string;
  voucherNumber: string;
  type: VoucherType;
  branchId: string;
  date: string; // ISO YYYY-MM-DD
  cashboxId: string;
  accountId: string;
  partyId?: string;
  partyName?: string;
  amount: number;
  direction: 'in' | 'out';
  reference?: string;
  notes: string;
  /** تنظيم المصروفات والخرج (Expense Control) */
  expenseCategoryId?: string;
  expenseCategoryName?: string;
  recipientName?: string;
  approvedByAdmin?: boolean;
  approvedByName?: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  // Offline-First Sync & Audit Trail Versioning
  globalId?: string;
  userId?: string;
  syncFlag?: SyncFlag;
  lastSyncTime?: number;
  uuid?: string;
  updatedAt?: string;
  version?: number;
  isSynced?: boolean;
  syncedAt?: string;
  isModifiedAfterSync?: boolean;
  isDeletedAfterSync?: boolean;
  frozenForReview?: boolean;
}

export type TransferStatus = 'pending' | 'received' | 'cancelled';

export interface StockTransfer {
  id: string;
  globalId?: string;
  userId?: string;
  branchId?: string;
  transferNumber: string;
  date: string;
  fromBranchId: string;
  fromWarehouseId: string;
  toBranchId: string;
  toWarehouseId: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: ItemUnit;
  itemType: ItemType;
  costPrice: number;
  sellPrice: number;
  quantity: number;
  status: TransferStatus;
  notes?: string;
  createdByUserId: string;
  createdByName: string;
  receivedByUserId?: string;
  receivedByName?: string;
  receivedAt?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export type WarehouseEntryKind =
  | 'main_inbound'      // إدخال / توريد مباشر إلى المخزن الرئيسي (استيراد / مصنع / مورد)
  | 'opening_balance'   // رصيد افتتاحي للمخزن
  | 'branch_dispatch'   // توريد وصرف من المخزن الرئيسي إلى فرع
  | 'adjustment_in';    // تسوية جردية بالزيادة

export type WarehouseEntryStatus = 'posted' | 'in_transit' | 'cancelled';

export interface WarehouseEntryLine {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: ItemUnit;
  itemType: ItemType;
  quantity: number;
  unitCost: number;
  sellPrice: number;
  lineTotal: number;
  batchNumber?: string;
  expiryDate?: string;
}

export interface WarehouseEntry {
  id: string;
  entryNumber: string;
  kind: WarehouseEntryKind;
  status: WarehouseEntryStatus;
  date: string;
  sourceName: string;           // المورد / الميناء / المخزن الرئيسي
  sourceBranchId?: string;
  sourceWarehouseId?: string;
  targetBranchId: string;
  targetWarehouseId: string;
  referenceDoc?: string;        // رقم البيان الجمركي / فاتورة المورد / أمر التوريد
  driverName?: string;          // اسم السائق / الناقل
  driverPhone?: string;
  lines: WarehouseEntryLine[];
  totalQuantity: number;
  totalValue: number;
  notes?: string;
  createdByUserId: string;
  createdByName: string;
  receivedByName?: string;
  receivedAt?: string;
  createdAt: string;
}

export interface CustomerTransfer {
  id: string;
  transferNumber: string;
  date: string;
  customerId: string;
  customerName: string;
  fromBranchId: string;
  toBranchId: string;
  transferredBalance: number;
  notes?: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
}

export type AccountCategory = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

export interface Account {
  id: string;
  code: string;
  name: string;
  category: AccountCategory;
  parentId: string | null;
  branchId: string | null; // null = global account visible to all branches
  balance: number;
  isSystem?: boolean;
}

export interface Cashbox {
  id: string;
  globalId?: string;
  tenantId?: string;
  userId?: string;
  branchId: string;
  name: string;
  openingBalance: number;
  balance: number;
  countedBalance?: number;
  lastClosedDate?: string | null; // ISO YYYY-MM-DD
  lastClosedMonth?: string | null; // YYYY-MM
  closingNotes?: string;
  isPrimary: boolean;
  syncFlag?: SyncFlag;
  createdAt?: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface Budget {
  id: string;
  branchId: string;
  accountId: string;
  fiscalYear: number;
  plannedAmount: number;
  notes?: string;
}

export type AuditAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'override'
  | 'transfer'
  | 'receive'
  | 'login'
  | 'logout'
  | 'login_failed'
  | 'restore'
  | 'subscription';

export type SubscriptionPlan = 'annual' | 'semi_annual' | 'monthly' | 'trial';
export type SubscriptionStatus = 'active' | 'suspended' | 'expired';

export interface ClientSubscription {
  id: string;
  tenantId?: string;
  licenseKey: string;
  officeName: string;
  ownerName: string;
  phone: string;
  city: string;
  plan: SubscriptionPlan;
  maxBranches: number;
  amount: number;
  isPaid: boolean;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: SubscriptionStatus;
  notes?: string;
  createdAt: string;
}

export interface CurrencyRate {
  id: string;
  code: string; // e.g., SAR, USD, YER
  name: string;
  symbol: string;
  rateToBase: number; // 1 unit = rateToBase local currency
  isBase: boolean;
  updatedAt: string;
}

export type RemittanceStatus = 'pending' | 'received' | 'cancelled';

export interface Remittance {
  id: string;
  branchId: string;
  transferNumber: string;
  date: string;
  direction: 'in' | 'out';
  company: string; // الكريمي / النجم / الامتياز / الراجحي
  senderName: string;
  receiverName: string;
  phone?: string;
  currencyCode: string;
  amount: number;
  exchangeRate: number;
  localAmount: number;
  commission: number;
  status: RemittanceStatus;
  notes?: string;
  createdByName: string;
  createdAt: string;
}

export type CheckStatus = 'pending' | 'cleared' | 'bounced';

export interface BankCheck {
  id: string;
  branchId: string;
  checkNumber: string;
  direction: 'in' | 'out';
  bankName: string;
  partyName: string;
  issueDate: string;
  dueDate: string;
  amount: number;
  status: CheckStatus;
  notes?: string;
  createdAt: string;
}

export interface QuoteLine {
  id: string;
  itemId: string;
  itemName: string;
  unit: ItemUnit;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  lineTotal: number;
}

export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'converted';

export interface PriceQuote {
  id: string;
  quoteNumber: string;
  branchId: string;
  date: string;
  validUntil: string;
  customerId: string;
  customerName: string;
  lines: QuoteLine[];
  subtotal: number;
  discount: number;
  netTotal: number;
  status: QuoteStatus;
  convertedInvoiceNumber?: string;
  notes?: string;
  createdByName: string;
  createdAt: string;
}

export interface EmployeeRecord {
  id: string;
  globalId?: string;
  userId?: string;
  branchId: string;
  code: string;
  employeeNumber?: string;
  roleId?: string;
  fullName: string;
  jobTitle: string;
  phone: string;
  baseSalary: number;
  allowances: number;
  deductions: number;
  lastPaidMonth?: string; // YYYY-MM
  /** جدول دوام مخصص للموظف (إن وجد يتجاوز جدول الفرع) */
  workSchedule?: Partial<WorkScheduleConfig>;
  isActive: boolean;
  syncFlag?: SyncFlag;
  createdAt?: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export type ReminderPriority = 'high' | 'medium' | 'low';

export interface ReminderNote {
  id: string;
  branchId: string;
  title: string;
  body: string;
  dueDate: string;
  priority: ReminderPriority;
  customerId?: string;
  customerName?: string;
  isDone: boolean;
  createdByName: string;
  createdAt: string;
}

export interface TradeNetworkPartner {
  id: string;
  branchId: string;
  networkCode: string;
  partnerName: string;
  role: 'agent' | 'merchant' | 'distributor';
  phone: string;
  city: string;
  creditCeiling: number;
  currentBalance: number;
  authorizedReceivers: string;
  status: 'connected' | 'pending' | 'paused';
  notes?: string;
  createdAt: string;
}

export interface FieldChangeDiff {
  field: string;
  before: string;
  after: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  branchId: string | null;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: AuditAction;
  entityType: string;
  entityId: string;
  entityLabel: string;
  oldValue: string | null;
  newValue: string | null;
  notes?: string;
  /** True when System Admin adds/edits/deletes data inside a branch so branch users see transparent Before/After notice */
  isAdminOverride?: boolean;
  fieldChanges?: FieldChangeDiff[];
  targetNav?: NavSection;
  targetTab?: string;
  targetRecordId?: string;
  acknowledgedByUserIds?: string[];
}

export type TickerLevel = 'info' | 'warning' | 'urgent';

export interface TickerAnnouncement {
  id: string;
  text: string;
  level: TickerLevel;
  branchId: string | 'all';
  isActive: boolean;
  createdByName: string;
  createdAt: string;
}

export interface CustomerMessageLog {
  id: string;
  branchId: string;
  customerId: string;
  customerName: string;
  phone: string;
  channel: 'sms' | 'whatsapp';
  mode: 'auto' | 'manual';
  body: string;
  createdAt: string;
  sentByName: string;
}

export interface OpeningBalanceRecord {
  id: string;
  kind: 'customer' | 'supplier' | 'currency_account' | 'item';
  branchId: string;
  date: string;
  entityId: string;
  entityName: string;
  warehouseId?: string;
  warehouseName?: string;
  quantity?: number;
  unitCost?: number;
  amount: number;
  sourceKind?: AccountOrigin;
  ledgerBookRef?: string;
  currencyCode?: string;
  notes?: string;
  createdByName: string;
  createdAt: string;
}

export type NumberingYearFormat = 'YYYY' | 'YY' | 'none';
export type NumberingSeparator = '-' | '/' | '.' | '';

export interface DocNumberingRule {
  prefix: string;
  includeBranchCode: boolean;
  includeGroupCode?: boolean;
  yearFormat: NumberingYearFormat;
  includeMonth?: boolean;
  separator: NumberingSeparator;
  padLength: number;
  startAt: number;
  resetYearly?: boolean;
  branchStartOverrides?: Record<string, number>;
}

export type NumberingDocKey =
  | 'customer'
  | 'supplier'
  | 'sale'
  | 'purchase'
  | 'sale_return'
  | 'purchase_return'
  | 'receipt_customer'
  | 'payment_supplier'
  | 'salary_payment'
  | 'general_expense'
  | 'bank_deposit'
  | 'bank_withdrawal'
  | 'stock_transfer'
  | 'customer_transfer';

export interface SmartNumberingConfig {
  presetId?: string;
  branchCodePrefix: string;
  branchCodePad: number;
  branchSeparator: NumberingSeparator;
  groupCodePrefix: string;
  groupCodePad: number;
  includeBranchInGroupCode: boolean;
  useShortBranchSegment: boolean;
  customer: DocNumberingRule;
  supplier: DocNumberingRule;
  sale: DocNumberingRule;
  purchase: DocNumberingRule;
  sale_return: DocNumberingRule;
  purchase_return: DocNumberingRule;
  receipt_customer: DocNumberingRule;
  payment_supplier: DocNumberingRule;
  salary_payment: DocNumberingRule;
  general_expense: DocNumberingRule;
  bank_deposit: DocNumberingRule;
  bank_withdrawal: DocNumberingRule;
  stock_transfer: DocNumberingRule;
  customer_transfer: DocNumberingRule;
}

export interface AlertScheduleSettings {
  ownerWhatsApp: string;
  openAlertsOnStartup: boolean;
  enableCashboxDeficitAlert: boolean;
  enableUnclosedDailyAlert: boolean;
  enableUnclosedMonthlyAlert: boolean;
  enableOverdueCustomerAlert: boolean;
  morningReportTime: string; // HH:mm e.g. 08:30
  dailyClosingTime: string; // HH:mm e.g. 21:00
  monthlyClosingDay: number; // 1..28
  customCheckTimes: string[]; // manual extra times e.g. ['13:00', '18:00']
}

export interface MessagingSettings {
  mode: 'auto' | 'manual';
  defaultChannel: 'whatsapp' | 'sms' | 'both';
  sendOnSaleInvoice: boolean;
  sendOnReceiptVoucher: boolean;
  invoiceTemplate: string;
  receiptTemplate: string;
  overdueTemplate: string;
}

export interface AppSettings {
  companyName: string;
  companyNameEn: string;
  companySubtitle: string;
  companyLogoDataUrl?: string;
  companyAddress?: string;
  companyEmail?: string;
  companyWebsite?: string;
  phone: string;
  phoneSecondary?: string;
  taxNumber: string;
  currency: string;
  currencySymbol: string;
  invoiceFooterNote: string;
  showLogoOnInvoice?: boolean;
  showTickerBar?: boolean;
  uiDensity?: 'compact' | 'comfortable' | 'spacious';
  uiCardRadius?: 'sharp' | 'rounded' | 'soft';
  syncConfig?: OrganizationSyncConfig;
  ownerUserId?: string;
  showCostInSalesList: boolean;
  hideCashCustomerOption: boolean;
  showPrintTimestamp: boolean;
  useExpiryTracking: boolean;
  showZeroStockItems: boolean;
  autoApproveTransfers: boolean;
  hideCustomerChartOnHome: boolean;
  showQuickMenuOnHome: boolean;
  defaultGraceAlertDays: number;
  vatRate?: number;
  theme: 'light' | 'dark';
  fontSize: 'sm' | 'md' | 'lg';
  alertSchedule?: AlertScheduleSettings;
  messaging?: MessagingSettings;
  customUnits?: string[];
  customItemGroups?: string[];
  /** اسم مخصص ومميز لقاعدة البيانات يحدده مدير النظام لتسمية النسخ الاحتياطية وملفات Google Drive والفروع */
  databaseName?: string;
  /** رابط مجلد المؤسسة المشترك في Google Drive للرفع والتحميل السريع للفروع */
  driveFolderUrl?: string;
  /** آخر رابط مشاركة مباشر لملف قاعدة البيانات في Google Drive */
  lastDriveDbUrl?: string;
  /** قوالب الأدوار الوظيفية المخصصة */
  customRoles?: CustomRoleTemplate[];
  /** إعدادات الترقيم الذكي للفروع والفواتير والسندات والعملاء ومجموعات العملاء */
  numbering?: SmartNumberingConfig;
  /** إعدادات الدوام الرسمي الافتراضية على مستوى المؤسسة */
  defaultWorkSchedule?: WorkScheduleConfig;
  /** بنود المصروفات والخرج الإلزامية (من إعداد مدير النظام) */
  expenseCategories?: ExpenseCategoryItem[];
  /** أزرار الاختصارات السريعة المختارة في الرئيسية */
  dashboardShortcutIds?: NavSection[];
  /** تفعيل النسخ الاحتياطي المحلي التلقائي الدوري داخل الذاكرة */
  autoLocalBackupEnabled?: boolean;
  /** تفعيل الرفع التفاضلي التلقائي للجديد فقط نحو Google Drive عند التعديل */
  autoDriveDeltaSync?: boolean;
  /** هل تم تهيئة/تسجيل حساب مالك أو ربط فرع على هذا الجهاز (لمنع إظهار فرع وهمي قبل التسجيل) */
  hasRegisteredAccount?: boolean;
}

export interface SubscriptionPackagePlan {
  id: string;
  name: string;
  maxBranches: number;
  priceUsd: number;
  annualPriceLocal: number;
  billingLabel: string;
  badge?: string;
  features: string[];
  isActive: boolean;
}

export type DeveloperAnnouncementKind = 'alert' | 'announcement' | 'discount';

export interface DeveloperAnnouncement {
  id: string;
  title: string;
  body: string;
  kind: DeveloperAnnouncementKind;
  discountBadge?: string;
  validUntil?: string;
  isActive: boolean;
  createdAt: string;
}

export interface OwnerSubscriptionSettings {
  brandNameAr: string;
  brandNameEn: string;
  ownerName: string;
  ownerPhone: string;
  ownerWhatsApp: string;
  paymentAccountName: string;
  paymentAccountNumber: string;
  paymentBankOrWallet: string;
  paymentAccountOldLabel?: string;
  paymentAccountOldNumber?: string;
  defaultAnnualPrice: number;
  defaultSemiAnnualPrice: number;
  defaultMonthlyPrice: number;
  defaultTrialDays?: number;
  renewalReminderDays: number;
  supportEmail: string;
  ownerPortalUsername?: string;
  ownerPortalEmail?: string;
  ownerPortalPasswordHash?: string;
  ownerPortalActivationKeyHash?: string;
  packages?: SubscriptionPackagePlan[];
  announcements?: DeveloperAnnouncement[];
}

export interface AppState {
  branches: Branch[];
  users: UserAccount[];
  regions: Region[];
  customerGroups: CustomerGroup[];
  customers: Customer[];
  suppliers: Supplier[];
  warehouses: Warehouse[];
  specialGroups: SpecialItemGroup[];
  items: InventoryItem[];
  invoices: Invoice[];
  vouchers: Voucher[];
  stockTransfers: StockTransfer[];
  warehouseEntries: WarehouseEntry[];
  customerTransfers: CustomerTransfer[];
  accounts: Account[];
  cashboxes: Cashbox[];
  budgets: Budget[];
  subscriptions: ClientSubscription[];
  ownerConfig: OwnerSubscriptionSettings;
  currencies: CurrencyRate[];
  remittances: Remittance[];
  checks: BankCheck[];
  quotes: PriceQuote[];
  employees: EmployeeRecord[];
  reminders: ReminderNote[];
  networkPartners: TradeNetworkPartner[];
  tickerAnnouncements: TickerAnnouncement[];
  messageLogs: CustomerMessageLog[];
  openingBalances: OpeningBalanceRecord[];
  lateModAlerts?: LateModificationAlert[];
  pendingBranchEditsLog?: LateModificationAlert[];
  syncHistory?: SyncMergeBatchLog[];
  /** سجلات الدوام اليومي والحضور والاستئذان */
  attendanceRecords?: AttendanceRecord[];
  /** تقويم العُطل الرسمية والإجازات المعتمدة */
  holidays?: HolidayRecord[];
  /** محاضر وكشوفات مطابقة وجرد المخازن (النواقص والزوائد) */
  stocktakeReports?: StocktakeReport[];
  roles?: RoleDefinition[];
  productLedger?: ProductLedgerEntry[];
  cashTransfers?: CashTransfer[];
  transferReconciliations?: TransferReconciliation[];
  branchApprovals?: BranchApproval[];
  dailyShiftClosings?: DailyShiftClosing[];
  syncOutbox?: SyncOutboxEntry[];
  auditLogs: AuditLogEntry[];
  settings: AppSettings;
}

export type LateEditMergePolicy = 'update_and_alert' | 'freeze_for_review';

export interface BranchSyncCursor {
  branchId: string;
  branchCode: string;
  branchName: string;
  /** آخر تاريخ ووقت مزامنة ناجحة (ISO 8601 دقيق بالثواني) */
  lastSyncAt: string;
  lastFileName?: string;
  lastChecksum?: string;
  /** رابط مجلد فرعي اختياري في Google Drive مخصص لهذا الفرع */
  driveSubfolderUrl?: string;
  totalMergedFiles: number;
  totalMergedInvoices: number;
  totalMergedVouchers: number;
}

export interface OrganizationSyncConfig {
  orgId: string;
  tenantId?: string;
  orgSyncEmail: string;
  deviceRole: 'hq_admin' | 'branch_offline';
  lockedBranchId?: string;
  branchJoinKey?: string;
  licenseLockedLocally?: boolean;
  /** تاريخ تفعيل الترخيص محلياً عبر مفتاح ربط الفرع أو استيراد قاعدة المؤسسة */
  licenseActivatedViaImportAt?: string;
  /** إبقاء صلاحيات المالك وتجاوز الإقفال محمية بالماستر كي */
  masterKeyRequiredForAdminOverride?: boolean;
  lateEditMergePolicy: LateEditMergePolicy;
  lastSyncAt?: string;
  lastOrgFileExportAt?: string;
  lastOrgFileImportAt?: string;
  lastDeltaExportAt?: string;
  /** مؤشر آخر مزامنة ناجحة لكل فرع (لفحص الملفات الجديدة فقط) */
  branchLastSyncMap?: Record<string, BranchSyncCursor>;
  /** مؤشر آخر مزامنة ناجحة لكل مجلد مراقب */
  folderLastSyncMap?: Record<string, string>;
  /** بصمات SHA-256 للملفات التي تم دمجها مسبقاً لمنع إعادة معالجتها حتى لو تغيّر اسمها */
  processedFileChecksums?: string[];
  /** تاريخ آخر لقطة أمان محلية تلقائية */
  lastAutoLocalBackupAt?: string;
  /** تفعيل المزامنة السحابية التلقائية فور عودة الإنترنت ودورياً */
  autoSyncEnabled?: boolean;
  /** رابط مشروع Supabase العام للمزامنة السحابية العالمية */
  supabaseUrl?: string;
  /** المفتاح العام للعميل (Publishable / Anon Key) لمشروع Supabase */
  supabaseAnonKey?: string;
  /** رمز الجلسة JWT بعد تسجيل دخول Supabase Auth */
  supabaseAccessToken?: string;
  /** رمز تجديد الجلسة Refresh Token */
  supabaseRefreshToken?: string;
  /** وقت انتهاء التوكن بالمللي ثانية */
  supabaseTokenExpiresAt?: number;
  /** معرف المالك السحابي (user_id / auth.uid) */
  cloudUserId?: string;
  /** البريد الإلكتروني المستخدم في جلسة المصادقة السحابية */
  cloudAuthEmail?: string;
  /** الفاصل الزمني للمزامنة الدورية بالثواني */
  syncIntervalSec?: number;
  /** وقت آخر سحب من السحابة بالملي ثانية الموثوقة */
  lastOnlinePullAt?: number;
  /** وقت آخر رفع ناجح للسحابة بالملي ثانية الموثوقة */
  lastOnlinePushAt?: number;
  /** مؤشرات آخر مزامنة لكل جدول سحابي */
  tableSyncWatermarks?: Record<string, number>;
}

export interface LateModificationAlert {
  id: string;
  uuid: string;
  entityType: 'invoice' | 'voucher';
  entityId: string;
  docNumber: string;
  branchId: string;
  branchName: string;
  action: 'modified_after_sync' | 'deleted_after_sync';
  modifiedByUserId: string;
  modifiedByUserName: string;
  modifiedAt: string;
  syncedAt: string;
  oldAmount: number;
  newAmount: number;
  oldNotes?: string;
  newNotes?: string;
  oldSnapshot?: Record<string, unknown>;
  newSnapshot?: Record<string, unknown>;
  fieldChanges: FieldChangeDiff[];
  status: 'pending_review' | 'approved' | 'reverted';
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  mergeBatchId?: string;
}

export interface SyncMergeBatchLog {
  id: string;
  direction: 'export_org' | 'import_org' | 'export_delta' | 'merge_delta';
  timestamp: string;
  actorName: string;
  branchId: string | 'all';
  branchName: string;
  orgSyncEmail: string;
  newInvoicesCount: number;
  skippedInvoicesCount: number;
  newVouchersCount: number;
  skippedVouchersCount: number;
  newCustomersCount: number;
  lateEditsDetectedCount: number;
  packageChecksum: string;
  notes?: string;
}

export interface OrganizationSetupPackage {
  format: 'ALK_ORG_SETUP_V1';
  exportedAt: string;
  exportedBy: string;
  orgId: string;
  orgSyncEmail: string;
  targetBranchId: string | 'all';
  companyName: string;
  branches: Branch[];
  warehouses: Warehouse[];
  cashboxes: Cashbox[];
  regions: Region[];
  customerGroups: CustomerGroup[];
  specialGroups: SpecialItemGroup[];
  items: InventoryItem[];
  accounts: Account[];
  users: UserAccount[];
  customers: Customer[];
  suppliers: Supplier[];
  settings: AppSettings;
  ownerConfig: OwnerSubscriptionSettings;
  checksum: string;
}

export interface DeltaSyncPackage {
  format: 'ALK_DELTA_PACKAGE_V1';
  packageId: string;
  generatedAt: string;
  exportedBy: string;
  orgId: string;
  orgSyncEmail: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  docNumberRangeStart: number;
  docNumberRangeEnd: number;
  customers: Customer[];
  invoices: Invoice[];
  vouchers: Voucher[];
  editsLog: LateModificationAlert[];
  checksum: string;
}

export interface EligibilityResult {
  isSpecial: boolean;
  eligible: boolean;
  groupName: string | null;
  reasons: string[];
  currentDebt: number;
  maxDebtLimit: number | null;
  debtExceeded: boolean;
  daysSinceLastPayment: number | null;
  gracePeriodDays: number | null;
  graceExceeded: boolean;
  decision: 'allow' | 'warn_override' | 'block' | 'allow_admin_notice';
  message: string;
}

// ============================================================
// 1. Attendance, Permissions & Holidays (مربوط بالرواتب)
// ============================================================

export interface WorkScheduleConfig {
  /** وقت بداية الدوام الرسمي بصيغة HH:mm (مثال: 08:00) */
  startTime: string;
  /** وقت نهاية الدوام الرسمي بصيغة HH:mm (مثال: 21:00) */
  endTime: string;
  /** ساعات العمل اليومية المطلوبة رسمياً (مثال: 8 أو 13) */
  requiredDailyHours: number;
  /** فترة السماح بالتأخير بالدقائق (مثال: 10) */
  graceMinutes: number;
  /** أيام العطلة الأسبوعية (0=الأحد .. 5=الجمعة .. 6=السبت) */
  weeklyOffDays: number[];
}

export interface HolidayRecord {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  /** 'all' = عطلة عامة لكل الفروع، أو معرّف فرع محدد */
  branchId: string | 'all';
  /** إن حُدد يخص موظفاً معيناً (إجازة خاصة) */
  employeeId?: string;
  kind: 'official' | 'branch_off' | 'employee_leave';
  notes?: string;
  createdByName: string;
  createdAt: string;
}

export interface AttendancePermissionEntry {
  id: string;
  outTime: string; // HH:mm
  returnTime?: string; // HH:mm (إن عاد في نفس اليوم)
  durationMinutes: number;
  reason: string; // إجباري
  recordedByName: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  branchId: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  checkInTime?: string; // HH:mm
  checkOutTime?: string; // HH:mm
  status: 'present' | 'absent' | 'holiday' | 'holiday_overtime';
  lateMinutes: number;
  earlyLeaveMinutes: number;
  permissionMinutes: number;
  actualWorkedMinutes: number;
  requiredMinutes: number;
  overtimeMinutes: number;
  permissions: AttendancePermissionEntry[];
  notes?: string;
  recordedByUserId: string;
  recordedByName: string;
  updatedAt: string;
}

// ============================================================
// 2. Expense Control (تنظيم الخرج والمصروفات)
// ============================================================

export interface ExpenseCategoryItem {
  id: string;
  name: string;
  description?: string;
  isDefault?: boolean;
  isActive: boolean;
}

// ============================================================
// 3. Warehouse Stocktake Reconciliation (مطابقة وجرد المخازن)
// ============================================================

export type StocktakeLineStatus = 'matched' | 'shortage' | 'surplus';

export interface StocktakeLine {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  unit: ItemUnit;
  costPrice: number;
  sellPrice: number;
  bookQty: number;
  actualQty: number;
  status: StocktakeLineStatus;
  shortageQty: number;
  surplusQty: number;
  varianceValue: number; // سالب عند النقص، موجب عند الزيادة (بالتكلفة)
  reason?: string;
}

export type StocktakeStatus = 'saved' | 'sent_to_admin' | 'settled' | 'rejected';

export interface StocktakeReport {
  id: string;
  reportNumber: string; // رقم متسلسل مثل STK-2026-001
  date: string; // YYYY-MM-DD
  branchId: string;
  branchName: string;
  warehouseId: string;
  warehouseName: string;
  itemGroupFilter?: string;
  lines: StocktakeLine[];
  matchedCount: number;
  shortageCount: number;
  surplusCount: number;
  affectedCount: number; // shortageCount + surplusCount
  totalShortageUnits: number;
  totalSurplusUnits: number;
  totalShortageValue: number;
  totalSurplusValue: number;
  netVarianceValue: number;
  hasDiscrepancy: boolean;
  status: StocktakeStatus;
  adminNotifiedAt?: string;
  adminDismissedAlert?: boolean;
  settledByUserId?: string;
  settledByName?: string;
  settledAt?: string;
  settlementNotes?: string;
  notes?: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
}

// ============================================================
// 4. Offline-First Sync, Roles JSON, Inter-Branch Cash, Approvals & Outbox
// ============================================================

export interface RolePermissionJsonMap {
  read: boolean;
  write: boolean;
  invoices: boolean;
  returns: boolean;
  inventory: boolean;
  reports: boolean;
  transfers: boolean;
  expenses: boolean;
  [key: string]: boolean;
}

export interface RoleDefinition {
  id: string;
  globalId?: string;
  userId?: string;
  branchId?: string;
  code: string;
  name: string;
  description?: string;
  baseRole: UserRole;
  permissions: RolePermissionJsonMap;
  permissionsJson: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface ProductLedgerEntry {
  id: string;
  globalId?: string;
  userId?: string;
  branchId: string;
  warehouseId: string;
  itemId: string;
  itemName: string;
  date: string;
  movementType: 'sale' | 'purchase' | 'sale_return' | 'purchase_return' | 'transfer_in' | 'transfer_out' | 'adjustment';
  referenceNumber: string;
  qtyIn: number;
  qtyOut: number;
  balanceAfter: number;
  notes?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface CashTransfer {
  id: string;
  globalId?: string;
  userId?: string;
  branchId?: string;
  transferNumber: string;
  date: string;
  fromBranchId: string;
  toBranchId: string;
  fromCashboxId: string;
  toCashboxId: string;
  amount: number;
  status: TransferStatus;
  notes?: string;
  createdByUserId: string;
  createdByName: string;
  receivedByUserId?: string;
  receivedByName?: string;
  receivedAt?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface TransferReconciliation {
  id: string;
  globalId?: string;
  userId?: string;
  branchId: string;
  reconciliationNumber: string;
  date: string;
  transferKind: 'stock' | 'cash';
  transferId: string;
  transferNumber: string;
  fromBranchId: string;
  toBranchId: string;
  expectedValue: number;
  actualValue: number;
  discrepancy: number;
  status: 'pending' | 'reconciled' | 'disputed';
  notes?: string;
  reconciledByUserId?: string;
  reconciledByName?: string;
  reconciledAt?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface BranchApproval {
  id: string;
  globalId?: string;
  userId?: string;
  branchId: string;
  targetBranchId?: string;
  requestNumber: string;
  date: string;
  requestType: 'stock_transfer' | 'cash_transfer' | 'discount_override' | 'expense_limit' | 'sync_repair';
  referenceId?: string;
  summary: string;
  amountOrQty?: number;
  expenseDraft?: {
    type: 'general_expense';
    cashboxId: string;
    accountId: string;
    date: string;
    amount: number;
    notes: string;
    reference?: string;
    expenseCategoryId?: string;
    expenseCategoryName?: string;
    recipientName?: string;
    partyName?: string;
  };
  status: 'pending' | 'approved' | 'rejected';
  requestedByUserId: string;
  requestedByName: string;
  decidedByUserId?: string;
  decidedByName?: string;
  decidedAt?: string;
  decisionNote?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export interface DailyShiftClosing {
  id: string;
  globalId?: string;
  userId?: string;
  branchId: string;
  cashboxId: string;
  shiftNumber: string;
  date: string;
  openedByUserId: string;
  openedByName: string;
  closedByUserId?: string;
  closedByName?: string;
  openingCash: number;
  expectedCash: number;
  actualCash: number;
  variance: number;
  status: 'open' | 'closed';
  notes?: string;
  syncFlag?: SyncFlag;
  createdAt: string;
  updatedAt?: string;
  lastSyncTime?: number;
}

export type SyncOutboxOperation = 'INSERT' | 'UPDATE' | 'DELETE';

export interface SyncOutboxEntry {
  id: string;
  globalId: string;
  tableName: string;
  operation: SyncOutboxOperation;
  recordId: string;
  payloadJson: string;
  userId: string;
  branchId: string;
  createdAt: string;
  updatedAt: string;
  retryCount: number;
  lastError?: string;
  status: 'pending' | 'synced' | 'failed';
}


