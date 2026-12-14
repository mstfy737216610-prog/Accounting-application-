import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type {
  Account,
  AppSettings,
  AppState,
  AttendancePermissionEntry,
  AttendanceRecord,
  AuditAction,
  AuditLogEntry,
  BankCheck,
  Branch,
  BranchApproval,
  Budget,
  Cashbox,
  CashTransfer,
  CheckStatus,
  ClientSubscription,
  CurrencyRate,
  Customer,
  CustomerGroup,
  CustomerMessageLog,
  CustomRoleTemplate,
  DailyShiftClosing,
  DeepLinkTarget,
  DeltaSyncPackage,
  DeveloperAnnouncement,
  EmployeeRecord,
  ExpenseCategoryItem,
  FieldChangeDiff,
  GeoLocation,
  HolidayRecord,
  InventoryItem,
  Invoice,
  InvoiceLine,
  InvoiceType,
  LateEditMergePolicy,
  LateModificationAlert,
  NavSection,
  OpeningBalanceRecord,
  OrganizationSetupPackage,
  OrganizationSyncConfig,
  OwnerSubscriptionSettings,
  PaymentMethod,
  PriceQuote,
  ProductLedgerEntry,
  QuoteStatus,
  Region,
  ReminderNote,
  Remittance,
  RemittanceStatus,
  RoleDefinition,
  SpecialItemGroup,
  StockTransfer,
  StocktakeLine,
  StocktakeReport,
  SubscriptionPackagePlan,
  Supplier,
  SyncOutboxEntry,
  TickerAnnouncement,
  TickerLevel,
  TradeNetworkPartner,
  TransferReconciliation,
  UserAccount,
  Voucher,
  VoucherType,
  Warehouse,
  WarehouseEntry,
  WarehouseEntryKind,
  WarehouseEntryLine,
  WorkScheduleConfig,
} from '../types/accounting';
import {
  checkDailyExpenseLimit,
  checkIsHoliday,
  computeMonthlyAttendanceSummary,
  computePermissionDurationMinutes,
  evaluateBranchExpenseSubmission,
  formatMinutesArabic,
  generateNextStocktakeNumber,
  getCurrentTimeHHMM,
  getPendingStocktakeAlerts,
  getResolvedExpenseCategories,
  getResolvedWorkSchedule,
  recalculateAttendanceMetrics,
  summarizeStocktakeLines,
} from '../utils/attendanceExpenseStocktake';
import { createCleanInitialState } from '../data/seedData';
import {
  addDaysToIso,
  calculateInvoiceTotals,
  computeSystemAlerts,
  daysRemaining,
  evaluateSpecialItemEligibility,
  generateLicenseKey,
  getVoucherDirection,
  roundMoney,
  type SystemAlerts,
} from '../utils/rules';
import {
  computeCashboxAlerts,
  computeFieldChanges,
  detectDuplicates,
  hashOwnerPortalPassword,
  hashUserPassword,
  hasPermission,
  verifyOwnerPortalCredentials,
  verifyUnifiedOwnerCredentials,
  type CashboxAlertItem,
  type DuplicateAlertItem,
} from '../utils/erpHelpers';
import {
  evaluateFreeTrialStatus,
  evaluateSubscriptionAccess,
  generateBranchJoinKey,
  hashMasterKey,
  normalizeBranchJoinKey,
  type FreeTrialStatus,
} from '../utils/licenseEngine';
import { getAndroidBridge, mirrorStateToDurableStorage, saveSafetySnapshot } from '../utils/databaseEngine';
import {
  appendProcessedChecksums,
  buildTimestampedBackupFilename,
  runIncrementalBatchMerge,
  matchUserCredentials,
  normalizePasswordSecret,
  updateBranchSyncCursor,
  type BatchMergeResult,
  type IncomingSyncFileCandidate,
} from '../utils/backupSyncEngine';
import {
  canAccessScreen,
  canUserAccessCustomer,
  checkUserDiscountLimit,
  generateBranchPrefixAndRange,
  generateNextBranchCode,
  generateNextGroupCode,
  generateNextSmartCode,
  getEffectiveBranchAssignment,
  getResolvedNumbering,
  getUserAccessibleBranchIds,
  getVisibleCustomersForUser,
  hasBranchPermission,
  resolveOpeningBalanceByOrigin,
} from '../utils/rbacNumbering';
import {
  buildDeltaPackage,
  buildOrganizationSetupPackage,
  ensureRecordUuid,
  generateUuid,
  getBranchNumberRange,
  getDefaultSyncConfig,
  isValidEmail,
  mergeDeltaPackageIntoState,
  normalizeSyncEmail,
  validateDeltaPackage,
  validateOrganizationSetupPackage,
  type MergeSummary,
} from '../utils/syncEngine';
import {
  checkRealInternetConnectivity,
  subscribeConnectivityEvents,
  type ConnectivitySnapshot,
} from '../utils/connectivityService';
import {
  bindBranchDeviceSessionRemote,
  createDefaultRoleDefinitions,
  DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  DEFAULT_SUPABASE_URL,
  deleteRemoteSubscription,
  derivePhoneAuthEmail,
  enqueueOutboxEntry,
  ensureAnonymousSupabaseSession,
  ensureSupabaseAuthSession,
  fetchRemoteSubscriptions,
  mergeCloudSyncOutcomeIntoLatestState,
  rebindStateOwnerUid,
  refreshSupabaseSession,
  registerOwnerAccountInState,
  repairSyncRange,
  resolveOwnerUserId,
  resolveSupabaseConfig,
  resolveTenantId,
  runCloudSyncAll,
  signInWithSupabasePassword,
  stampSyncMetadata,
  SYNCABLE_TABLE_NAMES,
  upsertRemoteSubscription,
  verifyBranchJoinKeyRemote,
  verifyCloudUserLoginRemote,
  type CloudSyncSummary,
  type SyncableTableName,
  type SyncRepairMode,
} from '../utils/cloudSyncService';
import {
  evaluateOfflineSyncHealth,
  getTrustedEpochMs,
  getTrustedIsoTimestamp,
  type OfflineSyncHealthStatus,
} from '../utils/monotonicClock';
import {
  buildBranchScopedSequenceNumber,
  buildPendingSyncBreakdown,
  reconcileInventoryQuantitiesFromLedger,
  type PendingSyncBreakdown,
} from '../utils/branchSyncEnhancements';

const STORAGE_KEY = 'alkahlani_agro_accounting_v5_clean';
const SESSION_KEY = 'alkahlani_agro_session_v5_clean';
const OWNER_SESSION_KEY = 'alkahlani_owner_portal_v4';
const PLATFORM_OWNER_SESSION_KEY = 'alkahlani_platform_owner_unified_v1';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'warning' | 'info';
  text: string;
}

export interface CreateInvoiceInput {
  type: InvoiceType;
  warehouseId: string;
  date: string;
  partyId: string;
  partyName: string;
  regionId?: string;
  paymentMethod: PaymentMethod;
  cashboxId?: string;
  lines: InvoiceLine[];
  discount: number;
  notes?: string;
}

export interface CreateVoucherInput {
  type: VoucherType;
  date: string;
  cashboxId: string;
  accountId: string;
  partyId?: string;
  partyName?: string;
  amount: number;
  reference?: string;
  notes: string;
  expenseCategoryId?: string;
  expenseCategoryName?: string;
  recipientName?: string;
  adminApprovedOverride?: boolean;
}

interface StoreContextValue {
  state: AppState;
  currentUser: UserAccount | null;
  activeBranchId: string | 'all';
  setActiveBranchId: (id: string | 'all') => void;
  /** The concrete branch ID under which new operations are recorded (user's working branch, per Section 2). */
  workingBranchId: string;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  deepLink: DeepLinkTarget | null;
  jumpToRecord: (target: Omit<DeepLinkTarget, 'nonce'>) => void;
  clearDeepLink: () => void;
  alertsModalOpen: boolean;
  setAlertsModalOpen: (open: boolean) => void;
  alerts: SystemAlerts;
  cashboxAlerts: CashboxAlertItem[];
  duplicateAlerts: DuplicateAlertItem[];
  unseenAdminOverrides: AuditLogEntry[];
  acknowledgeAdminOverride: (auditId: string) => void;
  isOwnerPortal: boolean;
  isOwnerPreviewingSubscriber: boolean;
  isPlatformOwnerSession: boolean;
  freeTrialStatus: FreeTrialStatus;
  loginOwnerPortal: (identifier: string, password: string, activationKey?: string) => { ok: boolean; error?: string };
  logoutOwnerPortal: () => void;
  enterSubscriberPreview: () => void;
  returnToOwnerPortal: () => void;
  quickSetCustomerRegion: (customerId: string, regionId: string) => void;
  updateCustomerDueDate: (
    customerId: string,
    nextPaymentDueDate: string | null
  ) => { ok: boolean; error?: string };
  todayIso: string;
  toasts: ToastMessage[];
  pushToast: (kind: ToastMessage['kind'], text: string) => void;
  dismissToast: (id: string) => void;

  // Connectivity & Global Online Cloud Sync
  connectivity: ConnectivitySnapshot;
  isCloudSyncing: boolean;
  lastCloudSyncSummary: CloudSyncSummary | null;
  syncOutboxCount: number;
  pendingSyncBreakdown: PendingSyncBreakdown;
  offlineSyncHealth: OfflineSyncHealthStatus;
  runCloudSyncNow: (silent?: boolean) => Promise<CloudSyncSummary>;
  signInCloudSession: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  refreshCloudTokenNow: () => Promise<boolean>;
  joinBranchWithKey: (joinKey: string) => Promise<{ ok: boolean; branchName?: string; error?: string }>;
  syncRemoteSubscriptionsNow: (silent?: boolean) => Promise<{ ok: boolean; count?: number; error?: string }>;
  runSyncRepair: (params: {
    tableName: string;
    fromDateIso: string;
    toDateIso: string;
    mode: SyncRepairMode;
  }) => { ok: boolean; affectedCount: number; message: string };

  // Auth (Unified Login + Owner Registration + Employee Login)
  login: (
    username: string,
    password: string,
    selectedBranchId?: string,
    activationKey?: string
  ) => Promise<{ ok: boolean; error?: string; isPlatformOwner?: boolean }>;
  loginEmployee: (identifier: string, password: string, selectedBranchId?: string) => Promise<{ ok: boolean; error?: string }>;
  registerOwner: (input: {
    fullName: string;
    countryCode: string;
    phone: string;
    email?: string;
    password: string;
    storeName?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;

  // Invoices
  createInvoice: (input: CreateInvoiceInput) => { ok: boolean; invoice?: Invoice; error?: string };
  updateInvoice: (input: {
    id: string;
    warehouseId?: string;
    date?: string;
    paymentMethod?: PaymentMethod;
    cashboxId?: string;
    lines?: InvoiceLine[];
    discount: number;
    netTotal?: number;
    notes?: string;
    reason?: string;
  }) => { ok: boolean; invoice?: Invoice; lateEditLogged?: boolean; error?: string };
  deleteInvoice: (invoiceId: string) => { ok: boolean; error?: string };

  // Vouchers
  createVoucher: (input: CreateVoucherInput) => { ok: boolean; voucher?: Voucher; requiresApproval?: boolean; error?: string };
  submitExpenseApprovalRequest: (input: CreateVoucherInput) => { ok: boolean; approval?: BranchApproval; error?: string };
  deleteVoucher: (voucherId: string) => { ok: boolean; error?: string };

  // Transfers
  createStockTransfer: (input: {
    date: string;
    fromWarehouseId: string;
    toBranchId: string;
    toWarehouseId: string;
    itemId: string;
    quantity: number;
    notes?: string;
  }) => { ok: boolean; error?: string };
  receiveStockTransfer: (transferId: string) => { ok: boolean; error?: string };
  cancelStockTransfer: (transferId: string) => { ok: boolean; error?: string };
  createCashTransfer: (input: {
    date: string;
    fromCashboxId: string;
    toBranchId: string;
    toCashboxId: string;
    amount: number;
    notes?: string;
    requireApproval?: boolean;
  }) => { ok: boolean; transfer?: CashTransfer; error?: string };
  receiveCashTransfer: (transferId: string) => { ok: boolean; error?: string };
  cancelCashTransfer: (transferId: string) => { ok: boolean; error?: string };
  reconcileTransfer: (input: {
    transferType: 'stock' | 'cash';
    transferId: string;
    receivedAmount: number;
    notes?: string;
  }) => { ok: boolean; reconciliation?: TransferReconciliation; error?: string };
  decideBranchApproval: (input: {
    approvalId: string;
    decision: 'approved' | 'rejected';
    notes?: string;
  }) => { ok: boolean; error?: string };
  createDailyShiftClosing: (input: {
    cashboxId: string;
    actualCash: number;
    shiftDate?: string;
    notes?: string;
  }) => { ok: boolean; closing?: DailyShiftClosing; error?: string };
  transferCustomer: (input: {
    customerId: string;
    toBranchId: string;
    toRegionId?: string;
    toGroupId?: string;
    date: string;
    notes?: string;
  }) => { ok: boolean; error?: string };

  // Main Warehouse Entries (Inbound & Branch Supply Dispatches)
  createWarehouseEntry: (input: {
    kind: WarehouseEntryKind;
    date: string;
    sourceName: string;
    sourceBranchId?: string;
    sourceWarehouseId?: string;
    targetBranchId: string;
    targetWarehouseId: string;
    referenceDoc?: string;
    driverName?: string;
    driverPhone?: string;
    notes?: string;
    receiveImmediately?: boolean;
    lines: Array<{
      itemId: string;
      quantity: number;
      unitCost: number;
      batchNumber?: string;
      expiryDate?: string;
    }>;
  }) => { ok: boolean; entry?: WarehouseEntry; error?: string };
  receiveWarehouseEntry: (entryId: string) => { ok: boolean; error?: string };
  deleteWarehouseEntry: (entryId: string) => { ok: boolean; error?: string };

  // Inventory & Special Groups & Warehouses
  saveItem: (item: Omit<InventoryItem, 'id' | 'createdAt' | 'branchId'> & { id?: string; branchId?: string }) => { ok: boolean; error?: string };
  deleteItem: (id: string) => { ok: boolean; error?: string };
  saveSpecialGroup: (group: Omit<SpecialItemGroup, 'id' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  deleteSpecialGroup: (id: string) => { ok: boolean; error?: string };
  saveWarehouse: (wh: Omit<Warehouse, 'id' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  reconcileAndSyncInventoryQuantities: (branchId?: string | 'all') => {
    ok: boolean;
    updatedCount: number;
    message: string;
  };

  // Parties (Customers, Suppliers, Regions, Customer Groups)
  saveCustomer: (customer: Omit<Customer, 'id' | 'createdAt' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  toggleCustomerSuspension: (
    customerId: string,
    isSuspended: boolean,
    reason?: string,
    suspendedAt?: string | null
  ) => { ok: boolean; error?: string };
  deleteCustomer: (id: string) => { ok: boolean; error?: string };
  saveSupplier: (supplier: Omit<Supplier, 'id' | 'createdAt' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  deleteSupplier: (id: string) => { ok: boolean; error?: string };
  saveRegion: (region: Omit<Region, 'id' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  deleteRegion: (id: string) => { ok: boolean; error?: string };
  saveCustomerGroup: (cg: Omit<CustomerGroup, 'id' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  deleteCustomerGroup: (id: string) => { ok: boolean; error?: string };

  // Accounting
  saveAccount: (acc: Omit<Account, 'id'> & { id?: string }) => { ok: boolean; error?: string };
  deleteAccount: (id: string) => { ok: boolean; error?: string };
  saveCashbox: (cb: Omit<Cashbox, 'id' | 'branchId'> & { id?: string }) => { ok: boolean; error?: string };
  saveBudget: (bdg: Omit<Budget, 'id'> & { id?: string }) => { ok: boolean; error?: string };
  deleteBudget: (id: string) => { ok: boolean; error?: string };

  // Admin
  saveBranch: (branch: Omit<Branch, 'id' | 'createdAt'> & { id?: string }) => { ok: boolean; error?: string; branch?: Branch };
  deleteBranch: (branchId: string) => { ok: boolean; error?: string };
  generateBranchOneTimeToken: (branchId: string) => Promise<{ ok: boolean; token?: string; branchName?: string; error?: string }>;
  regenerateBranchJoinKey: (branchId: string) => { ok: boolean; branchJoinKey?: string; error?: string };
  saveUser: (user: Omit<UserAccount, 'id' | 'createdAt'> & { id?: string }) => { ok: boolean; error?: string };
  deleteUser: (id: string) => { ok: boolean; error?: string };
  saveCustomRole: (role: Omit<CustomRoleTemplate, 'id'> & { id?: string }) => { ok: boolean; error?: string };
  deleteCustomRole: (id: string) => { ok: boolean; error?: string };
  saveRoleDefinition: (
    roleDef: Omit<
      RoleDefinition,
      'id' | 'globalId' | 'syncFlag' | 'createdAt' | 'updatedAt' | 'lastSyncTime' | 'userId' | 'branchId'
    > & { id?: string; branchId?: string }
  ) => { ok: boolean; role?: RoleDefinition; error?: string };
  deleteRoleDefinition: (id: string) => { ok: boolean; error?: string };

  // Subscriptions (Super Admin / Owner)
  saveSubscription: (
    sub: Omit<ClientSubscription, 'id' | 'createdAt' | 'licenseKey'> & {
      id?: string;
      licenseKey?: string;
    }
  ) => { ok: boolean; error?: string };
  renewSubscription: (id: string, extraDays: number, fee: number) => { ok: boolean; error?: string };
  toggleSubscriptionStatus: (id: string) => { ok: boolean; error?: string };
  deleteSubscription: (id: string) => { ok: boolean; error?: string };
  setOwnerSubscriptions: (nextSubs: ClientSubscription[], message?: string) => void;
  updateOwnerConfig: (
    partial: Partial<OwnerSubscriptionSettings> & {
      newPortalPassword?: string;
      newPortalActivationKey?: string;
    }
  ) => void;
  updateOwnerPackages: (packages: SubscriptionPackagePlan[]) => { ok: boolean; error?: string };
  saveDeveloperAnnouncement: (
    ann: Omit<DeveloperAnnouncement, 'id' | 'createdAt'> & { id?: string }
  ) => { ok: boolean; error?: string };
  deleteDeveloperAnnouncement: (id: string) => { ok: boolean; error?: string };
  runAutoLocalBackupNow: (label?: string) => Promise<boolean>;

  // Geolocation (Google Maps pins)
  updateCustomerLocation: (customerId: string, location: GeoLocation | null) => void;
  updateBranchLocation: (branchId: string, location: GeoLocation | null) => void;
  quickAddCustomerAtLocation: (input: {
    name: string;
    phone: string;
    regionId?: string;
    notes?: string;
    location: GeoLocation;
  }) => { ok: boolean; customer?: Customer; error?: string };

  // Multi-currency, Remittances, Checks
  saveCurrency: (cur: Omit<CurrencyRate, 'id' | 'updatedAt'> & { id?: string }) => { ok: boolean; error?: string };
  deleteCurrency: (id: string) => { ok: boolean; error?: string };
  saveRemittance: (rem: Omit<Remittance, 'id' | 'branchId' | 'localAmount' | 'createdByName' | 'createdAt'> & { id?: string }) => { ok: boolean; error?: string };
  updateRemittanceStatus: (id: string, status: RemittanceStatus) => void;
  deleteRemittance: (id: string) => void;
  saveCheck: (chk: Omit<BankCheck, 'id' | 'branchId' | 'createdAt'> & { id?: string }) => { ok: boolean; error?: string };
  updateCheckStatus: (id: string, status: CheckStatus) => void;
  deleteCheck: (id: string) => void;

  // Price Quotes & Payroll
  saveQuote: (q: Omit<PriceQuote, 'id' | 'quoteNumber' | 'branchId' | 'createdByName' | 'createdAt'> & { id?: string; quoteNumber?: string }) => { ok: boolean; error?: string };
  updateQuoteStatus: (id: string, status: QuoteStatus) => void;
  deleteQuote: (id: string) => void;
  convertQuoteToInvoice: (quoteId: string, paymentMethod: PaymentMethod) => { ok: boolean; error?: string };
  saveEmployee: (emp: Omit<EmployeeRecord, 'id' | 'branchId'> & { id?: string; branchId?: string }) => { ok: boolean; error?: string };
  deleteEmployee: (id: string) => void;
  postMonthlyPayroll: (
    monthIso: string,
    options?: { applyAttendanceAdjustments?: boolean; customAdjustments?: Record<string, number> }
  ) => { ok: boolean; count?: number; total?: number; error?: string };

  // Attendance, Permissions & Holidays
  checkInEmployee: (
    employeeId: string,
    dateIso: string,
    timeHHMM?: string,
    notes?: string
  ) => { ok: boolean; record?: AttendanceRecord; lateMinutes?: number; error?: string };
  addAttendancePermission: (input: {
    employeeId: string;
    dateIso: string;
    outTime: string;
    returnTime?: string;
    reason: string;
  }) => { ok: boolean; error?: string };
  returnFromPermission: (
    recordId: string,
    permissionId: string,
    returnTime: string
  ) => { ok: boolean; error?: string };
  checkOutEmployee: (
    employeeId: string,
    dateIso: string,
    timeHHMM?: string
  ) => { ok: boolean; record?: AttendanceRecord; error?: string };
  markEmployeeAbsent: (
    employeeId: string,
    dateIso: string,
    notes?: string
  ) => { ok: boolean; error?: string };
  deleteAttendanceRecord: (recordId: string) => void;
  saveHoliday: (
    hol: Omit<HolidayRecord, 'id' | 'createdByName' | 'createdAt'> & { id?: string }
  ) => { ok: boolean; error?: string };
  deleteHoliday: (id: string) => { ok: boolean; error?: string };
  updateBranchWorkSchedule: (
    branchId: string,
    schedule: WorkScheduleConfig
  ) => { ok: boolean; error?: string };
  updateEmployeeWorkSchedule: (
    employeeId: string,
    schedule: Partial<WorkScheduleConfig> | undefined
  ) => { ok: boolean; error?: string };

  // Expense Control (Categories & Daily Branch Limits)
  saveExpenseCategory: (input: { id?: string; name: string; description?: string; isActive?: boolean }) => { ok: boolean; error?: string };
  deleteExpenseCategory: (id: string) => { ok: boolean; error?: string };
  updateBranchExpenseLimit: (branchId: string, limit: number | null) => { ok: boolean; error?: string };

  // Warehouse Stocktake Reconciliation & Instant Admin Alerts
  pendingStocktakeAlerts: StocktakeReport[];
  saveStocktakeReport: (input: {
    date: string;
    warehouseId: string;
    itemGroupFilter?: string;
    lines: StocktakeLine[];
    notes?: string;
  }) => { ok: boolean; report?: StocktakeReport; error?: string };
  notifyAdminStocktake: (reportId: string) => { ok: boolean; error?: string };
  approveAndSettleStocktake: (reportId: string, settlementNotes?: string) => { ok: boolean; error?: string };
  rejectStocktake: (reportId: string, reason?: string) => { ok: boolean; error?: string };
  deleteStocktakeReport: (reportId: string) => { ok: boolean; error?: string };

  // Reminders & Commercial Network
  saveReminder: (rmd: Omit<ReminderNote, 'id' | 'branchId' | 'createdByName' | 'createdAt'> & { id?: string }) => void;
  toggleReminderDone: (id: string) => void;
  deleteReminder: (id: string) => void;
  saveNetworkPartner: (p: Omit<TradeNetworkPartner, 'id' | 'branchId' | 'networkCode' | 'createdAt'> & { id?: string; networkCode?: string }) => void;
  deleteNetworkPartner: (id: string) => void;

  // Regions bulk assignment
  assignCustomersToRegion: (regionId: string, customerIds: string[]) => { ok: boolean; error?: string };

  // Cashbox counting & daily/monthly closing
  closeOrCountCashbox: (
    cashboxId: string,
    input: {
      countedBalance: number;
      closeDaily?: boolean;
      closeMonthly?: boolean;
      zeroOut?: boolean;
      notes?: string;
    }
  ) => { ok: boolean; error?: string };

  // Opening Balances (Customers, Branch Currency Accounts & Products — Ledger Transfer Only for Accounts)
  saveOpeningBalanceCustomer: (input: {
    customerId: string;
    amount: number;
    date: string;
    isLedgerTransfer?: boolean;
    ledgerBookRef?: string;
    currencyCode?: string;
    notes?: string;
  }) => { ok: boolean; error?: string };
  saveOpeningBalanceCurrencyAccount: (input: {
    branchId?: string;
    accountName: string;
    currencyCode: string;
    amount: number;
    date: string;
    isLedgerTransfer: boolean;
    ledgerBookRef?: string;
    notes?: string;
  }) => { ok: boolean; error?: string };
  saveOpeningBalanceItem: (input: {
    itemId: string;
    warehouseId: string;
    quantity: number;
    unitCost: number;
    date: string;
    notes?: string;
  }) => { ok: boolean; error?: string };
  deleteOpeningBalance: (id: string) => { ok: boolean; error?: string };

  // Admin News Ticker Announcements
  saveTickerAnnouncement: (input: {
    id?: string;
    text: string;
    level: TickerLevel;
    branchId: string | 'all';
    isActive: boolean;
  }) => { ok: boolean; error?: string };
  toggleTickerAnnouncement: (id: string) => void;
  deleteTickerAnnouncement: (id: string) => void;

  // Customer Messaging Log (SMS / WhatsApp)
  logCustomerMessage: (input: {
    customerId: string;
    customerName: string;
    phone: string;
    channel: 'sms' | 'whatsapp';
    mode: 'auto' | 'manual';
    body: string;
  }) => void;

  // Settings & Backup
  updateSettings: (partial: Partial<AppSettings>) => void;
  restoreBackup: (jsonText: string, options?: { markLicenseActivated?: boolean }) => { ok: boolean; error?: string };
  importFullDatabaseAndLogin: (params: {
    stateJson: string;
    selectedBranchId: string;
    username: string;
    password: string;
    sourceLabel?: string;
  }) => { ok: boolean; error?: string; branchName?: string; userFullName?: string };
  resetDemoData: () => void;

  // Offline-First Sync, Delta Merge & Post-Sync Tamper Alerts
  pendingLateModAlerts: LateModificationAlert[];
  updateSyncConfig: (partial: Partial<OrganizationSyncConfig>) => void;
  updateBranchDocRange: (branchId: string, start: number, end: number) => { ok: boolean; error?: string };
  updateBranchDriveSubfolder: (branchId: string, folderUrl: string) => void;
  resetBranchSyncCursor: (branchId: string) => void;
  exportOrganizationFile: (params: {
    orgSyncEmail: string;
    targetBranchId?: string | 'all';
  }) => { ok: true; pkg: OrganizationSetupPackage; json: string; filename: string } | { ok: false; error: string };
  importOrganizationFile: (params: {
    jsonText: string;
    selectedBranchId: string;
    username: string;
    password: string;
  }) => { ok: boolean; error?: string; branchName?: string; userFullName?: string };
  exportBranchDeltaPackage: (params?: {
    branchId?: string;
    includeAllBranchRecords?: boolean;
  }) => { ok: true; pkg: DeltaSyncPackage; json: string; filename: string } | { ok: false; error: string };
  mergeDeltaPackageJson: (params: {
    jsonText: string;
    policy?: LateEditMergePolicy;
    fileName?: string;
  }) => { ok: true; summary: MergeSummary; newAlerts: LateModificationAlert[] } | { ok: false; error: string };
  mergeDeltaBatchIncremental: (params: {
    candidates: IncomingSyncFileCandidate[];
    policy?: LateEditMergePolicy;
    folderKey?: string;
    ignoreTimestampCursor?: boolean;
  }) => BatchMergeResult;
  resolveLateModAlert: (params: {
    alertId: string;
    decision: 'approved' | 'reverted';
    reviewNote?: string;
  }) => { ok: boolean; error?: string };
  simulateDemoLateEditMerge: () => {
    ok: true;
    summary: MergeSummary;
    newAlerts: LateModificationAlert[];
  } | { ok: false; error: string };
}

const StoreContext = createContext<StoreContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function loadInitialState(): AppState {
  const seed = createCleanInitialState();
  const envSupaUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const envSupaKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const ownerIdDefault = seed.settings.ownerUserId || 'usr-admin';

  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const bridgeRaw = getAndroidBridge()?.loadSqliteState?.();
      if (bridgeRaw && bridgeRaw.trim().startsWith('{')) {
        raw = bridgeRaw;
      }
    }
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppState>;
      if (parsed && Array.isArray(parsed.branches) && Array.isArray(parsed.users) && parsed.settings) {
        const parsedSyncCfg = parsed.settings.syncConfig;
        return {
          ...seed,
          ...parsed,
          subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : seed.subscriptions,
          ownerConfig: parsed.ownerConfig
            ? {
                ...seed.ownerConfig,
                ...parsed.ownerConfig,
                packages:
                  Array.isArray(parsed.ownerConfig.packages) && parsed.ownerConfig.packages.length > 0
                    ? parsed.ownerConfig.packages
                    : seed.ownerConfig.packages,
                announcements: Array.isArray(parsed.ownerConfig.announcements)
                  ? parsed.ownerConfig.announcements
                  : seed.ownerConfig.announcements,
              }
            : seed.ownerConfig,
          currencies: Array.isArray(parsed.currencies) ? parsed.currencies : seed.currencies,
          remittances: Array.isArray(parsed.remittances) ? parsed.remittances : seed.remittances,
          checks: Array.isArray(parsed.checks) ? parsed.checks : seed.checks,
          quotes: Array.isArray(parsed.quotes) ? parsed.quotes : seed.quotes,
          employees: Array.isArray(parsed.employees) ? parsed.employees : seed.employees,
          roles:
            Array.isArray(parsed.roles) && parsed.roles.length > 0
              ? parsed.roles
              : createDefaultRoleDefinitions(ownerIdDefault),
          productLedger: Array.isArray(parsed.productLedger) ? parsed.productLedger : [],
          cashTransfers: Array.isArray(parsed.cashTransfers) ? parsed.cashTransfers : [],
          transferReconciliations: Array.isArray(parsed.transferReconciliations)
            ? parsed.transferReconciliations
            : [],
          branchApprovals: Array.isArray(parsed.branchApprovals) ? parsed.branchApprovals : [],
          dailyShiftClosings: Array.isArray(parsed.dailyShiftClosings)
            ? parsed.dailyShiftClosings
            : [],
          syncOutbox: Array.isArray(parsed.syncOutbox) ? parsed.syncOutbox : [],
          reminders: Array.isArray(parsed.reminders) ? parsed.reminders : seed.reminders,
          networkPartners: Array.isArray(parsed.networkPartners) ? parsed.networkPartners : seed.networkPartners,
          warehouseEntries: Array.isArray(parsed.warehouseEntries) ? parsed.warehouseEntries : seed.warehouseEntries,
          tickerAnnouncements: Array.isArray(parsed.tickerAnnouncements) ? parsed.tickerAnnouncements : seed.tickerAnnouncements,
          messageLogs: Array.isArray(parsed.messageLogs) ? parsed.messageLogs : seed.messageLogs,
          openingBalances: Array.isArray(parsed.openingBalances) ? parsed.openingBalances : seed.openingBalances,
          attendanceRecords: Array.isArray(parsed.attendanceRecords) ? parsed.attendanceRecords : seed.attendanceRecords,
          holidays: Array.isArray(parsed.holidays) ? parsed.holidays : seed.holidays,
          stocktakeReports: Array.isArray(parsed.stocktakeReports) ? parsed.stocktakeReports : seed.stocktakeReports,
          settings: {
            ...seed.settings,
            ...parsed.settings,
            ownerUserId: parsed.settings.ownerUserId || ownerIdDefault,
            syncConfig: {
              ...(seed.settings.syncConfig || getDefaultSyncConfig(parsed.settings.companyEmail)),
              ...(parsedSyncCfg || {}),
              tenantId: parsedSyncCfg?.tenantId || parsed.settings.ownerUserId || ownerIdDefault,
              supabaseUrl: parsedSyncCfg?.supabaseUrl || envSupaUrl || DEFAULT_SUPABASE_URL,
              supabaseAnonKey:
                parsedSyncCfg?.supabaseAnonKey || envSupaKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
              autoSyncEnabled: parsedSyncCfg?.autoSyncEnabled !== false,
              syncIntervalSec: parsedSyncCfg?.syncIntervalSec || 60,
            },
            alertSchedule: { ...seed.settings.alertSchedule!, ...(parsed.settings.alertSchedule || {}) },
            messaging: { ...seed.settings.messaging!, ...(parsed.settings.messaging || {}) },
            defaultWorkSchedule: {
              ...seed.settings.defaultWorkSchedule!,
              ...(parsed.settings.defaultWorkSchedule || {}),
            },
            expenseCategories:
              Array.isArray(parsed.settings.expenseCategories) && parsed.settings.expenseCategories.length > 0
                ? parsed.settings.expenseCategories
                : seed.settings.expenseCategories,
          },
        };
      }
    }
  } catch {
    // fallback to seed
  }
  return {
    ...seed,
    roles: seed.roles && seed.roles.length > 0 ? seed.roles : createDefaultRoleDefinitions(ownerIdDefault),
    productLedger: seed.productLedger || [],
    cashTransfers: seed.cashTransfers || [],
    transferReconciliations: seed.transferReconciliations || [],
    branchApprovals: seed.branchApprovals || [],
    dailyShiftClosings: seed.dailyShiftClosings || [],
    syncOutbox: seed.syncOutbox || [],
    settings: {
      ...seed.settings,
      ownerUserId: ownerIdDefault,
      syncConfig: {
        ...(seed.settings.syncConfig || getDefaultSyncConfig(seed.settings.companyEmail)),
        tenantId: seed.settings.syncConfig?.tenantId || ownerIdDefault,
        supabaseUrl: envSupaUrl || seed.settings.syncConfig?.supabaseUrl || DEFAULT_SUPABASE_URL,
        supabaseAnonKey:
          envSupaKey || seed.settings.syncConfig?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
        autoSyncEnabled: true,
        syncIntervalSec: 60,
      },
    },
  };
}

function loadInitialSession(state: AppState): UserAccount | null {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return state.users.find((u) => u.role === 'admin') ?? state.users[0] ?? null;
    }
    const userId = localStorage.getItem(SESSION_KEY);
    if (userId) {
      return state.users.find((u) => u.id === userId && u.isActive) ?? null;
    }
  } catch {
    // ignore
  }
  return null;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadInitialState());
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => {
    const initial = loadInitialState();
    return loadInitialSession(initial)?.id ?? null;
  });
  const [activeBranchId, setActiveBranchIdState] = useState<string | 'all'>(() => {
    const initial = loadInitialState();
    const locked = initial.settings.syncConfig?.lockedBranchId;
    if (locked && initial.branches.some((b) => b.id === locked)) {
      return locked;
    }
    const u = loadInitialSession(initial);
    if (!u) return 'all';
    return u.role === 'admin' ? 'all' : u.branchId;
  });
  const [activeNav, setActiveNavState] = useState<NavSection>('dashboard');
  const [deepLink, setDeepLink] = useState<DeepLinkTarget | null>(null);
  const [alertsModalOpen, setAlertsModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isOwnerPortal, setIsOwnerPortal] = useState<boolean>(() => {
    try {
      return localStorage.getItem(OWNER_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isOwnerPreviewingSubscriber, setIsOwnerPreviewingSubscriber] = useState(false);
  const [isPlatformOwnerSession, setIsPlatformOwnerSession] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PLATFORM_OWNER_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [connectivity, setConnectivity] = useState<ConnectivitySnapshot>({
    isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    isReachable: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    checkedAt: Date.now(),
    source: 'navigator',
  });
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [lastCloudSyncSummary, setLastCloudSyncSummary] = useState<CloudSyncSummary | null>(null);

  const todayIso = useMemo(() => getTodayIso(), []);
  const stateRef = React.useRef<AppState>(state);
  stateRef.current = state;

  const currentUser = useMemo(
    () => (currentUserId ? state.users.find((u) => u.id === currentUserId) ?? null : null),
    [currentUserId, state.users]
  );

  const syncOutboxCount = useMemo(
    () => (state.syncOutbox || []).filter((o) => o.status !== 'synced').length,
    [state.syncOutbox]
  );

  const pendingSyncBreakdown = useMemo(
    () => buildPendingSyncBreakdown(state),
    [state]
  );

  const offlineSyncHealth = useMemo(() => {
    const rawLastSync =
      lastCloudSyncSummary?.syncedAtIso ||
      state.settings.syncConfig?.lastOnlinePushAt ||
      state.settings.syncConfig?.lastOnlinePullAt;
    const parsedMs =
      typeof rawLastSync === 'number'
        ? rawLastSync
        : rawLastSync
          ? Date.parse(String(rawLastSync))
          : NaN;
    return evaluateOfflineSyncHealth({
      lastOnlineSyncMs: Number.isFinite(parsedMs) ? parsedMs : null,
      nowSystemMs: Date.now(),
      trustedNowMs: getTrustedEpochMs(),
    });
  }, [
    lastCloudSyncSummary?.syncedAtIso,
    state.settings.syncConfig?.lastOnlinePushAt,
    state.settings.syncConfig?.lastOnlinePullAt,
    state.invoices.length,
    state.vouchers.length,
  ]);

  const lastAutoSnapMsRef = React.useRef<number>(0);

  // Sync to localStorage + dual-layer durable storage (Android SQLite WAL & IndexedDB) + Auto Rolling Local Backup
  useEffect(() => {
    let serialized = '';
    try {
      serialized = JSON.stringify(state);
      localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // ignore quota error — IndexedDB / SQLite mirror still saves full state
    }
    if (!serialized) return;
    const timer = window.setTimeout(() => {
      void mirrorStateToDurableStorage(serialized);
      const autoEnabled = state.settings.autoLocalBackupEnabled !== false;
      const nowMs = Date.now();
      if (autoEnabled && nowMs - lastAutoSnapMsRef.current > 5 * 60 * 1000) {
        lastAutoSnapMsRef.current = nowMs;
        void saveSafetySnapshot(state, 'نسخة محلية تلقائية');
        try {
          localStorage.setItem('alkahlani_last_auto_local_backup_iso', new Date(nowMs).toISOString());
        } catch {
          // ignore
        }
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Sync theme & font size classes on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.classList.remove('font-size-sm', 'font-size-md', 'font-size-lg');
    root.classList.add(`font-size-${state.settings.fontSize || 'md'}`);
    root.classList.remove('ui-density-compact', 'ui-density-comfortable', 'ui-density-spacious');
    root.classList.add(`ui-density-${state.settings.uiDensity || 'comfortable'}`);
    root.classList.remove('ui-radius-sharp', 'ui-radius-rounded', 'ui-radius-soft');
    root.classList.add(`ui-radius-${state.settings.uiCardRadius || 'rounded'}`);
  }, [state.settings.theme, state.settings.fontSize, state.settings.uiDensity, state.settings.uiCardRadius]);

  const setActiveBranchId = (id: string | 'all') => {
    if (!currentUser) return;
    const locked = state.settings.syncConfig?.lockedBranchId;
    if (locked && state.branches.some((b) => b.id === locked)) {
      setActiveBranchIdState(locked);
      return;
    }
    if (currentUser.role !== 'admin') {
      const accessible = getUserAccessibleBranchIds(currentUser, state.branches);
      if (id !== 'all' && accessible.includes(id)) {
        setActiveBranchIdState(id);
      } else {
        setActiveBranchIdState(currentUser.branchId);
      }
      return;
    }
    setActiveBranchIdState(id);
  };

  // Concrete branch where new documents are recorded (Section 2: user's working branch, or admin's currently filtered branch if explicitly chosen)
  const workingBranchId = useMemo(() => {
    const locked = state.settings.syncConfig?.lockedBranchId;
    if (locked && state.branches.some((b) => b.id === locked)) {
      return locked;
    }
    if (!currentUser) return state.branches[0]?.id ?? 'br-sanaa';
    if (currentUser.role === 'admin') {
      return activeBranchId === 'all' ? currentUser.branchId : activeBranchId;
    }
    const accessible = getUserAccessibleBranchIds(currentUser, state.branches);
    if (activeBranchId !== 'all' && accessible.includes(activeBranchId)) {
      return activeBranchId;
    }
    return currentUser.branchId;
  }, [currentUser, activeBranchId, state.branches, state.settings.syncConfig?.lockedBranchId]);

  const alerts = useMemo(() => {
    if (!currentUser) {
      return { overdueCustomers: [], lowStockItems: [], pendingTransfersCount: 0 };
    }
    return computeSystemAlerts(
      state,
      activeBranchId,
      currentUser.role,
      currentUser.branchId,
      todayIso,
      currentUser
    );
  }, [state, activeBranchId, currentUser, todayIso]);

  const setActiveNav = (nav: NavSection) => {
    if (nav === 'subscriptions' && !isPlatformOwnerSession) {
      pushToast('error', 'شاشة الاشتراكات متاحة فقط لحساب مالك المنصة / المطور.');
      setActiveNavState('dashboard');
      return;
    }
    if (currentUser && !canAccessScreen(currentUser, workingBranchId, nav, isPlatformOwnerSession)) {
      pushToast('error', 'ليست لديك صلاحية الوصول إلى هذه الشاشة.');
      return;
    }
    setActiveNavState(nav);
  };

  const pushToast = (kind: ToastMessage['kind'], text: string) => {
    const id = makeId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const inferNavFromEntityType = (entityType: string): NavSection | undefined => {
    if (entityType.includes('مبيعات') && entityType.includes('مردود')) return 'sales_return';
    if (entityType.includes('مشتريات') && entityType.includes('مردود')) return 'purchases_return';
    if (entityType.includes('مبيعات')) return 'sales';
    if (entityType.includes('مشتريات')) return 'purchases';
    if (entityType.includes('فاتورة')) return 'sales';
    if (entityType.includes('سند')) return 'vouchers';
    if (entityType.includes('عميل') || entityType.includes('مورد')) return 'parties';
    if (entityType.includes('منطقة')) return 'regions';
    if (entityType.includes('صندوق') || entityType.includes('حساب') || entityType.includes('افتتاحي')) return 'accounting';
    if (entityType.includes('مخزن') || entityType.includes('نقل مخزني') || entityType.includes('إذن إدخال') || entityType.includes('توريد') || entityType.includes('جرد')) return 'warehouses';
    if (entityType.includes('صنف')) return 'inventory';
    if (entityType.includes('موظف') || entityType.includes('دوام') || entityType.includes('حضور') || entityType.includes('استئذان') || entityType.includes('انصراف') || entityType.includes('رواتب')) return 'operations_hub';
    if (entityType.includes('مستخدم') || entityType.includes('فرع')) return 'admin';
    return undefined;
  };

  const makeAudit = (
    user: UserAccount,
    action: AuditAction,
    entityType: string,
    entityId: string,
    entityLabel: string,
    oldValue: string | null,
    newValue: string | null,
    branchId: string | null = workingBranchId,
    notes?: string,
    extra?: {
      fieldChanges?: FieldChangeDiff[];
      targetNav?: NavSection;
      targetTab?: string;
      targetRecordId?: string;
      isAdminOverride?: boolean;
    }
  ): AuditLogEntry => {
    const autoOverride =
      extra?.isAdminOverride ??
      (user.role === 'admin' &&
        Boolean(branchId) &&
        (action === 'create' ||
          action === 'update' ||
          action === 'delete' ||
          action === 'override'));
    const inferredNav = extra?.targetNav ?? inferNavFromEntityType(entityType);
    const inferredTab =
      extra?.targetTab ??
      (entityType.includes('صندوق')
        ? 'cashboxes'
        : entityType.includes('افتتاحي')
        ? 'opening_balances'
        : undefined);
    return {
      id: makeId('aud'),
      timestamp: new Date().toISOString(),
      branchId,
      userId: user.id,
      userName: user.fullName,
      userRole: user.role,
      action,
      entityType,
      entityId,
      entityLabel,
      oldValue,
      newValue,
      notes,
      isAdminOverride: autoOverride,
      fieldChanges: extra?.fieldChanges,
      targetNav: inferredNav,
      targetTab: inferredTab,
      targetRecordId: extra?.targetRecordId ?? entityId,
      acknowledgedByUserIds: [],
    };
  };

  const jumpToRecord: StoreContextValue['jumpToRecord'] = (target) => {
    if (target.nav === 'subscriptions' && !isPlatformOwnerSession) {
      pushToast('error', 'شاشة الاشتراكات متاحة فقط لحساب مالك المنصة / المطور.');
      return;
    }
    if (currentUser && !canAccessScreen(currentUser, target.branchId || workingBranchId, target.nav, isPlatformOwnerSession)) {
      pushToast('error', 'ليست لديك صلاحية الوصول إلى هذه الشاشة.');
      return;
    }
    if (target.branchId && currentUser && hasPermission(currentUser, 'canViewAllBranches')) {
      setActiveBranchIdState(target.branchId);
    }
    setActiveNavState(target.nav);
    setDeepLink({ ...target, nonce: Date.now() + Math.random() });
  };

  const clearDeepLink = () => setDeepLink(null);

  const cashboxAlerts = useMemo(() => {
    if (!currentUser || !canAccessScreen(currentUser, workingBranchId, 'accounting', isPlatformOwnerSession)) {
      return [];
    }
    const visibleCashboxes =
      hasPermission(currentUser, 'canViewAllBranches')
        ? activeBranchId === 'all'
          ? state.cashboxes
          : state.cashboxes.filter((c) => c.branchId === activeBranchId)
        : state.cashboxes.filter((c) => c.branchId === currentUser.branchId);
    return computeCashboxAlerts({
      cashboxes: visibleCashboxes,
      branches: state.branches,
      todayIso,
      schedule: state.settings.alertSchedule,
    });
  }, [state.cashboxes, state.branches, currentUser, activeBranchId, workingBranchId, todayIso, state.settings.alertSchedule, isPlatformOwnerSession]);

  const duplicateAlerts = useMemo(() => {
    if (!currentUser) return [];
    const allowAll = hasPermission(currentUser, 'canViewAllBranches');
    const scope = <T extends { branchId: string | null }>(arr: T[]) =>
      allowAll
        ? activeBranchId === 'all'
          ? arr
          : arr.filter((x) => x.branchId === activeBranchId || x.branchId === null)
        : arr.filter((x) => x.branchId === currentUser.branchId || x.branchId === null);
    const canParties = canAccessScreen(currentUser, workingBranchId, 'parties', isPlatformOwnerSession);
    const canInvoices =
      canAccessScreen(currentUser, workingBranchId, 'sales', isPlatformOwnerSession) ||
      canAccessScreen(currentUser, workingBranchId, 'purchases', isPlatformOwnerSession);
    const canVouchers = canAccessScreen(currentUser, workingBranchId, 'vouchers', isPlatformOwnerSession);
    const canAccounting = canAccessScreen(currentUser, workingBranchId, 'accounting', isPlatformOwnerSession);
    return detectDuplicates({
      invoices: canInvoices ? scope(state.invoices) : [],
      customers: canParties ? getVisibleCustomersForUser(scope(state.customers), currentUser, workingBranchId) : [],
      suppliers: canParties ? scope(state.suppliers) : [],
      accounts: canAccounting ? scope(state.accounts) : [],
      vouchers: canVouchers ? scope(state.vouchers) : [],
      branches: state.branches,
    });
  }, [
    currentUser,
    activeBranchId,
    isPlatformOwnerSession,
    state.invoices,
    state.customers,
    state.suppliers,
    state.accounts,
    state.vouchers,
    state.branches,
  ]);

  const unseenAdminOverrides = useMemo(() => {
    if (!currentUser || currentUser.role === 'admin') return [];
    return state.auditLogs.filter(
      (l) =>
        l.isAdminOverride &&
        l.branchId === currentUser.branchId &&
        !(l.acknowledgedByUserIds || []).includes(currentUser.id) &&
        (l.entityType !== 'عميل' ||
          canUserAccessCustomer(currentUser, currentUser.branchId, l.entityId))
    );
  }, [state.auditLogs, currentUser]);

  const acknowledgeAdminOverride = (auditId: string) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      auditLogs: prev.auditLogs.map((l) =>
        l.id === auditId
          ? { ...l, acknowledgedByUserIds: [...new Set([...(l.acknowledgedByUserIds || []), currentUser.id])] }
          : l
      ),
    }));
  };

  const pendingLateModAlerts = useMemo<LateModificationAlert[]>(() => {
    return (state.lateModAlerts || []).filter((a) => a.status === 'pending_review');
  }, [state.lateModAlerts]);

  const freeTrialStatus = useMemo<FreeTrialStatus>(() => {
    const tenant = resolveTenantId(state);
    const activePaidSub = (state.subscriptions || []).find(
      (s) =>
        s.status === 'active' &&
        s.plan !== 'trial' &&
        s.isPaid &&
        (!s.endDate || s.endDate >= todayIso) &&
        ((s.tenantId && s.tenantId === tenant) ||
          s.officeName.trim() === state.settings.companyName.trim())
    );
    const earliestBranchDate =
      state.branches
        .map((b) => (b.createdAt || '').slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort()[0] || todayIso;

    return evaluateFreeTrialStatus({
      createdAtIso: earliestBranchDate,
      todayIso,
      trialDays: state.ownerConfig?.defaultTrialDays ?? 14,
      trustedNowMs: getTrustedEpochMs(),
      systemNowMs: Date.now(),
      hasPaidActiveSubscription: Boolean(activePaidSub),
    });
  }, [state, todayIso]);

  const pendingStocktakeAlerts = useMemo<StocktakeReport[]>(() => {
    return getPendingStocktakeAlerts(state.stocktakeReports || []);
  }, [state.stocktakeReports]);

  const refreshCloudTokenNow: StoreContextValue['refreshCloudTokenNow'] = async () => {
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const refreshToken = stateRef.current.settings.syncConfig?.supabaseRefreshToken;
    if (!refreshToken) return false;
    const res = await refreshSupabaseSession({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      refreshToken,
    });
    if (!res.ok) return false;
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        syncConfig: {
          ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          supabaseAccessToken: res.session.accessToken,
          supabaseRefreshToken: res.session.refreshToken || refreshToken,
          supabaseTokenExpiresAt: res.session.expiresAt,
          ...(res.session.userId ? { cloudUserId: res.session.userId } : {}),
          ...(res.session.email ? { cloudAuthEmail: res.session.email } : {}),
        },
      },
    }));
    return true;
  };

  const signInCloudSession: StoreContextValue['signInCloudSession'] = async (email, password) => {
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const res = await signInWithSupabasePassword({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      email,
      password,
    });
    if (!res.ok) {
      pushToast('error', res.error);
      return { ok: false, error: res.error };
    }
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        syncConfig: {
          ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          supabaseAccessToken: res.session.accessToken,
          supabaseRefreshToken: res.session.refreshToken,
          supabaseTokenExpiresAt: res.session.expiresAt,
          ...(res.session.userId ? { cloudUserId: res.session.userId } : {}),
          cloudAuthEmail: res.session.email || email.trim().toLowerCase(),
        },
      },
    }));
    pushToast('success', 'تم ربط جلسة المصادقة السحابية (Supabase Auth JWT) وتفعيل التحديث التلقائي.');
    return { ok: true };
  };

  const syncRemoteSubscriptionsNow: StoreContextValue['syncRemoteSubscriptionsNow'] = async (
    silent = false
  ) => {
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
    const res = await fetchRemoteSubscriptions({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
    });
    if (!res.ok) {
      if (!silent) pushToast('warning', `تعذر مزامنة الاشتراكات من السحابة (${res.error}).`);
      return { ok: false, error: res.error };
    }
    setState((prev) => {
      const merged = new Map<string, ClientSubscription>();
      for (const localSub of prev.subscriptions) merged.set(localSub.id, localSub);
      for (const remoteSub of res.subscriptions) merged.set(remoteSub.id, remoteSub);
      return {
        ...prev,
        subscriptions: Array.from(merged.values()),
      };
    });
    if (!silent) {
      pushToast('success', `تمت مزامنة ${res.subscriptions.length} اشتراك من قاعدة Supabase.`);
    }
    return { ok: true, count: res.subscriptions.length };
  };

  const joinBranchWithKey: StoreContextValue['joinBranchWithKey'] = async (rawJoinKey) => {
    const cleanKey = normalizeBranchJoinKey(rawJoinKey);
    if (!cleanKey) {
      return { ok: false, error: 'يرجى إدخال رمز الدخول المؤقت للفرع.' };
    }
    const resolved = resolveSupabaseConfig(stateRef.current.settings.syncConfig);

    // Ensure an anonymous Supabase JWT session BEFORE verifying/joining so branch_devices is bound for full RLS push/pull
    const anonSessionRes = await ensureAnonymousSupabaseSession({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      accessToken: stateRef.current.settings.syncConfig?.supabaseAccessToken,
      refreshToken: stateRef.current.settings.syncConfig?.supabaseRefreshToken,
      expiresAt: stateRef.current.settings.syncConfig?.supabaseTokenExpiresAt,
    });
    const anonSession = anonSessionRes.ok ? anonSessionRes.session : undefined;

    const remoteRes = await verifyBranchJoinKeyRemote({
      supabaseUrl: resolved.supabaseUrl,
      supabaseAnonKey: resolved.supabaseAnonKey,
      accessToken: anonSession?.accessToken,
      joinKey: cleanKey,
    });

    const nowIso = getTrustedIsoTimestamp();

    const mergeByIdOrGlobal = <T extends { id: string; globalId?: string }>(
      localRows: T[],
      remoteRows: T[]
    ): T[] => {
      if (remoteRows.length === 0) return localRows;
      const map = new Map<string, T>();
      for (const item of localRows) map.set(item.globalId || item.id, item);
      for (const item of remoteRows) map.set(item.globalId || item.id, item);
      return Array.from(map.values());
    };

    const pickAndAutoLoginBranchUser = (
      branch: Branch,
      candidateUsers: UserAccount[],
      defaultTenantUid: string
    ) => {
      const branchActiveUsers = candidateUsers.filter(
        (u) => u.branchId === branch.id && u.isActive !== false && u.role !== 'admin'
      );
      const branchAnyActive = candidateUsers.filter(
        (u) => u.branchId === branch.id && u.isActive !== false
      );
      let operator: UserAccount | undefined =
        branchActiveUsers.find((u) => u.role === 'branch_manager') ||
        branchActiveUsers[0] ||
        branchAnyActive[0];

      let provisionedOperator: UserAccount | null = null;
      if (!operator) {
        provisionedOperator = {
          id: `usr-branch-${branch.id}`,
          globalId: generateUuid(),
          tenantId: defaultTenantUid,
          userId: defaultTenantUid,
          username: `branch_${branch.code || branch.id}`,
          password: '',
          fullName: `مدير ${branch.name}`,
          role: 'branch_manager',
          branchId: branch.id,
          phone: branch.phone || '',
          isActive: true,
          syncFlag: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        operator = provisionedOperator;
      }

      if (provisionedOperator) {
        setState((prev) => ({
          ...prev,
          users: prev.users.some((u) => u.id === provisionedOperator!.id)
            ? prev.users
            : [...prev.users, provisionedOperator!],
        }));
      }

      setIsPlatformOwnerSession(false);
      setIsOwnerPortal(false);
      setCurrentUserId(operator.id);
      setActiveBranchIdState(branch.id);
      setActiveNavState('dashboard');
      try {
        localStorage.setItem(SESSION_KEY, operator.id);
        localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
      } catch {
        // ignore
      }
      return operator;
    };

    if (remoteRes.ok) {
      const subObj = remoteRes.subscription as Partial<ClientSubscription> | null | undefined;
      if (subObj) {
        const subCheck = evaluateSubscriptionAccess(
          {
            officeName: String(subObj.officeName || ''),
            maxBranches: Number(subObj.maxBranches || 10),
            endDate: String((subObj as { end_date?: string }).end_date || subObj.endDate || '2099-12-31'),
            status: (subObj.status as ClientSubscription['status']) || 'active',
          },
          todayIso
        );
        if (!subCheck.ok) {
          return { ok: false, error: subCheck.error || 'اشتراك الشركة غير مفعل.' };
        }
      }

      let nextUsersSnapshot: UserAccount[] = [];
      const sanitizedBranch: Branch = {
        ...remoteRes.branch,
        oneTimeJoinToken: undefined,
        oneTimeJoinTokenCreatedAt: undefined,
      };
      const sanitizedBranches: Branch[] = (
        remoteRes.branches.length > 0 ? remoteRes.branches : [sanitizedBranch]
      ).map((b) =>
        b.id === sanitizedBranch.id
          ? { ...b, oneTimeJoinToken: undefined, oneTimeJoinTokenCreatedAt: undefined }
          : b
      );

      setState((prev) => {
        const curCfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
        const existingWhForBranch =
          remoteRes.warehouses.some((w) => w.branchId === sanitizedBranch.id) ||
          prev.warehouses.some((w) => w.branchId === sanitizedBranch.id);
        const existingCbForBranch =
          remoteRes.cashboxes.some((c) => c.branchId === sanitizedBranch.id) ||
          prev.cashboxes.some((c) => c.branchId === sanitizedBranch.id);
        const existingUsersById = new Map(prev.users.map((u) => [u.id, u]));
        const mergedUsers =
          remoteRes.users.length > 0
            ? remoteRes.users.map((ru) => {
                const localMatch = existingUsersById.get(ru.id);
                return {
                  ...ru,
                  ...(localMatch?.password && !ru.password ? { password: localMatch.password } : {}),
                  ...(localMatch?.passwordHash && !ru.passwordHash ? { passwordHash: localMatch.passwordHash } : {}),
                };
              })
            : prev.users;
        nextUsersSnapshot = mergedUsers;

        const mergedWarehouses = mergeByIdOrGlobal(prev.warehouses, remoteRes.warehouses);
        const finalWarehouses = existingWhForBranch
          ? mergedWarehouses
          : [
              ...mergedWarehouses,
              {
                id: `wh-${sanitizedBranch.id}`,
                branchId: sanitizedBranch.id,
                name: `مخزن ${sanitizedBranch.name}`,
                location: sanitizedBranch.address || sanitizedBranch.city,
                isPrimary: true,
              },
            ];

        const mergedCashboxes = mergeByIdOrGlobal(prev.cashboxes, remoteRes.cashboxes);
        const finalCashboxes = existingCbForBranch
          ? mergedCashboxes
          : [
              ...mergedCashboxes,
              {
                id: `cb-${sanitizedBranch.id}`,
                branchId: sanitizedBranch.id,
                name: `صندوق ${sanitizedBranch.name}`,
                openingBalance: 0,
                balance: 0,
                isPrimary: true,
              },
            ];

        return {
          ...prev,
          branches: sanitizedBranches,
          roles: remoteRes.roles.length > 0 ? remoteRes.roles : prev.roles,
          employees: remoteRes.employees.length > 0 ? remoteRes.employees : prev.employees,
          users: mergedUsers,
          warehouses: finalWarehouses,
          cashboxes: finalCashboxes,
          customers: mergeByIdOrGlobal(prev.customers, remoteRes.customers),
          items: mergeByIdOrGlobal(prev.items, remoteRes.items),
          settings: {
            ...prev.settings,
            hasRegisteredAccount: true,
            companyName: remoteRes.company?.companyName?.trim() || prev.settings.companyName,
            phone: remoteRes.company?.phone?.trim() || prev.settings.phone,
            ownerUserId: remoteRes.userId || prev.settings.ownerUserId,
            syncConfig: {
              ...curCfg,
              tenantId: remoteRes.tenantId || remoteRes.userId,
              cloudUserId: remoteRes.userId || curCfg.cloudUserId,
              supabaseUrl: resolved.supabaseUrl,
              supabaseAnonKey: resolved.supabaseAnonKey,
              ...(anonSession?.accessToken ? { supabaseAccessToken: anonSession.accessToken } : {}),
              ...(anonSession?.refreshToken ? { supabaseRefreshToken: anonSession.refreshToken } : {}),
              ...(anonSession?.expiresAt ? { supabaseTokenExpiresAt: anonSession.expiresAt } : {}),
              deviceRole: 'branch_offline',
              lockedBranchId: sanitizedBranch.id,
              branchJoinKey: cleanKey,
              licenseLockedLocally: true,
              licenseActivatedViaImportAt: curCfg.licenseActivatedViaImportAt || nowIso,
              masterKeyRequiredForAdminOverride: true,
            },
          },
        };
      });

      pickAndAutoLoginBranchUser(
        sanitizedBranch,
        nextUsersSnapshot.length > 0 ? nextUsersSnapshot : stateRef.current.users,
        remoteRes.tenantId || remoteRes.userId
      );
      window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
      if (anonSession?.accessToken) {
        window.setTimeout(() => {
          void runCloudSyncNow(true);
        }, 250);
      }
      pushToast(
        'success',
        `تم ربط فرع «${sanitizedBranch.name}» والدخول التلقائي! يمكنك العمل بدون إنترنت فوراً.`
      );
      return { ok: true, branchName: sanitizedBranch.name };
    }

    // Offline / local fallback: match one_time_join_token or branch_join_key against local state
    const localBranch = stateRef.current.branches.find(
      (b) =>
        (b.oneTimeJoinToken && normalizeBranchJoinKey(b.oneTimeJoinToken) === cleanKey) ||
        normalizeBranchJoinKey(b.branchJoinKey || '') === cleanKey
    );
    if (localBranch && localBranch.isActive !== false) {
      const matchedViaOneTime = Boolean(
        localBranch.oneTimeJoinToken && normalizeBranchJoinKey(localBranch.oneTimeJoinToken) === cleanKey
      );
      const tenant = localBranch.tenantId || resolveTenantId(stateRef.current);
      const matchedSub = stateRef.current.subscriptions.find(
        (s) =>
          (s.tenantId && s.tenantId === tenant) ||
          s.officeName.trim() === stateRef.current.settings.companyName.trim()
      );
      if (matchedSub) {
        const subCheck = evaluateSubscriptionAccess(matchedSub, todayIso);
        if (!subCheck.ok) return { ok: false, error: subCheck.error || 'اشتراك الشركة غير مفعل.' };
      }
      setState((prev) => {
        const curCfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
        return {
          ...prev,
          branches: matchedViaOneTime
            ? prev.branches.map((b) =>
                b.id === localBranch.id
                  ? { ...b, oneTimeJoinToken: undefined, oneTimeJoinTokenCreatedAt: undefined }
                  : b
              )
            : prev.branches,
          settings: {
            ...prev.settings,
            hasRegisteredAccount: true,
            syncConfig: {
              ...curCfg,
              tenantId: tenant,
              deviceRole: 'branch_offline',
              lockedBranchId: localBranch.id,
              branchJoinKey: cleanKey,
              licenseLockedLocally: true,
              licenseActivatedViaImportAt: curCfg.licenseActivatedViaImportAt || nowIso,
              masterKeyRequiredForAdminOverride: true,
            },
          },
        };
      });
      pickAndAutoLoginBranchUser(localBranch, stateRef.current.users, tenant);
      window.dispatchEvent(new CustomEvent('alk-license-state-changed'));
      pushToast(
        'success',
        `تم ربط فرع «${localBranch.name}» والدخول التلقائي بنجاح! يعمل النظام الآن أوفلاين بالكامل.`
      );
      return { ok: true, branchName: localBranch.name };
    }

    return {
      ok: false,
      error: remoteRes.error || 'الرمز المؤقت أو مفتاح ربط الفرع غير صحيح أو منتهي الاستخدام.',
    };
  };

  const runCloudSyncNow: StoreContextValue['runCloudSyncNow'] = async (silent = false) => {
    setIsCloudSyncing(true);
    try {
      const cfg = stateRef.current.settings.syncConfig;
      const resolved = resolveSupabaseConfig(cfg);
      let activeAccessToken = (cfg?.supabaseAccessToken || '').trim();
      let latestRefreshToken = cfg?.supabaseRefreshToken;
      let latestExpiresAt = cfg?.supabaseTokenExpiresAt || 0;
      const expiresAt = cfg?.supabaseTokenExpiresAt || 0;

      if (
        cfg?.supabaseRefreshToken &&
        expiresAt > 0 &&
        Date.now() > expiresAt - 60_000
      ) {
        const refreshed = await refreshSupabaseSession({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          refreshToken: cfg.supabaseRefreshToken,
        });
        if (refreshed.ok) {
          activeAccessToken = refreshed.session.accessToken;
          latestRefreshToken = refreshed.session.refreshToken || latestRefreshToken;
          latestExpiresAt = refreshed.session.expiresAt || latestExpiresAt;
        } else {
          activeAccessToken = '';
        }
      }

      const snap = await checkRealInternetConnectivity({
        probeUrl: resolved.supabaseUrl,
        anonKey: resolved.supabaseAnonKey,
      });
      setConnectivity(snap);

      // If this device is a branch device without a valid access token yet, bind an anonymous JWT via branchJoinKey
      if (snap.isReachable && !activeAccessToken && cfg?.branchJoinKey) {
        const anonRes = await ensureAnonymousSupabaseSession({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          refreshToken: latestRefreshToken,
          expiresAt: latestExpiresAt,
        });
        if (anonRes.ok && anonRes.session.accessToken) {
          const bindRes = await bindBranchDeviceSessionRemote({
            supabaseUrl: resolved.supabaseUrl,
            supabaseAnonKey: resolved.supabaseAnonKey,
            accessToken: anonRes.session.accessToken,
            joinKey: cfg.branchJoinKey,
            staffUserId: currentUser?.id,
          });
          if (bindRes.ok) {
            activeAccessToken = anonRes.session.accessToken;
            latestRefreshToken = anonRes.session.refreshToken;
            latestExpiresAt = anonRes.session.expiresAt || 0;
            setState((prev) => ({
              ...prev,
              settings: {
                ...prev.settings,
                syncConfig: {
                  ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
                  supabaseAccessToken: activeAccessToken,
                  ...(latestRefreshToken ? { supabaseRefreshToken: latestRefreshToken } : {}),
                  ...(latestExpiresAt ? { supabaseTokenExpiresAt: latestExpiresAt } : {}),
                  ...(bindRes.tenantId ? { tenantId: bindRes.tenantId } : {}),
                },
              },
            }));
          }
        }
      }

      if (silent && !activeAccessToken) {
        const queuedCount = (stateRef.current.syncOutbox || []).filter(
          (e) => e.status !== 'synced'
        ).length;
        const queuedOutcome: CloudSyncSummary = {
          ok: true,
          mode: 'offline_queued',
          pushedCount: 0,
          deletedCount: 0,
          pulledCount: 0,
          remainingOutboxCount: queuedCount,
          syncedAtIso: getTrustedIsoTimestamp(),
          message: 'تم حفظ العمليات محلياً وسيتم رفعها تلقائياً بمجرد تفعيل جلسة المزامنة السحابية.',
          nextState: stateRef.current,
        };
        setLastCloudSyncSummary(queuedOutcome);
        return queuedOutcome;
      }

      const outcome = await runCloudSyncAll({
        state: stateRef.current,
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: activeAccessToken,
        isOnline: snap.isReachable,
        onRefreshToken: async () => {
          const rt = stateRef.current.settings.syncConfig?.supabaseRefreshToken;
          if (rt) {
            const res = await refreshSupabaseSession({
              supabaseUrl: resolved.supabaseUrl,
              supabaseAnonKey: resolved.supabaseAnonKey,
              refreshToken: rt,
            });
            if (res.ok) return res.session;
          }
          const jk = stateRef.current.settings.syncConfig?.branchJoinKey;
          if (jk) {
            const anon = await ensureAnonymousSupabaseSession({
              supabaseUrl: resolved.supabaseUrl,
              supabaseAnonKey: resolved.supabaseAnonKey,
            });
            if (anon.ok && anon.session.accessToken) {
              const bound = await bindBranchDeviceSessionRemote({
                supabaseUrl: resolved.supabaseUrl,
                supabaseAnonKey: resolved.supabaseAnonKey,
                accessToken: anon.session.accessToken,
                joinKey: jk,
                staffUserId: currentUser?.id,
              });
              if (bound.ok) return anon.session;
            }
          }
          return null;
        },
      });
      setState((prev) => mergeCloudSyncOutcomeIntoLatestState(prev, outcome));
      setLastCloudSyncSummary(outcome);
      if (!silent) {
        if (outcome.mode === 'synced') {
          pushToast('success', outcome.message);
        } else if (outcome.mode === 'offline_queued') {
          pushToast('info', outcome.message);
        } else {
          pushToast('warning', outcome.message);
        }
      }
      return outcome;
    } finally {
      setIsCloudSyncing(false);
    }
  };

  const runSyncRepair: StoreContextValue['runSyncRepair'] = (params) => {
    const validTable: SyncableTableName | 'all' =
      params.tableName === 'all' ||
      (SYNCABLE_TABLE_NAMES as readonly string[]).includes(params.tableName)
        ? (params.tableName as SyncableTableName | 'all')
        : 'all';
    const res = repairSyncRange({
      state: stateRef.current,
      tableName: validTable,
      fromDateIso: params.fromDateIso,
      toDateIso: params.toDateIso,
      mode: params.mode,
    });
    if (res.ok) {
      setState(res.nextState);
      pushToast('success', res.message);
    } else {
      pushToast('error', res.message);
    }
    return { ok: res.ok, affectedCount: res.affectedCount, message: res.message };
  };

  // Monitor real connectivity + auto-sync when coming back online or on periodic interval
  useEffect(() => {
    const syncCfg = state.settings.syncConfig;
    const autoEnabled = syncCfg?.autoSyncEnabled !== false;
    void checkRealInternetConnectivity({
      probeUrl: syncCfg?.supabaseUrl || DEFAULT_SUPABASE_URL,
      anonKey: syncCfg?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
    }).then(setConnectivity);

    const canAutoSync = () => {
      const c = stateRef.current.settings.syncConfig;
      if (!currentUserId || c?.autoSyncEnabled === false) return false;
      const hasSessionOrJoinKey = Boolean(c?.supabaseAccessToken?.trim() || c?.branchJoinKey?.trim());
      const hasUuidTenant = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        (c?.tenantId || c?.cloudUserId || '').trim()
      );
      return hasSessionOrJoinKey && hasUuidTenant;
    };

    const unsubscribe = subscribeConnectivityEvents({
      onStatusChange: (snap) => setConnectivity(snap),
      onReconnect: () => {
        if (canAutoSync()) {
          void runCloudSyncNow(true);
        }
      },
      probeUrl: syncCfg?.supabaseUrl || DEFAULT_SUPABASE_URL,
      anonKey: syncCfg?.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
    });

    const syncIntervalMs = Math.max(
      15000,
      (syncCfg?.syncIntervalSec || 60) * 1000
    );
    const timer = autoEnabled
      ? window.setInterval(() => {
          if (canAutoSync()) {
            void runCloudSyncNow(true);
          }
        }, syncIntervalMs)
      : null;

    return () => {
      unsubscribe();
      if (timer !== null) window.clearInterval(timer);
    };
  }, [
    currentUserId,
    state.settings.syncConfig?.autoSyncEnabled,
    state.settings.syncConfig?.syncIntervalSec,
    state.settings.syncConfig?.supabaseUrl,
    state.settings.syncConfig?.supabaseAnonKey,
  ]);

  // Debounced immediate push whenever new pending mutations enter syncOutbox while online & authenticated
  const pendingNewOutboxCount = useMemo(
    () => (state.syncOutbox || []).filter((o) => o.status === 'pending').length,
    [state.syncOutbox]
  );

  useEffect(() => {
    const syncCfg = stateRef.current.settings.syncConfig;
    if (
      !currentUserId ||
      pendingNewOutboxCount === 0 ||
      !connectivity.isOnline ||
      syncCfg?.autoSyncEnabled === false
    ) {
      return;
    }
    const hasSessionOrJoinKey = Boolean(
      syncCfg?.supabaseAccessToken?.trim() || syncCfg?.branchJoinKey?.trim()
    );
    const hasUuidTenant = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      (syncCfg?.tenantId || syncCfg?.cloudUserId || '').trim()
    );
    if (!hasSessionOrJoinKey || !hasUuidTenant) return;

    const debounceId = window.setTimeout(() => {
      void runCloudSyncNow(true);
    }, 1500);
    return () => window.clearTimeout(debounceId);
  }, [
    pendingNewOutboxCount,
    currentUserId,
    connectivity.isOnline,
    state.settings.syncConfig?.autoSyncEnabled,
    state.settings.syncConfig?.supabaseAccessToken,
    state.settings.syncConfig?.branchJoinKey,
    state.settings.syncConfig?.tenantId,
    state.settings.syncConfig?.cloudUserId,
  ]);

  // Event-driven in-app toast alerts for overdue due-dates, expiring subscriptions, pending branch transfers & late edits
  const notifiedEventsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!currentUser || isOwnerPortal) return;
    const keys = notifiedEventsRef.current;

    if (alerts.overdueCustomers.length > 0 && canAccessScreen(currentUser, workingBranchId, 'parties', isPlatformOwnerSession)) {
      const k = `overdue:${todayIso}:${alerts.overdueCustomers.length}`;
      if (!keys.has(k)) {
        keys.add(k);
        pushToast(
          'warning',
          `تنبيه تحصيل: يوجد ${alerts.overdueCustomers.length} عميل متجاوز لموعد الاستحقاق.`
        );
      }
    }

    if (canAccessScreen(currentUser, workingBranchId, 'transfers', isPlatformOwnerSession) || currentUser.role === 'admin') {
      const pendingApprovalsCount = (state.branchApprovals || []).filter((a) => a.status === 'pending').length;
      const pendingCashTransfers = (state.cashTransfers || []).filter((t) => t.status === 'pending').length;
      const totalPendingBranchOps = alerts.pendingTransfersCount + pendingCashTransfers + pendingApprovalsCount;
      if (totalPendingBranchOps > 0) {
        const k = `branch-ops:${totalPendingBranchOps}`;
        if (!keys.has(k)) {
          keys.add(k);
          pushToast(
            'info',
            `يوجد ${totalPendingBranchOps} تحويل أو طلب اعتماد بانتظار المراجعة بين الفروع.`
          );
        }
      }
    }

    if (currentUser.role === 'admin' && pendingLateModAlerts.length > 0) {
      const k = `late-edits:${pendingLateModAlerts.length}`;
      if (!keys.has(k)) {
        keys.add(k);
        pushToast(
          'warning',
          `تنبيه رقابي: يوجد ${pendingLateModAlerts.length} تعديل متأخر بعد المزامنة بانتظار الاعتماد.`
        );
      }
    }

    if (currentUser.role === 'admin') {
      const tenant = resolveTenantId(state);
      const mySub = (state.subscriptions || []).find(
        (s) =>
          (s.tenantId && s.tenantId === tenant) ||
          s.officeName.trim() === state.settings.companyName.trim()
      );
      if (mySub) {
        const rem = daysRemaining(mySub.endDate, todayIso);
        if (rem <= 7) {
          const k = `sub-exp:${mySub.id}:${rem <= 0 ? 'expired' : 'soon'}`;
          if (!keys.has(k)) {
            keys.add(k);
            pushToast(
              rem < 0 ? 'error' : 'warning',
              rem < 0
                ? `انتهت صلاحية اشتراك «${mySub.officeName}» بتاريخ ${mySub.endDate}.`
                : `تذكير الاشتراك: يتبقى ${rem} يوم على انتهاء اشتراك «${mySub.officeName}».`
            );
          }
        }
      }
    }
  }, [
    currentUser,
    isOwnerPortal,
    isPlatformOwnerSession,
    todayIso,
    alerts.overdueCustomers.length,
    alerts.pendingTransfersCount,
    state.branchApprovals,
    state.cashTransfers,
    pendingLateModAlerts.length,
    state.subscriptions,
    state.settings.companyName,
  ]);

  const login: StoreContextValue['login'] = async (
    username,
    password,
    selectedBranchId
  ) => {
    const trimmedPass = password.trim();
    const curState = stateRef.current;

    // 1. Standard Store Owner / Branch Manager / Employee credential lookup (username, fullName, phone, email)
    let auth = matchUserCredentials({
      users: curState.users,
      branches: curState.branches,
      username,
      password,
      selectedBranchId,
    });

    // If the branch was freshly joined via verify_and_join_branch RPC (which securely strips password fields),
    // bind the employee's first-time offline PIN locally on this joined device when password length >= 3.
    const syncCfg = curState.settings.syncConfig;
    const isJoinedDevice = Boolean(syncCfg?.licenseLockedLocally && syncCfg?.branchJoinKey);
    let pinBoundUserId: string | null = null;
    if (
      !auth.ok &&
      auth.reason === 'wrong_password' &&
      auth.user &&
      !auth.user.password &&
      !auth.user.passwordHash &&
      auth.user.isActive &&
      isJoinedDevice &&
      trimmedPass.length >= 3 &&
      (auth.user.branchId === syncCfg?.lockedBranchId || auth.user.role === 'admin')
    ) {
      const targetUser: UserAccount = {
        ...auth.user,
        password: trimmedPass,
        passwordHash: hashUserPassword(trimmedPass),
      };
      const retryAuth = matchUserCredentials({
        users: curState.users.map((u) => (u.id === targetUser.id ? targetUser : u)),
        branches: curState.branches,
        username,
        password: trimmedPass,
        selectedBranchId,
      });
      if (retryAuth.ok) {
        auth = retryAuth;
        pinBoundUserId = targetUser.id;
      }
    }

    // 2. Multi-Device Cloud Login via verify_cloud_user_login RPC (supports Admin & Branch Staff by email, phone, username, or name) + Supabase Auth fallback
    if (
      !auth.ok &&
      (auth.reason === 'not_found' || auth.reason === 'wrong_password') &&
      connectivity.isOnline &&
      trimmedPass.length >= 3
    ) {
      const cleanId = username.trim();
      const digitsOnly = cleanId.replace(/[^\d]/g, '');
      const resolvedCfg = resolveSupabaseConfig(syncCfg);

      const cloudVerify = await verifyCloudUserLoginRemote({
        supabaseUrl: resolvedCfg.supabaseUrl,
        supabaseAnonKey: resolvedCfg.supabaseAnonKey,
        accessToken: syncCfg?.supabaseAccessToken,
        refreshToken: syncCfg?.supabaseRefreshToken,
        expiresAt: syncCfg?.supabaseTokenExpiresAt,
        identifier: cleanId,
        password: trimmedPass,
      });

      if (cloudVerify.ok && cloudVerify.user && cloudVerify.session?.accessToken) {
        const remoteTenant = cloudVerify.tenantId || cloudVerify.user.tenantId || cloudVerify.userId;
        const remoteOwnerUid = cloudVerify.userId || cloudVerify.user.userId || remoteTenant;
        const verifiedBranch = cloudVerify.branch;
        const seedBase = createCleanInitialState();
        const hydrationBase: AppState = {
          ...seedBase,
          ownerConfig: curState.ownerConfig,
          subscriptions: curState.subscriptions,
          users: [cloudVerify.user],
          branches: verifiedBranch ? [verifiedBranch] : [],
          warehouses: [],
          cashboxes: [],
          employees: [],
          roles: [],
          customers: [],
          suppliers: [],
          items: [],
          invoices: [],
          vouchers: [],
          stockTransfers: [],
          cashTransfers: [],
          transferReconciliations: [],
          branchApprovals: [],
          dailyShiftClosings: [],
          productLedger: [],
          syncOutbox: [],
          settings: {
            ...seedBase.settings,
            hasRegisteredAccount: true,
            ownerUserId: remoteOwnerUid,
            companyName: cloudVerify.company?.companyName?.trim() || seedBase.settings.companyName,
            phone: cloudVerify.company?.phone?.trim() || cloudVerify.user.phone || seedBase.settings.phone,
            companyEmail: cloudVerify.user.email || seedBase.settings.companyEmail,
            syncConfig: {
              ...(seedBase.settings.syncConfig || getDefaultSyncConfig(cloudVerify.user.email)),
              supabaseUrl: resolvedCfg.supabaseUrl,
              supabaseAnonKey: resolvedCfg.supabaseAnonKey,
              supabaseAccessToken: cloudVerify.session.accessToken,
              supabaseRefreshToken: cloudVerify.session.refreshToken,
              supabaseTokenExpiresAt: cloudVerify.session.expiresAt,
              cloudUserId: remoteOwnerUid,
              tenantId: remoteTenant,
              cloudAuthEmail: cloudVerify.user.email || '',
              orgSyncEmail: cloudVerify.user.email || '',
              deviceRole: cloudVerify.user.role === 'admin' ? 'hq_admin' : 'branch_offline',
              lockedBranchId: cloudVerify.user.role === 'admin' ? undefined : cloudVerify.user.branchId,
              branchJoinKey:
                verifiedBranch?.branchJoinKey || syncCfg?.branchJoinKey,
              licenseLockedLocally: true,
              tableSyncWatermarks: {},
              lastOnlinePullAt: 0,
            },
          },
        };

        const pulledOutcome = await runCloudSyncAll({
          state: hydrationBase,
          supabaseUrl: resolvedCfg.supabaseUrl,
          supabaseAnonKey: resolvedCfg.supabaseAnonKey,
          accessToken: cloudVerify.session.accessToken,
          isOnline: true,
        });

        let hydratedState = pulledOutcome.nextState;
        const verifiedUser: UserAccount = {
          ...cloudVerify.user,
          password: trimmedPass,
          passwordHash: cloudVerify.user.passwordHash || hashUserPassword(trimmedPass),
        };
        const hasVerifiedInPulled = hydratedState.users.some((u) => u.id === verifiedUser.id);
        hydratedState = {
          ...hydratedState,
          users: hasVerifiedInPulled
            ? hydratedState.users.map((u) => (u.id === verifiedUser.id ? { ...u, ...verifiedUser } : u))
            : [verifiedUser, ...hydratedState.users],
          settings: {
            ...hydratedState.settings,
            hasRegisteredAccount: true,
          },
        };

        const targetBranch =
          verifiedUser.role === 'admin'
            ? selectedBranchId && selectedBranchId !== 'auto'
              ? selectedBranchId
              : 'all'
            : verifiedUser.branchId || verifiedBranch?.id || hydratedState.branches[0]?.id || '';

        setState(hydratedState);
        setIsPlatformOwnerSession(false);
        setIsOwnerPortal(false);
        setCurrentUserId(verifiedUser.id);
        setActiveBranchIdState(targetBranch);
        setActiveNavState('dashboard');
        try {
          localStorage.setItem(SESSION_KEY, verifiedUser.id);
          localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
        } catch {
          // ignore
        }
        const userAlerts = computeSystemAlerts(
          hydratedState,
          targetBranch,
          verifiedUser.role,
          verifiedUser.branchId,
          todayIso,
          verifiedUser
        );
        if (userAlerts.overdueCustomers.length > 0 || userAlerts.lowStockItems.length > 0) {
          setAlertsModalOpen(true);
        }
        pushToast(
          'success',
          `مرحباً ${verifiedUser.fullName}! تم تسجيل الدخول واستعادة بيانات السحابة بنجاح (${pulledOutcome.pulledCount} سجل).`
        );
        return { ok: true, isPlatformOwner: false };
      }

      // Fallback for legacy Auth-only admin accounts without password_hash column in public.users
      const candidateEmail =
        (!cloudVerify.ok && cloudVerify.fallbackEmail ? cloudVerify.fallbackEmail.toLowerCase() : '') ||
        (cleanId.includes('@')
          ? cleanId.toLowerCase()
          : digitsOnly.length >= 6
            ? derivePhoneAuthEmail('+967', digitsOnly)
            : '');

      if (candidateEmail && (cloudVerify.ok === false && (cloudVerify.code === 'auth_fallback' || cloudVerify.code === 'not_found' || !cloudVerify.networkError))) {
        const cloudSignIn = await signInWithSupabasePassword({
          supabaseUrl: resolvedCfg.supabaseUrl,
          supabaseAnonKey: resolvedCfg.supabaseAnonKey,
          email: candidateEmail,
          password: trimmedPass,
        });

        if (cloudSignIn.ok && cloudSignIn.session.accessToken && cloudSignIn.session.userId) {
          const remoteUid = cloudSignIn.session.userId;
          const seedBase = createCleanInitialState();
          const hydrationBase: AppState = {
            ...seedBase,
            ownerConfig: curState.ownerConfig,
            subscriptions: curState.subscriptions,
            users: [],
            branches: [],
            warehouses: [],
            cashboxes: [],
            employees: [],
            roles: [],
            customers: [],
            suppliers: [],
            items: [],
            invoices: [],
            vouchers: [],
            stockTransfers: [],
            cashTransfers: [],
            transferReconciliations: [],
            branchApprovals: [],
            dailyShiftClosings: [],
            productLedger: [],
            syncOutbox: [],
            settings: {
              ...seedBase.settings,
              hasRegisteredAccount: true,
              ownerUserId: remoteUid,
              companyEmail: cloudSignIn.session.email || candidateEmail,
              syncConfig: {
                ...(seedBase.settings.syncConfig || getDefaultSyncConfig(candidateEmail)),
                supabaseUrl: resolvedCfg.supabaseUrl,
                supabaseAnonKey: resolvedCfg.supabaseAnonKey,
                supabaseAccessToken: cloudSignIn.session.accessToken,
                supabaseRefreshToken: cloudSignIn.session.refreshToken,
                supabaseTokenExpiresAt: cloudSignIn.session.expiresAt,
                cloudUserId: remoteUid,
                tenantId: remoteUid,
                cloudAuthEmail: cloudSignIn.session.email || candidateEmail,
                orgSyncEmail: cloudSignIn.session.email || candidateEmail,
                tableSyncWatermarks: {},
                lastOnlinePullAt: 0,
              },
            },
          };

          const pulledOutcome = await runCloudSyncAll({
            state: hydrationBase,
            supabaseUrl: resolvedCfg.supabaseUrl,
            supabaseAnonKey: resolvedCfg.supabaseAnonKey,
            accessToken: cloudSignIn.session.accessToken,
            isOnline: true,
          });

          let hydratedState = pulledOutcome.nextState;
          let matchedRemoteUser =
            hydratedState.users.find(
              (u) =>
                (u.email || '').trim().toLowerCase() === candidateEmail ||
                u.role === 'admin'
            ) || hydratedState.users[0];

          const fallbackMainBranch = hydratedState.branches[0];
          const hashedPass = hashUserPassword(trimmedPass);
          if (!matchedRemoteUser) {
            matchedRemoteUser = {
              id: `usr-${remoteUid.slice(-8)}`,
              globalId: generateUuid(),
              tenantId: remoteUid,
              userId: remoteUid,
              username: cleanId,
              password: trimmedPass,
              passwordHash: hashedPass,
              fullName: cleanId,
              role: 'admin',
              branchId: fallbackMainBranch?.id || '',
              phone: digitsOnly,
              email: cloudSignIn.session.email || candidateEmail,
              isActive: true,
              syncFlag: 1,
              createdAt: getTrustedIsoTimestamp(),
              updatedAt: getTrustedIsoTimestamp(),
            };
            hydratedState = {
              ...hydratedState,
              users: [matchedRemoteUser, ...hydratedState.users],
            };
          } else {
            const boundId = matchedRemoteUser.id;
            matchedRemoteUser = {
              ...matchedRemoteUser,
              password: trimmedPass,
              passwordHash: matchedRemoteUser.passwordHash || hashedPass,
              userId: remoteUid,
              tenantId: remoteUid,
            };
            hydratedState = {
              ...hydratedState,
              users: hydratedState.users.map((u) => (u.id === boundId ? matchedRemoteUser! : u)),
            };
          }

          if (hydratedState.branches.length > 0 && fallbackMainBranch?.name) {
            hydratedState = {
              ...hydratedState,
              settings: {
                ...hydratedState.settings,
                hasRegisteredAccount: true,
                companyName: fallbackMainBranch.name.replace(/ — الفرع الرئيسي$/, '') || hydratedState.settings.companyName,
              },
            };
          }

          const targetBranch =
            matchedRemoteUser.role === 'admin'
              ? selectedBranchId && selectedBranchId !== 'auto'
                ? selectedBranchId
                : 'all'
              : matchedRemoteUser.branchId;

          setState(hydratedState);
          setIsPlatformOwnerSession(false);
          setIsOwnerPortal(false);
          setCurrentUserId(matchedRemoteUser.id);
          setActiveBranchIdState(targetBranch);
          setActiveNavState('dashboard');
          try {
            localStorage.setItem(SESSION_KEY, matchedRemoteUser.id);
            localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
          } catch {
            // ignore
          }
          pushToast(
            'success',
            `تم تسجيل الدخول واستعادة بيانات السحابة بنجاح (${pulledOutcome.pulledCount} سجل).`
          );
          return { ok: true, isPlatformOwner: false };
        }
      }
    }

    if (!auth.ok) {
      const clean = username.trim();
      const logUser: UserAccount = auth.user || {
        id: 'guest',
        username: clean || 'unknown',
        password: '',
        fullName: clean || 'مستخدم غير معروف',
        role: 'junior',
        branchId: curState.branches[0]?.id || '',
        phone: '',
        isActive: false,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        auditLogs: [
          makeAudit(
            logUser,
            'login_failed',
            auth.reason === 'inactive' ? 'محاولة دخول مرفوضة' : 'محاولة دخول فاشلة',
            auth.user ? auth.user.id : 'auth-fail',
            auth.user ? auth.user.username : clean || 'فارغ',
            null,
            auth.error,
            auth.user ? auth.user.branchId : prev.branches[0]?.id || ''
          ),
          ...prev.auditLogs,
        ],
      }));
      return { ok: false, error: auth.error };
    }

    if (pinBoundUserId) {
      const boundHash = hashUserPassword(trimmedPass);
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === pinBoundUserId ? { ...u, password: trimmedPass, passwordHash: boundHash } : u
        ),
      }));
    }

    const user = auth.user;
    const nextBranch = auth.targetBranchId;

    setIsPlatformOwnerSession(false);
    setIsOwnerPortal(false);
    setCurrentUserId(user.id);
    setActiveBranchIdState(nextBranch);
    setActiveNavState('dashboard');
    try {
      localStorage.setItem(SESSION_KEY, user.id);
      localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
    } catch {
      // ignore
    }
    // Automatic silent background cloud auth for admins / owners when online
    if (connectivity.isOnline && user.role === 'admin' && trimmedPass.length >= 3) {
      const resolvedCfg = resolveSupabaseConfig(stateRef.current.settings.syncConfig);
      const derivedEmail = (
        user.email?.trim() ||
        stateRef.current.settings.syncConfig?.cloudAuthEmail?.trim() ||
        derivePhoneAuthEmail(user.countryCode, user.phone || '')
      ).toLowerCase();
      if (derivedEmail && resolvedCfg.supabaseUrl && resolvedCfg.supabaseAnonKey) {
        void ensureSupabaseAuthSession({
          supabaseUrl: resolvedCfg.supabaseUrl,
          supabaseAnonKey: resolvedCfg.supabaseAnonKey,
          email: derivedEmail,
          password: trimmedPass,
          metadata: {
            full_name: user.fullName,
            phone: user.phone,
            user_id: user.userId || user.id,
            tenant_id: user.tenantId || user.userId || user.id,
          },
        }).then((sessionRes) => {
          if (!sessionRes.ok) return;
          setState((prev) => {
            const remoteUid = sessionRes.session.userId;
            const rebound = remoteUid ? rebindStateOwnerUid(prev, remoteUid) : prev;
            return {
              ...rebound,
              settings: {
                ...rebound.settings,
                hasRegisteredAccount: true,
                syncConfig: {
                  ...(rebound.settings.syncConfig || getDefaultSyncConfig(rebound.settings.companyEmail)),
                  supabaseUrl: resolvedCfg.supabaseUrl,
                  supabaseAnonKey: resolvedCfg.supabaseAnonKey,
                  supabaseAccessToken: sessionRes.session.accessToken,
                  supabaseRefreshToken: sessionRes.session.refreshToken,
                  supabaseTokenExpiresAt: sessionRes.session.expiresAt,
                  ...(remoteUid ? { cloudUserId: remoteUid, tenantId: remoteUid } : {}),
                  cloudAuthEmail: sessionRes.session.email || derivedEmail,
                },
              },
            };
          });
          window.setTimeout(() => {
            void runCloudSyncNow(true);
          }, 150);
        });
      }
    }

    const userAlerts = computeSystemAlerts(curState, nextBranch, user.role, user.branchId, todayIso, user);
    if (userAlerts.overdueCustomers.length > 0 || userAlerts.lowStockItems.length > 0) {
      setAlertsModalOpen(true);
    }
    const chosenBranchName =
      nextBranch === 'all'
        ? 'جميع الفروع'
        : curState.branches.find((b) => b.id === nextBranch)?.name || user.branchId;
    setState((prev) => ({
      ...prev,
      settings: prev.settings.hasRegisteredAccount
        ? prev.settings
        : { ...prev.settings, hasRegisteredAccount: true },
      auditLogs: [
        makeAudit(
          user,
          'login',
          'جلسة مستخدم',
          user.id,
          user.username,
          null,
          `تسجيل دخول (${user.fullName}) — ${chosenBranchName}`,
          nextBranch === 'all' ? user.branchId : nextBranch
        ),
        ...prev.auditLogs,
      ],
    }));
    return { ok: true, isPlatformOwner: false };
  };

  const loginEmployee: StoreContextValue['loginEmployee'] = async (
    identifier,
    password,
    selectedBranchId
  ) => {
    const auth = matchUserCredentials({
      users: stateRef.current.users,
      branches: stateRef.current.branches,
      username: identifier,
      password,
      selectedBranchId,
    });
    if (!auth.ok) {
      return { ok: false, error: auth.error };
    }
    if (!auth.user.isActive) {
      return { ok: false, error: 'حساب الموظف غير نشط حالياً (is_active != 1).' };
    }
    return login(identifier, password, selectedBranchId);
  };

  const registerOwner: StoreContextValue['registerOwner'] = async (input) => {
    const res = registerOwnerAccountInState({
      state: stateRef.current,
      fullName: input.fullName,
      countryCode: input.countryCode,
      phone: input.phone,
      email: input.email,
      password: input.password,
      storeName: input.storeName,
    });
    if (!res.ok || !res.nextState || !res.ownerUser || !res.mainBranch) {
      return { ok: false, error: res.error || 'تعذر تسجيل حساب المالك.' };
    }
    let finalState = res.nextState;
    const ownerUserId = res.ownerUser.userId || res.ownerUser.id;
    const authEmail =
      (input.email || '').trim().toLowerCase() ||
      res.ownerUser.email ||
      derivePhoneAuthEmail(input.countryCode, input.phone);

    // Silent background Supabase Auth signup + login when online
    const resolved = resolveSupabaseConfig(finalState.settings.syncConfig);
    if (resolved.supabaseUrl && resolved.supabaseAnonKey && connectivity.isOnline && authEmail) {
      const authRes = await ensureSupabaseAuthSession({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        email: authEmail,
        password: input.password,
        metadata: {
          full_name: input.fullName.trim(),
          phone: `${input.countryCode.trim()}${input.phone.trim()}`,
          user_id: ownerUserId,
          tenant_id: ownerUserId,
        },
      });
      if (authRes.ok) {
        const remoteUid = authRes.session.userId;
        if (remoteUid) {
          finalState = rebindStateOwnerUid(finalState, remoteUid);
        }
        finalState = {
          ...finalState,
          settings: {
            ...finalState.settings,
            syncConfig: {
              ...(finalState.settings.syncConfig || getDefaultSyncConfig()),
              tenantId: remoteUid || ownerUserId,
              supabaseUrl: resolved.supabaseUrl,
              supabaseAnonKey: resolved.supabaseAnonKey,
              cloudAuthEmail: authRes.session.email || authEmail,
              ...(remoteUid ? { cloudUserId: remoteUid } : {}),
              supabaseAccessToken: authRes.session.accessToken,
              supabaseRefreshToken: authRes.session.refreshToken,
              supabaseTokenExpiresAt: authRes.session.expiresAt,
            },
          },
        };
      }
    }

    setState(finalState);
    setIsPlatformOwnerSession(false);
    setIsOwnerPortal(false);
    setCurrentUserId(res.ownerUser.id);
    setActiveBranchIdState('all');
    setActiveNav('dashboard');
    try {
      localStorage.setItem(SESSION_KEY, res.ownerUser.id);
      localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
    } catch {
      // ignore
    }
    if (connectivity.isOnline && finalState.settings.syncConfig?.supabaseAccessToken) {
      window.setTimeout(() => {
        void runCloudSyncNow(true);
      }, 150);
    }
    pushToast(
      'success',
      `مرحباً ${res.ownerUser.fullName}! تم إنشاء حساب المالك وربط «${res.mainBranch.name}» بنجاح.`
    );
    return { ok: true };
  };

  const logout = () => {
    if (currentUser) {
      const exiting = currentUser;
      setState((prev) => ({
        ...prev,
        auditLogs: [
          makeAudit(
            exiting,
            'logout',
            'جلسة مستخدم',
            exiting.id,
            exiting.username,
            null,
            `تسجيل خروج (${exiting.fullName})`,
            exiting.branchId
          ),
          ...prev.auditLogs,
        ],
      }));
    }
    setCurrentUserId(null);
    setAlertsModalOpen(false);
    setToasts([]);
    setIsOwnerPreviewingSubscriber(false);
    setIsPlatformOwnerSession(false);
    setIsOwnerPortal(false);
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(OWNER_SESSION_KEY);
      localStorage.removeItem(PLATFORM_OWNER_SESSION_KEY);
    } catch {
      // ignore
    }
  };

  const loginOwnerPortal: StoreContextValue['loginOwnerPortal'] = (
    identifier,
    password,
    activationKey = ''
  ) => {
    const curState = stateRef.current;
    const cleanId = (identifier || '').trim();
    const cleanKey = (activationKey || '').trim();
    const check = cleanKey
      ? verifyUnifiedOwnerCredentials({
          identifier: cleanId,
          password,
          activationKey: cleanKey,
          expectedUsername: curState.ownerConfig.ownerPortalUsername || curState.ownerConfig.ownerName,
          expectedPhone: curState.ownerConfig.ownerPhone,
          expectedEmail: curState.ownerConfig.ownerPortalEmail || curState.ownerConfig.supportEmail,
          expectedPasswordHash: curState.ownerConfig.ownerPortalPasswordHash,
          expectedActivationKeyHash: curState.ownerConfig.ownerPortalActivationKeyHash,
        })
      : verifyUnifiedOwnerCredentials({
          identifier: cleanId,
          password,
          expectedUsername: curState.ownerConfig.ownerPortalUsername || curState.ownerConfig.ownerName,
          expectedPhone: curState.ownerConfig.ownerPhone,
          expectedEmail: curState.ownerConfig.ownerPortalEmail || curState.ownerConfig.supportEmail,
          expectedPasswordHash: curState.ownerConfig.ownerPortalPasswordHash,
          expectedActivationKeyHash: curState.ownerConfig.ownerPortalActivationKeyHash,
        });
    if (!check.ok) {
      // Fallback check using strict 3-factor function signature when needed
      void verifyOwnerPortalCredentials;
      return check;
    }

    const ownerAccount =
      curState.users.find((u) => u.role === 'admin' && u.isActive) ??
      curState.users.find((u) => u.role === 'admin') ??
      curState.users[0];

    setIsPlatformOwnerSession(true);
    setIsOwnerPortal(true);
    setIsOwnerPreviewingSubscriber(false);
    if (ownerAccount) {
      setCurrentUserId(ownerAccount.id);
    }
    setActiveBranchIdState('all');
    setAlertsModalOpen(false);
    try {
      if (ownerAccount) localStorage.setItem(SESSION_KEY, ownerAccount.id);
      localStorage.setItem(OWNER_SESSION_KEY, '1');
      localStorage.setItem(PLATFORM_OWNER_SESSION_KEY, '1');
    } catch {
      // ignore
    }
    if (connectivity.isOnline) {
      const ownerEmail =
        curState.ownerConfig.ownerPortalEmail || curState.ownerConfig.supportEmail || '';
      if (ownerEmail && password.trim()) {
        void signInCloudSession(ownerEmail, password).then((r) => {
          if (r.ok) void syncRemoteSubscriptionsNow(true);
        });
      }
    }
    pushToast('success', `مرحباً ${curState.ownerConfig.ownerName} — تم فتح بوابة المطور بنجاح.`);
    return { ok: true };
  };

  const logoutOwnerPortal = () => {
    logout();
  };

  const enterSubscriberPreview = () => {
    const adminUser = state.users.find((u) => u.role === 'admin' && u.isActive) ?? state.users[0];
    if (!adminUser) return;
    setIsOwnerPortal(false);
    setIsOwnerPreviewingSubscriber(true);
    try {
      localStorage.removeItem(OWNER_SESSION_KEY);
    } catch {
      // ignore
    }
    setCurrentUserId(adminUser.id);
    setActiveBranchIdState('all');
    setActiveNav('dashboard');
    setAlertsModalOpen(false);
  };

  const returnToOwnerPortal = () => {
    setIsOwnerPreviewingSubscriber(false);
    setIsOwnerPortal(true);
    try {
      localStorage.setItem(OWNER_SESSION_KEY, '1');
    } catch {
      // ignore
    }
  };

  const quickSetCustomerRegion = (customerId: string, regionId: string) => {
    if (!currentUser) return;
    const target = state.customers.find((c) => c.id === customerId);
    if (!target) return;
    if (!canUserAccessCustomer(currentUser, target.branchId, target.id)) {
      pushToast('error', 'ليست لديك صلاحية تعديل هذا العميل.');
      return;
    }
    const oldRegName = state.regions.find((r) => r.id === target.regionId)?.name || 'بدون منطقة';
    const newRegName = state.regions.find((r) => r.id === regionId)?.name || 'بدون منطقة';
    if (target.regionId === regionId) return;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedCustomer = stampSyncMetadata(
      { ...target, regionId },
      { userId: ownerUid, branchId: target.branchId, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => (c.id === customerId ? updatedCustomer : c)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customers',
        operation: 'UPDATE',
        recordId: updatedCustomer.id,
        globalId: updatedCustomer.globalId!,
        payload: updatedCustomer,
        userId: ownerUid,
        branchId: updatedCustomer.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'ربط عميل بمنطقة',
          target.id,
          target.name,
          oldRegName,
          newRegName,
          target.branchId,
          undefined,
          {
            fieldChanges: [{ field: 'المنطقة', before: oldRegName, after: newRegName }],
            targetNav: 'regions',
            targetRecordId: regionId,
          }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم ربط "${target.name}" بمنطقة "${newRegName}".`);
  };

  const updateCustomerDueDate: StoreContextValue['updateCustomerDueDate'] = (
    customerId,
    nextPaymentDueDate
  ) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    const target = state.customers.find((c) => c.id === customerId);
    if (!target) return { ok: false, error: 'العميل غير موجود.' };
    if (!hasBranchPermission(currentUser, target.branchId, 'canEdit')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل مواعيد الاستحقاق في هذا الفرع.' };
    }
    if (!canUserAccessCustomer(currentUser, target.branchId, target.id)) {
      return { ok: false, error: 'هذا العميل غير مخصص لصلاحيات حسابك.' };
    }
    const cleanDate = nextPaymentDueDate?.trim() || null;
    if ((target.nextPaymentDueDate || null) === cleanDate) {
      return { ok: true };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedCustomer = stampSyncMetadata(
      { ...target, nextPaymentDueDate: cleanDate },
      { userId: ownerUid, branchId: target.branchId, syncFlag: 0, nowIso }
    );
    const beforeLabel = target.nextPaymentDueDate || 'غير محدد';
    const afterLabel = cleanDate || 'تم إلغاء الموعد';
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => (c.id === customerId ? updatedCustomer : c)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customers',
        operation: 'UPDATE',
        recordId: updatedCustomer.id,
        globalId: updatedCustomer.globalId!,
        payload: updatedCustomer,
        userId: ownerUid,
        branchId: updatedCustomer.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'عميل',
          target.id,
          target.name,
          beforeLabel,
          afterLabel,
          target.branchId,
          'تحديث سريع لموعد استحقاق السداد',
          {
            fieldChanges: [{ field: 'موعد الاستحقاق', before: beforeLabel, after: afterLabel }],
            targetNav: 'parties',
            targetRecordId: target.id,
          }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast(
      'success',
      cleanDate
        ? `تم تحديث موعد استحقاق "${target.name}" إلى ${cleanDate}.`
        : `تم مسح موعد استحقاق "${target.name}".`
    );
    return { ok: true };
  };

  const createInvoice = (input: CreateInvoiceInput) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول أولاً.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'لا تملك صلاحية إنشاء فواتير جديدة في هذا الفرع.' };
    }
    const rawSubtotal = input.lines.reduce((s, l) => s + l.lineTotal, 0);
    const discCheck = checkUserDiscountLimit({
      user: currentUser,
      branchId: workingBranchId,
      subtotal: rawSubtotal,
      discountAmount: input.discount || 0,
    });
    if (!discCheck.ok) {
      return { ok: false, error: discCheck.error || 'لا تملك صلاحية منح هذا الخصم.' };
    }
    const brAssign = getEffectiveBranchAssignment(currentUser, workingBranchId);
    const previewNet = Math.max(0, rawSubtotal - (input.discount || 0));
    if (
      currentUser.role !== 'admin' &&
      brAssign.maxInvoiceAmount !== null &&
      brAssign.maxInvoiceAmount !== undefined &&
      brAssign.maxInvoiceAmount > 0 &&
      previewNet > brAssign.maxInvoiceAmount
    ) {
      return {
        ok: false,
        error: `قيمة الفاتورة (${previewNet.toLocaleString('en-US')}) تتجاوز الحد الأقصى المسموح لك في هذا الفرع (${brAssign.maxInvoiceAmount.toLocaleString('en-US')}).`,
      };
    }
    if (!input.warehouseId) return { ok: false, error: 'يرجى اختيار المخزن.' };
    if (!input.partyId) return { ok: false, error: 'يرجى اختيار العميل أو المورد.' };
    if (input.lines.length === 0) return { ok: false, error: 'يجب إضافة صنف واحد على الأقل للفاتورة.' };
    if (input.paymentMethod === 'cash' && !input.cashboxId) {
      return { ok: false, error: 'يرجى اختيار الصندوق للدفع النقدي.' };
    }

    const branchId = workingBranchId;
    const isSale = input.type === 'sale';
    const isPurchase = input.type === 'purchase';
    const isSaleReturn = input.type === 'sale_return';
    const isPurchaseReturn = input.type === 'purchase_return';

    // Validate stock availability for outgoing operations (sale / purchase_return)
    if (isSale || isPurchaseReturn) {
      for (const line of input.lines) {
        const itm = state.items.find((i) => i.id === line.itemId && i.branchId === branchId);
        if (!itm) return { ok: false, error: `الصنف "${line.itemName}" غير موجود في هذا الفرع.` };
        const avail = Number(itm.stockByWarehouse[input.warehouseId] || 0);
        if (line.quantity > avail) {
          return {
            ok: false,
            error: `الكمية المطلوبة من "${itm.name}" (${line.quantity}) أكبر من المتوفر بالمخزن (${avail}).`,
          };
        }
      }
    }

    // Re-verify Section 6 Smart Special-Item rules server-style on save
    if (isSale || isSaleReturn) {
      const customer =
        input.partyId === 'cash_customer'
          ? null
          : state.customers.find((c) => c.id === input.partyId && c.branchId === branchId) ?? null;

      if (customer && !canUserAccessCustomer(currentUser, customer.branchId, customer.id)) {
        return { ok: false, error: 'هذا العميل غير مخصص لصلاحيات حسابك.' };
      }

      if (isSale) {
        for (const line of input.lines) {
        const itm = state.items.find((i) => i.id === line.itemId);
        if (!itm || !itm.specialGroupId) continue;
        const grp = state.specialGroups.find((g) => g.id === itm.specialGroupId) ?? null;
        const check = evaluateSpecialItemEligibility({
          item: itm,
          specialGroup: grp,
          customer,
          userRole: currentUser.role,
          referenceDate: input.date,
          currency: state.settings.currencySymbol,
        });
        if (check.decision === 'block') {
          return { ok: false, error: check.message };
        }
          if (check.decision === 'warn_override' && !line.overrideApplied) {
            return { ok: false, error: `يجب تأكيد تجاوز التحذير للصنف المميز "${itm.name}".` };
          }
        }
      }
    }

    const totals = calculateInvoiceTotals(input.lines, input.discount);
    const numCfg = getResolvedNumbering(state.settings);
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
    const brObj = state.branches.find((b) => b.id === branchId) ?? null;
    const invoiceNumber = generateNextSmartCode({
      docKey: input.type,
      config: numCfg,
      existingCodes: state.invoices
        .filter((i) => i.type === input.type)
        .map((i) => i.invoiceNumber),
      branch: brObj,
      branchIndex: brIndex,
      dateIso: input.date,
    });

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const newInvoice: Invoice = stampSyncMetadata(
      {
        id: makeId('inv'),
        uuid: generateUuid(),
        invoiceNumber,
        type: input.type,
        branchId,
        warehouseId: input.warehouseId,
        date: input.date,
        partyId: input.partyId,
        partyName: input.partyName,
        regionId: input.regionId,
        paymentMethod: input.paymentMethod,
        cashboxId: input.paymentMethod === 'cash' ? input.cashboxId : undefined,
        lines: input.lines.map((l) => ({
          ...l,
          lineTotal: roundMoney(l.quantity * l.unitPrice),
        })),
        subtotal: totals.subtotal,
        discount: totals.discount,
        netTotal: totals.netTotal,
        totalCost: totals.totalCost,
        notes: input.notes?.trim() || undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        createdByRole: currentUser.role,
        createdAt: nowIso,
        updatedAt: nowIso,
        version: 1,
        isSynced: false,
        isModifiedAfterSync: false,
        isDeletedAfterSync: false,
        frozenForReview: false,
      },
      { userId: ownerUid, branchId, nowIso }
    );

    const overrides = newInvoice.lines.filter((l) => l.overrideApplied);

    setState((prev) => {
      // Update warehouse stock & append productLedger movements
      const stockDeltaSign = isSale || isPurchaseReturn ? -1 : 1;
      const newLedgerEntries: ProductLedgerEntry[] = [];
      const touchedItems: InventoryItem[] = [];
      const items = prev.items.map((itm) => {
        const matchedLines = newInvoice.lines.filter((l) => l.itemId === itm.id);
        if (matchedLines.length === 0) return itm;
        const qtySum = matchedLines.reduce((s, l) => s + l.quantity, 0);
        const currentQty = Number(itm.stockByWarehouse[input.warehouseId] || 0);
        const nextQty = roundMoney(currentQty + stockDeltaSign * qtySum);
        const updatedCost =
          isPurchase && matchedLines[0].unitPrice > 0 ? matchedLines[0].unitPrice : itm.costPrice;
        newLedgerEntries.push(
          stampSyncMetadata(
            {
              id: makeId('led'),
              branchId,
              warehouseId: input.warehouseId,
              itemId: itm.id,
              itemName: itm.name,
              date: newInvoice.date,
              movementType: input.type,
              referenceNumber: newInvoice.invoiceNumber,
              qtyIn: stockDeltaSign > 0 ? roundMoney(qtySum) : 0,
              qtyOut: stockDeltaSign < 0 ? roundMoney(qtySum) : 0,
              balanceAfter: nextQty,
              notes: newInvoice.partyName,
              createdAt: nowIso,
            },
            { userId: ownerUid, branchId, nowIso }
          )
        );
        const updatedItm: InventoryItem = {
          ...itm,
          costPrice: updatedCost,
          stockByWarehouse: {
            ...itm.stockByWarehouse,
            [input.warehouseId]: nextQty,
          },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        touchedItems.push(updatedItm);
        return updatedItm;
      });

      // Update customer balance (credit sale increases debt; credit sale_return reduces debt)
      let customers = prev.customers;
      let touchedCustomer: Customer | undefined;
      if ((isSale || isSaleReturn) && input.partyId !== 'cash_customer' && input.paymentMethod === 'credit') {
        const delta = isSale ? newInvoice.netTotal : -newInvoice.netTotal;
        customers = prev.customers.map((c) => {
          if (c.id !== input.partyId) return c;
          touchedCustomer = { ...c, balance: roundMoney(c.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
          return touchedCustomer;
        });
      }

      // Update supplier balance (credit purchase increases payable; credit purchase_return reduces payable)
      let suppliers = prev.suppliers;
      let touchedSupplier: Supplier | undefined;
      if ((isPurchase || isPurchaseReturn) && input.paymentMethod === 'credit') {
        const delta = isPurchase ? newInvoice.netTotal : -newInvoice.netTotal;
        suppliers = prev.suppliers.map((s) => {
          if (s.id !== input.partyId) return s;
          touchedSupplier = { ...s, balance: roundMoney(s.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
          return touchedSupplier;
        });
      }

      // Update cashbox balance if cash
      let cashboxes = prev.cashboxes;
      let touchedCashbox: Cashbox | undefined;
      if (input.paymentMethod === 'cash' && input.cashboxId) {
        const cashDelta = isSale || isPurchaseReturn ? newInvoice.netTotal : -newInvoice.netTotal;
        cashboxes = prev.cashboxes.map((cb) => {
          if (cb.id !== input.cashboxId) return cb;
          touchedCashbox = {
            ...cb,
            balance: roundMoney(cb.balance + cashDelta),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          return touchedCashbox;
        });
      }

      const typeNameMap: Record<InvoiceType, string> = {
        sale: 'فاتورة مبيعات',
        purchase: 'فاتورة مشتريات',
        sale_return: 'مردود مبيعات',
        purchase_return: 'مردود مشتريات',
      };

      const newAudits: AuditLogEntry[] = [
        makeAudit(
          currentUser,
          'create',
          typeNameMap[input.type],
          newInvoice.id,
          newInvoice.invoiceNumber,
          null,
          `الطرف: ${newInvoice.partyName} | الصافي: ${newInvoice.netTotal} ${prev.settings.currencySymbol} | الدفع: ${
            newInvoice.paymentMethod === 'cash' ? 'نقدي' : 'آجل'
          }`,
          branchId
        ),
      ];

      if (overrides.length > 0) {
        newAudits.unshift(
          makeAudit(
            currentUser,
            'override',
            'تجاوز شرط صنف مميز',
            newInvoice.id,
            newInvoice.invoiceNumber,
            'عميل غير مؤهل',
            overrides.map((o) => `${o.itemName} (${o.overrideReason || 'تجاوز موثوق'})`).join('، '),
            branchId
          )
        );
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: isSaleReturn || isPurchaseReturn ? 'returns' : 'invoices',
        operation: 'INSERT',
        recordId: newInvoice.id,
        globalId: newInvoice.globalId || newInvoice.uuid!,
        payload: newInvoice,
        userId: ownerUid,
        branchId,
        nowIso,
      });
      for (const ti of touchedItems) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: ti.id,
          globalId: ti.globalId || ti.id,
          payload: ti,
          userId: ownerUid,
          branchId: ti.branchId,
          nowIso,
        });
      }
      for (const led of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: led.id,
          globalId: led.globalId!,
          payload: led,
          userId: ownerUid,
          branchId,
          nowIso,
        });
      }
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso,
        });
      }
      if (touchedCashbox) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCashbox.id,
          globalId: touchedCashbox.globalId || touchedCashbox.id,
          payload: touchedCashbox,
          userId: ownerUid,
          branchId: touchedCashbox.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        items,
        customers,
        suppliers,
        cashboxes,
        invoices: [newInvoice, ...prev.invoices],
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [...newAudits, ...prev.auditLogs],
      };
    });

    pushToast('success', `تم حفظ المستند ${invoiceNumber} وتحديث المخزون والأرصدة تلقائياً.`);
    return { ok: true, invoice: newInvoice };
  };

  const updateInvoice: StoreContextValue['updateInvoice'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const oldInv = state.invoices.find((i) => i.id === input.id);
    if (!oldInv) return { ok: false, error: 'الفاتورة غير موجودة.' };

    if (!hasBranchPermission(currentUser, oldInv.branchId, 'canEdit')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل الفواتير في هذا الفرع.' };
    }

    const nextLines: InvoiceLine[] = (input.lines ?? oldInv.lines).map((l) => ({
      ...l,
      quantity: Math.max(0.0001, Number(l.quantity) || 0),
      unitPrice: Math.max(0, roundMoney(Number(l.unitPrice) || 0)),
      lineTotal: roundMoney((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0)),
    }));
    if (nextLines.length === 0) {
      return { ok: false, error: 'يجب أن تحتوي الفاتورة على صنف واحد على الأقل.' };
    }

    // Check granular permissions when deleting lines or modifying unit prices
    const oldLineIds = new Set(oldInv.lines.map((l) => l.id));
    const nextLineIds = new Set(nextLines.map((l) => l.id));
    const hasDeletedLine = oldInv.lines.some((ol) => !nextLineIds.has(ol.id) && !nextLines.some((nl) => nl.itemId === ol.itemId));
    if (hasDeletedLine && !hasBranchPermission(currentUser, oldInv.branchId, 'canDeleteInvoiceLines')) {
      return { ok: false, error: 'ليست لديك صلاحية حذف أصناف من الفاتورة — اطلب صلاحية حذف البنود من المدير.' };
    }

    const hasEditedPrice = nextLines.some((nl) => {
      const matched = oldInv.lines.find((ol) => ol.id === nl.id || (ol.itemId === nl.itemId && ol.unit === nl.unit));
      if (!matched) return false;
      return roundMoney(nl.unitPrice) !== roundMoney(matched.unitPrice);
    });
    if (hasEditedPrice && !hasBranchPermission(currentUser, oldInv.branchId, 'canEditInvoicePrices')) {
      return { ok: false, error: 'ليست لديك صلاحية تعديل أسعار الأصناف داخل الفاتورة.' };
    }

    const nextWarehouseId = input.warehouseId || oldInv.warehouseId;
    const nextDate = input.date || oldInv.date;
    const nextPaymentMethod = input.paymentMethod || oldInv.paymentMethod;
    const nextCashboxId =
      nextPaymentMethod === 'cash'
        ? input.cashboxId || oldInv.cashboxId || state.cashboxes.find((c) => c.branchId === oldInv.branchId)?.id
        : undefined;
    if (nextPaymentMethod === 'cash' && !nextCashboxId) {
      return { ok: false, error: 'يرجى اختيار الصندوق للدفع النقدي.' };
    }

    const cleanDiscount = Math.max(0, roundMoney(input.discount));
    const totals = calculateInvoiceTotals(nextLines, cleanDiscount);
    const computedNet =
      input.lines !== undefined
        ? totals.netTotal
        : typeof input.netTotal === 'number' && input.netTotal >= 0
          ? roundMoney(input.netTotal)
          : totals.netTotal;

    if (cleanDiscount !== oldInv.discount || nextLines.length !== oldInv.lines.length) {
      const discCheck = checkUserDiscountLimit({
        user: currentUser,
        branchId: oldInv.branchId,
        subtotal: totals.subtotal,
        discountAmount: cleanDiscount,
      });
      if (!discCheck.ok) {
        return { ok: false, error: discCheck.error || 'قيمة الخصم تتجاوز الحد المسموح لك.' };
      }
    }

    const isSale = oldInv.type === 'sale';
    const isPurchase = oldInv.type === 'purchase';
    const isSaleReturn = oldInv.type === 'sale_return';
    const isPurchaseReturn = oldInv.type === 'purchase_return';

    // Validate stock availability when modifying outgoing invoices (sale / purchase_return)
    if (isSale || isPurchaseReturn) {
      const requestedByItem = new Map<string, number>();
      for (const ln of nextLines) {
        requestedByItem.set(ln.itemId, roundMoney((requestedByItem.get(ln.itemId) || 0) + ln.quantity));
      }
      const oldOnTargetWhByItem = new Map<string, number>();
      if (oldInv.warehouseId === nextWarehouseId) {
        for (const ol of oldInv.lines) {
          oldOnTargetWhByItem.set(ol.itemId, roundMoney((oldOnTargetWhByItem.get(ol.itemId) || 0) + ol.quantity));
        }
      }
      for (const [itemId, reqQty] of requestedByItem.entries()) {
        const itm = state.items.find((i) => i.id === itemId);
        if (!itm) return { ok: false, error: 'أحد الأصناف المختارة غير موجود.' };
        const effectiveAvail = roundMoney(
          Number(itm.stockByWarehouse[nextWarehouseId] || 0) + (oldOnTargetWhByItem.get(itemId) || 0)
        );
        if (reqQty > effectiveAvail) {
          return {
            ok: false,
            error: `الكمية المطلوبة من "${itm.name}" (${reqQty}) تتجاوز المتوفر بالمخزن (${effectiveAvail}).`,
          };
        }
      }
    }

    const nextNotes = input.notes !== undefined ? input.notes.trim() || undefined : oldInv.notes;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const wasSynced = Boolean(oldInv.isSynced);
    const nextVersion = (oldInv.version || 1) + 1;
    const recordUuid = ensureRecordUuid('inv', oldInv);

    const updatedInv: Invoice = stampSyncMetadata(
      {
        ...oldInv,
        uuid: recordUuid,
        warehouseId: nextWarehouseId,
        date: nextDate,
        paymentMethod: nextPaymentMethod,
        cashboxId: nextCashboxId,
        lines: nextLines,
        subtotal: totals.subtotal,
        discount: cleanDiscount,
        netTotal: computedNet,
        totalCost: totals.totalCost,
        notes: nextNotes,
        updatedAt: nowIso,
        version: nextVersion,
        isModifiedAfterSync: wasSynced ? true : oldInv.isModifiedAfterSync,
      },
      { userId: ownerUid, branchId: oldInv.branchId, syncFlag: 0, nowIso }
    );

    const oldLinesSummary = oldInv.lines.map((l) => `${l.itemName}×${l.quantity}`).join('، ');
    const newLinesSummary = updatedInv.lines.map((l) => `${l.itemName}×${l.quantity}`).join('، ');
    const changes = computeFieldChanges(
      {
        date: oldInv.date,
        warehouse: state.warehouses.find((w) => w.id === oldInv.warehouseId)?.name || oldInv.warehouseId,
        paymentMethod: oldInv.paymentMethod === 'cash' ? 'نقدي' : 'آجل',
        lines: oldLinesSummary,
        discount: oldInv.discount,
        netTotal: oldInv.netTotal,
        notes: oldInv.notes || '—',
      },
      {
        date: updatedInv.date,
        warehouse: state.warehouses.find((w) => w.id === updatedInv.warehouseId)?.name || updatedInv.warehouseId,
        paymentMethod: updatedInv.paymentMethod === 'cash' ? 'نقدي' : 'آجل',
        lines: newLinesSummary,
        discount: updatedInv.discount,
        netTotal: updatedInv.netTotal,
        notes: updatedInv.notes || '—',
      },
      {
        date: 'التاريخ',
        warehouse: 'المخزن',
        paymentMethod: 'طريقة الدفع',
        lines: 'البنود والكميات',
        discount: 'الخصم',
        netTotal: 'صافي الفاتورة',
        notes: 'الملاحظات',
      }
    );

    setState((prev) => {
      // 1. Atomic stock reversal (oldInv) + re-application (updatedInv) + ledger & outbox sync
      const revertStockSign = isSale || isPurchaseReturn ? 1 : -1;
      const applyStockSign = -revertStockSign;
      const touchedItems: InventoryItem[] = [];
      const newLedgerEntries: ProductLedgerEntry[] = [];
      const items = prev.items.map((itm) => {
        const oldQty = oldInv.lines
          .filter((l) => l.itemId === itm.id)
          .reduce((s, l) => s + l.quantity, 0);
        const newQty = updatedInv.lines
          .filter((l) => l.itemId === itm.id)
          .reduce((s, l) => s + l.quantity, 0);
        if (oldQty === 0 && newQty === 0) return itm;
        const nextStock = { ...itm.stockByWarehouse };
        if (oldQty !== 0) {
          nextStock[oldInv.warehouseId] = roundMoney((nextStock[oldInv.warehouseId] || 0) + revertStockSign * oldQty);
        }
        if (newQty !== 0) {
          nextStock[updatedInv.warehouseId] = roundMoney((nextStock[updatedInv.warehouseId] || 0) + applyStockSign * newQty);
        }
        const netDeltaQty = roundMoney(
          (nextStock[updatedInv.warehouseId] || 0) - (itm.stockByWarehouse[updatedInv.warehouseId] || 0)
        );
        if (netDeltaQty !== 0) {
          newLedgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: oldInv.branchId,
                warehouseId: updatedInv.warehouseId,
                itemId: itm.id,
                itemName: itm.name,
                date: updatedInv.date,
                movementType: 'adjustment',
                referenceNumber: updatedInv.invoiceNumber,
                qtyIn: netDeltaQty > 0 ? netDeltaQty : 0,
                qtyOut: netDeltaQty < 0 ? Math.abs(netDeltaQty) : 0,
                balanceAfter: nextStock[updatedInv.warehouseId] || 0,
                notes: `تسوية تعديل مستند ${updatedInv.invoiceNumber}`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: oldInv.branchId, nowIso }
            )
          );
        }
        const updatedItem: InventoryItem = {
          ...itm,
          stockByWarehouse: nextStock,
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        touchedItems.push(updatedItem);
        return updatedItem;
      });

      // 2. Atomic customer credit balance reversal + re-application
      let customers = prev.customers;
      let touchedCustomer: Customer | undefined;
      if ((isSale || isSaleReturn) && oldInv.partyId !== 'cash_customer') {
        const oldCreditDelta = oldInv.paymentMethod === 'credit' ? (isSale ? -oldInv.netTotal : oldInv.netTotal) : 0;
        const newCreditDelta = updatedInv.paymentMethod === 'credit' ? (isSale ? updatedInv.netTotal : -updatedInv.netTotal) : 0;
        const netCustDelta = roundMoney(oldCreditDelta + newCreditDelta);
        if (netCustDelta !== 0) {
          customers = prev.customers.map((c) => {
            if (c.id !== oldInv.partyId) return c;
            touchedCustomer = {
              ...c,
              balance: roundMoney(c.balance + netCustDelta),
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            return touchedCustomer;
          });
        }
      }

      // 3. Atomic supplier credit balance reversal + re-application
      let suppliers = prev.suppliers;
      let touchedSupplier: Supplier | undefined;
      if (isPurchase || isPurchaseReturn) {
        const oldSupDelta = oldInv.paymentMethod === 'credit' ? (isPurchase ? -oldInv.netTotal : oldInv.netTotal) : 0;
        const newSupDelta = updatedInv.paymentMethod === 'credit' ? (isPurchase ? updatedInv.netTotal : -updatedInv.netTotal) : 0;
        const netSupDelta = roundMoney(oldSupDelta + newSupDelta);
        if (netSupDelta !== 0) {
          suppliers = prev.suppliers.map((s) => {
            if (s.id !== oldInv.partyId) return s;
            touchedSupplier = {
              ...s,
              balance: roundMoney(s.balance + netSupDelta),
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            return touchedSupplier;
          });
        }
      }

      // 4. Atomic cashbox reversal + re-application
      let cashboxes = prev.cashboxes;
      const touchedCashboxes: Cashbox[] = [];
      const oldCashDelta =
        oldInv.paymentMethod === 'cash' && oldInv.cashboxId
          ? (isSale || isPurchaseReturn ? -oldInv.netTotal : oldInv.netTotal)
          : 0;
      const newCashDelta =
        updatedInv.paymentMethod === 'cash' && updatedInv.cashboxId
          ? (isSale || isPurchaseReturn ? updatedInv.netTotal : -updatedInv.netTotal)
          : 0;
      if (oldCashDelta !== 0 || newCashDelta !== 0) {
        cashboxes = prev.cashboxes.map((cb) => {
          let delta = 0;
          if (cb.id === oldInv.cashboxId) delta += oldCashDelta;
          if (cb.id === updatedInv.cashboxId) delta += newCashDelta;
          if (delta === 0) return cb;
          const nextCb = { ...cb, balance: roundMoney(cb.balance + delta), syncFlag: 0 as const, updatedAt: nowIso };
          touchedCashboxes.push(nextCb);
          return nextCb;
        });
      }

      const brName = prev.branches.find((b) => b.id === oldInv.branchId)?.name || oldInv.branchId;
      let nextPendingEdits = prev.pendingBranchEditsLog || [];
      if (wasSynced) {
        const lateEntry: LateModificationAlert = {
          id: makeId('lmod'),
          uuid: recordUuid,
          entityType: 'invoice',
          entityId: oldInv.id,
          docNumber: oldInv.invoiceNumber,
          branchId: oldInv.branchId,
          branchName: brName,
          action: 'modified_after_sync',
          modifiedByUserId: currentUser.id,
          modifiedByUserName: currentUser.fullName,
          modifiedAt: nowIso,
          syncedAt: oldInv.syncedAt || oldInv.createdAt,
          oldAmount: oldInv.netTotal,
          newAmount: updatedInv.netTotal,
          oldNotes: oldInv.notes,
          newNotes: input.reason ? `${updatedInv.notes || ''} (سبب التعديل: ${input.reason})`.trim() : updatedInv.notes,
          oldSnapshot: { ...oldInv } as unknown as Record<string, unknown>,
          newSnapshot: { ...updatedInv } as unknown as Record<string, unknown>,
          fieldChanges:
            changes.length > 0
              ? changes
              : [
                  {
                    field: 'صافي الفاتورة',
                    before: String(oldInv.netTotal),
                    after: String(updatedInv.netTotal),
                  },
                ],
          status: 'pending_review',
        };
        nextPendingEdits = [lateEntry, ...nextPendingEdits];
      }

      const auditEntry = makeAudit(
        currentUser,
        'update',
        wasSynced ? 'تعديل فاتورة بعد المزامنة ⚠️' : 'تعديل فاتورة',
        oldInv.id,
        oldInv.invoiceNumber,
        `الصافي: ${oldInv.netTotal} | الخصم: ${oldInv.discount} | الأصناف: ${oldInv.lines.length}`,
        `الصافي: ${updatedInv.netTotal} | الخصم: ${updatedInv.discount} | الأصناف: ${updatedInv.lines.length}${input.reason ? ` | السبب: ${input.reason}` : ''}`,
        oldInv.branchId
      );
      auditEntry.fieldChanges = changes;

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: isSaleReturn || isPurchaseReturn ? 'returns' : 'invoices',
        operation: 'UPDATE',
        recordId: updatedInv.id,
        globalId: updatedInv.globalId || updatedInv.uuid!,
        payload: updatedInv,
        userId: ownerUid,
        branchId: oldInv.branchId,
        nowIso,
      });
      for (const ti of touchedItems) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: ti.id,
          globalId: ti.globalId || ti.id,
          payload: ti,
          userId: ownerUid,
          branchId: ti.branchId,
          nowIso,
        });
      }
      for (const led of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: led.id,
          globalId: led.globalId!,
          payload: led,
          userId: ownerUid,
          branchId: oldInv.branchId,
          nowIso,
        });
      }
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso,
        });
      }
      for (const tc of touchedCashboxes) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: tc.id,
          globalId: tc.globalId || tc.id,
          payload: tc,
          userId: ownerUid,
          branchId: tc.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        items,
        customers,
        suppliers,
        cashboxes,
        invoices: prev.invoices.map((i) => (i.id === oldInv.id ? updatedInv : i)),
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        pendingBranchEditsLog: nextPendingEdits,
        syncOutbox: nextOutbox,
        auditLogs: [auditEntry, ...prev.auditLogs],
      };
    });

    if (wasSynced) {
      pushToast(
        'warning',
        `تم تعديل الفاتورة ${oldInv.invoiceNumber} وتحديث المخزون والحسابات — تم وسمها (عُدّلت بعد الرفع).`
      );
    } else {
      pushToast('success', `تم حفظ تعديل الفاتورة ${oldInv.invoiceNumber} وتحديث المخزون والحسابات تلقائياً.`);
    }
    return { ok: true, invoice: updatedInv, lateEditLogged: wasSynced };
  };

  const deleteInvoice = (invoiceId: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const inv = state.invoices.find((i) => i.id === invoiceId);
    if (!inv) return { ok: false, error: 'الفاتورة غير موجودة.' };
    if (!hasBranchPermission(currentUser, inv.branchId, 'canDelete')) {
      return { ok: false, error: 'لا تملك صلاحية حذف الفواتير في هذا الفرع.' };
    }

    const isSale = inv.type === 'sale';
    const isPurchase = inv.type === 'purchase';
    const isSaleReturn = inv.type === 'sale_return';
    const isPurchaseReturn = inv.type === 'purchase_return';

    setState((prev) => {
      const deleteNowIso = getTrustedIsoTimestamp();
      const ownerUid = resolveOwnerUserId(prev);
      const reverseStockSign = isSale || isPurchaseReturn ? 1 : -1;
      const touchedItems: InventoryItem[] = [];
      const reversalLedgers: ProductLedgerEntry[] = [];
      const items = prev.items.map((itm) => {
        const matched = inv.lines.filter((l) => l.itemId === itm.id);
        if (matched.length === 0) return itm;
        const qty = matched.reduce((s, l) => s + l.quantity, 0);
        const cur = Number(itm.stockByWarehouse[inv.warehouseId] || 0);
        const nextQty = Math.max(0, roundMoney(cur + reverseStockSign * qty));
        reversalLedgers.push(
          stampSyncMetadata(
            {
              id: makeId('led'),
              branchId: inv.branchId,
              warehouseId: inv.warehouseId,
              itemId: itm.id,
              itemName: itm.name,
              date: todayIso,
              movementType: 'adjustment',
              referenceNumber: inv.invoiceNumber,
              qtyIn: reverseStockSign > 0 ? roundMoney(qty) : 0,
              qtyOut: reverseStockSign < 0 ? roundMoney(qty) : 0,
              balanceAfter: nextQty,
              notes: `عكس حركة حذف مستند ${inv.invoiceNumber}`,
              createdAt: deleteNowIso,
            },
            { userId: ownerUid, branchId: inv.branchId, nowIso: deleteNowIso }
          )
        );
        const updatedItem: InventoryItem = {
          ...itm,
          stockByWarehouse: {
            ...itm.stockByWarehouse,
            [inv.warehouseId]: nextQty,
          },
          syncFlag: 0 as const,
          updatedAt: deleteNowIso,
        };
        touchedItems.push(updatedItem);
        return updatedItem;
      });

      let customers = prev.customers;
      let touchedCustomer: Customer | undefined;
      if ((isSale || isSaleReturn) && inv.partyId !== 'cash_customer' && inv.paymentMethod === 'credit') {
        const delta = isSale ? -inv.netTotal : inv.netTotal;
        customers = prev.customers.map((c) => {
          if (c.id !== inv.partyId) return c;
          touchedCustomer = {
            ...c,
            balance: roundMoney(c.balance + delta),
            syncFlag: 0 as const,
            updatedAt: deleteNowIso,
          };
          return touchedCustomer;
        });
      }

      let suppliers = prev.suppliers;
      let touchedSupplier: Supplier | undefined;
      if ((isPurchase || isPurchaseReturn) && inv.paymentMethod === 'credit') {
        const delta = isPurchase ? -inv.netTotal : inv.netTotal;
        suppliers = prev.suppliers.map((s) => {
          if (s.id !== inv.partyId) return s;
          touchedSupplier = {
            ...s,
            balance: roundMoney(s.balance + delta),
            syncFlag: 0 as const,
            updatedAt: deleteNowIso,
          };
          return touchedSupplier;
        });
      }

      let cashboxes = prev.cashboxes;
      let touchedCashbox: Cashbox | undefined;
      if (inv.paymentMethod === 'cash' && inv.cashboxId) {
        const cashDelta = isSale || isPurchaseReturn ? -inv.netTotal : inv.netTotal;
        cashboxes = prev.cashboxes.map((cb) => {
          if (cb.id !== inv.cashboxId) return cb;
          touchedCashbox = {
            ...cb,
            balance: roundMoney(cb.balance + cashDelta),
            syncFlag: 0 as const,
            updatedAt: deleteNowIso,
          };
          return touchedCashbox;
        });
      }

      const brName = prev.branches.find((b) => b.id === inv.branchId)?.name || inv.branchId;
      let nextPendingEdits = prev.pendingBranchEditsLog || [];
      if (inv.isSynced) {
        const tombstone: LateModificationAlert = {
          id: makeId('ldel'),
          uuid: ensureRecordUuid('inv', inv),
          entityType: 'invoice',
          entityId: inv.id,
          docNumber: inv.invoiceNumber,
          branchId: inv.branchId,
          branchName: brName,
          action: 'deleted_after_sync',
          modifiedByUserId: currentUser.id,
          modifiedByUserName: currentUser.fullName,
          modifiedAt: deleteNowIso,
          syncedAt: inv.syncedAt || inv.createdAt,
          oldAmount: inv.netTotal,
          newAmount: 0,
          oldNotes: inv.notes,
          newNotes: 'تم حذف الفاتورة محلياً بعد رفعها للمدير العام',
          oldSnapshot: { ...inv } as unknown as Record<string, unknown>,
          fieldChanges: [
            {
              field: 'حالة الفاتورة',
              before: `معتمدة (${inv.netTotal})`,
              after: 'محذوفة بعد المزامنة',
            },
          ],
          status: 'pending_review',
        };
        nextPendingEdits = [tombstone, ...nextPendingEdits];
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: isSaleReturn || isPurchaseReturn ? 'returns' : 'invoices',
        operation: 'DELETE',
        recordId: inv.id,
        globalId: inv.globalId || ensureRecordUuid('inv', inv),
        payload: { id: inv.id, globalId: inv.globalId || ensureRecordUuid('inv', inv), syncFlag: 2 },
        userId: ownerUid,
        branchId: inv.branchId,
        nowIso: deleteNowIso,
      });
      for (const ti of touchedItems) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: ti.id,
          globalId: ti.globalId || ti.id,
          payload: ti,
          userId: ownerUid,
          branchId: ti.branchId,
          nowIso: deleteNowIso,
        });
      }
      for (const led of reversalLedgers) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: led.id,
          globalId: led.globalId!,
          payload: led,
          userId: ownerUid,
          branchId: inv.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedCashbox) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCashbox.id,
          globalId: touchedCashbox.globalId || touchedCashbox.id,
          payload: touchedCashbox,
          userId: ownerUid,
          branchId: touchedCashbox.branchId,
          nowIso: deleteNowIso,
        });
      }

      return {
        ...prev,
        items,
        customers,
        suppliers,
        cashboxes,
        invoices: prev.invoices.filter((i) => i.id !== invoiceId),
        productLedger: [...reversalLedgers, ...(prev.productLedger || [])],
        pendingBranchEditsLog: nextPendingEdits,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'delete',
            inv.isSynced ? 'حذف فاتورة بعد المزامنة ⚠️' : 'فاتورة',
            inv.id,
            inv.invoiceNumber,
            `الطرف: ${inv.partyName} | الصافي: ${inv.netTotal}`,
            'تم الحذف وعكس الأثر المخزني والمالي',
            inv.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast(
      inv.isSynced ? 'warning' : 'info',
      inv.isSynced
        ? `تم حذف الفاتورة ${inv.invoiceNumber} — تم تسجيل إشعار حذف متأخر لإرساله للمدير العام.`
        : `تم حذف الفاتورة ${inv.invoiceNumber} وعكس أثرها تلقائياً.`
    );
    return { ok: true };
  };

  const createVoucher = (input: CreateVoucherInput) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'لا تملك صلاحية إنشاء سندات مالية في هذا الفرع.' };
    }
    if (!input.cashboxId) return { ok: false, error: 'يرجى اختيار الصندوق.' };
    if (!input.accountId) return { ok: false, error: 'يرجى اختيار الحساب المالي.' };
    if (input.amount <= 0) return { ok: false, error: 'يجب أن يكون المبلغ أكبر من صفر.' };
    if (input.type === 'receipt_customer' && !input.partyId) {
      return { ok: false, error: 'يرجى اختيار العميل.' };
    }
    if (input.type === 'receipt_customer' && input.partyId) {
      const cust = state.customers.find((c) => c.id === input.partyId);
      if (cust && !canUserAccessCustomer(currentUser, cust.branchId, cust.id)) {
        return { ok: false, error: 'هذا العميل غير مخصص لصلاحيات حسابك.' };
      }
    }
    if (input.type === 'payment_supplier' && !input.partyId) {
      return { ok: false, error: 'يرجى اختيار المورد.' };
    }

    const direction = getVoucherDirection(input.type);
    const branchId = workingBranchId;
    const brObj = state.branches.find((b) => b.id === branchId) ?? null;

    // Expense Control: mandatory category, recipient & daily branch spending cap check for general_expense
    if (input.type === 'general_expense') {
      if (!input.expenseCategoryId && !input.expenseCategoryName?.trim()) {
        return { ok: false, error: 'يرجى اختيار بند المصروف (قائمة إلزامية).' };
      }
      if (!input.recipientName?.trim()) {
        return { ok: false, error: 'يرجى إدخال اسم المستلم الفعلي للمصروف.' };
      }
      const decision = evaluateBranchExpenseSubmission({
        branch: brObj,
        vouchers: state.vouchers,
        dateIso: input.date,
        amount: input.amount,
        user: currentUser,
      });
      if (decision.outcome === 'requires_admin_approval' && !input.adminApprovedOverride) {
        return {
          ok: false,
          requiresApproval: true,
          error: decision.message,
        };
      }
    }

    const numCfg = getResolvedNumbering(state.settings);
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
    const voucherNumber = generateNextSmartCode({
      docKey: input.type,
      config: numCfg,
      existingCodes: state.vouchers
        .filter((v) => v.type === input.type)
        .map((v) => v.voucherNumber),
      branch: brObj,
      branchIndex: brIndex,
      dateIso: input.date,
    });

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const resolvedCategoryName =
      input.type === 'general_expense'
        ? input.expenseCategoryName?.trim() ||
          getResolvedExpenseCategories(state.settings).find((c) => c.id === input.expenseCategoryId)?.name ||
          'أخرى'
        : input.type === 'salary_payment'
          ? 'سُلف ورواتب'
          : undefined;
    const newVoucher: Voucher = stampSyncMetadata(
      {
        id: makeId('vch'),
        uuid: generateUuid(),
        voucherNumber,
        type: input.type,
        branchId,
        date: input.date,
        cashboxId: input.cashboxId,
        accountId: input.accountId,
        partyId: input.partyId,
        partyName: input.partyName || input.recipientName?.trim() || undefined,
        amount: roundMoney(input.amount),
        direction,
        reference: input.reference?.trim() || undefined,
        notes: input.notes.trim(),
        expenseCategoryId: input.expenseCategoryId || undefined,
        expenseCategoryName: resolvedCategoryName,
        recipientName: input.recipientName?.trim() || undefined,
        approvedByAdmin:
          input.type === 'general_expense' && (currentUser.role === 'admin' || input.adminApprovedOverride)
            ? true
            : undefined,
        approvedByName:
          input.type === 'general_expense' && currentUser.role === 'admin'
            ? currentUser.fullName
            : undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
        version: 1,
        isSynced: false,
        isModifiedAfterSync: false,
        isDeletedAfterSync: false,
        frozenForReview: false,
      },
      { userId: ownerUid, branchId, nowIso }
    );

    setState((prev) => {
      const cashDelta = direction === 'in' ? newVoucher.amount : -newVoucher.amount;
      let touchedCashbox: Cashbox | undefined;
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id !== input.cashboxId) return cb;
        touchedCashbox = { ...cb, balance: roundMoney(cb.balance + cashDelta), syncFlag: 0 as const, updatedAt: nowIso };
        return touchedCashbox;
      });

      let customers = prev.customers;
      let touchedCustomer: Customer | undefined;
      let oldPartyText: string | null = null;
      if (input.type === 'receipt_customer' && input.partyId) {
        customers = prev.customers.map((c) => {
          if (c.id !== input.partyId) return c;
          oldPartyText = `رصيد ${c.name}: ${c.balance}`;
          const latestDate =
            !c.lastPaymentDate || input.date >= c.lastPaymentDate ? input.date : c.lastPaymentDate;
          touchedCustomer = {
            ...c,
            balance: roundMoney(c.balance - newVoucher.amount),
            lastPaymentDate: latestDate,
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          return touchedCustomer;
        });
      }

      let suppliers = prev.suppliers;
      let touchedSupplier: Supplier | undefined;
      if (input.type === 'payment_supplier' && input.partyId) {
        suppliers = prev.suppliers.map((s) => {
          if (s.id !== input.partyId) return s;
          oldPartyText = `رصيد ${s.name}: ${s.balance}`;
          touchedSupplier = {
            ...s,
            balance: roundMoney(s.balance - newVoucher.amount),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          return touchedSupplier;
        });
      }

      const accounts = prev.accounts.map((acc) => {
        if (acc.id !== input.accountId) return acc;
        if (acc.category === 'expense') {
          return { ...acc, balance: roundMoney(acc.balance + newVoucher.amount) };
        }
        return acc;
      });

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'expenses',
        operation: 'INSERT',
        recordId: newVoucher.id,
        globalId: newVoucher.globalId || newVoucher.uuid!,
        payload: newVoucher,
        userId: ownerUid,
        branchId,
        nowIso,
      });
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso,
        });
      }
      if (touchedCashbox) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCashbox.id,
          globalId: touchedCashbox.globalId || touchedCashbox.id,
          payload: touchedCashbox,
          userId: ownerUid,
          branchId: touchedCashbox.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        cashboxes,
        customers,
        suppliers,
        accounts,
        vouchers: [newVoucher, ...prev.vouchers],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            direction === 'in' ? 'سند قبض' : 'سند صرف',
            newVoucher.id,
            newVoucher.voucherNumber,
            oldPartyText,
            `المبلغ: ${newVoucher.amount} ${prev.settings.currencySymbol} | ${newVoucher.partyName || newVoucher.notes}`,
            branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم تسجيل السند ${voucherNumber} بنجاح.`);
    return { ok: true, voucher: newVoucher };
  };

  const submitExpenseApprovalRequest: StoreContextValue['submitExpenseApprovalRequest'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'لا تملك صلاحية رفع طلبات المصروف في هذا الفرع.' };
    }
    if (!input.cashboxId) return { ok: false, error: 'يرجى اختيار الصندوق.' };
    if (!input.accountId) return { ok: false, error: 'يرجى اختيار الحساب المالي.' };
    if (input.amount <= 0) return { ok: false, error: 'يجب أن يكون المبلغ أكبر من صفر.' };
    if (!input.expenseCategoryId && !input.expenseCategoryName?.trim()) {
      return { ok: false, error: 'يرجى اختيار بند المصروف.' };
    }
    if (!input.recipientName?.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم المستلم الفعلي للمصروف.' };
    }

    const branchId = workingBranchId;
    const brObj = state.branches.find((b) => b.id === branchId) ?? null;
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const resolvedCategoryName =
      input.expenseCategoryName?.trim() ||
      getResolvedExpenseCategories(state.settings).find((c) => c.id === input.expenseCategoryId)?.name ||
      'أخرى';
    const requestNumber = buildBranchScopedSequenceNumber({
      prefix: 'EXP-REQ',
      branch: brObj,
      branchIndex: brIndex,
      datePart: input.date.slice(0, 4),
      existingNumbers: (state.branchApprovals || []).map((a) => a.requestNumber),
      padLength: 4,
    });

    const approval: BranchApproval = stampSyncMetadata(
      {
        id: makeId('apr'),
        branchId,
        requestNumber,
        date: input.date,
        requestType: 'expense_limit',
        summary: `طلب اعتماد مصروف (${resolvedCategoryName}) بمبلغ ${roundMoney(input.amount).toLocaleString('en-US')} ${state.settings.currencySymbol} للمستلم: ${input.recipientName.trim()}${input.notes ? ` — ${input.notes.trim()}` : ''}`,
        amountOrQty: roundMoney(input.amount),
        expenseDraft: {
          type: 'general_expense',
          cashboxId: input.cashboxId,
          accountId: input.accountId,
          date: input.date,
          amount: roundMoney(input.amount),
          notes: input.notes.trim(),
          reference: input.reference?.trim() || undefined,
          expenseCategoryId: input.expenseCategoryId || undefined,
          expenseCategoryName: resolvedCategoryName,
          recipientName: input.recipientName.trim(),
          partyName: input.partyName || input.recipientName.trim(),
        },
        status: 'pending',
        requestedByUserId: currentUser.id,
        requestedByName: currentUser.fullName,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId, nowIso }
    );

    setState((prev) => ({
      ...prev,
      branchApprovals: [approval, ...(prev.branchApprovals || [])],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branch_approvals',
        operation: 'INSERT',
        recordId: approval.id,
        globalId: approval.globalId!,
        payload: approval,
        userId: ownerUid,
        branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'طلب اعتماد مصروف فوق السقف',
          approval.id,
          approval.requestNumber,
          null,
          approval.summary,
          branchId
        ),
        ...prev.auditLogs,
      ],
    }));

    pushToast(
      'info',
      `تم إرسال طلب اعتماد المصروف (${requestNumber}) للإدارة — لن يُخصم المبلغ حتى يتم الاعتماد.`
    );
    return { ok: true, approval };
  };

  const deleteVoucher = (voucherId: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const v = state.vouchers.find((x) => x.id === voucherId);
    if (!v) return { ok: false, error: 'السند غير موجود.' };
    if (!hasBranchPermission(currentUser, v.branchId, 'canDelete')) {
      return { ok: false, error: 'لا تملك صلاحية حذف السندات في هذا الفرع.' };
    }

    setState((prev) => {
      const deleteNowIso = getTrustedIsoTimestamp();
      const ownerUid = resolveOwnerUserId(prev);
      const cashDelta = v.direction === 'in' ? -v.amount : v.amount;
      let touchedCashbox: Cashbox | undefined;
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id !== v.cashboxId) return cb;
        touchedCashbox = {
          ...cb,
          balance: roundMoney(cb.balance + cashDelta),
          syncFlag: 0 as const,
          updatedAt: deleteNowIso,
        };
        return touchedCashbox;
      });
      let touchedCustomer: Customer | undefined;
      const customers =
        v.type === 'receipt_customer' && v.partyId
          ? prev.customers.map((c) => {
              if (c.id !== v.partyId) return c;
              touchedCustomer = {
                ...c,
                balance: roundMoney(c.balance + v.amount),
                syncFlag: 0 as const,
                updatedAt: deleteNowIso,
              };
              return touchedCustomer;
            })
          : prev.customers;
      let touchedSupplier: Supplier | undefined;
      const suppliers =
        v.type === 'payment_supplier' && v.partyId
          ? prev.suppliers.map((s) => {
              if (s.id !== v.partyId) return s;
              touchedSupplier = {
                ...s,
                balance: roundMoney(s.balance + v.amount),
                syncFlag: 0 as const,
                updatedAt: deleteNowIso,
              };
              return touchedSupplier;
            })
          : prev.suppliers;
      const accounts = prev.accounts.map((acc) =>
        acc.id === v.accountId && acc.category === 'expense'
          ? { ...acc, balance: Math.max(0, roundMoney(acc.balance - v.amount)) }
          : acc
      );

      const brName = prev.branches.find((b) => b.id === v.branchId)?.name || v.branchId;
      let nextPendingEdits = prev.pendingBranchEditsLog || [];
      if (v.isSynced) {
        const tombstone: LateModificationAlert = {
          id: makeId('ldel'),
          uuid: ensureRecordUuid('vch', v),
          entityType: 'voucher',
          entityId: v.id,
          docNumber: v.voucherNumber,
          branchId: v.branchId,
          branchName: brName,
          action: 'deleted_after_sync',
          modifiedByUserId: currentUser.id,
          modifiedByUserName: currentUser.fullName,
          modifiedAt: deleteNowIso,
          syncedAt: v.syncedAt || v.createdAt,
          oldAmount: v.amount,
          newAmount: 0,
          oldNotes: v.notes,
          newNotes: 'تم حذف السند محلياً بعد رفعه للمدير العام',
          oldSnapshot: { ...v } as unknown as Record<string, unknown>,
          fieldChanges: [
            {
              field: 'حالة السند',
              before: `معتمد (${v.amount})`,
              after: 'محذوف بعد المزامنة',
            },
          ],
          status: 'pending_review',
        };
        nextPendingEdits = [tombstone, ...nextPendingEdits];
      }

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'expenses',
        operation: 'DELETE',
        recordId: v.id,
        globalId: v.globalId || ensureRecordUuid('vch', v),
        payload: { id: v.id, globalId: v.globalId || ensureRecordUuid('vch', v), syncFlag: 2 },
        userId: ownerUid,
        branchId: v.branchId,
        nowIso: deleteNowIso,
      });
      if (touchedCustomer) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: touchedCustomer.id,
          globalId: touchedCustomer.globalId || touchedCustomer.id,
          payload: touchedCustomer,
          userId: ownerUid,
          branchId: touchedCustomer.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedSupplier) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: touchedSupplier.id,
          globalId: touchedSupplier.globalId || touchedSupplier.id,
          payload: touchedSupplier,
          userId: ownerUid,
          branchId: touchedSupplier.branchId,
          nowIso: deleteNowIso,
        });
      }
      if (touchedCashbox) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: touchedCashbox.id,
          globalId: touchedCashbox.globalId || touchedCashbox.id,
          payload: touchedCashbox,
          userId: ownerUid,
          branchId: touchedCashbox.branchId,
          nowIso: deleteNowIso,
        });
      }

      return {
        ...prev,
        cashboxes,
        customers,
        suppliers,
        accounts,
        vouchers: prev.vouchers.filter((x) => x.id !== voucherId),
        pendingBranchEditsLog: nextPendingEdits,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'delete',
            v.isSynced ? 'حذف سند بعد المزامنة ⚠️' : 'سند مالي',
            v.id,
            v.voucherNumber,
            `المبلغ: ${v.amount} | ${v.partyName || v.notes}`,
            'تم الحذف وعكس الرصيد',
            v.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast(
      v.isSynced ? 'warning' : 'info',
      v.isSynced
        ? `تم حذف السند ${v.voucherNumber} — تم تسجيل تنبيه حذف متأخر لإرساله للمدير العام.`
        : `تم حذف السند ${v.voucherNumber} وعكس أثره.`
    );
    return { ok: true };
  };

  const createStockTransfer: StoreContextValue['createStockTransfer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const fromBranchId = workingBranchId;
    if (input.toBranchId === fromBranchId) {
      return { ok: false, error: 'يجب اختيار فرع مستلم مختلف عن الفرع المصدر.' };
    }
    if (input.quantity <= 0) return { ok: false, error: 'الكمية يجب أن تكون أكبر من صفر.' };
    const item = state.items.find((i) => i.id === input.itemId && i.branchId === fromBranchId);
    if (!item) return { ok: false, error: 'الصنف غير موجود في الفرع المصدر.' };
    const avail = Number(item.stockByWarehouse[input.fromWarehouseId] || 0);
    if (input.quantity > avail) {
      return { ok: false, error: `الكمية المطلوبة (${input.quantity}) أكبر من المتوفر (${avail}).` };
    }

    const numCfg = getResolvedNumbering(state.settings);
    const fromBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === fromBranchId) + 1);
    const fromBrObj = state.branches.find((b) => b.id === fromBranchId) ?? null;
    const transferNumber = generateNextSmartCode({
      docKey: 'stock_transfer',
      config: numCfg,
      existingCodes: state.stockTransfers.map((t) => t.transferNumber),
      branch: fromBrObj,
      branchIndex: fromBrIndex,
      dateIso: input.date,
    });
    const autoReceive = state.settings.autoApproveTransfers;

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const newTransfer: StockTransfer = stampSyncMetadata(
      {
        id: makeId('tr'),
        transferNumber,
        date: input.date,
        fromBranchId,
        fromWarehouseId: input.fromWarehouseId,
        toBranchId: input.toBranchId,
        toWarehouseId: input.toWarehouseId,
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        unit: item.unit,
        itemType: item.itemType,
        costPrice: item.costPrice,
        sellPrice: item.sellPrice,
        quantity: roundMoney(input.quantity),
        status: (autoReceive ? 'received' : 'pending') as 'pending' | 'received',
        notes: input.notes?.trim() || undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        receivedByUserId: autoReceive ? currentUser.id : undefined,
        receivedByName: autoReceive ? currentUser.fullName : undefined,
        receivedAt: autoReceive ? nowIso : undefined,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: fromBranchId, nowIso }
    );

    setState((prev) => {
      const nextSrcQty = roundMoney(avail - input.quantity);
      let items = prev.items.map((i) =>
        i.id === item.id
          ? {
              ...i,
              stockByWarehouse: {
                ...i.stockByWarehouse,
                [input.fromWarehouseId]: nextSrcQty,
              },
              syncFlag: 0 as const,
              updatedAt: nowIso,
            }
          : i
      );

      const ledgerEntries: ProductLedgerEntry[] = [
        stampSyncMetadata(
          {
            id: makeId('led'),
            branchId: fromBranchId,
            warehouseId: input.fromWarehouseId,
            itemId: item.id,
            itemName: item.name,
            date: input.date,
            movementType: 'transfer_out',
            referenceNumber: transferNumber,
            qtyIn: 0,
            qtyOut: roundMoney(input.quantity),
            balanceAfter: nextSrcQty,
            notes: `تحويل إلى فرع آخر`,
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId: fromBranchId, nowIso }
        ),
      ];

      // If auto-approved, add directly to destination branch
      if (autoReceive) {
        const destMatch = items.find(
          (i) => i.branchId === input.toBranchId && (i.name === item.name || i.code === item.code)
        );
        if (destMatch) {
          const cur = Number(destMatch.stockByWarehouse[input.toWarehouseId] || 0);
          const nextDestQty = roundMoney(cur + input.quantity);
          items = items.map((i) =>
            i.id === destMatch.id
              ? {
                  ...i,
                  stockByWarehouse: {
                    ...i.stockByWarehouse,
                    [input.toWarehouseId]: nextDestQty,
                  },
                  syncFlag: 0 as const,
                  updatedAt: nowIso,
                }
              : i
          );
          ledgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: input.toBranchId,
                warehouseId: input.toWarehouseId,
                itemId: destMatch.id,
                itemName: destMatch.name,
                date: input.date,
                movementType: 'transfer_in',
                referenceNumber: transferNumber,
                qtyIn: roundMoney(input.quantity),
                qtyOut: 0,
                balanceAfter: nextDestQty,
                notes: `استلام تحويل مخزني تلقائي`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: input.toBranchId, nowIso }
            )
          );
        } else {
          const newDestItem: InventoryItem = stampSyncMetadata(
            {
              id: makeId('itm'),
              code: item.code,
              branchId: input.toBranchId,
              name: item.name,
              activeIngredient: item.activeIngredient,
              unit: item.unit,
              itemType: item.itemType,
              costPrice: item.costPrice,
              sellPrice: item.sellPrice,
              reorderLevel: item.reorderLevel,
              expiryDate: item.expiryDate,
              specialGroupId: null,
              stockByWarehouse: { [input.toWarehouseId]: roundMoney(input.quantity) },
              createdAt: nowIso,
            },
            { userId: ownerUid, branchId: input.toBranchId, nowIso }
          );
          items = [...items, newDestItem];
          ledgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: input.toBranchId,
                warehouseId: input.toWarehouseId,
                itemId: newDestItem.id,
                itemName: newDestItem.name,
                date: input.date,
                movementType: 'transfer_in',
                referenceNumber: transferNumber,
                qtyIn: roundMoney(input.quantity),
                qtyOut: 0,
                balanceAfter: roundMoney(input.quantity),
                notes: `استلام تحويل مخزني تلقائي`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: input.toBranchId, nowIso }
            )
          );
        }
      }

      const toBranchName = prev.branches.find((b) => b.id === input.toBranchId)?.name ?? input.toBranchId;
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_transfers',
        operation: 'INSERT',
        recordId: newTransfer.id,
        globalId: newTransfer.globalId!,
        payload: newTransfer,
        userId: ownerUid,
        branchId: fromBranchId,
        nowIso,
      });
      for (const led of ledgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: led.id,
          globalId: led.globalId!,
          payload: led,
          userId: ownerUid,
          branchId: led.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        items,
        stockTransfers: [newTransfer, ...prev.stockTransfers],
        productLedger: [...ledgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'transfer',
            'نقل مخزني',
            newTransfer.id,
            transferNumber,
            `رصيد ${item.name} بالمصدر: ${avail}`,
            `نقل ${input.quantity} ${item.unit} إلى ${toBranchName} (${
              autoReceive ? 'معتمد تلقائياً' : 'بانتظار الاستلام'
            })`,
            fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast(
      'success',
      autoReceive
        ? `تم تنفيذ واستلام النقل ${transferNumber} تلقائياً.`
        : `تم إرسال طلب النقل ${transferNumber} وخصم الكمية من المصدر بانتظار تأكيد الاستلام.`
    );
    return { ok: true };
  };

  const receiveStockTransfer = (transferId: string) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const tr = state.stockTransfers.find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') return { ok: false, error: 'عملية النقل غير متاحة للاستلام.' };
    if (currentUser.role !== 'admin' && currentUser.branchId !== tr.toBranchId) {
      return { ok: false, error: 'يحق فقط للفرع المستلم أو مدير النظام تأكيد الاستلام.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      let items = [...prev.items];
      const destMatch = items.find(
        (i) => i.branchId === tr.toBranchId && (i.name === tr.itemName || i.code === tr.itemCode)
      );
      let destItemId = destMatch?.id || makeId('itm');
      let nextDestQty = tr.quantity;
      let touchedDestItem: InventoryItem;
      let destItemOp: 'INSERT' | 'UPDATE' = 'UPDATE';
      if (destMatch) {
        const cur = Number(destMatch.stockByWarehouse[tr.toWarehouseId] || 0);
        nextDestQty = roundMoney(cur + tr.quantity);
        touchedDestItem = {
          ...destMatch,
          stockByWarehouse: {
            ...destMatch.stockByWarehouse,
            [tr.toWarehouseId]: nextDestQty,
          },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        items = items.map((i) => (i.id === destMatch.id ? touchedDestItem : i));
      } else {
        destItemOp = 'INSERT';
        touchedDestItem = stampSyncMetadata(
          {
            id: destItemId,
            code: tr.itemCode,
            branchId: tr.toBranchId,
            name: tr.itemName,
            unit: tr.unit,
            itemType: tr.itemType,
            costPrice: tr.costPrice,
            sellPrice: tr.sellPrice,
            reorderLevel: 10,
            specialGroupId: null,
            stockByWarehouse: { [tr.toWarehouseId]: tr.quantity },
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId: tr.toBranchId, nowIso }
        );
        items.push(touchedDestItem);
      }

      const updatedTransfer: StockTransfer = stampSyncMetadata(
        {
          ...tr,
          status: 'received',
          receivedByUserId: currentUser.id,
          receivedByName: currentUser.fullName,
          receivedAt: nowIso,
        },
        { userId: ownerUid, branchId: tr.fromBranchId, syncFlag: 0, nowIso }
      );

      const ledEntry: ProductLedgerEntry = stampSyncMetadata(
        {
          id: makeId('led'),
          branchId: tr.toBranchId,
          warehouseId: tr.toWarehouseId,
          itemId: destItemId,
          itemName: tr.itemName,
          date: todayIso,
          movementType: 'transfer_in' as const,
          referenceNumber: tr.transferNumber,
          qtyIn: roundMoney(tr.quantity),
          qtyOut: 0,
          balanceAfter: nextDestQty,
          notes: `استلام نقل مخزني من فرع`,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId: tr.toBranchId, nowIso }
      );

      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_transfers',
        operation: 'UPDATE',
        recordId: updatedTransfer.id,
        globalId: updatedTransfer.globalId!,
        payload: updatedTransfer,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });
      nextOutbox = enqueueOutboxEntry(nextOutbox, {
        tableName: 'inventory_items',
        operation: destItemOp,
        recordId: touchedDestItem.id,
        globalId: touchedDestItem.globalId || touchedDestItem.id,
        payload: touchedDestItem,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });
      nextOutbox = enqueueOutboxEntry(nextOutbox, {
        tableName: 'product_ledger',
        operation: 'INSERT',
        recordId: ledEntry.id,
        globalId: ledEntry.globalId!,
        payload: ledEntry,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });

      return {
        ...prev,
        items,
        stockTransfers: prev.stockTransfers.map((t) => (t.id === transferId ? updatedTransfer : t)),
        productLedger: [ledEntry, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'receive',
            'تأكيد استلام نقل',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `تم استلام ${tr.quantity} ${tr.unit} من ${tr.itemName} وإضافتها للمخزن المستلم`,
            tr.toBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم تأكيد استلام ${tr.transferNumber} وإضافة الكمية للمخزن المستلم.`);
    return { ok: true };
  };

  const cancelStockTransfer = (transferId: string) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (currentUser.role === 'junior') return { ok: false, error: 'غير مصرح للمبتدئ بإلغاء النقل.' };
    const tr = state.stockTransfers.find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') return { ok: false, error: 'لا يمكن إلغاء هذه العملية.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedTransfer = stampSyncMetadata(
      { ...tr, status: 'cancelled' as const },
      { userId: ownerUid, branchId: tr.fromBranchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let restoredItem: InventoryItem | null = null;
      const items = prev.items.map((i) => {
        if (i.id !== tr.itemId) return i;
        const cur = Number(i.stockByWarehouse[tr.fromWarehouseId] || 0);
        restoredItem = {
          ...i,
          stockByWarehouse: {
            ...i.stockByWarehouse,
            [tr.fromWarehouseId]: roundMoney(cur + tr.quantity),
          },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return restoredItem;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'stock_transfers',
        operation: 'UPDATE',
        recordId: updatedTransfer.id,
        globalId: updatedTransfer.globalId!,
        payload: updatedTransfer,
        userId: ownerUid,
        branchId: tr.fromBranchId,
        nowIso,
      });
      if (restoredItem) {
        const itm: InventoryItem = restoredItem;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: itm.id,
          globalId: itm.globalId || itm.id,
          payload: itm,
          userId: ownerUid,
          branchId: itm.branchId,
          nowIso,
        });
      }
      return {
        ...prev,
        items,
        stockTransfers: prev.stockTransfers.map((t) => (t.id === transferId ? updatedTransfer : t)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'إلغاء نقل مخزني',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `تم الإلغاء وإرجاع ${tr.quantity} ${tr.unit} للمخزن المصدر`,
            tr.fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('info', `تم إلغاء النقل ${tr.transferNumber} وإرجاع الكمية للمخزن المصدر.`);
    return { ok: true };
  };

  // --- Inter-Branch Cash Transfers, Reconciliations, Approvals & Shift Closings ---
  const createCashTransfer: StoreContextValue['createCashTransfer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'ليست لديك صلاحية إنشاء تحويلات نقدية.' };
    }
    const fromBranchId = workingBranchId;
    if (input.toBranchId === fromBranchId) {
      return { ok: false, error: 'يجب اختيار فرع مستلم مختلف عن الفرع المصدر.' };
    }
    const cleanAmt = roundMoney(Number(input.amount) || 0);
    if (cleanAmt <= 0) return { ok: false, error: 'مبلغ التحويل النقدي يجب أن يكون أكبر من صفر.' };
    const srcCashbox = state.cashboxes.find((c) => c.id === input.fromCashboxId && c.branchId === fromBranchId);
    if (!srcCashbox) return { ok: false, error: 'الصندوق المصدر غير موجود.' };
    const destCashbox = state.cashboxes.find((c) => c.id === input.toCashboxId && c.branchId === input.toBranchId);
    if (!destCashbox) return { ok: false, error: 'الصندوق المستلم غير موجود.' };
    if (cleanAmt > srcCashbox.balance) {
      return { ok: false, error: `المبلغ (${cleanAmt}) يتجاوز رصيد الصندوق (${srcCashbox.balance}).` };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const srcBr = state.branches.find((b) => b.id === fromBranchId) ?? null;
    const srcBrIdx = Math.max(1, state.branches.findIndex((b) => b.id === fromBranchId) + 1);
    const transferNumber = buildBranchScopedSequenceNumber({
      prefix: 'CT',
      branch: srcBr,
      branchIndex: srcBrIdx,
      datePart: input.date.slice(0, 4),
      existingNumbers: (state.cashTransfers || []).map((t) => t.transferNumber),
      padLength: 4,
    });
    const autoReceive = Boolean(state.settings.autoApproveTransfers) && !input.requireApproval;

    const newTransfer: CashTransfer = stampSyncMetadata(
      {
        id: makeId('ctrx'),
        transferNumber,
        date: input.date,
        fromBranchId,
        toBranchId: input.toBranchId,
        fromCashboxId: srcCashbox.id,
        toCashboxId: destCashbox.id,
        amount: cleanAmt,
        status: autoReceive ? 'received' : 'pending',
        notes: input.notes?.trim() || undefined,
        createdByUserId: currentUser.id,
        createdByName: currentUser.fullName,
        receivedByUserId: autoReceive ? currentUser.id : undefined,
        receivedByName: autoReceive ? currentUser.fullName : undefined,
        receivedAt: autoReceive ? nowIso : undefined,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: fromBranchId, nowIso }
    );

    const approvalRecord: BranchApproval | null = input.requireApproval
      ? stampSyncMetadata(
          {
            id: makeId('apr'),
            branchId: fromBranchId,
            targetBranchId: input.toBranchId,
            requestNumber: buildBranchScopedSequenceNumber({
              prefix: 'APR',
              branch: srcBr,
              branchIndex: srcBrIdx,
              datePart: input.date.slice(0, 4),
              existingNumbers: (state.branchApprovals || []).map((a) => a.requestNumber),
              padLength: 4,
            }),
            date: input.date,
            requestType: 'cash_transfer' as const,
            referenceId: newTransfer.id,
            summary: `اعتماد تحويل نقدي ${transferNumber} بمبلغ ${cleanAmt.toLocaleString('en-US')} إلى ${state.branches.find((b) => b.id === input.toBranchId)?.name || input.toBranchId}`,
            amountOrQty: cleanAmt,
            status: 'pending' as const,
            requestedByUserId: currentUser.id,
            requestedByName: currentUser.fullName,
            createdAt: nowIso,
          },
          { userId: ownerUid, branchId: fromBranchId, nowIso }
        )
      : null;

    setState((prev) => {
      const touchedCashboxes: Cashbox[] = [];
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id === srcCashbox.id) {
          const updated: Cashbox = {
            ...cb,
            balance: roundMoney(cb.balance - cleanAmt),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          touchedCashboxes.push(updated);
          return updated;
        }
        if (autoReceive && cb.id === destCashbox.id) {
          const updated: Cashbox = {
            ...cb,
            balance: roundMoney(cb.balance + cleanAmt),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          touchedCashboxes.push(updated);
          return updated;
        }
        return cb;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'cash_transfers',
        operation: 'INSERT',
        recordId: newTransfer.id,
        globalId: newTransfer.globalId!,
        payload: newTransfer,
        userId: ownerUid,
        branchId: fromBranchId,
        nowIso,
      });
      for (const cb of touchedCashboxes) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: cb.id,
          globalId: cb.globalId || cb.id,
          payload: cb,
          userId: ownerUid,
          branchId: cb.branchId,
          nowIso,
        });
      }
      if (approvalRecord) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'branch_approvals',
          operation: 'INSERT',
          recordId: approvalRecord.id,
          globalId: approvalRecord.globalId!,
          payload: approvalRecord,
          userId: ownerUid,
          branchId: fromBranchId,
          nowIso,
        });
      }
      return {
        ...prev,
        cashboxes,
        cashTransfers: [newTransfer, ...(prev.cashTransfers || [])],
        branchApprovals: approvalRecord
          ? [approvalRecord, ...(prev.branchApprovals || [])]
          : prev.branchApprovals,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'transfer',
            'تحويل نقدي بين الفروع',
            newTransfer.id,
            transferNumber,
            `رصيد ${srcCashbox.name}: ${srcCashbox.balance}`,
            `تحويل ${cleanAmt} إلى ${destCashbox.name}`,
            fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم إنشاء التحويل النقدي ${transferNumber} بمبلغ ${cleanAmt.toLocaleString('en-US')}.`);
    return { ok: true, transfer: newTransfer };
  };

  const receiveCashTransfer: StoreContextValue['receiveCashTransfer'] = (transferId) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const tr = (state.cashTransfers || []).find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') return { ok: false, error: 'التحويل النقدي غير متاح للاستلام.' };
    if (currentUser.role !== 'admin' && currentUser.branchId !== tr.toBranchId) {
      return { ok: false, error: 'يحق للفرع المستلم أو مدير النظام تأكيد استلام النقدية.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updated: CashTransfer = stampSyncMetadata(
      {
        ...tr,
        status: 'received',
        receivedByUserId: currentUser.id,
        receivedByName: currentUser.fullName,
        receivedAt: nowIso,
      },
      { userId: ownerUid, branchId: tr.toBranchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let touchedCb: Cashbox | null = null;
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id !== tr.toCashboxId) return cb;
        touchedCb = {
          ...cb,
          balance: roundMoney(cb.balance + tr.amount),
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return touchedCb;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'cash_transfers',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: tr.toBranchId,
        nowIso,
      });
      if (touchedCb) {
        const cbRec: Cashbox = touchedCb;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: cbRec.id,
          globalId: cbRec.globalId || cbRec.id,
          payload: cbRec,
          userId: ownerUid,
          branchId: cbRec.branchId,
          nowIso,
        });
      }
      return {
        ...prev,
        cashboxes,
        cashTransfers: (prev.cashTransfers || []).map((t) => (t.id === transferId ? updated : t)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'receive',
            'استلام تحويل نقدي',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `استلام مبلغ ${tr.amount} في صندوق الفرع`,
            tr.toBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم استلام التحويل النقدي ${tr.transferNumber} وتوريده للصندوق.`);
    return { ok: true };
  };

  const cancelCashTransfer: StoreContextValue['cancelCashTransfer'] = (transferId) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (currentUser.role === 'junior') return { ok: false, error: 'غير مصرح للمبتدئ بإلغاء التحويل النقدي.' };
    const tr = (state.cashTransfers || []).find((t) => t.id === transferId);
    if (!tr || tr.status !== 'pending') return { ok: false, error: 'لا يمكن إلغاء هذا التحويل.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updated = stampSyncMetadata(
      { ...tr, status: 'cancelled' as const },
      { userId: ownerUid, branchId: tr.fromBranchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      let touchedCb: Cashbox | null = null;
      const cashboxes = prev.cashboxes.map((cb) => {
        if (cb.id !== tr.fromCashboxId) return cb;
        touchedCb = {
          ...cb,
          balance: roundMoney(cb.balance + tr.amount),
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return touchedCb;
      });
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'cash_transfers',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: tr.fromBranchId,
        nowIso,
      });
      if (touchedCb) {
        const cbRec: Cashbox = touchedCb;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: cbRec.id,
          globalId: cbRec.globalId || cbRec.id,
          payload: cbRec,
          userId: ownerUid,
          branchId: cbRec.branchId,
          nowIso,
        });
      }
      return {
        ...prev,
        cashboxes,
        cashTransfers: (prev.cashTransfers || []).map((t) => (t.id === transferId ? updated : t)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'إلغاء تحويل نقدي',
            tr.id,
            tr.transferNumber,
            'قيد الانتظار',
            `إرجاع ${tr.amount} إلى الصندوق المصدر`,
            tr.fromBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('info', `تم إلغاء التحويل النقدي ${tr.transferNumber}.`);
    return { ok: true };
  };

  const reconcileTransfer: StoreContextValue['reconcileTransfer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    let transferNumber = '';
    let fromBranchId = workingBranchId;
    let toBranchId = workingBranchId;
    let expectedValue = 0;

    if (input.transferType === 'stock') {
      const tr = state.stockTransfers.find((t) => t.id === input.transferId);
      if (!tr) return { ok: false, error: 'التحويل المخزني غير موجود.' };
      transferNumber = tr.transferNumber;
      fromBranchId = tr.fromBranchId;
      toBranchId = tr.toBranchId;
      expectedValue = tr.quantity;
    } else {
      const ct = (state.cashTransfers || []).find((t) => t.id === input.transferId);
      if (!ct) return { ok: false, error: 'التحويل النقدي غير موجود.' };
      transferNumber = ct.transferNumber;
      fromBranchId = ct.fromBranchId;
      toBranchId = ct.toBranchId;
      expectedValue = ct.amount;
    }

    const actualValue = roundMoney(Number(input.receivedAmount) || 0);
    const discrepancy = roundMoney(actualValue - expectedValue);
    const status: TransferReconciliation['status'] = discrepancy === 0 ? 'reconciled' : 'disputed';

    const toBrObj = state.branches.find((b) => b.id === toBranchId) ?? null;
    const toBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === toBranchId) + 1);
    const reconciliationNumber = buildBranchScopedSequenceNumber({
      prefix: 'REC',
      branch: toBrObj,
      branchIndex: toBrIndex,
      datePart: todayIso.slice(0, 4),
      existingNumbers: (state.transferReconciliations || []).map((r) => r.reconciliationNumber),
      padLength: 4,
    });

    const rec: TransferReconciliation = stampSyncMetadata(
      {
        id: makeId('rec'),
        branchId: toBranchId,
        reconciliationNumber,
        date: todayIso,
        transferKind: input.transferType,
        transferId: input.transferId,
        transferNumber,
        fromBranchId,
        toBranchId,
        expectedValue,
        actualValue,
        discrepancy,
        status,
        notes: input.notes?.trim() || undefined,
        reconciledByUserId: currentUser.id,
        reconciledByName: currentUser.fullName,
        reconciledAt: nowIso,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: toBranchId, nowIso }
    );

    setState((prev) => ({
      ...prev,
      transferReconciliations: [rec, ...(prev.transferReconciliations || [])],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'transfer_reconciliations',
        operation: 'INSERT',
        recordId: rec.id,
        globalId: rec.globalId!,
        payload: rec,
        userId: ownerUid,
        branchId: toBranchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'تسوية تحويل فرعي',
          rec.id,
          rec.reconciliationNumber,
          `المتوقع: ${expectedValue}`,
          `المستلم الفعلي: ${actualValue} (الفرق: ${discrepancy})`,
          toBranchId
        ),
        ...prev.auditLogs,
      ],
    }));

    pushToast(
      discrepancy === 0 ? 'success' : 'warning',
      discrepancy === 0
        ? `تمت مطابقة التحويل ${transferNumber} دون فروقات (${rec.reconciliationNumber}).`
        : `تم تسجيل تسوية بفارق ${discrepancy} للتحويل ${transferNumber}.`
    );
    return { ok: true, reconciliation: rec };
  };

  const decideBranchApproval: StoreContextValue['decideBranchApproval'] = (input) => {
    if (!currentUser) {
      return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    }
    const target = (state.branchApprovals || []).find((a) => a.id === input.approvalId);
    if (!target) return { ok: false, error: 'طلب الاعتماد غير موجود.' };

    const canApproveExpense =
      currentUser.role === 'admin' ||
      hasBranchPermission(currentUser, target.branchId, 'canApproveExpenseLimits');
    const canApproveGeneral =
      currentUser.role === 'admin' ||
      currentUser.role === 'branch_manager' ||
      hasBranchPermission(currentUser, target.branchId, 'canApproveExpenseLimits');

    if (target.requestType === 'expense_limit' ? !canApproveExpense : !canApproveGeneral) {
      return { ok: false, error: 'ليست لديك صلاحية اعتماد هذا الطلب.' };
    }
    if (target.status !== 'pending') {
      return { ok: false, error: 'تم البت في هذا الطلب مسبقاً.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updated: BranchApproval = stampSyncMetadata(
      {
        ...target,
        status: input.decision,
        decidedByUserId: currentUser.id,
        decidedByName: currentUser.fullName,
        decidedAt: nowIso,
        decisionNote: input.notes?.trim() || undefined,
      },
      { userId: ownerUid, branchId: target.branchId, syncFlag: 0, nowIso }
    );

    let postedVoucher: Voucher | null = null;
    if (input.decision === 'approved' && target.requestType === 'expense_limit' && target.expenseDraft) {
      const draft = target.expenseDraft;
      const numCfg = getResolvedNumbering(state.settings);
      const brObj = state.branches.find((b) => b.id === target.branchId) ?? null;
      const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === target.branchId) + 1);
      const voucherNumber = generateNextSmartCode({
        docKey: 'general_expense',
        config: numCfg,
        existingCodes: state.vouchers
          .filter((v) => v.type === 'general_expense')
          .map((v) => v.voucherNumber),
        branch: brObj,
        branchIndex: brIndex,
        dateIso: draft.date,
      });
      postedVoucher = stampSyncMetadata<Voucher>(
        {
          id: makeId('vch'),
          uuid: generateUuid(),
          voucherNumber,
          type: 'general_expense',
          branchId: target.branchId,
          date: draft.date,
          cashboxId: draft.cashboxId,
          accountId: draft.accountId,
          partyName: draft.partyName || draft.recipientName,
          amount: roundMoney(draft.amount),
          direction: 'out',
          reference: draft.reference || target.requestNumber,
          notes: draft.notes,
          expenseCategoryId: draft.expenseCategoryId,
          expenseCategoryName: draft.expenseCategoryName || 'أخرى',
          recipientName: draft.recipientName,
          approvedByAdmin: true,
          approvedByName: currentUser.fullName,
          createdByUserId: target.requestedByUserId,
          createdByName: target.requestedByName,
          createdAt: nowIso,
          updatedAt: nowIso,
          version: 1,
          isSynced: false,
          isModifiedAfterSync: false,
          isDeletedAfterSync: false,
          frozenForReview: false,
        },
        { userId: ownerUid, branchId: target.branchId, nowIso }
      );
    }

    setState((prev) => {
      let cashboxes = prev.cashboxes;
      let accounts = prev.accounts;
      let vouchers = prev.vouchers;
      let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branch_approvals',
        operation: 'UPDATE',
        recordId: updated.id,
        globalId: updated.globalId!,
        payload: updated,
        userId: ownerUid,
        branchId: target.branchId,
        nowIso,
      });

      if (postedVoucher) {
        let touchedCashbox: Cashbox | undefined;
        cashboxes = prev.cashboxes.map((cb) => {
          if (cb.id !== postedVoucher!.cashboxId) return cb;
          touchedCashbox = {
            ...cb,
            balance: roundMoney(cb.balance - postedVoucher!.amount),
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          return touchedCashbox;
        });
        accounts = prev.accounts.map((acc) => {
          if (acc.id !== postedVoucher!.accountId) return acc;
          return acc.category === 'expense'
            ? { ...acc, balance: roundMoney(acc.balance + postedVoucher!.amount) }
            : acc;
        });
        vouchers = [postedVoucher, ...prev.vouchers];
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'expenses',
          operation: 'INSERT',
          recordId: postedVoucher.id,
          globalId: postedVoucher.globalId || postedVoucher.uuid!,
          payload: postedVoucher,
          userId: ownerUid,
          branchId: target.branchId,
          nowIso,
        });
        if (touchedCashbox) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'cashboxes',
            operation: 'UPDATE',
            recordId: touchedCashbox.id,
            globalId: touchedCashbox.globalId || touchedCashbox.id,
            payload: touchedCashbox,
            userId: ownerUid,
            branchId: touchedCashbox.branchId,
            nowIso,
          });
        }
      }

      return {
        ...prev,
        cashboxes,
        accounts,
        vouchers,
        branchApprovals: (prev.branchApprovals || []).map((a) => (a.id === target.id ? updated : a)),
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            postedVoucher ? 'اعتماد وصرف مصروف فوق السقف' : 'قرار اعتماد فرع',
            updated.id,
            postedVoucher ? `${updated.requestNumber} → ${postedVoucher.voucherNumber}` : updated.requestNumber,
            'قيد الانتظار',
            input.decision === 'approved' ? 'معتمد' : 'مرفوض',
            target.branchId,
            input.notes
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast(
      input.decision === 'approved' ? 'success' : 'info',
      postedVoucher
        ? `تم اعتماد الطلب ${updated.requestNumber} وتسجيل سند المصروف ${postedVoucher.voucherNumber}.`
        : `تم ${input.decision === 'approved' ? 'اعتماد' : 'رفض'} الطلب ${updated.requestNumber}.`
    );
    return { ok: true };
  };

  const createDailyShiftClosing: StoreContextValue['createDailyShiftClosing'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    const cb = state.cashboxes.find((c) => c.id === input.cashboxId);
    if (!cb) return { ok: false, error: 'الصندوق المحدد غير موجود.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const actualCash = roundMoney(Number(input.actualCash) || 0);
    const variance = roundMoney(actualCash - cb.balance);
    const shiftDate = input.shiftDate || todayIso;
    const cbBrObj = state.branches.find((b) => b.id === cb.branchId) ?? null;
    const cbBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === cb.branchId) + 1);
    const shiftNumber = buildBranchScopedSequenceNumber({
      prefix: 'SHF',
      branch: cbBrObj,
      branchIndex: cbBrIndex,
      datePart: shiftDate.replace(/-/g, ''),
      existingNumbers: (state.dailyShiftClosings || []).map((s) => s.shiftNumber),
      padLength: 2,
    });

    const closing: DailyShiftClosing = stampSyncMetadata(
      {
        id: makeId('shf'),
        branchId: cb.branchId,
        cashboxId: cb.id,
        shiftNumber,
        date: shiftDate,
        openedByUserId: currentUser.id,
        openedByName: currentUser.fullName,
        closedByUserId: currentUser.id,
        closedByName: currentUser.fullName,
        openingCash: cb.openingBalance,
        expectedCash: cb.balance,
        actualCash,
        variance,
        status: 'closed',
        notes: input.notes?.trim() || undefined,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: cb.branchId, nowIso }
    );

    setState((prev) => ({
      ...prev,
      dailyShiftClosings: [closing, ...(prev.dailyShiftClosings || [])],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'daily_shift_closings',
        operation: 'INSERT',
        recordId: closing.id,
        globalId: closing.globalId!,
        payload: closing,
        userId: ownerUid,
        branchId: cb.branchId,
        nowIso,
      }),
    }));

    pushToast('success', `تم إقفال الوردية ${shiftNumber} (الفرق: ${variance}).`);
    return { ok: true, closing };
  };

  const transferCustomer: StoreContextValue['transferCustomer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'الرجاء تسجيل الدخول.' };
    if (currentUser.role === 'junior') {
      return { ok: false, error: 'صلاحية نقل حسابات العملاء مخصصة للمدير أو الموظف الموثوق.' };
    }
    const customer = state.customers.find((c) => c.id === input.customerId);
    if (!customer) return { ok: false, error: 'العميل غير موجود.' };
    if (customer.branchId === input.toBranchId) {
      return { ok: false, error: 'العميل مسجل بالفعل في هذا الفرع.' };
    }

    const numCfg = getResolvedNumbering(state.settings);
    const fromBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === customer.branchId) + 1);
    const fromBrObj = state.branches.find((b) => b.id === customer.branchId) ?? null;
    const transferNumber = generateNextSmartCode({
      docKey: 'customer_transfer',
      config: numCfg,
      existingCodes: state.customerTransfers.map((t) => t.transferNumber),
      branch: fromBrObj,
      branchIndex: fromBrIndex,
      dateIso: input.date,
    });
    const destRegion =
      input.toRegionId || state.regions.find((r) => r.branchId === input.toBranchId)?.id || '';
    const destGroup =
      input.toGroupId || state.customerGroups.find((g) => g.branchId === input.toBranchId)?.id || '';

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    const record = {
      id: makeId('ct'),
      transferNumber,
      date: input.date,
      customerId: customer.id,
      customerName: customer.name,
      fromBranchId: customer.branchId,
      toBranchId: input.toBranchId,
      transferredBalance: customer.balance,
      notes: input.notes?.trim() || undefined,
      createdByUserId: currentUser.id,
      createdByName: currentUser.fullName,
      createdAt: nowIso,
    };

    setState((prev) => {
      const fromName = prev.branches.find((b) => b.id === customer.branchId)?.name ?? customer.branchId;
      const toName = prev.branches.find((b) => b.id === input.toBranchId)?.name ?? input.toBranchId;
      let transferredCustomer: Customer | null = null;
      const nextCustomers = prev.customers.map((c) => {
        if (c.id !== customer.id) return c;
        transferredCustomer = {
          ...c,
          branchId: input.toBranchId,
          regionId: destRegion,
          groupId: destGroup,
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return transferredCustomer;
      });
      const nextOutbox = transferredCustomer
        ? enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'customers',
            operation: 'UPDATE',
            recordId: (transferredCustomer as Customer).id,
            globalId: (transferredCustomer as Customer).globalId || (transferredCustomer as Customer).id,
            payload: transferredCustomer,
            userId: ownerUid,
            branchId: input.toBranchId,
            nowIso,
          })
        : prev.syncOutbox;
      return {
        ...prev,
        customers: nextCustomers,
        customerTransfers: [record, ...prev.customerTransfers],
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'transfer',
            'نقل حساب عميل',
            customer.id,
            customer.name,
            `الفرع: ${fromName} | الرصيد: ${customer.balance}`,
            `الفرع الجديد: ${toName} | الرصيد المنقول: ${customer.balance}`,
            input.toBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    pushToast('success', `تم نقل حساب العميل "${customer.name}" بالكامل إلى الفرع الجديد.`);
    return { ok: true };
  };

  // --- Inventory CRUD ---
  const saveItem: StoreContextValue['saveItem'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الصنف.' };
    const branchId = input.branchId || workingBranchId;
    if (!hasBranchPermission(currentUser, branchId, 'canManageItems')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة الأصناف في هذا الفرع.' };
    }
    if (input.id && !hasBranchPermission(currentUser, branchId, 'canEdit')) {
      return { ok: false, error: 'ليست لديك صلاحية تعديل بيانات الأصناف.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    if (input.id) {
      const prevItem = state.items.find((i) => i.id === input.id);
      if (!prevItem) return { ok: false, error: 'الصنف غير موجود.' };
      const updatedItem = stampSyncMetadata(
        { ...prevItem, ...input, id: prevItem.id, branchId: prevItem.branchId },
        { userId: ownerUid, branchId: prevItem.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        items: prev.items.map((i) => (i.id === input.id ? updatedItem : i)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: updatedItem.id,
          globalId: updatedItem.globalId!,
          payload: updatedItem,
          userId: ownerUid,
          branchId: updatedItem.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'صنف',
            prevItem.id,
            input.name,
            `سعر البيع: ${prevItem.sellPrice} | المجموعة: ${prevItem.specialGroupId || 'عادي'}`,
            `سعر البيع: ${input.sellPrice} | المجموعة: ${input.specialGroupId || 'عادي'}`,
            prevItem.branchId
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم تحديث بيانات الصنف "${input.name}".`);
    } else {
      const newItem: InventoryItem = stampSyncMetadata(
        {
          ...input,
          id: makeId('itm'),
          branchId,
          code: input.code.trim() || `P-${1000 + state.items.length + 1}`,
          name: input.name.trim(),
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, nowIso }
      );
      setState((prev) => ({
        ...prev,
        items: [newItem, ...prev.items],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'inventory_items',
          operation: 'INSERT',
          recordId: newItem.id,
          globalId: newItem.globalId!,
          payload: newItem,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'صنف',
            newItem.id,
            newItem.name,
            null,
            `الكود: ${newItem.code} | سعر البيع: ${newItem.sellPrice}`,
            branchId
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم إضافة الصنف "${newItem.name}".`);
    }
    return { ok: true };
  };

  const deleteItem = (id: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const itm = state.items.find((i) => i.id === id);
    if (!itm) return { ok: false, error: 'الصنف غير موجود.' };
    if (!hasBranchPermission(currentUser, itm.branchId, 'canDelete') || !hasBranchPermission(currentUser, itm.branchId, 'canManageItems')) {
      return { ok: false, error: 'لا تملك صلاحية حذف الأصناف في هذا الفرع.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      items: prev.items.filter((i) => i.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'inventory_items',
        operation: 'DELETE',
        recordId: itm.id,
        globalId: itm.globalId || itm.id,
        payload: { id: itm.id, globalId: itm.globalId || itm.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: itm.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'صنف', itm.id, itm.name, `الكود: ${itm.code}`, 'محذوف', itm.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف الصنف "${itm.name}".`);
    return { ok: true };
  };

  const reconcileAndSyncInventoryQuantities: StoreContextValue['reconcileAndSyncInventoryQuantities'] = (
    branchId = 'all'
  ) => {
    if (!currentUser) {
      return { ok: false, updatedCount: 0, message: 'الرجاء تسجيل الدخول.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const targetBranchId =
      branchId && branchId !== 'all'
        ? branchId
        : currentUser.role === 'admin'
          ? activeBranchId
          : currentUser.branchId;
    const result = reconcileInventoryQuantitiesFromLedger({
      items: state.items,
      warehouses: state.warehouses,
      productLedger: state.productLedger || [],
      branchId: targetBranchId,
      nowIso,
      ownerUserId: ownerUid,
    });

    if (result.updatedItemsCount > 0) {
      setState((prev) => {
        let nextOutbox = prev.syncOutbox;
        for (const item of result.touchedItems) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'inventory_items',
            operation: 'UPDATE',
            recordId: item.id,
            globalId: item.globalId || item.id,
            payload: item,
            userId: ownerUid,
            branchId: item.branchId,
            nowIso,
          });
        }
        return {
          ...prev,
          items: result.nextItems,
          syncOutbox: nextOutbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'update',
              'فحص ومزامنة كميات المخزون',
              targetBranchId,
              targetBranchId === 'all' ? 'كافة الفروع' : targetBranchId,
              null,
              `تمت مطابقة وتحديث ${result.updatedItemsCount} صنف (${result.reconciledWarehousesCount} رصيد مخزن)`,
              targetBranchId === 'all' ? workingBranchId : targetBranchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
      const msg = `تم فحص ومزامنة المخزون وتحديث كميات ${result.updatedItemsCount} صنف وإدراجها في طابور المزامنة.`;
      pushToast('success', msg);
      return { ok: true, updatedCount: result.updatedItemsCount, message: msg };
    }

    const msg = 'جميع كميات الأصناف متطابقة تماماً مع دفتر حركات المخزون.';
    pushToast('info', msg);
    return { ok: true, updatedCount: 0, message: msg };
  };

  const saveSpecialGroup: StoreContextValue['saveSpecialGroup'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم المجموعة المميزة.' };
    if (input.gracePeriodDays === null && input.maxDebtLimit === null) {
      return { ok: false, error: 'يجب تحديد شرط واحد على الأقل (فترة السماح أو حد الدين).' };
    }
    const branchId = workingBranchId;
    if (input.id) {
      const old = state.specialGroups.find((g) => g.id === input.id);
      if (!old) return { ok: false, error: 'المجموعة غير موجودة.' };
      setState((prev) => ({
        ...prev,
        specialGroups: prev.specialGroups.map((g) =>
          g.id === input.id ? { ...g, ...input, id: g.id, branchId: g.branchId } : g
        ),
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'مجموعة أصناف مميزة',
            old.id,
            input.name,
            `سماح: ${old.gracePeriodDays ?? 'بدون'} يوم | حد دين: ${old.maxDebtLimit ?? 'بدون'}`,
            `سماح: ${input.gracePeriodDays ?? 'بدون'} يوم | حد دين: ${input.maxDebtLimit ?? 'بدون'}`,
            old.branchId
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم تحديث المجموعة المميزة "${input.name}".`);
    } else {
      const created: SpecialItemGroup = {
        ...input,
        id: makeId('sg'),
        branchId,
        name: input.name.trim(),
      };
      setState((prev) => ({
        ...prev,
        specialGroups: [...prev.specialGroups, created],
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'مجموعة أصناف مميزة',
            created.id,
            created.name,
            null,
            `سماح: ${created.gracePeriodDays ?? 'بدون'} يوم | حد دين: ${created.maxDebtLimit ?? 'بدون'}`,
            branchId
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم إنشاء المجموعة المميزة "${created.name}".`);
    }
    return { ok: true };
  };

  const deleteSpecialGroup = (id: string) => {
    if (!currentUser || currentUser.role === 'junior') {
      return { ok: false, error: 'غير مصرح.' };
    }
    const grp = state.specialGroups.find((g) => g.id === id);
    if (!grp) return { ok: false, error: 'المجموعة غير موجودة.' };
    setState((prev) => ({
      ...prev,
      specialGroups: prev.specialGroups.filter((g) => g.id !== id),
      items: prev.items.map((i) => (i.specialGroupId === id ? { ...i, specialGroupId: null } : i)),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'مجموعة أصناف مميزة', grp.id, grp.name, grp.name, 'محذوفة (فك ربط الأصناف)', grp.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف المجموعة "${grp.name}".`);
    return { ok: true };
  };

  const saveWarehouse: StoreContextValue['saveWarehouse'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const branchId = workingBranchId;
    if (!hasBranchPermission(currentUser, branchId, 'canManageWarehouses')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة المخازن في هذا الفرع.' };
    }
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم المخزن.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const tenantId = resolveTenantId(state);

    if (input.id) {
      const oldWh = state.warehouses.find((w) => w.id === input.id);
      if (!oldWh) return { ok: false, error: 'المخزن غير موجود.' };
      const updatedWh = stampSyncMetadata(
        {
          ...oldWh,
          ...input,
          id: oldWh.id,
          branchId: oldWh.branchId,
          tenantId,
          name: input.name.trim(),
        },
        { userId: ownerUid, branchId: oldWh.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        warehouses: prev.warehouses.map((w) => (w.id === input.id ? updatedWh : w)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'warehouses',
          operation: 'UPDATE',
          recordId: updatedWh.id,
          globalId: updatedWh.globalId!,
          payload: updatedWh,
          userId: ownerUid,
          branchId: updatedWh.branchId,
          nowIso,
        }),
      }));
    } else {
      const created: Warehouse = stampSyncMetadata(
        {
          ...input,
          id: makeId('wh'),
          tenantId,
          branchId,
          name: input.name.trim(),
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        warehouses: [...prev.warehouses, created],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'warehouses',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'create', 'مخزن', created.id, created.name, null, created.location, branchId),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', `تم حفظ المخزن "${input.name}".`);
    return { ok: true };
  };

  // --- Parties CRUD ---
  const saveCustomer: StoreContextValue['saveCustomer'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم العميل.' };
    const branchId = currentUser.role === 'admin' ? workingBranchId : currentUser.branchId;
    if (input.id) {
      const old = state.customers.find((c) => c.id === input.id);
      if (!old) return { ok: false, error: 'العميل غير موجود.' };
      if (!hasBranchPermission(currentUser, old.branchId, 'canEdit')) {
        return { ok: false, error: 'لا تملك صلاحية تعديل بيانات العملاء في هذا الفرع.' };
      }
      if (!canUserAccessCustomer(currentUser, old.branchId, old.id)) {
        return { ok: false, error: 'هذا العميل غير مخصص لصلاحيات حسابك.' };
      }
      const oldRegName = state.regions.find((r) => r.id === old.regionId)?.name || old.regionId;
      const newRegName = state.regions.find((r) => r.id === input.regionId)?.name || input.regionId;
      const diffs = computeFieldChanges(
        {
          name: old.name,
          farmName: old.farmName || '',
          phone: old.phone,
          region: oldRegName,
          creditLimit: old.creditLimit ?? '',
          nextPaymentDueDate: old.nextPaymentDueDate || '',
          status: old.isSuspended ? 'موقوف' : 'نشط',
          balance: old.balance,
        },
        {
          name: input.name,
          farmName: input.farmName || '',
          phone: input.phone,
          region: newRegName,
          creditLimit: input.creditLimit ?? '',
          nextPaymentDueDate: input.nextPaymentDueDate || '',
          status: input.isSuspended ? 'موقوف' : 'نشط',
          balance: input.balance,
        },
        {
          name: 'الاسم',
          farmName: 'اسم المزرعة',
          phone: 'الهاتف',
          region: 'المنطقة',
          creditLimit: 'الحد الائتماني',
          nextPaymentDueDate: 'تاريخ الاستحقاق',
          status: 'الحالة',
          balance: 'الرصيد',
        }
      );
      const nowIso = getTrustedIsoTimestamp();
      const ownerUid = resolveOwnerUserId(state);
      const nextSuspended = Boolean(input.isSuspended);
      const resolvedSuspendedAt = nextSuspended
        ? (input.suspendedAt || old.suspendedAt || todayIso).slice(0, 10)
        : null;
      const updatedCustomer = stampSyncMetadata(
        {
          ...old,
          ...input,
          id: old.id,
          branchId: old.branchId,
          isSuspended: nextSuspended,
          suspendedAt: resolvedSuspendedAt,
          suspendedReason: nextSuspended ? input.suspendedReason?.trim() || old.suspendedReason : undefined,
          nextPaymentDueDate: input.nextPaymentDueDate?.trim() || null,
        },
        { userId: ownerUid, branchId: old.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        customers: prev.customers.map((c) => (c.id === input.id ? updatedCustomer : c)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'customers',
          operation: 'UPDATE',
          recordId: updatedCustomer.id,
          globalId: updatedCustomer.globalId!,
          payload: updatedCustomer,
          userId: ownerUid,
          branchId: updatedCustomer.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'عميل',
            old.id,
            input.name,
            `المنطقة: ${oldRegName} | الهاتف: ${old.phone} | الحالة: ${old.isSuspended ? 'موقوف' : 'نشط'}`,
            `المنطقة: ${newRegName} | الهاتف: ${input.phone} | الحالة: ${input.isSuspended ? 'موقوف' : 'نشط'}`,
            old.branchId,
            undefined,
            { fieldChanges: diffs, targetNav: 'parties', targetRecordId: old.id }
          ),
          ...prev.auditLogs,
        ],
      }));
      pushToast('success', `تم تحديث بيانات العميل "${input.name}".`);
    } else {
      if (!hasBranchPermission(currentUser, branchId, 'canCreate')) {
        return { ok: false, error: 'لا تملك صلاحية إضافة عملاء جدد في هذا الفرع.' };
      }
      const originCheck = resolveOpeningBalanceByOrigin({
        accountOrigin: input.accountOrigin ?? 'new_account',
        openingBalance: Number(input.openingBalance || 0),
        ledgerBookRef: input.ledgerBookRef,
        requireRefWhenNonZero: false,
      });
      if (!originCheck.ok) {
        return { ok: false, error: originCheck.error };
      }
      const numCfg = getResolvedNumbering(state.settings);
      const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
      const brObj = state.branches.find((b) => b.id === branchId) ?? null;
      const branchGroups = state.customerGroups.filter((g) => g.branchId === branchId);
      const grpObj = branchGroups.find((g) => g.id === input.groupId) ?? null;
      const grpIndex = grpObj ? Math.max(1, branchGroups.findIndex((g) => g.id === grpObj.id) + 1) : 1;
      const autoCode = generateNextSmartCode({
        docKey: 'customer',
        config: numCfg,
        existingCodes: state.customers.map((c) => c.code),
        branch: brObj,
        branchIndex: brIndex,
        group: grpObj,
        groupIndex: grpIndex,
        dateIso: todayIso,
      });
      const nowIso = getTrustedIsoTimestamp();
      const ownerUid = resolveOwnerUserId(state);
      const nextSuspended = Boolean(input.isSuspended);
      const created: Customer = stampSyncMetadata(
        {
          ...input,
          id: makeId('cus'),
          branchId,
          code: input.code.trim() || autoCode,
          name: input.name.trim(),
          isSuspended: nextSuspended,
          suspendedAt: nextSuspended ? (input.suspendedAt || todayIso).slice(0, 10) : null,
          suspendedReason: nextSuspended ? input.suspendedReason?.trim() || undefined : undefined,
          nextPaymentDueDate: input.nextPaymentDueDate?.trim() || null,
          accountOrigin: originCheck.effectiveOrigin,
          ledgerBookRef: originCheck.effectiveOrigin === 'ledger_transfer' ? input.ledgerBookRef?.trim() || undefined : undefined,
          ledgerTransferDate:
            originCheck.effectiveOrigin === 'ledger_transfer'
              ? input.ledgerTransferDate || todayIso
              : undefined,
          currencyCode: input.currencyCode || state.settings.currencySymbol,
          openingBalance: originCheck.effectiveOpeningBalance,
          balance: originCheck.effectiveOpeningBalance,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, nowIso }
      );
      const openingRec: OpeningBalanceRecord | null =
        created.accountOrigin === 'ledger_transfer' && created.openingBalance !== 0
          ? {
              id: makeId('ob'),
              kind: 'customer',
              branchId,
              date: created.ledgerTransferDate || todayIso,
              entityId: created.id,
              entityName: `${created.code} · ${created.name}`,
              amount: created.openingBalance,
              sourceKind: 'ledger_transfer',
              ledgerBookRef: created.ledgerBookRef,
              currencyCode: created.currencyCode,
              notes: created.ledgerBookRef
                ? `نقل حساب من الدفاتر (${created.ledgerBookRef})`
                : 'نقل حساب عميل من الدفاتر القديمة',
              createdByName: currentUser.fullName,
              createdAt: nowIso,
            }
          : null;
      setState((prev) => {
        const updatedUsers = prev.users.map((u) => {
          if (u.id !== currentUser.id || !u.restrictToAssignedCustomers) return u;
          const nextIds = Array.from(new Set([...(u.assignedCustomerIds || []), created.id]));
          return { ...u, assignedCustomerIds: nextIds };
        });
        return {
          ...prev,
          users: updatedUsers,
          customers: [created, ...prev.customers],
          openingBalances: openingRec ? [openingRec, ...prev.openingBalances] : prev.openingBalances,
          syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'customers',
            operation: 'INSERT',
            recordId: created.id,
            globalId: created.globalId!,
            payload: created,
            userId: ownerUid,
            branchId,
            nowIso,
          }),
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'عميل',
              created.id,
              created.name,
              null,
              created.accountOrigin === 'ledger_transfer'
                ? `منقول من الدفاتر | رصيد افتتاحي: ${created.openingBalance}${created.ledgerBookRef ? ` (${created.ledgerBookRef})` : ''}`
                : 'عميل جديد (بدون رصيد افتتاحي - 0)',
              branchId
            ),
            ...prev.auditLogs,
          ],
        };
      });
      pushToast(
        'success',
        created.accountOrigin === 'ledger_transfer'
          ? `تم نقل حساب العميل "${created.name}" من الدفاتر برصيد افتتاحي ${created.openingBalance.toLocaleString('en-US')}.`
          : `تم تسجيل العميل الجديد "${created.name}" بدون رصيد افتتاحي.`
      );
    }
    return { ok: true };
  };

  const toggleCustomerSuspension: StoreContextValue['toggleCustomerSuspension'] = (
    customerId,
    isSuspended,
    reason,
    suspendedAt
  ) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const old = state.customers.find((c) => c.id === customerId);
    if (!old) return { ok: false, error: 'العميل غير موجود.' };
    if (!hasBranchPermission(currentUser, old.branchId, 'canEdit')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل حالة العملاء في هذا الفرع.' };
    }
    if (!canUserAccessCustomer(currentUser, old.branchId, old.id)) {
      return { ok: false, error: 'هذا العميل غير مخصص لصلاحيات حسابك.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const nextDate = isSuspended ? (suspendedAt || todayIso).slice(0, 10) : null;
    const updatedCustomer = stampSyncMetadata(
      {
        ...old,
        isSuspended,
        suspendedAt: nextDate,
        suspendedReason: isSuspended ? reason?.trim() || old.suspendedReason : undefined,
      },
      { userId: ownerUid, branchId: old.branchId, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => (c.id === customerId ? updatedCustomer : c)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customers',
        operation: 'UPDATE',
        recordId: updatedCustomer.id,
        globalId: updatedCustomer.globalId!,
        payload: updatedCustomer,
        userId: ownerUid,
        branchId: updatedCustomer.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'عميل',
          old.id,
          old.name,
          old.isSuspended ? 'موقوف' : 'نشط',
          isSuspended ? `موقوف (${nextDate})` : 'نشط',
          old.branchId,
          reason?.trim() || undefined,
          { targetNav: 'parties', targetRecordId: old.id }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast(
      isSuspended ? 'warning' : 'success',
      isSuspended ? `تم إيقاف حساب العميل "${old.name}".` : `تم إعادة تفعيل حساب العميل "${old.name}".`
    );
    return { ok: true };
  };

  const deleteCustomer = (id: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const c = state.customers.find((x) => x.id === id);
    if (!c) return { ok: false, error: 'العميل غير موجود.' };
    if (!hasBranchPermission(currentUser, c.branchId, 'canDelete')) {
      return { ok: false, error: 'لا تملك صلاحية حذف العملاء في هذا الفرع.' };
    }
    if (c.balance !== 0) {
      return { ok: false, error: 'لا يمكن حذف عميل لديه رصيد مالي غير صفري.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      customers: prev.customers.filter((x) => x.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customers',
        operation: 'DELETE',
        recordId: c.id,
        globalId: c.globalId || c.id,
        payload: { id: c.id, globalId: c.globalId || c.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: c.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'عميل', c.id, c.name, c.code, 'محذوف', c.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف العميل "${c.name}".`);
    return { ok: true };
  };

  const saveSupplier: StoreContextValue['saveSupplier'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم المورد.' };
    const branchId = workingBranchId;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    if (input.id) {
      const old = state.suppliers.find((s) => s.id === input.id);
      if (!old) return { ok: false, error: 'المورد غير موجود.' };
      if (!hasBranchPermission(currentUser, old.branchId, 'canEdit')) {
        return { ok: false, error: 'لا تملك صلاحية تعديل بيانات الموردين في هذا الفرع.' };
      }
      const updatedSup = stampSyncMetadata(
        { ...old, ...input, id: old.id, branchId: old.branchId },
        { userId: ownerUid, branchId: old.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        suppliers: prev.suppliers.map((s) => (s.id === input.id ? updatedSup : s)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'suppliers',
          operation: 'UPDATE',
          recordId: updatedSup.id,
          globalId: updatedSup.globalId!,
          payload: updatedSup,
          userId: ownerUid,
          branchId: updatedSup.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'update', 'مورد', old.id, input.name, old.phone, input.phone, old.branchId),
          ...prev.auditLogs,
        ],
      }));
    } else {
      if (!hasBranchPermission(currentUser, branchId, 'canCreate')) {
        return { ok: false, error: 'لا تملك صلاحية إضافة موردين جدد في هذا الفرع.' };
      }
      const originCheck = resolveOpeningBalanceByOrigin({
        accountOrigin: input.accountOrigin ?? 'new_account',
        openingBalance: Number(input.openingBalance || 0),
        ledgerBookRef: input.ledgerBookRef,
        requireRefWhenNonZero: false,
      });
      if (!originCheck.ok) {
        return { ok: false, error: originCheck.error };
      }
      const numCfg = getResolvedNumbering(state.settings);
      const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
      const brObj = state.branches.find((b) => b.id === branchId) ?? null;
      const autoCode = generateNextSmartCode({
        docKey: 'supplier',
        config: numCfg,
        existingCodes: state.suppliers.map((s) => s.code),
        branch: brObj,
        branchIndex: brIndex,
        dateIso: todayIso,
      });
      const created: Supplier = stampSyncMetadata(
        {
          ...input,
          id: makeId('sup'),
          branchId,
          code: input.code.trim() || autoCode,
          name: input.name.trim(),
          accountOrigin: originCheck.effectiveOrigin,
          ledgerBookRef: originCheck.effectiveOrigin === 'ledger_transfer' ? input.ledgerBookRef?.trim() || undefined : undefined,
          ledgerTransferDate:
            originCheck.effectiveOrigin === 'ledger_transfer'
              ? input.ledgerTransferDate || todayIso
              : undefined,
          currencyCode: input.currencyCode || state.settings.currencySymbol,
          openingBalance: originCheck.effectiveOpeningBalance,
          balance: originCheck.effectiveOpeningBalance,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, nowIso }
      );
      const openingRec: OpeningBalanceRecord | null =
        created.accountOrigin === 'ledger_transfer' && created.openingBalance !== 0
          ? {
              id: makeId('ob'),
              kind: 'supplier',
              branchId,
              date: created.ledgerTransferDate || todayIso,
              entityId: created.id,
              entityName: `${created.code} · ${created.name}`,
              amount: created.openingBalance,
              sourceKind: 'ledger_transfer',
              ledgerBookRef: created.ledgerBookRef,
              currencyCode: created.currencyCode,
              notes: created.ledgerBookRef
                ? `نقل حساب مورد من الدفاتر (${created.ledgerBookRef})`
                : 'نقل حساب مورد من الدفاتر القديمة',
              createdByName: currentUser.fullName,
              createdAt: nowIso,
            }
          : null;
      setState((prev) => ({
        ...prev,
        suppliers: [created, ...prev.suppliers],
        openingBalances: openingRec ? [openingRec, ...prev.openingBalances] : prev.openingBalances,
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'suppliers',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'مورد',
            created.id,
            created.name,
            null,
            created.accountOrigin === 'ledger_transfer'
              ? `منقول من الدفاتر | رصيد افتتاحي: ${created.openingBalance}`
              : 'مورد جديد (بدون رصيد افتتاحي - 0)',
            branchId
          ),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', `تم حفظ المورد "${input.name}".`);
    return { ok: true };
  };

  const deleteSupplier = (id: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const s = state.suppliers.find((x) => x.id === id);
    if (!s) return { ok: false, error: 'المورد غير موجود.' };
    if (!hasBranchPermission(currentUser, s.branchId, 'canDelete')) {
      return { ok: false, error: 'لا تملك صلاحية حذف الموردين في هذا الفرع.' };
    }
    if (s.balance !== 0) return { ok: false, error: 'لا يمكن حذف مورد لديه رصيد قائم.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.filter((x) => x.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'suppliers',
        operation: 'DELETE',
        recordId: s.id,
        globalId: s.globalId || s.id,
        payload: { id: s.id, globalId: s.globalId || s.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: s.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'مورد', s.id, s.name, s.code, 'محذوف', s.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف المورد "${s.name}".`);
    return { ok: true };
  };

  const saveRegion: StoreContextValue['saveRegion'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم المنطقة.' };
    const branchId = workingBranchId;
    if (input.id) {
      setState((prev) => ({
        ...prev,
        regions: prev.regions.map((r) => (r.id === input.id ? { ...r, ...input, id: r.id, branchId: r.branchId } : r)),
      }));
    } else {
      const created: Region = { ...input, id: makeId('reg'), branchId, name: input.name.trim() };
      setState((prev) => ({ ...prev, regions: [...prev.regions, created] }));
    }
    pushToast('success', `تم حفظ المنطقة "${input.name}".`);
    return { ok: true };
  };

  const deleteRegion = (id: string) => {
    if (!currentUser || currentUser.role === 'junior') return { ok: false, error: 'غير مصرح.' };
    setState((prev) => ({ ...prev, regions: prev.regions.filter((r) => r.id !== id) }));
    pushToast('info', 'تم حذف المنطقة.');
    return { ok: true };
  };

  const saveCustomerGroup: StoreContextValue['saveCustomerGroup'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم مجموعة العملاء.' };
    const branchId = workingBranchId;
    if (input.id) {
      setState((prev) => ({
        ...prev,
        customerGroups: prev.customerGroups.map((g) =>
          g.id === input.id ? { ...g, ...input, id: g.id, branchId: g.branchId } : g
        ),
      }));
    } else {
      const numCfg = getResolvedNumbering(state.settings);
      const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === branchId) + 1);
      const brObj = state.branches.find((b) => b.id === branchId) ?? null;
      const autoCode = generateNextGroupCode({
        branch: brObj,
        branchIndex: brIndex,
        existingGroups: state.customerGroups,
        config: numCfg,
      });
      const created: CustomerGroup = {
        ...input,
        id: makeId('cg'),
        branchId,
        code: input.code?.trim() || autoCode,
        name: input.name.trim(),
      };
      setState((prev) => ({ ...prev, customerGroups: [...prev.customerGroups, created] }));
    }
    pushToast('success', `تم حفظ المجموعة "${input.name}".`);
    return { ok: true };
  };

  const deleteCustomerGroup = (id: string) => {
    if (!currentUser || currentUser.role === 'junior') return { ok: false, error: 'غير مصرح.' };
    setState((prev) => ({ ...prev, customerGroups: prev.customerGroups.filter((g) => g.id !== id) }));
    pushToast('info', 'تم حذف مجموعة العملاء.');
    return { ok: true };
  };

  // --- Accounting CRUD ---
  const saveAccount: StoreContextValue['saveAccount'] = (input) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageAccounts')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل شجرة الحسابات.' };
    }
    if (!input.name.trim() || !input.code.trim()) return { ok: false, error: 'يرجى إدخال رمز واسم الحساب.' };
    if (input.id) {
      const old = state.accounts.find((a) => a.id === input.id);
      if (!old) return { ok: false, error: 'الحساب غير موجود.' };
      setState((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) => (a.id === input.id ? { ...a, ...input, id: a.id } : a)),
        auditLogs: [
          makeAudit(currentUser, 'update', 'حساب مالي', old.id, input.name, `${old.code} - ${old.name}`, `${input.code} - ${input.name}`, input.branchId),
          ...prev.auditLogs,
        ],
      }));
    } else {
      const created: Account = { ...input, id: makeId('acc'), name: input.name.trim(), code: input.code.trim() };
      setState((prev) => ({
        ...prev,
        accounts: [...prev.accounts, created],
        auditLogs: [
          makeAudit(currentUser, 'create', 'حساب مالي', created.id, created.name, null, `${created.code} (${created.branchId ? 'خاص بفرع' : 'عام'})`, created.branchId),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', `تم حفظ الحساب "${input.name}".`);
    return { ok: true };
  };

  const deleteAccount = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'الحذف متاح لمدير النظام فقط.' };
    const acc = state.accounts.find((a) => a.id === id);
    if (!acc) return { ok: false, error: 'الحساب غير موجود.' };
    if (acc.isSystem) return { ok: false, error: 'لا يمكن حذف حساب نظامي أساسي.' };
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'حساب مالي', acc.id, acc.name, acc.code, 'محذوف', acc.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف الحساب "${acc.name}".`);
    return { ok: true };
  };

  const saveCashbox: StoreContextValue['saveCashbox'] = (input) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageCashboxes')) {
      return { ok: false, error: 'لا تملك صلاحية إدارة الصناديق.' };
    }
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الصندوق.' };
    const branchId = workingBranchId;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const tenantId = resolveTenantId(state);
    if (input.id) {
      const oldCb = state.cashboxes.find((c) => c.id === input.id);
      if (!oldCb) return { ok: false, error: 'الصندوق غير موجود.' };
      const updatedCb = stampSyncMetadata(
        {
          ...oldCb,
          ...input,
          id: oldCb.id,
          branchId: oldCb.branchId,
          tenantId,
          name: input.name.trim(),
        },
        { userId: ownerUid, branchId: oldCb.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        cashboxes: prev.cashboxes.map((cb) => (cb.id === input.id ? updatedCb : cb)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: updatedCb.id,
          globalId: updatedCb.globalId!,
          payload: updatedCb,
          userId: ownerUid,
          branchId: updatedCb.branchId,
          nowIso,
        }),
      }));
    } else {
      const created: Cashbox = stampSyncMetadata(
        {
          ...input,
          id: makeId('cb'),
          tenantId,
          branchId,
          name: input.name.trim(),
          balance: roundMoney(input.openingBalance),
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        cashboxes: [...prev.cashboxes, created],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'cashboxes',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'create', 'صندوق', created.id, created.name, null, `رصيد افتتاحي: ${created.openingBalance}`, branchId),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', `تم حفظ الصندوق "${input.name}".`);
    return { ok: true };
  };

  const saveBudget: StoreContextValue['saveBudget'] = (input) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (input.plannedAmount <= 0) return { ok: false, error: 'يرجى إدخال مبلغ ميزانية صحيح.' };
    if (input.id) {
      setState((prev) => ({
        ...prev,
        budgets: prev.budgets.map((b) => (b.id === input.id ? { ...b, ...input, id: b.id } : b)),
      }));
    } else {
      const created: Budget = { ...input, id: makeId('bdg') };
      setState((prev) => ({
        ...prev,
        budgets: [...prev.budgets, created],
        auditLogs: [
          makeAudit(currentUser, 'create', 'ميزانية تقديرية', created.id, `${created.fiscalYear}`, null, `المخطط: ${created.plannedAmount}`, created.branchId),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', 'تم حفظ الميزانية التقديرية.');
    return { ok: true };
  };

  const deleteBudget = (id: string) => {
    if (!currentUser || currentUser.role === 'junior') return { ok: false, error: 'غير مصرح.' };
    setState((prev) => ({ ...prev, budgets: prev.budgets.filter((b) => b.id !== id) }));
    pushToast('info', 'تم حذف الميزانية.');
    return { ok: true };
  };

  // --- Admin CRUD ---
  const saveBranch: StoreContextValue['saveBranch'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'للمدير العام فقط.' };
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الفرع.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const tenantId = resolveTenantId(state);

    if (input.id) {
      const oldBr = state.branches.find((b) => b.id === input.id);
      if (!oldBr) return { ok: false, error: 'الفرع غير موجود.' };
      const prefix = input.branchPrefix?.trim() || oldBr.branchPrefix || `B${Math.max(1, state.branches.findIndex((b) => b.id === oldBr.id) + 1)}`;
      const joinKey = normalizeBranchJoinKey(input.branchJoinKey || '') || oldBr.branchJoinKey || generateBranchJoinKey(prefix);
      const updatedBr: Branch = stampSyncMetadata(
        {
          ...oldBr,
          ...input,
          id: oldBr.id,
          tenantId,
          branchPrefix: prefix,
          branchJoinKey: joinKey,
        },
        { userId: ownerUid, branchId: oldBr.id, syncFlag: 0, nowIso }
      );
      setState((prev) => {
        const demotedBranches: Branch[] = [];
        const nextBranches = prev.branches.map((b) => {
          if (b.id === input.id) return updatedBr;
          if (updatedBr.isMain && b.isMain) {
            const demoted: Branch = { ...b, isMain: false, syncFlag: 0, updatedAt: nowIso };
            demotedBranches.push(demoted);
            return demoted;
          }
          return b;
        });
        let nextOutbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'branches',
          operation: 'UPDATE',
          recordId: updatedBr.id,
          globalId: updatedBr.globalId!,
          payload: updatedBr,
          userId: ownerUid,
          branchId: updatedBr.id,
          nowIso,
        });
        for (const db of demotedBranches) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'branches',
            operation: 'UPDATE',
            recordId: db.id,
            globalId: db.globalId || db.id,
            payload: db,
            userId: ownerUid,
            branchId: db.id,
            nowIso,
          });
        }
        return {
          ...prev,
          branches: nextBranches,
          syncOutbox: nextOutbox,
        };
      });
      pushToast('success', `تم تحديث الفرع "${input.name}" ومفتاح الربط (${joinKey}).`);
      return { ok: true, branch: updatedBr };
    } else {
      const matchedSub = state.subscriptions.find(
        (s) =>
          (s.tenantId && s.tenantId === tenantId) ||
          s.officeName.trim() === state.settings.companyName.trim()
      );
      if (matchedSub) {
        const subCheck = evaluateSubscriptionAccess(
          matchedSub,
          todayIso,
          state.branches.length + 1
        );
        if (!subCheck.ok) {
          return { ok: false, error: subCheck.error || 'اشتراك الشركة غير مفعل.' };
        }
      }
      const branchId = makeId('br');
      const numCfg = getResolvedNumbering(state.settings);
      const nextBr = generateNextBranchCode(state.branches, numCfg);
      // Keep smart branch-coded numbering sequential per branch from 00001 unless explicitly customized
      void generateBranchPrefixAndRange;
      const branchPrefix = input.branchPrefix?.trim() || undefined;
      const docNumberRangeStart = input.docNumberRangeStart;
      const docNumberRangeEnd = input.docNumberRangeEnd;
      const branchJoinKey =
        normalizeBranchJoinKey(input.branchJoinKey || '') ||
        generateBranchJoinKey(nextBr.numericCode || 'BR');

      const created: Branch = stampSyncMetadata(
        {
          ...input,
          id: branchId,
          tenantId,
          code: input.code.trim() || nextBr.code,
          numericCode: input.numericCode?.trim() || nextBr.numericCode,
          branchPrefix,
          branchJoinKey,
          docNumberRangeStart,
          docNumberRangeEnd,
          dailyExpenseLimit:
            typeof input.dailyExpenseLimit === 'number' && input.dailyExpenseLimit > 0
              ? roundMoney(input.dailyExpenseLimit)
              : null,
          name: input.name.trim(),
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, nowIso }
      );
      // Bootstrap dedicated warehouse & cashbox named strictly after this branch
      const primaryWh: Warehouse = stampSyncMetadata(
        {
          id: makeId('wh'),
          tenantId,
          branchId,
          name: `مخزن ${created.name}`,
          location: created.address || created.city,
          isPrimary: true,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, syncFlag: 0, nowIso }
      );
      const primaryCb: Cashbox = stampSyncMetadata(
        {
          id: makeId('cb'),
          tenantId,
          branchId,
          name: `صندوق ${created.name}`,
          openingBalance: 0,
          balance: 0,
          isPrimary: true,
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId, syncFlag: 0, nowIso }
      );
      const defaultRegion: Region = { id: makeId('reg'), branchId, name: `منطقة ${created.name}` };
      const defaultGroup: CustomerGroup = {
        id: makeId('cg'),
        branchId,
        code: generateNextGroupCode({
          branch: created,
          branchIndex: state.branches.length + 1,
          existingGroups: state.customerGroups,
          config: numCfg,
        }),
        name: 'أوفياء',
      };

      setState((prev) => {
        let outbox = enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'branches',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId: created.id,
          nowIso,
        });
        outbox = enqueueOutboxEntry(outbox, {
          tableName: 'warehouses',
          operation: 'INSERT',
          recordId: primaryWh.id,
          globalId: primaryWh.globalId!,
          payload: primaryWh,
          userId: ownerUid,
          branchId: created.id,
          nowIso,
        });
        outbox = enqueueOutboxEntry(outbox, {
          tableName: 'cashboxes',
          operation: 'INSERT',
          recordId: primaryCb.id,
          globalId: primaryCb.globalId!,
          payload: primaryCb,
          userId: ownerUid,
          branchId: created.id,
          nowIso,
        });
        return {
          ...prev,
          branches: created.isMain
            ? [...prev.branches.map((b) => (b.isMain ? { ...b, isMain: false } : b)), created]
            : [...prev.branches, created],
          warehouses: [...prev.warehouses, primaryWh],
          cashboxes: [...prev.cashboxes, primaryCb],
          regions: [...prev.regions, defaultRegion],
          customerGroups: [...prev.customerGroups, defaultGroup],
          syncOutbox: outbox,
          auditLogs: [
            makeAudit(
              currentUser,
              'create',
              'فرع جديد',
              created.id,
              created.name,
              null,
              'فرع جديد مع مخزن وصندوق مستقلين',
              created.id,
              undefined,
              { isAdminOverride: false }
            ),
            ...prev.auditLogs,
          ],
        };
      });
      if (connectivity.isOnline) {
        window.setTimeout(() => {
          void runCloudSyncNow(true);
        }, 120);
      }
      pushToast('success', `تم إنشاء الفرع "${created.name}" مع مخزن وصندوق مستقلين.`);
      return { ok: true, branch: created };
    }
  };

  const deleteBranch: StoreContextValue['deleteBranch'] = (branchId) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'حذف الفروع متاح للمدير العام فقط.' };
    }
    const target = state.branches.find((b) => b.id === branchId);
    if (!target) return { ok: false, error: 'الفرع غير موجود.' };
    if (target.isMain || state.branches.length <= 1) {
      return { ok: false, error: 'لا يمكن حذف الفرع الرئيسي الوحيد.' };
    }
    const hasTransactions =
      state.invoices.some((i) => i.branchId === branchId) ||
      state.vouchers.some((v) => v.branchId === branchId) ||
      state.stockTransfers.some((t) => t.fromBranchId === branchId || t.toBranchId === branchId);
    if (hasTransactions) {
      return {
        ok: false,
        error: 'الفرع مرتبط بفواتير أو سندات أو تحويلات — يمكنك إيقاف تفعيله من التعديل بدلاً من حذفه.',
      };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      const removedWh = prev.warehouses.filter((w) => w.branchId === branchId);
      const removedCb = prev.cashboxes.filter((c) => c.branchId === branchId);
      let outbox = enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branches',
        operation: 'DELETE',
        recordId: target.id,
        globalId: target.globalId || target.id,
        payload: target,
        userId: ownerUid,
        branchId: target.id,
        nowIso,
      });
      for (const wh of removedWh) {
        if (wh.globalId) {
          outbox = enqueueOutboxEntry(outbox, {
            tableName: 'warehouses',
            operation: 'DELETE',
            recordId: wh.id,
            globalId: wh.globalId,
            payload: wh,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
      }
      for (const cb of removedCb) {
        if (cb.globalId) {
          outbox = enqueueOutboxEntry(outbox, {
            tableName: 'cashboxes',
            operation: 'DELETE',
            recordId: cb.id,
            globalId: cb.globalId,
            payload: cb,
            userId: ownerUid,
            branchId,
            nowIso,
          });
        }
      }
      return {
        ...prev,
        branches: prev.branches.filter((b) => b.id !== branchId),
        warehouses: prev.warehouses.filter((w) => w.branchId !== branchId),
        cashboxes: prev.cashboxes.filter((c) => c.branchId !== branchId),
        regions: prev.regions.filter((r) => r.branchId !== branchId),
        customerGroups: prev.customerGroups.filter((g) => g.branchId !== branchId),
        syncOutbox: outbox,
        auditLogs: [
          makeAudit(currentUser, 'delete', 'فرع', target.id, target.name, target.name, 'حذف فرع غير مرتبط بعمليات', target.id),
          ...prev.auditLogs,
        ],
      };
    });
    if (activeBranchId === branchId) {
      setActiveBranchIdState('all');
    }
    if (connectivity.isOnline) {
      window.setTimeout(() => {
        void runCloudSyncNow(true);
      }, 120);
    }
    pushToast('info', `تم حذف الفرع "${target.name}".`);
    return { ok: true };
  };

  const generateBranchOneTimeToken: StoreContextValue['generateBranchOneTimeToken'] = async (
    branchId
  ) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إنشاء رمز دخول الفرع المؤقت متاح للمدير العام فقط.' };
    }
    const br = stateRef.current.branches.find((b) => b.id === branchId);
    if (!br) return { ok: false, error: 'الفرع غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(stateRef.current);
    const tenantId = resolveTenantId(stateRef.current);
    const token = generateUuid();
    const updatedBr = stampSyncMetadata(
      {
        ...br,
        tenantId,
        oneTimeJoinToken: token,
        oneTimeJoinTokenCreatedAt: nowIso,
      },
      { userId: ownerUid, branchId: br.id, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? updatedBr : b)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branches',
        operation: 'UPDATE',
        recordId: updatedBr.id,
        globalId: updatedBr.globalId!,
        payload: updatedBr,
        userId: ownerUid,
        branchId: updatedBr.id,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'رمز دخول فرع مؤقت',
          br.id,
          br.name,
          null,
          `تم إنشاء رمز دخول مؤقت صالح لمرة واحدة للفرع ${br.name}`,
          br.id
        ),
        ...prev.auditLogs,
      ],
    }));

    if (connectivity.isOnline) {
      window.setTimeout(() => {
        void runCloudSyncNow(true);
      }, 80);
    }
    pushToast('success', `تم إنشاء رمز دخول مؤقت للفرع «${br.name}».`);
    return { ok: true, token, branchName: br.name };
  };

  const regenerateBranchJoinKey: StoreContextValue['regenerateBranchJoinKey'] = (branchId) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'تجديد مفتاح ربط الفرع متاح للمدير العام فقط.' };
    }
    const br = state.branches.find((b) => b.id === branchId);
    if (!br) return { ok: false, error: 'الفرع غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const tenantId = resolveTenantId(state);
    const prefix = br.branchPrefix || 'B1';
    const nextKey = generateBranchJoinKey(prefix);
    const updatedBr = stampSyncMetadata(
      {
        ...br,
        tenantId,
        branchJoinKey: nextKey,
      },
      { userId: ownerUid, branchId: br.id, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? updatedBr : b)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branches',
        operation: 'UPDATE',
        recordId: updatedBr.id,
        globalId: updatedBr.globalId!,
        payload: updatedBr,
        userId: ownerUid,
        branchId: updatedBr.id,
        nowIso,
      }),
    }));
    pushToast('success', `تم توليد مفتاح ربط جديد للفرع «${br.name}»: ${nextKey}`);
    return { ok: true, branchJoinKey: nextKey };
  };

  const saveUser: StoreContextValue['saveUser'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'للمدير العام فقط.' };
    if (!input.username.trim() || !input.fullName.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم المستخدم والاسم الكامل.' };
    }
    const duplicate = state.users.find(
      (u) => u.username.toLowerCase() === input.username.trim().toLowerCase() && u.id !== input.id
    );
    if (duplicate) return { ok: false, error: 'اسم المستخدم مستخدم بالفعل.' };

    const cleanEmpNo = (input.employeeNumber || '').trim();
    if (cleanEmpNo) {
      const dupEmp = state.users.find(
        (u) => (u.employeeNumber || '').trim().toLowerCase() === cleanEmpNo.toLowerCase() && u.id !== input.id
      );
      if (dupEmp) return { ok: false, error: `رقم الموظف (${cleanEmpNo}) مسجّل لمستخدم آخر.` };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    if (input.id) {
      const old = state.users.find((u) => u.id === input.id);
      if (!old) return { ok: false, error: 'المستخدم غير موجود.' };
      const nextPass = normalizePasswordSecret(input.password);
      const effectivePass = nextPass ? nextPass : old.password;
      const effectiveHash = nextPass
        ? hashUserPassword(nextPass)
        : old.passwordHash || (old.password ? hashUserPassword(old.password) : undefined);
      const cleanedUpdate: UserAccount = stampSyncMetadata(
        {
          ...old,
          ...input,
          id: old.id,
          username: input.username.trim(),
          fullName: input.fullName.trim(),
          employeeNumber: input.employeeNumber?.trim() || undefined,
          password: effectivePass,
          passwordHash: effectiveHash,
        },
        { userId: ownerUid, branchId: input.branchId || old.branchId, syncFlag: 0, nowIso }
      );
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === input.id ? cleanedUpdate : u)),
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'users',
          operation: 'UPDATE',
          recordId: cleanedUpdate.id,
          globalId: cleanedUpdate.globalId!,
          payload: cleanedUpdate,
          userId: ownerUid,
          branchId: cleanedUpdate.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'update', 'مستخدم', old.id, cleanedUpdate.fullName, `الصلاحية: ${old.role}`, `الصلاحية: ${cleanedUpdate.role}`, cleanedUpdate.branchId),
          ...prev.auditLogs,
        ],
      }));
    } else {
      const cleanPass = normalizePasswordSecret(input.password);
      if (!cleanPass) return { ok: false, error: 'يرجى إدخال كلمة المرور.' };
      const created: UserAccount = stampSyncMetadata(
        {
          ...input,
          id: makeId('usr'),
          username: input.username.trim(),
          fullName: input.fullName.trim(),
          employeeNumber: input.employeeNumber?.trim() || undefined,
          password: cleanPass,
          passwordHash: hashUserPassword(cleanPass),
          createdAt: nowIso,
        },
        { userId: ownerUid, branchId: input.branchId, nowIso }
      );
      setState((prev) => ({
        ...prev,
        users: [...prev.users, created],
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'users',
          operation: 'INSERT',
          recordId: created.id,
          globalId: created.globalId!,
          payload: created,
          userId: ownerUid,
          branchId: created.branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(currentUser, 'create', 'مستخدم', created.id, created.username, null, `${created.fullName} (${created.role})`, created.branchId),
          ...prev.auditLogs,
        ],
      }));
    }
    pushToast('success', `تم حفظ حساب المستخدم "${input.fullName.trim()}".`);
    return { ok: true };
  };

  const deleteUser = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') return { ok: false, error: 'للمدير العام فقط.' };
    if (id === currentUser.id) return { ok: false, error: 'لا يمكنك حذف حسابك الحالي.' };
    const u = state.users.find((x) => x.id === id);
    if (!u) return { ok: false, error: 'المستخدم غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      users: prev.users.filter((x) => x.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'users',
        operation: 'DELETE',
        recordId: u.id,
        globalId: u.globalId || u.id,
        payload: { id: u.id, globalId: u.globalId || u.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: u.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'مستخدم', u.id, u.username, u.fullName, 'محذوف', u.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف المستخدم "${u.fullName}".`);
    return { ok: true };
  };

  const saveCustomRole: StoreContextValue['saveCustomRole'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إدارة قوالب الأدوار متاحة للمدير العام فقط.' };
    }
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الدور الوظيفي.' };
    const existing = state.settings.customRoles || [];
    const roleItem: CustomRoleTemplate = {
      ...input,
      id: input.id || makeId('role'),
      code: (input.code || 'ROL').trim().toUpperCase(),
      name: input.name.trim(),
      isSystem: false,
    };
    const nextRoles = input.id
      ? existing.map((r) => (r.id === input.id ? roleItem : r))
      : [...existing, roleItem];
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, customRoles: nextRoles },
      auditLogs: [
        makeAudit(
          currentUser,
          input.id ? 'update' : 'create',
          'قالب دور وظيفي',
          roleItem.id,
          `${roleItem.code} · ${roleItem.name}`,
          null,
          `خصم حتى ${roleItem.maxDiscountPercent}%`,
          null
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ قالب الدور "${roleItem.name}".`);
    return { ok: true };
  };

  const deleteCustomRole: StoreContextValue['deleteCustomRole'] = (id) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'للمدير العام فقط.' };
    }
    const existing = state.settings.customRoles || [];
    const target = existing.find((r) => r.id === id);
    if (!target) return { ok: false, error: 'قالب الدور غير موجود.' };
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        customRoles: (prev.settings.customRoles || []).filter((r) => r.id !== id),
      },
      auditLogs: [
        makeAudit(currentUser, 'delete', 'قالب دور وظيفي', id, target.name, target.code, 'محذوف', null),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف قالب الدور "${target.name}".`);
    return { ok: true };
  };

  const saveRoleDefinition: StoreContextValue['saveRoleDefinition'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إدارة جدول الأدوار والصلاحيات JSON متاحة للمالك أو المدير العام فقط.' };
    }
    if (!input.name.trim()) return { ok: false, error: 'يرجى إدخال اسم الدور الوظيفي.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const branchId = input.branchId || workingBranchId;
    const normalizedPermissions = { ...input.permissions };
    const permissionsJson = JSON.stringify(normalizedPermissions, null, 2);

    const existing = (state.roles || []).find((r) => r.id === input.id);
    const roleDef: RoleDefinition = stampSyncMetadata(
      {
        id: input.id || makeId('rdef'),
        code: (input.code || 'ROLE').trim().toUpperCase(),
        name: input.name.trim(),
        description: input.description?.trim() || undefined,
        baseRole: input.baseRole,
        permissions: normalizedPermissions,
        permissionsJson,
        branchId,
        createdAt: existing?.createdAt || nowIso,
      },
      { userId: ownerUid, branchId, syncFlag: 0, nowIso }
    );

    setState((prev) => {
      const currentRoles = prev.roles && prev.roles.length > 0 ? prev.roles : createDefaultRoleDefinitions(ownerUid, nowIso);
      const exists = currentRoles.some((r) => r.id === roleDef.id);
      const nextRoles = exists
        ? currentRoles.map((r) => (r.id === roleDef.id ? roleDef : r))
        : [roleDef, ...currentRoles];
      return {
        ...prev,
        roles: nextRoles,
        syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
          tableName: 'roles',
          operation: exists ? 'UPDATE' : 'INSERT',
          recordId: roleDef.id,
          globalId: roleDef.globalId!,
          payload: roleDef,
          userId: ownerUid,
          branchId,
          nowIso,
        }),
        auditLogs: [
          makeAudit(
            currentUser,
            exists ? 'update' : 'create',
            'دور صلاحيات سحابي (roles)',
            roleDef.id,
            roleDef.name,
            null,
            permissionsJson,
            branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم حفظ الدور "${roleDef.name}" بصيغة JSON وجدولته للمزامنة.`);
    return { ok: true, role: roleDef };
  };

  const deleteRoleDefinition: StoreContextValue['deleteRoleDefinition'] = (id) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'للمدير العام فقط.' };
    }
    const target = (state.roles || []).find((r) => r.id === id);
    if (!target) return { ok: false, error: 'الدور غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      roles: (prev.roles || []).filter((r) => r.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'roles',
        operation: 'DELETE',
        recordId: target.id,
        globalId: target.globalId || target.id,
        payload: { id: target.id, globalId: target.globalId || target.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: target.branchId || workingBranchId,
        nowIso,
      }),
    }));
    pushToast('info', `تم حذف الدور "${target.name}".`);
    return { ok: true };
  };

  // --- Subscriptions & Owner Config ---
  const setOwnerSubscriptions: StoreContextValue['setOwnerSubscriptions'] = (nextSubs, message) => {
    setState((prev) => ({
      ...prev,
      subscriptions: nextSubs,
    }));
    if (message) pushToast('success', message);
  };

  const saveSubscription: StoreContextValue['saveSubscription'] = (input) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الاشتراكات متاحة لمطور المنصة فقط.' };
    }
    if (!input.officeName.trim() || !input.ownerName.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم المكتب واسم المالك.' };
    }
    const resolved = resolveSupabaseConfig(state.settings.syncConfig);
    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: state.ownerConfig.ownerName,
      password: '',
      fullName: state.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    if (input.id) {
      const old = state.subscriptions.find((s) => s.id === input.id);
      if (!old) return { ok: false, error: 'الاشتراك غير موجود.' };
      const updatedSub: ClientSubscription = {
        ...old,
        ...input,
        id: old.id,
        tenantId: old.tenantId || input.tenantId || old.id,
        licenseKey: old.licenseKey,
      };
      setState((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.map((s) => (s.id === input.id ? updatedSub : s)),
        auditLogs: [
          makeAudit(
            actorUser,
            'subscription',
            'تعديل اشتراك',
            old.id,
            old.licenseKey,
            `ينتهي: ${old.endDate} | الحالة: ${old.status}`,
            `ينتهي: ${input.endDate} | الحالة: ${input.status} | المبلغ: ${input.amount}`,
            null
          ),
          ...prev.auditLogs,
        ],
      }));
      if (connectivity.isOnline) {
        void upsertRemoteSubscription({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          accessToken: state.settings.syncConfig?.supabaseAccessToken,
          subscription: updatedSub,
          ownerUserId: resolveOwnerUserId(state),
        });
      }
      pushToast('success', `تم تحديث اشتراك "${input.officeName}".`);
    } else {
      const subId = makeId('sub');
      const licenseKey = input.licenseKey?.trim() || generateLicenseKey(Number(input.startDate.slice(0, 4)) || 2026);
      const created: ClientSubscription = {
        ...input,
        id: subId,
        tenantId: input.tenantId || subId,
        licenseKey,
        officeName: input.officeName.trim(),
        ownerName: input.ownerName.trim(),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        subscriptions: [created, ...prev.subscriptions],
        auditLogs: [
          makeAudit(
            actorUser,
            'subscription',
            'فتح اشتراك جديد',
            created.id,
            created.licenseKey,
            null,
            `${created.officeName} | حتى ${created.endDate} | ${created.amount} ${prev.settings.currencySymbol}`,
            null
          ),
          ...prev.auditLogs,
        ],
      }));
      if (connectivity.isOnline) {
        void upsertRemoteSubscription({
          supabaseUrl: resolved.supabaseUrl,
          supabaseAnonKey: resolved.supabaseAnonKey,
          accessToken: state.settings.syncConfig?.supabaseAccessToken,
          subscription: created,
          ownerUserId: resolveOwnerUserId(state),
        });
      }
      pushToast('success', `تم فتح اشتراك "${created.officeName}" بنجاح.`);
    }
    return { ok: true };
  };

  const renewSubscription = (id: string, extraDays: number, fee: number) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الاشتراكات متاحة لمطور المنصة فقط.' };
    }
    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: state.ownerConfig.ownerName,
      password: '',
      fullName: state.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    const sub = state.subscriptions.find((s) => s.id === id);
    if (!sub) return { ok: false, error: 'الاشتراك غير موجود.' };
    const baseDate = sub.endDate >= todayIso ? sub.endDate : todayIso;
    const nextEnd = addDaysToIso(baseDate, extraDays);
    const updatedSub: ClientSubscription = {
      ...sub,
      endDate: nextEnd,
      amount: roundMoney(fee),
      isPaid: true,
      status: 'active',
      plan: extraDays >= 360 ? 'annual' : extraDays >= 180 ? 'semi_annual' : extraDays >= 28 ? 'monthly' : 'trial',
    };
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((s) => (s.id === id ? updatedSub : s)),
      auditLogs: [
        makeAudit(
          actorUser,
          'subscription',
          'تجديد اشتراك',
          sub.id,
          sub.licenseKey,
          `الانتهاء السابق: ${sub.endDate}`,
          `تم التجديد +${extraDays} يوم حتى ${nextEnd} | الرسوم: ${fee}`,
          null
        ),
        ...prev.auditLogs,
      ],
    }));
    if (connectivity.isOnline) {
      const resolved = resolveSupabaseConfig(state.settings.syncConfig);
      void upsertRemoteSubscription({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: state.settings.syncConfig?.supabaseAccessToken,
        subscription: updatedSub,
        ownerUserId: resolveOwnerUserId(state),
      });
    }
    pushToast('success', `تم تجديد اشتراك "${sub.officeName}" حتى ${nextEnd}.`);
    return { ok: true };
  };

  const toggleSubscriptionStatus = (id: string) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الاشتراكات متاحة لمطور المنصة فقط.' };
    }
    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: state.ownerConfig.ownerName,
      password: '',
      fullName: state.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    const sub = state.subscriptions.find((s) => s.id === id);
    if (!sub) return { ok: false, error: 'الاشتراك غير موجود.' };
    const nextStatus: ClientSubscription['status'] = sub.status === 'active' ? 'suspended' : 'active';
    const updatedSub: ClientSubscription = { ...sub, status: nextStatus };
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((s) => (s.id === id ? updatedSub : s)),
      auditLogs: [
        makeAudit(
          actorUser,
          'subscription',
          nextStatus === 'suspended' ? 'إيقاف اشتراك' : 'تفعيل اشتراك',
          sub.id,
          sub.licenseKey,
          sub.status,
          nextStatus,
          null
        ),
        ...prev.auditLogs,
      ],
    }));
    if (connectivity.isOnline) {
      const resolved = resolveSupabaseConfig(state.settings.syncConfig);
      void upsertRemoteSubscription({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: state.settings.syncConfig?.supabaseAccessToken,
        subscription: updatedSub,
        ownerUserId: resolveOwnerUserId(state),
      });
    }
    pushToast('info', nextStatus === 'suspended' ? `تم إيقاف اشتراك "${sub.officeName}".` : `تم تفعيل اشتراك "${sub.officeName}".`);
    return { ok: true };
  };

  const deleteSubscription = (id: string) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'إدارة الاشتراكات متاحة لمطور المنصة فقط.' };
    }
    const actorUser: UserAccount = currentUser || {
      id: 'owner-portal',
      username: state.ownerConfig.ownerName,
      password: '',
      fullName: state.ownerConfig.ownerName,
      role: 'admin',
      branchId: 'all',
      phone: '',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    const sub = state.subscriptions.find((s) => s.id === id);
    if (!sub) return { ok: false, error: 'الاشتراك غير موجود.' };
    setState((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.filter((s) => s.id !== id),
      auditLogs: [
        makeAudit(actorUser, 'delete', 'اشتراك عميل', sub.id, sub.licenseKey, sub.officeName, 'محذوف', null),
        ...prev.auditLogs,
      ],
    }));
    if (connectivity.isOnline) {
      const resolved = resolveSupabaseConfig(state.settings.syncConfig);
      void deleteRemoteSubscription({
        supabaseUrl: resolved.supabaseUrl,
        supabaseAnonKey: resolved.supabaseAnonKey,
        accessToken: state.settings.syncConfig?.supabaseAccessToken,
        id: sub.id,
      });
    }
    pushToast('info', `تم حذف سجل اشتراك "${sub.officeName}".`);
    return { ok: true };
  };

  const updateOwnerConfig: StoreContextValue['updateOwnerConfig'] = (partial) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return;
    }
    const { newPortalPassword, newPortalActivationKey, ...rest } = partial;
    const hashedPatch: Partial<OwnerSubscriptionSettings> = { ...rest };
    if (newPortalPassword && newPortalPassword.trim()) {
      hashedPatch.ownerPortalPasswordHash = hashOwnerPortalPassword(newPortalPassword);
    }
    if (newPortalActivationKey && newPortalActivationKey.trim()) {
      hashedPatch.ownerPortalActivationKeyHash = hashMasterKey(newPortalActivationKey);
    }
    setState((prev) => ({
      ...prev,
      ownerConfig: { ...prev.ownerConfig, ...hashedPatch },
    }));
  };

  const updateOwnerPackages: StoreContextValue['updateOwnerPackages'] = (packages) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'صلاحية تعديل الباقات مخصصة للمطور فقط.' };
    }
    const cleanPackages = packages.map((pkg) => ({
      ...pkg,
      name: pkg.name.trim() || 'باقة جديدة',
      maxBranches: Math.max(1, Math.floor(Number(pkg.maxBranches) || 1)),
      priceUsd: Math.max(0, roundMoney(Number(pkg.priceUsd) || 0)),
      annualPriceLocal: Math.max(0, roundMoney(Number(pkg.annualPriceLocal) || 0)),
      billingLabel: pkg.billingLabel.trim() || `${pkg.maxBranches} فروع — $${pkg.priceUsd}`,
      features: pkg.features.filter((f) => f.trim().length > 0),
    }));
    setState((prev) => ({
      ...prev,
      ownerConfig: { ...prev.ownerConfig, packages: cleanPackages },
    }));
    pushToast('success', 'تم تحديث باقات الاشتراك والأسعار بالدولار.');
    return { ok: true };
  };

  const saveDeveloperAnnouncement: StoreContextValue['saveDeveloperAnnouncement'] = (ann) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'صلاحية نشر إعلانات المنصة مخصصة للمطور فقط.' };
    }
    if (!ann.title.trim() || !ann.body.trim()) {
      return { ok: false, error: 'يرجى إدخال عنوان ونص التنبيه أو العرض.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    setState((prev) => {
      const existing = prev.ownerConfig.announcements || [];
      if (ann.id) {
        return {
          ...prev,
          ownerConfig: {
            ...prev.ownerConfig,
            announcements: existing.map((a) =>
              a.id === ann.id
                ? {
                    ...a,
                    ...ann,
                    title: ann.title.trim(),
                    body: ann.body.trim(),
                    discountBadge: ann.discountBadge?.trim() || undefined,
                    validUntil: ann.validUntil?.trim() || undefined,
                  }
                : a
            ),
          },
        };
      }
      const created: DeveloperAnnouncement = {
        id: makeId('dev-ann'),
        title: ann.title.trim(),
        body: ann.body.trim(),
        kind: ann.kind,
        discountBadge: ann.discountBadge?.trim() || undefined,
        validUntil: ann.validUntil?.trim() || undefined,
        isActive: ann.isActive,
        createdAt: nowIso,
      };
      return {
        ...prev,
        ownerConfig: {
          ...prev.ownerConfig,
          announcements: [created, ...existing],
        },
      };
    });
    pushToast('success', 'تم حفظ ونشر التنبيه للمشتركين.');
    return { ok: true };
  };

  const deleteDeveloperAnnouncement: StoreContextValue['deleteDeveloperAnnouncement'] = (id) => {
    if (!isOwnerPortal && !isPlatformOwnerSession) {
      return { ok: false, error: 'صلاحية حذف الإعلانات مخصصة للمطور فقط.' };
    }
    setState((prev) => ({
      ...prev,
      ownerConfig: {
        ...prev.ownerConfig,
        announcements: (prev.ownerConfig.announcements || []).filter((a) => a.id !== id),
      },
    }));
    pushToast('info', 'تم حذف الإعلان.');
    return { ok: true };
  };

  // --- Geolocation (Google Maps Pins) ---
  const updateCustomerLocation = (customerId: string, location: GeoLocation | null) => {
    if (!currentUser) return;
    const target = state.customers.find((c) => c.id === customerId);
    if (!target) return;
    if (!canUserAccessCustomer(currentUser, target.branchId, target.id)) {
      pushToast('error', 'هذا العميل غير مخصص لصلاحيات حسابك.');
      return;
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedCustomer = stampSyncMetadata(
      { ...target, location },
      { userId: ownerUid, branchId: target.branchId, syncFlag: 0, nowIso }
    );
    const oldVal = target.location ? `${target.location.lat.toFixed(5)}, ${target.location.lng.toFixed(5)}` : 'غير محدد';
    const newVal = location ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}${location.label ? ` (${location.label})` : ''}` : 'تمت إزالة الموقع';
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => (c.id === customerId ? updatedCustomer : c)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customers',
        operation: 'UPDATE',
        recordId: updatedCustomer.id,
        globalId: updatedCustomer.globalId!,
        payload: updatedCustomer,
        userId: ownerUid,
        branchId: updatedCustomer.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, 'update', 'موقع عميل (خرائط)', customerId, target.name, oldVal, newVal, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', location ? `تم حفظ موقع العميل "${target.name}" على الخريطة.` : `تمت إزالة موقع العميل "${target.name}".`);
  };

  const updateBranchLocation = (branchId: string, location: GeoLocation | null) => {
    if (!currentUser) return;
    const target = state.branches.find((b) => b.id === branchId);
    if (!target) return;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedBranch = stampSyncMetadata(
      { ...target, location },
      { userId: ownerUid, branchId: target.id, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? updatedBranch : b)),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'branches',
        operation: 'UPDATE',
        recordId: updatedBranch.id,
        globalId: updatedBranch.globalId!,
        payload: updatedBranch,
        userId: ownerUid,
        branchId: updatedBranch.id,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'موقع فرع (خرائط)',
          branchId,
          target.name,
          target.location ? `${target.location.lat.toFixed(5)}, ${target.location.lng.toFixed(5)}` : 'غير محدد',
          location ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}` : 'تمت إزالة الموقع',
          branchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', location ? `تم تحديث موقع "${target.name}" على الخريطة.` : `تمت إزالة موقع "${target.name}".`);
  };

  // --- Multi-Currency ---
  const saveCurrency = (input: Omit<CurrencyRate, 'id' | 'updatedAt'> & { id?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const code = input.code.trim().toUpperCase();
    if (!code || !input.name.trim() || input.rateToBase <= 0) {
      return { ok: false, error: 'يرجى إدخال رمز العملة واسمها وسعر صرف أكبر من صفر.' };
    }
    const id = input.id || makeId('cur');
    const record: CurrencyRate = { ...input, id, code, updatedAt: todayIso };
    setState((prev) => {
      const exists = prev.currencies.some((c) => c.id === id);
      const list = exists
        ? prev.currencies.map((c) => (c.id === id ? record : c))
        : [...prev.currencies, record];
      return {
        ...prev,
        currencies: list,
        auditLogs: [
          makeAudit(currentUser, exists ? 'update' : 'create', 'سعر صرف عملة', id, `${code} (${input.name})`, null, `1 ${code} = ${input.rateToBase} ${prev.settings.currencySymbol}`, null),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم حفظ العملة ${code}.`);
    return { ok: true };
  };

  const deleteCurrency = (id: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const target = state.currencies.find((c) => c.id === id);
    if (!target) return { ok: false, error: 'العملة غير موجودة.' };
    if (target.isBase) return { ok: false, error: 'لا يمكن حذف العملة الأساسية.' };
    setState((prev) => ({
      ...prev,
      currencies: prev.currencies.filter((c) => c.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'عملة', id, target.code, `${target.name} (${target.rateToBase})`, null, null),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', `تم حذف العملة ${target.code}.`);
    return { ok: true };
  };

  // --- Remittances ---
  const saveRemittance = (input: Omit<Remittance, 'id' | 'branchId' | 'localAmount' | 'createdByName' | 'createdAt'> & { id?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.transferNumber.trim() || !input.senderName.trim() || !input.receiverName.trim() || input.amount <= 0) {
      return { ok: false, error: 'يرجى إكمال رقم الحوالة والمرسل والمستلم والمبلغ.' };
    }
    const id = input.id || makeId('rem');
    const localAmount = roundMoney(input.amount * (input.exchangeRate || 1));
    const record: Remittance = {
      ...input,
      id,
      branchId: workingBranchId,
      localAmount,
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      remittances: input.id
        ? prev.remittances.map((r) => (r.id === id ? record : r))
        : [record, ...prev.remittances],
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'حوالة مالية', id, record.transferNumber, null, `${record.company} | ${record.amount} ${record.currencyCode} (${localAmount} محلي)`, workingBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ الحوالة رقم ${record.transferNumber}.`);
    return { ok: true };
  };

  const updateRemittanceStatus = (id: string, status: RemittanceStatus) => {
    if (!currentUser) return;
    const target = state.remittances.find((r) => r.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      remittances: prev.remittances.map((r) => (r.id === id ? { ...r, status } : r)),
      auditLogs: [
        makeAudit(currentUser, 'update', 'حالة حوالة', id, target.transferNumber, target.status, status, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', 'تم تحديث حالة الحوالة.');
  };

  const deleteRemittance = (id: string) => {
    if (!currentUser) return;
    const target = state.remittances.find((r) => r.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      remittances: prev.remittances.filter((r) => r.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'حوالة مالية', id, target.transferNumber, `${target.amount} ${target.currencyCode}`, null, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', 'تم حذف الحوالة.');
  };

  // --- Bank Checks ---
  const saveCheck = (input: Omit<BankCheck, 'id' | 'branchId' | 'createdAt'> & { id?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.checkNumber.trim() || !input.partyName.trim() || input.amount <= 0) {
      return { ok: false, error: 'يرجى إدخال رقم الشيك والجهة والمبلغ.' };
    }
    const id = input.id || makeId('chk');
    const record: BankCheck = { ...input, id, branchId: workingBranchId, createdAt: new Date().toISOString() };
    setState((prev) => ({
      ...prev,
      checks: input.id ? prev.checks.map((c) => (c.id === id ? record : c)) : [record, ...prev.checks],
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'شيك بنكي', id, record.checkNumber, null, `${record.bankName} | ${record.partyName} | ${record.amount}`, workingBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ الشيك رقم ${record.checkNumber}.`);
    return { ok: true };
  };

  const updateCheckStatus = (id: string, status: CheckStatus) => {
    if (!currentUser) return;
    const target = state.checks.find((c) => c.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      checks: prev.checks.map((c) => (c.id === id ? { ...c, status } : c)),
      auditLogs: [
        makeAudit(currentUser, 'update', 'حالة شيك', id, target.checkNumber, target.status, status, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', 'تم تحديث حالة الشيك.');
  };

  const deleteCheck = (id: string) => {
    if (!currentUser) return;
    const target = state.checks.find((c) => c.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      checks: prev.checks.filter((c) => c.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'شيك بنكي', id, target.checkNumber, `${target.amount}`, null, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', 'تم حذف الشيك.');
  };

  // --- Price Quotes & Orders ---
  const saveQuote = (input: Omit<PriceQuote, 'id' | 'quoteNumber' | 'branchId' | 'createdByName' | 'createdAt'> & { id?: string; quoteNumber?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.customerId || input.lines.length === 0) {
      return { ok: false, error: 'اختر عميلاً وأضف صنفاً واحداً على الأقل.' };
    }
    const id = input.id || makeId('qt');
    const quoteNumber = input.quoteNumber || `QT-${todayIso.slice(0, 4)}-${String(state.quotes.length + 1).padStart(3, '0')}`;
    const record: PriceQuote = {
      ...input,
      id,
      quoteNumber,
      branchId: workingBranchId,
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      quotes: input.id ? prev.quotes.map((q) => (q.id === id ? record : q)) : [record, ...prev.quotes],
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'عرض سعر / طلب', id, quoteNumber, null, `${record.customerName} | الصافي: ${record.netTotal}`, workingBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ عرض السعر ${quoteNumber}.`);
    return { ok: true };
  };

  const updateQuoteStatus = (id: string, status: QuoteStatus) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) => (q.id === id ? { ...q, status } : q)),
    }));
  };

  const deleteQuote = (id: string) => {
    if (!currentUser) return;
    const target = state.quotes.find((q) => q.id === id);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      quotes: prev.quotes.filter((q) => q.id !== id),
      auditLogs: [
        makeAudit(currentUser, 'delete', 'عرض سعر', id, target.quoteNumber, `${target.netTotal}`, null, target.branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', 'تم حذف عرض السعر.');
  };

  const convertQuoteToInvoice = (quoteId: string, paymentMethod: PaymentMethod) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const quote = state.quotes.find((q) => q.id === quoteId);
    if (!quote) return { ok: false, error: 'عرض السعر غير موجود.' };
    if (quote.status === 'converted') return { ok: false, error: 'تم تحويل هذا العرض مسبقاً.' };
    const wh = state.warehouses.find((w) => w.branchId === workingBranchId && w.isPrimary) ?? state.warehouses.find((w) => w.branchId === workingBranchId);
    if (!wh) return { ok: false, error: 'لا يوجد مخزن معرف للفرع الحالي.' };
    const cb = state.cashboxes.find((c) => c.branchId === workingBranchId && c.isPrimary) ?? state.cashboxes.find((c) => c.branchId === workingBranchId);
    const customer = state.customers.find((c) => c.id === quote.customerId);
    const invLines: InvoiceLine[] = quote.lines.map((ln) => {
      const itm = state.items.find((i) => i.id === ln.itemId);
      const sg = itm?.specialGroupId ? state.specialGroups.find((g) => g.id === itm.specialGroupId) : null;
      return {
        id: makeId('ln'),
        itemId: ln.itemId,
        itemName: ln.itemName,
        unit: ln.unit,
        quantity: ln.quantity,
        unitPrice: ln.unitPrice,
        costPrice: ln.costPrice,
        lineTotal: ln.lineTotal,
        isSpecial: Boolean(itm?.specialGroupId),
        specialGroupId: itm?.specialGroupId ?? null,
        specialGroupName: sg?.name,
      };
    });
    const res = createInvoice({
      type: 'sale',
      warehouseId: wh.id,
      date: todayIso,
      partyId: quote.customerId,
      partyName: quote.customerName,
      regionId: customer?.regionId,
      paymentMethod,
      cashboxId: paymentMethod === 'cash' ? cb?.id : undefined,
      lines: invLines,
      discount: quote.discount,
      notes: `محوّل من عرض السعر ${quote.quoteNumber}${quote.notes ? ` — ${quote.notes}` : ''}`,
    });
    if (!res.ok) return { ok: false, error: res.error };
    setState((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) =>
        q.id === quoteId
          ? { ...q, status: 'converted', convertedInvoiceNumber: res.invoice?.invoiceNumber }
          : q
      ),
    }));
    pushToast('success', `تم تحويل العرض ${quote.quoteNumber} إلى فاتورة مبيعات ${res.invoice?.invoiceNumber}.`);
    return { ok: true };
  };

  // --- Payroll Employees ---
  const saveEmployee = (input: Omit<EmployeeRecord, 'id' | 'branchId'> & { id?: string; branchId?: string }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.fullName.trim()) return { ok: false, error: 'يرجى إدخال اسم الموظف.' };
    const existing = input.id ? state.employees.find((e) => e.id === input.id) : undefined;
    const id = input.id || makeId('emp');
    const targetBranchId = input.branchId || existing?.branchId || workingBranchId;
    if (!hasBranchPermission(currentUser, targetBranchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية إدارة الموظفين والدوام في هذا الفرع.' };
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const record: EmployeeRecord = stampSyncMetadata(
      {
        ...existing,
        ...input,
        id,
        branchId: targetBranchId,
        employeeNumber: input.employeeNumber?.trim() || existing?.employeeNumber || `EMP-${String(state.employees.length + 1).padStart(3, '0')}`,
      },
      { userId: ownerUid, branchId: targetBranchId, syncFlag: 0, nowIso }
    );
    setState((prev) => ({
      ...prev,
      employees: input.id ? prev.employees.map((e) => (e.id === id ? record : e)) : [...prev.employees, record],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'employees',
        operation: input.id ? 'UPDATE' : 'INSERT',
        recordId: record.id,
        globalId: record.globalId!,
        payload: record,
        userId: ownerUid,
        branchId: targetBranchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'موظف (رواتب)', id, record.fullName, null, `أساسي: ${record.baseSalary} | بدلات: ${record.allowances}`, targetBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ بيانات الموظف ${record.fullName}.`);
    return { ok: true };
  };

  const deleteEmployee = (id: string) => {
    if (!currentUser) return;
    const existing = state.employees.find((e) => e.id === id);
    if (!existing) return;
    if (!hasBranchPermission(currentUser, existing.branchId, 'canManageAttendance')) {
      pushToast('error', 'لا تملك صلاحية حذف سجلات الموظفين في هذا الفرع.');
      return;
    }
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => ({
      ...prev,
      employees: prev.employees.filter((e) => e.id !== id),
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'employees',
        operation: 'DELETE',
        recordId: existing.id,
        globalId: existing.globalId || existing.id,
        payload: { id: existing.id, globalId: existing.globalId || existing.id, syncFlag: 2 },
        userId: ownerUid,
        branchId: existing.branchId,
        nowIso,
      }),
    }));
    pushToast('info', 'تم حذف سجل الموظف.');
  };

  const postMonthlyPayroll = (
    monthIso: string,
    options?: { applyAttendanceAdjustments?: boolean; customAdjustments?: Record<string, number> }
  ) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية ترحيل الرواتب في هذا الفرع.' };
    }
    const eligible = state.employees.filter(
      (e) => e.branchId === workingBranchId && e.isActive && e.lastPaidMonth !== monthIso
    );
    if (eligible.length === 0) {
      return { ok: false, error: `تم صرف رواتب جميع موظفي هذا الفرع لشهر ${monthIso} مسبقاً.` };
    }
    const cb = state.cashboxes.find((c) => c.branchId === workingBranchId && c.isPrimary) ?? state.cashboxes.find((c) => c.branchId === workingBranchId);
    const salaryAcc = state.accounts.find((a) => a.category === 'expense' && a.name.includes('رواتب')) ?? state.accounts.find((a) => a.category === 'expense');
    if (!cb || !salaryAcc) return { ok: false, error: 'تعذر إيجاد صندوق نقدي أو حساب مصروف رواتب للفرع.' };

    const prefix = `PY-${monthIso.replace('-', '')}-`;
    let maxSeq = 0;
    for (const v of state.vouchers) {
      if (v.voucherNumber.startsWith(prefix)) {
        const n = Number(v.voucherNumber.slice(prefix.length));
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }

    const brObj = state.branches.find((b) => b.id === workingBranchId) ?? null;
    const brIndex = Math.max(1, state.branches.findIndex((b) => b.id === workingBranchId) + 1);
    const numCfg = getResolvedNumbering(state.settings);
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    let totalPaid = 0;
    const newVouchers: Voucher[] = [];
    const paidEmpIds = new Set<string>();
    const usedVoucherNumbers = state.vouchers.map((v) => v.voucherNumber);
    eligible.forEach((emp) => {
      let attendanceAdj = 0;
      let attNote = '';
      if (options?.customAdjustments && typeof options.customAdjustments[emp.id] === 'number') {
        attendanceAdj = roundMoney(options.customAdjustments[emp.id]);
      } else if (options?.applyAttendanceAdjustments) {
        const sched = getResolvedWorkSchedule(state.settings, brObj, emp);
        const summary = computeMonthlyAttendanceSummary({
          employee: emp,
          monthIso,
          records: state.attendanceRecords || [],
          holidays: state.holidays || [],
          schedule: sched,
          todayIso,
        });
        attendanceAdj = summary.suggestedSalaryAdjustment;
      }
      if (attendanceAdj !== 0) {
        attNote =
          attendanceAdj > 0
            ? ` (شامل إضافي دوام +${attendanceAdj})`
            : ` (بعد خصم فارق دوام ${attendanceAdj})`;
      }

      const net = Math.max(0, roundMoney(emp.baseSalary + emp.allowances - emp.deductions + attendanceAdj));
      if (net <= 0) return;
      paidEmpIds.add(emp.id);
      const voucherNumber = generateNextSmartCode({
        docKey: 'salary_payment',
        config: numCfg,
        existingCodes: usedVoucherNumbers,
        branch: brObj,
        branchIndex: brIndex,
        dateIso: todayIso,
      });
      usedVoucherNumbers.push(voucherNumber);
      totalPaid = roundMoney(totalPaid + net);
      newVouchers.push(
        stampSyncMetadata(
          {
            id: makeId('vch'),
            uuid: generateUuid(),
            voucherNumber,
            type: 'salary_payment',
            branchId: workingBranchId,
            date: todayIso,
            cashboxId: cb.id,
            accountId: salaryAcc.id,
            partyName: emp.fullName,
            recipientName: emp.fullName,
            expenseCategoryId: 'exp-salaries',
            expenseCategoryName: 'سُلف ورواتب',
            amount: net,
            direction: 'out',
            reference: monthIso,
            notes: `صرف راتب شهر ${monthIso} — ${emp.jobTitle}${attNote}`,
            createdByUserId: currentUser.id,
            createdByName: currentUser.fullName,
            createdAt: nowIso,
            updatedAt: nowIso,
            version: 1,
            isSynced: false,
            isModifiedAfterSync: false,
            isDeletedAfterSync: false,
            frozenForReview: false,
          },
          { userId: ownerUid, branchId: workingBranchId, nowIso }
        )
      );
    });

    if (newVouchers.length === 0) {
      return { ok: false, error: 'صافي الراتب المستحق يساوي صفراً لجميع الموظفين المؤهلين بعد الخصومات.' };
    }

    setState((prev) => {
      const updatedEmployees: EmployeeRecord[] = [];
      const nextEmployees = prev.employees.map((e) => {
        if (!paidEmpIds.has(e.id)) return e;
        const updatedEmp: EmployeeRecord = {
          ...e,
          lastPaidMonth: monthIso,
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        updatedEmployees.push(updatedEmp);
        return updatedEmp;
      });
      let nextOutbox = prev.syncOutbox;
      for (const nv of newVouchers) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'expenses',
          operation: 'INSERT',
          recordId: nv.id,
          globalId: nv.globalId || nv.uuid!,
          payload: nv,
          userId: ownerUid,
          branchId: workingBranchId,
          nowIso,
        });
      }
      for (const ue of updatedEmployees) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'employees',
          operation: 'UPDATE',
          recordId: ue.id,
          globalId: ue.globalId || ue.id,
          payload: ue,
          userId: ownerUid,
          branchId: ue.branchId,
          nowIso,
        });
      }

      let updatedCashbox: Cashbox | null = null;
      const nextCashboxes = prev.cashboxes.map((c) => {
        if (c.id !== cb.id) return c;
        updatedCashbox = {
          ...c,
          balance: roundMoney(c.balance - totalPaid),
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        return updatedCashbox;
      });
      if (updatedCashbox) {
        const cbRec: Cashbox = updatedCashbox;
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'cashboxes',
          operation: 'UPDATE',
          recordId: cbRec.id,
          globalId: cbRec.globalId || cbRec.id,
          payload: cbRec,
          userId: ownerUid,
          branchId: cbRec.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        vouchers: [...newVouchers, ...prev.vouchers],
        cashboxes: nextCashboxes,
        accounts: prev.accounts.map((a) => (a.id === salaryAcc.id ? { ...a, balance: roundMoney(a.balance + totalPaid) } : a)),
        employees: nextEmployees,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'ترحيل مسير رواتب',
            `pay-${monthIso}`,
            `رواتب ${monthIso}`,
            null,
            `عدد الموظفين: ${newVouchers.length} | الإجمالي: ${totalPaid}${options?.applyAttendanceAdjustments ? ' | مربوط بفارق الدوام' : ''}`,
            workingBranchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم ترحيل رواتب ${newVouchers.length} موظفاً بإجمالي ${totalPaid.toLocaleString('en-US')} ${state.settings.currencySymbol}.`);
    return { ok: true, count: newVouchers.length, total: totalPaid };
  };

  // --- Attendance, Permissions & Holidays ---
  const checkInEmployee = (employeeId: string, dateIso: string, timeHHMM?: string, notes?: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تسجيل الدوام في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(dateIso, emp.branchId, emp.id, sched, state.holidays || []);
    const actualIn = (timeHHMM || getCurrentTimeHHMM()).trim();

    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === employeeId && r.date === dateIso
    );
    const perms = existing?.permissions || [];
    const metrics = recalculateAttendanceMetrics({
      checkInTime: actualIn,
      checkOutTime: existing?.checkOutTime,
      permissions: perms,
      schedule: sched,
      isHoliday: hol.isHoliday,
    });

    const record: AttendanceRecord = {
      id: existing?.id || makeId('att'),
      branchId: emp.branchId,
      employeeId: emp.id,
      date: dateIso,
      checkInTime: actualIn,
      checkOutTime: existing?.checkOutTime,
      ...metrics,
      permissions: perms,
      notes: notes?.trim() || existing?.notes || (hol.label ? `دوام إضافي في: ${hol.label}` : undefined),
      recordedByUserId: currentUser.id,
      recordedByName: currentUser.fullName,
      updatedAt: new Date().toISOString(),
    };

    setState((prev) => {
      const list = prev.attendanceRecords || [];
      return {
        ...prev,
        attendanceRecords: existing
          ? list.map((r) => (r.id === record.id ? record : r))
          : [record, ...list],
        auditLogs: [
          makeAudit(
            currentUser,
            existing ? 'update' : 'create',
            'تسجيل حضور',
            record.id,
            `${emp.fullName} (${dateIso})`,
            existing?.checkInTime || null,
            `حضور: ${actualIn}${metrics.lateMinutes > 0 ? ` — تأخير: ${formatMinutesArabic(metrics.lateMinutes)}` : ''}${hol.isHoliday ? ' (يوم عطلة - إضافي)' : ''}`,
            emp.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });

    if (hol.isHoliday) {
      pushToast('info', `تم تسجيل حضور ${emp.fullName} في يوم عطلة (${hol.label}) — يُحسب كدوام إضافي.`);
    } else if (metrics.lateMinutes > 0) {
      pushToast('warning', `تم تسجيل حضور ${emp.fullName} الساعة ${actualIn} — تأخير: ${formatMinutesArabic(metrics.lateMinutes)}.`);
    } else {
      pushToast('success', `تم تسجيل حضور ${emp.fullName} في الوقت الرسمي (${actualIn}).`);
    }
    return { ok: true, record, lateMinutes: metrics.lateMinutes };
  };

  const addAttendancePermission = (input: {
    employeeId: string;
    dateIso: string;
    outTime: string;
    returnTime?: string;
    reason: string;
  }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.reason.trim()) {
      return { ok: false, error: 'خانة سبب الاستئذان / الظرف الطارئ إجبارية.' };
    }
    if (!input.outTime.trim()) {
      return { ok: false, error: 'يرجى تحديد وقت الخروج المستأذن.' };
    }
    if (input.returnTime?.trim() && input.returnTime.trim() <= input.outTime.trim()) {
      return { ok: false, error: 'وقت العودة يجب أن يكون بعد وقت الخروج المستأذن.' };
    }
    const emp = state.employees.find((e) => e.id === input.employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تسجيل الاستئذان في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(input.dateIso, emp.branchId, emp.id, sched, state.holidays || []);

    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === input.employeeId && r.date === input.dateIso
    );
    const dur = computePermissionDurationMinutes(
      input.outTime,
      input.returnTime?.trim() || undefined,
      existing?.checkOutTime || sched.endTime
    );
    const newPerm: AttendancePermissionEntry = {
      id: makeId('prm'),
      outTime: input.outTime.trim(),
      returnTime: input.returnTime?.trim() || undefined,
      durationMinutes: dur,
      reason: input.reason.trim(),
      recordedByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    const nextPerms = [...(existing?.permissions || []), newPerm];
    const effectiveCheckIn = existing?.checkInTime || sched.startTime;
    const metrics = recalculateAttendanceMetrics({
      checkInTime: effectiveCheckIn,
      checkOutTime: existing?.checkOutTime,
      permissions: nextPerms,
      schedule: sched,
      isHoliday: hol.isHoliday,
    });

    const record: AttendanceRecord = {
      id: existing?.id || makeId('att'),
      branchId: emp.branchId,
      employeeId: emp.id,
      date: input.dateIso,
      checkInTime: effectiveCheckIn,
      checkOutTime: existing?.checkOutTime,
      ...metrics,
      permissions: nextPerms,
      notes: existing?.notes,
      recordedByUserId: currentUser.id,
      recordedByName: currentUser.fullName,
      updatedAt: new Date().toISOString(),
    };

    setState((prev) => {
      const list = prev.attendanceRecords || [];
      return {
        ...prev,
        attendanceRecords: existing
          ? list.map((r) => (r.id === record.id ? record : r))
          : [record, ...list],
        auditLogs: [
          makeAudit(
            currentUser,
            'create',
            'استئذان / ظرف طارئ',
            record.id,
            `${emp.fullName} (${input.dateIso})`,
            null,
            `من ${newPerm.outTime}${newPerm.returnTime ? ` إلى ${newPerm.returnTime}` : ''} (${formatMinutesArabic(dur)}) — السبب: ${newPerm.reason}`,
            emp.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('info', `تم تسجيل استئذان ${emp.fullName} (${formatMinutesArabic(dur)}).`);
    return { ok: true };
  };

  const returnFromPermission = (recordId: string, permissionId: string, returnTime: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const existing = (state.attendanceRecords || []).find((r) => r.id === recordId);
    if (!existing) return { ok: false, error: 'سجل الدوام غير موجود.' };
    const emp = state.employees.find((e) => e.id === existing.employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تعديل سجلات الاستئذان في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(existing.date, emp.branchId, emp.id, sched, state.holidays || []);

    const targetPerm = existing.permissions.find((p) => p.id === permissionId);
    if (!targetPerm) return { ok: false, error: 'سجل الاستئذان غير موجود.' };
    if (!returnTime.trim() || returnTime.trim() <= targetPerm.outTime) {
      return { ok: false, error: 'وقت العودة يجب أن يكون بعد وقت الخروج المستأذن.' };
    }

    const nextPerms = existing.permissions.map((p) => {
      if (p.id !== permissionId) return p;
      const dur = computePermissionDurationMinutes(p.outTime, returnTime.trim(), sched.endTime);
      return { ...p, returnTime: returnTime.trim(), durationMinutes: dur };
    });
    const metrics = recalculateAttendanceMetrics({
      checkInTime: existing.checkInTime,
      checkOutTime: existing.checkOutTime,
      permissions: nextPerms,
      schedule: sched,
      isHoliday: hol.isHoliday,
    });

    setState((prev) => ({
      ...prev,
      attendanceRecords: (prev.attendanceRecords || []).map((r) =>
        r.id === recordId ? { ...r, ...metrics, permissions: nextPerms, updatedAt: new Date().toISOString() } : r
      ),
    }));
    pushToast('success', `تم تسجيل عودة ${emp.fullName} الساعة ${returnTime}.`);
    return { ok: true };
  };

  const checkOutEmployee = (employeeId: string, dateIso: string, timeHHMM?: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تسجيل الانصراف في هذا الفرع.' };
    }
    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === employeeId && r.date === dateIso
    );
    if (!existing || !existing.checkInTime) {
      return { ok: false, error: 'يجب تسجيل حضور الموظف أولاً قبل تسجيل الانصراف.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(dateIso, emp.branchId, emp.id, sched, state.holidays || []);
    const actualOut = (timeHHMM || getCurrentTimeHHMM()).trim();

    const updatedPerms = existing.permissions.map((p) => {
      if (p.returnTime) return p;
      return {
        ...p,
        durationMinutes: computePermissionDurationMinutes(p.outTime, undefined, actualOut),
      };
    });
    const metrics = recalculateAttendanceMetrics({
      checkInTime: existing.checkInTime,
      checkOutTime: actualOut,
      permissions: updatedPerms,
      schedule: sched,
      isHoliday: hol.isHoliday,
    });

    const updated: AttendanceRecord = {
      ...existing,
      checkOutTime: actualOut,
      permissions: updatedPerms,
      ...metrics,
      updatedAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      attendanceRecords: (prev.attendanceRecords || []).map((r) => (r.id === existing.id ? updated : r)),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'تسجيل انصراف',
          updated.id,
          `${emp.fullName} (${dateIso})`,
          existing.checkOutTime || null,
          `انصراف: ${actualOut} — الصافي: ${formatMinutesArabic(metrics.actualWorkedMinutes)}`,
          emp.branchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم إغلاق دوام ${emp.fullName} — صافي الساعات الفعلية: ${formatMinutesArabic(metrics.actualWorkedMinutes)}.`);
    return { ok: true, record: updated };
  };

  const markEmployeeAbsent = (employeeId: string, dateIso: string, notes?: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
    if (!hasBranchPermission(currentUser, emp.branchId, 'canManageAttendance')) {
      return { ok: false, error: 'لا تملك صلاحية تسجيل الغياب في هذا الفرع.' };
    }
    const br = state.branches.find((b) => b.id === emp.branchId) ?? null;
    const sched = getResolvedWorkSchedule(state.settings, br, emp);
    const hol = checkIsHoliday(dateIso, emp.branchId, emp.id, sched, state.holidays || []);
    if (hol.isHoliday) {
      return { ok: false, error: `لا يمكن تسجيل غياب في يوم عطلة معتمدة (${hol.label}).` };
    }
    const existing = (state.attendanceRecords || []).find(
      (r) => r.employeeId === employeeId && r.date === dateIso
    );
    const metrics = recalculateAttendanceMetrics({
      permissions: [],
      schedule: sched,
      isHoliday: false,
      explicitAbsent: true,
    });
    const record: AttendanceRecord = {
      id: existing?.id || makeId('att'),
      branchId: emp.branchId,
      employeeId: emp.id,
      date: dateIso,
      ...metrics,
      permissions: [],
      notes: notes?.trim() || 'غياب',
      recordedByUserId: currentUser.id,
      recordedByName: currentUser.fullName,
      updatedAt: new Date().toISOString(),
    };
    setState((prev) => {
      const list = prev.attendanceRecords || [];
      return {
        ...prev,
        attendanceRecords: existing ? list.map((r) => (r.id === record.id ? record : r)) : [record, ...list],
        auditLogs: [
          makeAudit(
            currentUser,
            existing ? 'update' : 'create',
            'تسجيل غياب موظف',
            record.id,
            `${emp.fullName} (${dateIso})`,
            existing?.status || null,
            record.notes || 'غياب',
            emp.branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('warning', `تم تسجيل غياب ${emp.fullName} ليوم ${dateIso}.`);
    return { ok: true };
  };

  const deleteAttendanceRecord = (recordId: string) => {
    if (!currentUser) return;
    const existing = (state.attendanceRecords || []).find((r) => r.id === recordId);
    if (!existing) return;
    if (!hasBranchPermission(currentUser, existing.branchId, 'canManageAttendance')) {
      pushToast('error', 'لا تملك صلاحية حذف سجلات الدوام في هذا الفرع.');
      return;
    }
    const empName = existing
      ? state.employees.find((e) => e.id === existing.employeeId)?.fullName || existing.employeeId
      : recordId;
    setState((prev) => ({
      ...prev,
      attendanceRecords: (prev.attendanceRecords || []).filter((r) => r.id !== recordId),
      auditLogs: existing
        ? [
            makeAudit(
              currentUser,
              'delete',
              'حذف سجل دوام',
              recordId,
              `${empName} (${existing.date})`,
              existing.status,
              'تم الحذف',
              existing.branchId
            ),
            ...prev.auditLogs,
          ]
        : prev.auditLogs,
    }));
    pushToast('info', 'تم حذف سجل الدوام.');
  };

  const saveHoliday = (input: Omit<HolidayRecord, 'id' | 'createdByName' | 'createdAt'> & { id?: string }) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إعداد العُطل والإجازات مسموح لمدير النظام فقط.' };
    }
    if (!input.date || !input.name.trim()) {
      return { ok: false, error: 'يرجى تحديد تاريخ واسم العطلة.' };
    }
    const id = input.id || makeId('hol');
    const record: HolidayRecord = {
      ...input,
      id,
      name: input.name.trim(),
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => {
      const list = prev.holidays || [];
      return {
        ...prev,
        holidays: input.id ? list.map((h) => (h.id === id ? record : h)) : [record, ...list],
        auditLogs: [
          makeAudit(currentUser, input.id ? 'update' : 'create', 'عطلة / إجازة', id, `${record.name} (${record.date})`, null, record.branchId === 'all' ? 'جميع الفروع' : record.branchId, record.branchId === 'all' ? null : record.branchId),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم حفظ العطلة «${record.name}» بتاريخ ${record.date}.`);
    return { ok: true };
  };

  const deleteHoliday = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'حذف العُطل مسموح لمدير النظام فقط.' };
    }
    setState((prev) => ({
      ...prev,
      holidays: (prev.holidays || []).filter((h) => h.id !== id),
    }));
    pushToast('info', 'تم حذف العطلة.');
    return { ok: true };
  };

  const updateBranchWorkSchedule = (branchId: string, schedule: WorkScheduleConfig) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'تعديل جدول الدوام الرسمي مسموح لمدير النظام فقط.' };
    }
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => (b.id === branchId ? { ...b, workSchedule: schedule } : b)),
      auditLogs: [
        makeAudit(currentUser, 'update', 'جدول دوام فرع', branchId, prev.branches.find((b) => b.id === branchId)?.name || branchId, null, `${schedule.startTime} - ${schedule.endTime} (${schedule.requiredDailyHours} س / سماح ${schedule.graceMinutes} د)`, branchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', 'تم تحديث جدول الدوام الرسمي للفرع.');
    return { ok: true };
  };

  const updateEmployeeWorkSchedule = (employeeId: string, schedule: Partial<WorkScheduleConfig> | undefined) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'تعديل جدول دوام الموظف مسموح لمدير النظام فقط.' };
    }
    setState((prev) => ({
      ...prev,
      employees: prev.employees.map((e) => (e.id === employeeId ? { ...e, workSchedule: schedule } : e)),
    }));
    pushToast('success', 'تم تحديث جدول دوام الموظف.');
    return { ok: true };
  };

  // --- Expense Control (Categories & Daily Branch Limits) ---
  const saveExpenseCategory = (input: { id?: string; name: string; description?: string; isActive?: boolean }) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'إدارة بنود المصروفات مسموحة لمدير النظام فقط.' };
    }
    const clean = input.name.trim();
    if (!clean) return { ok: false, error: 'يرجى إدخال اسم البند.' };
    const current = getResolvedExpenseCategories(state.settings);
    const dup = current.find((c) => c.name === clean && c.id !== input.id);
    if (dup) return { ok: false, error: 'يوجد بند مصروف بهذا الاسم مسبقاً.' };
    const id = input.id || makeId('exp');
    const item: ExpenseCategoryItem = {
      id,
      name: clean,
      description: input.description?.trim() || undefined,
      isActive: input.isActive !== false,
    };
    const next = input.id ? current.map((c) => (c.id === id ? { ...c, ...item } : c)) : [...current, item];
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, expenseCategories: next },
    }));
    pushToast('success', `تم حفظ بند المصروف «${clean}».`);
    return { ok: true };
  };

  const deleteExpenseCategory = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'حذف بنود المصروفات مسموح لمدير النظام فقط.' };
    }
    const current = getResolvedExpenseCategories(state.settings);
    if (current.length <= 1) return { ok: false, error: 'يجب الإبقاء على بند واحد على الأقل.' };
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, expenseCategories: current.filter((c) => c.id !== id) },
    }));
    pushToast('info', 'تم حذف بند المصروف.');
    return { ok: true };
  };

  const updateBranchExpenseLimit = (branchId: string, limit: number | null) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'تحديد سقف الصرف اليومي مسموح لمدير النظام فقط.' };
    }
    const cleanLimit = limit !== null && limit > 0 ? roundMoney(limit) : null;
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    setState((prev) => {
      let updatedBranch: Branch | null = null;
      const nextBranches = prev.branches.map((b) => {
        if (b.id !== branchId) return b;
        updatedBranch = { ...b, dailyExpenseLimit: cleanLimit, syncFlag: 0 as const, updatedAt: nowIso };
        return updatedBranch;
      });
      const nextOutbox = updatedBranch
        ? enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'branches',
            operation: 'UPDATE',
            recordId: (updatedBranch as Branch).id,
            globalId: (updatedBranch as Branch).globalId || (updatedBranch as Branch).id,
            payload: updatedBranch,
            userId: ownerUid,
            branchId,
            nowIso,
          })
        : prev.syncOutbox;
      return {
        ...prev,
        branches: nextBranches,
        syncOutbox: nextOutbox,
        auditLogs: [
          makeAudit(
            currentUser,
            'update',
            'سقف صرف يومي للفرع',
            branchId,
            prev.branches.find((b) => b.id === branchId)?.name || branchId,
            null,
            cleanLimit ? `${cleanLimit} ${prev.settings.currencySymbol}` : 'بدون سقف',
            branchId
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', cleanLimit ? `تم ضبط سقف الصرف اليومي للفرع إلى ${cleanLimit.toLocaleString('en-US')} ${state.settings.currencySymbol}.` : 'تم إلغاء سقف الصرف اليومي للفرع.');
    return { ok: true };
  };

  // --- Warehouse Stocktake Reconciliation & Instant Admin Alerts ---
  const saveStocktakeReport = (input: {
    date: string;
    warehouseId: string;
    itemGroupFilter?: string;
    lines: StocktakeLine[];
    notes?: string;
  }) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    if (!input.warehouseId) return { ok: false, error: 'يرجى اختيار المخزن.' };
    if (!input.lines || input.lines.length === 0) {
      return { ok: false, error: 'لا توجد أصناف في كشف المطابقة.' };
    }
    const wh = state.warehouses.find((w) => w.id === input.warehouseId);
    if (!wh) return { ok: false, error: 'المخزن غير موجود.' };
    const br = state.branches.find((b) => b.id === wh.branchId);
    const existing = state.stocktakeReports || [];
    const reportNumber = generateNextStocktakeNumber(existing, input.date);
    const summary = summarizeStocktakeLines(input.lines);
    const nowIso = new Date().toISOString();

    const report: StocktakeReport = {
      id: makeId('stk'),
      reportNumber,
      date: input.date,
      branchId: wh.branchId,
      branchName: br?.name || wh.branchId,
      warehouseId: wh.id,
      warehouseName: wh.name,
      itemGroupFilter: input.itemGroupFilter || undefined,
      lines: input.lines,
      ...summary,
      status: 'saved',
      notes: input.notes?.trim() || undefined,
      createdByUserId: currentUser.id,
      createdByName: currentUser.fullName,
      createdAt: nowIso,
    };

    // IMPORTANT: Book stock quantities are NOT altered here — only upon System Admin approval/settlement!
    setState((prev) => ({
      ...prev,
      stocktakeReports: [report, ...(prev.stocktakeReports || [])],
      auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'محضر مطابقة وجرد مخزن',
          report.id,
          report.reportNumber,
          null,
          summary.hasDiscrepancy
            ? `المخزن: ${wh.name} | نواقص: ${summary.shortageCount} | زوائد: ${summary.surplusCount} | صافي الفارق: ${summary.netVarianceValue}`
            : `المخزن: ${wh.name} | مطابق بالكامل (${summary.matchedCount} صنف)`,
          wh.branchId,
          undefined,
          { targetNav: 'inventory', targetTab: 'stocktake', targetRecordId: report.id }
        ),
        ...prev.auditLogs,
      ],
    }));

    if (summary.hasDiscrepancy) {
      pushToast(
        'warning',
        `تم حفظ محضر المطابقة ${reportNumber} (${summary.affectedCount} صنف بفوارق). تم تنبيه مدير النظام ولن تُعدّل الكميات الدفترية إلا بعد اعتماده.`
      );
    } else {
      pushToast('success', `تم حفظ محضر المطابقة ${reportNumber} — المخزن مطابق بالكامل.`);
    }
    return { ok: true, report };
  };

  const notifyAdminStocktake = (reportId: string) => {
    if (!currentUser) return { ok: false, error: 'غير مصرح.' };
    const report = (state.stocktakeReports || []).find((r) => r.id === reportId);
    if (!report) return { ok: false, error: 'المحضر غير موجود.' };
    if (report.status === 'settled' || report.status === 'rejected') {
      return { ok: false, error: 'لا يمكن إرسال تنبيه لمحضر منتهٍ (معتمد أو مرفوض).' };
    }
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      stocktakeReports: (prev.stocktakeReports || []).map((r) =>
        r.id === reportId
          ? { ...r, status: 'sent_to_admin', adminNotifiedAt: nowIso, adminDismissedAlert: false }
          : r
      ),
      auditLogs: [
        makeAudit(
          currentUser,
          'override',
          'إرسال تنبيه نواقص/زوائد للمدير',
          report.id,
          report.reportNumber,
          null,
          `فرع ${report.branchName} أرسل محضر جرد (${report.affectedCount} أصناف متأثرة — صافي الفارق: ${report.netVarianceValue})`,
          report.branchId,
          undefined,
          { targetNav: 'inventory', targetTab: 'stocktake', targetRecordId: report.id }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم إرسال إشعار فوري وعاجل لمدير النظام بالمحضر ${report.reportNumber}.`);
    return { ok: true };
  };

  const approveAndSettleStocktake = (reportId: string, settlementNotes?: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'اعتماد وتسوية فوارق المخزن مسموح لمدير النظام فقط.' };
    }
    const report = (state.stocktakeReports || []).find((r) => r.id === reportId);
    if (!report) return { ok: false, error: 'المحضر غير موجود.' };
    if (report.status === 'settled') {
      return { ok: false, error: 'تم اعتماد وتصفية هذا المحضر مسبقاً.' };
    }
    if (report.status === 'rejected') {
      return { ok: false, error: 'لا يمكن اعتماد محضر مرفوض؛ يرجى إنشاء كشف جرد جديد.' };
    }
    const diffLines = report.lines.filter((l) => l.status !== 'matched');
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const diffs: FieldChangeDiff[] = diffLines.map((l) => ({
      field: `${l.itemName} (${report.warehouseName})`,
      before: String(l.bookQty),
      after: `${l.actualQty} (${l.status === 'shortage' ? `ناقص ${l.shortageQty}` : `زائد ${l.surplusQty}`})`,
    }));

    setState((prev) => {
      const touchedItems: InventoryItem[] = [];
      const newLedgerEntries: ProductLedgerEntry[] = [];
      const nextItems = prev.items.map((itm) => {
        const line = diffLines.find((l) => l.itemId === itm.id);
        if (!line) return itm;
        const updatedItem: InventoryItem = {
          ...itm,
          stockByWarehouse: {
            ...itm.stockByWarehouse,
            [report.warehouseId]: line.actualQty,
          },
          syncFlag: 0 as const,
          updatedAt: nowIso,
        };
        touchedItems.push(updatedItem);
        newLedgerEntries.push(
          stampSyncMetadata(
            {
              id: makeId('led'),
              branchId: report.branchId,
              warehouseId: report.warehouseId,
              itemId: itm.id,
              itemName: itm.name,
              date: report.date || todayIso,
              movementType: 'adjustment',
              referenceNumber: report.reportNumber,
              qtyIn: line.surplusQty > 0 ? roundMoney(line.surplusQty) : 0,
              qtyOut: line.shortageQty > 0 ? roundMoney(line.shortageQty) : 0,
              balanceAfter: line.actualQty,
              notes: `تسوية جرد مخزن (${report.warehouseName})`,
              createdAt: nowIso,
            },
            { userId: ownerUid, branchId: report.branchId, nowIso }
          )
        );
        return updatedItem;
      });

      let nextOutbox = prev.syncOutbox;
      for (const ti of touchedItems) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: ti.id,
          globalId: ti.globalId || ti.id,
          payload: ti,
          userId: ownerUid,
          branchId: ti.branchId,
          nowIso,
        });
      }
      for (const le of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: le.id,
          globalId: le.globalId || le.id,
          payload: le,
          userId: ownerUid,
          branchId: le.branchId,
          nowIso,
        });
      }

      return {
        ...prev,
        items: nextItems,
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        stocktakeReports: (prev.stocktakeReports || []).map((r) =>
          r.id === reportId
            ? {
                ...r,
                status: 'settled',
                settledByUserId: currentUser.id,
                settledByName: currentUser.fullName,
                settledAt: nowIso,
                settlementNotes: settlementNotes?.trim() || undefined,
                adminDismissedAlert: true,
              }
            : r
        ),
        auditLogs: [
          makeAudit(
            currentUser,
            'override',
            'اعتماد وتصفية جرد مخزن',
            report.id,
            report.reportNumber,
            `نواقص: ${report.shortageCount} | زوائد: ${report.surplusCount}`,
            `تم تعديل الأرصدة الدفترية لعدد ${diffLines.length} أصناف في ${report.warehouseName}${settlementNotes ? ` — ${settlementNotes}` : ''}`,
            report.branchId,
            undefined,
            { fieldChanges: diffs, targetNav: 'inventory', targetTab: 'stocktake', targetRecordId: report.id }
          ),
          ...prev.auditLogs,
        ],
      };
    });
    pushToast('success', `تم اعتماد المحضر ${report.reportNumber} وتحديث كميات المخزن وتصفية الفوارق.`);
    return { ok: true };
  };

  const rejectStocktake = (reportId: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'رفض المحضر مسموح لمدير النظام فقط.' };
    }
    const report = (state.stocktakeReports || []).find((r) => r.id === reportId);
    if (!report) return { ok: false, error: 'المحضر غير موجود.' };
    if (report.status === 'settled') {
      return { ok: false, error: 'لا يمكن رفض محضر تم اعتماده وتصفيته مسبقاً.' };
    }
    const cleanReason = reason?.trim() || 'مرفوض — يُطلب إعادة الجرد';
    setState((prev) => ({
      ...prev,
      stocktakeReports: (prev.stocktakeReports || []).map((r) =>
        r.id === reportId
          ? {
              ...r,
              status: 'rejected',
              settledByUserId: currentUser.id,
              settledByName: currentUser.fullName,
              settledAt: new Date().toISOString(),
              settlementNotes: cleanReason,
              adminDismissedAlert: true,
            }
          : r
      ),
      auditLogs: [
        makeAudit(
          currentUser,
          'override',
          'رفض محضر جرد مخزن',
          report.id,
          report.reportNumber,
          report.status,
          cleanReason,
          report.branchId,
          undefined,
          { targetNav: 'inventory', targetTab: 'stocktake', targetRecordId: report.id }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('info', 'تم رفض محضر المطابقة دون تعديل كميات المخزن.');
    return { ok: true };
  };

  const deleteStocktakeReport = (reportId: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'حذف المحاضر مسموح لمدير النظام فقط.' };
    }
    const r = (state.stocktakeReports || []).find((x) => x.id === reportId);
    if (r?.status === 'settled') {
      return { ok: false, error: 'لا يمكن حذف محضر جرد معتمد ومصفّى.' };
    }
    setState((prev) => ({
      ...prev,
      stocktakeReports: (prev.stocktakeReports || []).filter((x) => x.id !== reportId),
    }));
    pushToast('info', 'تم حذف محضر المطابقة.');
    return { ok: true };
  };

  // --- Reminders & Notes ---
  const saveReminder = (input: Omit<ReminderNote, 'id' | 'branchId' | 'createdByName' | 'createdAt'> & { id?: string }) => {
    if (!currentUser || !input.title.trim()) return;
    const id = input.id || makeId('rmd');
    const record: ReminderNote = {
      ...input,
      id,
      branchId: workingBranchId,
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      reminders: input.id ? prev.reminders.map((r) => (r.id === id ? record : r)) : [record, ...prev.reminders],
    }));
    pushToast('success', 'تم حفظ التذكير.');
  };

  const toggleReminderDone = (id: string) => {
    setState((prev) => ({
      ...prev,
      reminders: prev.reminders.map((r) => (r.id === id ? { ...r, isDone: !r.isDone } : r)),
    }));
  };

  const deleteReminder = (id: string) => {
    setState((prev) => ({ ...prev, reminders: prev.reminders.filter((r) => r.id !== id) }));
    pushToast('info', 'تم حذف التذكير.');
  };

  // --- Commercial Network (الشبكة التجارية) ---
  const saveNetworkPartner = (input: Omit<TradeNetworkPartner, 'id' | 'branchId' | 'networkCode' | 'createdAt'> & { id?: string; networkCode?: string }) => {
    if (!currentUser || !input.partnerName.trim()) return;
    const id = input.id || makeId('net');
    const networkCode = input.networkCode || `NET-ALK-${Math.floor(1000 + Math.random() * 9000)}`;
    const record: TradeNetworkPartner = {
      ...input,
      id,
      branchId: workingBranchId,
      networkCode,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      networkPartners: input.id
        ? prev.networkPartners.map((p) => (p.id === id ? record : p))
        : [record, ...prev.networkPartners],
      auditLogs: [
        makeAudit(currentUser, input.id ? 'update' : 'create', 'الشبكة التجارية', id, networkCode, null, `${record.partnerName} | سقف: ${record.creditCeiling}`, workingBranchId),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ الشريك "${record.partnerName}" في الشبكة التجارية.`);
  };

  const deleteNetworkPartner = (id: string) => {
    if (!currentUser) return;
    setState((prev) => ({ ...prev, networkPartners: prev.networkPartners.filter((p) => p.id !== id) }));
    pushToast('info', 'تمت إزالة الشريك من الشبكة التجارية.');
  };

  // --- Settings & Backup ---
  const updateSettings = (partial: Partial<AppSettings>) => {
    const keys = Object.keys(partial);
    const isPersonalUiPrefOnly =
      keys.length > 0 && keys.every((k) => k === 'theme' || k === 'fontSize' || k === 'uiDensity' || k === 'cardRadius');
    if (currentUser && !isPersonalUiPrefOnly && !hasPermission(currentUser, 'canManageSettings')) {
      pushToast('error', 'لا تملك صلاحية تعديل إعدادات النظام العامة.');
      return;
    }
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...partial },
    }));
  };

  // --- Main Warehouse Entries (Inbound & Branch Dispatches) ---
  const createWarehouseEntry: StoreContextValue['createWarehouseEntry'] = (input) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    if (!input.lines || input.lines.length === 0) {
      return { ok: false, error: 'أضف صنفاً واحداً على الأقل قبل حفظ السند.' };
    }
    const targetWh = state.warehouses.find((w) => w.id === input.targetWarehouseId);
    if (!targetWh) return { ok: false, error: 'يرجى اختيار المخزن المستلم.' };
    if (!hasBranchPermission(currentUser, targetWh.branchId, 'canManageWarehouses')) {
      return { ok: false, error: 'لا تملك صلاحية إدارة السندات المخزنية في هذا الفرع.' };
    }

    const builtLines: WarehouseEntryLine[] = [];
    for (const raw of input.lines) {
      const qty = Number(raw.quantity);
      const unitCost = roundMoney(Number(raw.unitCost));
      if (!Number.isFinite(qty) || qty <= 0) {
        return { ok: false, error: 'يجب أن تكون الكمية أكبر من صفر لجميع الأصناف.' };
      }
      const srcItem = state.items.find((i) => i.id === raw.itemId);
      if (!srcItem) return { ok: false, error: 'أحد الأصناف المختارة غير موجود.' };

      if (input.kind === 'branch_dispatch') {
        if (!input.sourceWarehouseId) {
          return { ok: false, error: 'يرجى تحديد المخزن المُصدِّر.' };
        }
        const avail = srcItem.stockByWarehouse[input.sourceWarehouseId] ?? 0;
        if (qty > avail) {
          return {
            ok: false,
            error: `الرصيد غير كافٍ للصنف "${srcItem.name}" في المخزن المصدر (المتوفر: ${avail} ${srcItem.unit}).`,
          };
        }
      }

      builtLines.push({
        id: makeId('wel'),
        itemId: srcItem.id,
        itemCode: srcItem.code,
        itemName: srcItem.name,
        unit: srcItem.unit,
        itemType: srcItem.itemType,
        quantity: qty,
        unitCost: Number.isFinite(unitCost) && unitCost >= 0 ? unitCost : srcItem.costPrice,
        sellPrice: srcItem.sellPrice,
        lineTotal: roundMoney(qty * (Number.isFinite(unitCost) && unitCost >= 0 ? unitCost : srcItem.costPrice)),
        batchNumber: raw.batchNumber?.trim() || undefined,
        expiryDate: raw.expiryDate?.trim() || srcItem.expiryDate,
      });
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const prefix =
      input.kind === 'branch_dispatch'
        ? 'DSP'
        : input.kind === 'opening_balance'
        ? 'OPN'
        : input.kind === 'adjustment_in'
        ? 'ADJ'
        : 'IN';
    const targetBrObj = state.branches.find((b) => b.id === targetWh.branchId) ?? null;
    const targetBrIndex = Math.max(1, state.branches.findIndex((b) => b.id === targetWh.branchId) + 1);
    const entryNumber = buildBranchScopedSequenceNumber({
      prefix,
      branch: targetBrObj,
      branchIndex: targetBrIndex,
      datePart: input.date.slice(0, 4),
      existingNumbers: state.warehouseEntries.map((e) => e.entryNumber),
      padLength: 3,
    });
    const totalQuantity = roundMoney(builtLines.reduce((s, l) => s + l.quantity, 0));
    const totalValue = roundMoney(builtLines.reduce((s, l) => s + l.lineTotal, 0));
    const shouldReceiveNow =
      input.kind !== 'branch_dispatch' || Boolean(input.receiveImmediately) || state.settings.autoApproveTransfers;

    const entry: WarehouseEntry = {
      id: makeId('we'),
      entryNumber,
      kind: input.kind,
      status: shouldReceiveNow ? 'posted' : 'in_transit',
      date: input.date,
      sourceName: input.sourceName.trim() || 'المصدر / المخزن المُرسِل',
      sourceBranchId: input.sourceBranchId,
      sourceWarehouseId: input.sourceWarehouseId,
      targetBranchId: targetWh.branchId,
      targetWarehouseId: targetWh.id,
      referenceDoc: input.referenceDoc?.trim() || undefined,
      driverName: input.driverName?.trim() || undefined,
      driverPhone: input.driverPhone?.trim() || undefined,
      lines: builtLines,
      totalQuantity,
      totalValue,
      notes: input.notes?.trim() || undefined,
      createdByUserId: currentUser.id,
      createdByName: currentUser.fullName,
      receivedByName: shouldReceiveNow ? currentUser.fullName : undefined,
      receivedAt: shouldReceiveNow ? nowIso : undefined,
      createdAt: nowIso,
    };

    setState((prev) => {
      const nextItems = prev.items.map((it) => ({
        ...it,
        stockByWarehouse: { ...it.stockByWarehouse },
      }));
      const touchedItemOps = new Map<string, { item: InventoryItem; op: 'INSERT' | 'UPDATE' }>();
      const newLedgerEntries: ProductLedgerEntry[] = [];

      for (const line of builtLines) {
        if (input.kind === 'branch_dispatch' && input.sourceWarehouseId) {
          const srcIdx = nextItems.findIndex((i) => i.id === line.itemId);
          if (srcIdx >= 0) {
            const cur = nextItems[srcIdx].stockByWarehouse[input.sourceWarehouseId] ?? 0;
            const nextQty = roundMoney(Math.max(0, cur - line.quantity));
            nextItems[srcIdx].stockByWarehouse[input.sourceWarehouseId] = nextQty;
            nextItems[srcIdx].syncFlag = 0;
            nextItems[srcIdx].updatedAt = nowIso;
            touchedItemOps.set(nextItems[srcIdx].id, { item: nextItems[srcIdx], op: 'UPDATE' });
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: nextItems[srcIdx].branchId,
                  warehouseId: input.sourceWarehouseId,
                  itemId: nextItems[srcIdx].id,
                  itemName: nextItems[srcIdx].name,
                  date: input.date,
                  movementType: 'transfer_out',
                  referenceNumber: entryNumber,
                  qtyIn: 0,
                  qtyOut: roundMoney(line.quantity),
                  balanceAfter: nextQty,
                  notes: `صرف توريد مخزني إلى ${targetWh.name}`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: nextItems[srcIdx].branchId, nowIso }
              )
            );
          }
        }

        if (shouldReceiveNow) {
          let dstIdx = nextItems.findIndex(
            (i) => i.branchId === targetWh.branchId && (i.id === line.itemId || i.code === line.itemCode)
          );
          if (dstIdx >= 0) {
            const cur = nextItems[dstIdx].stockByWarehouse[targetWh.id] ?? 0;
            const nextQty = roundMoney(cur + line.quantity);
            nextItems[dstIdx].stockByWarehouse[targetWh.id] = nextQty;
            if (input.kind !== 'branch_dispatch' && line.unitCost > 0) {
              nextItems[dstIdx].costPrice = line.unitCost;
            }
            if (line.expiryDate) {
              nextItems[dstIdx].expiryDate = line.expiryDate;
            }
            nextItems[dstIdx].syncFlag = 0;
            nextItems[dstIdx].updatedAt = nowIso;
            touchedItemOps.set(nextItems[dstIdx].id, {
              item: nextItems[dstIdx],
              op: touchedItemOps.get(nextItems[dstIdx].id)?.op || 'UPDATE',
            });
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: targetWh.branchId,
                  warehouseId: targetWh.id,
                  itemId: nextItems[dstIdx].id,
                  itemName: line.itemName,
                  date: input.date,
                  movementType: input.kind === 'branch_dispatch' ? 'transfer_in' : 'adjustment',
                  referenceNumber: entryNumber,
                  qtyIn: roundMoney(line.quantity),
                  qtyOut: 0,
                  balanceAfter: nextQty,
                  notes: `سند مخزني ${entryNumber} (${targetWh.name})`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: targetWh.branchId, nowIso }
              )
            );
          } else {
            const srcTemplate = prev.items.find((i) => i.id === line.itemId);
            const createdItem: InventoryItem = stampSyncMetadata(
              {
                id: makeId('itm'),
                code: line.itemCode,
                branchId: targetWh.branchId,
                name: line.itemName,
                activeIngredient: srcTemplate?.activeIngredient,
                unit: line.unit,
                itemType: line.itemType,
                costPrice: line.unitCost,
                sellPrice: line.sellPrice,
                minSellPrice: srcTemplate?.minSellPrice,
                reorderLevel: srcTemplate?.reorderLevel ?? 10,
                expiryDate: line.expiryDate,
                specialGroupId: null,
                stockByWarehouse: { [targetWh.id]: line.quantity },
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: targetWh.branchId, nowIso }
            );
            nextItems.push(createdItem);
            touchedItemOps.set(createdItem.id, { item: createdItem, op: 'INSERT' });
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: targetWh.branchId,
                  warehouseId: targetWh.id,
                  itemId: createdItem.id,
                  itemName: line.itemName,
                  date: input.date,
                  movementType: input.kind === 'branch_dispatch' ? 'transfer_in' : 'adjustment',
                  referenceNumber: entryNumber,
                  qtyIn: roundMoney(line.quantity),
                  qtyOut: 0,
                  balanceAfter: roundMoney(line.quantity),
                  notes: `سند مخزني ${entryNumber} (${targetWh.name})`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: targetWh.branchId, nowIso }
              )
            );
          }
        }
      }

      let nextOutbox = prev.syncOutbox;
      for (const { item, op } of touchedItemOps.values()) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: op,
          recordId: item.id,
          globalId: item.globalId || item.id,
          payload: item,
          userId: ownerUid,
          branchId: item.branchId,
          nowIso,
        });
      }
      for (const le of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: le.id,
          globalId: le.globalId || le.id,
          payload: le,
          userId: ownerUid,
          branchId: le.branchId,
          nowIso,
        });
      }

      const nextAccounts =
        input.kind === 'branch_dispatch'
          ? prev.accounts
          : prev.accounts.map((a) =>
              a.id === 'acc-104' ? { ...a, balance: roundMoney(a.balance + totalValue) } : a
            );

      const labelKind =
        input.kind === 'branch_dispatch'
          ? 'توريد من المخزن الرئيسي'
          : input.kind === 'opening_balance'
          ? 'رصيد افتتاحي مخزني'
          : input.kind === 'adjustment_in'
          ? 'تسوية جردية بالزيادة'
          : 'إذن إدخال مخزن رئيسي';

      const audit = makeAudit(
        currentUser,
        input.kind === 'branch_dispatch' ? 'transfer' : 'create',
        labelKind,
        entry.id,
        entry.entryNumber,
        null,
        `${builtLines.length} صنف (${totalQuantity} وحدة) | القيمة: ${totalValue.toLocaleString('en-US')} ${prev.settings.currencySymbol} | إلى: ${targetWh.name}`,
        targetWh.branchId
      );

      return {
        ...prev,
        items: nextItems,
        accounts: nextAccounts,
        warehouseEntries: [entry, ...prev.warehouseEntries],
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    pushToast(
      'success',
      input.kind === 'branch_dispatch'
        ? shouldReceiveNow
          ? `تم صرف واعتماد التوريد ${entryNumber} وإضافة الكميات إلى ${targetWh.name}.`
          : `تم إصدار إرسالية التوريد ${entryNumber} وهي الآن في الطريق إلى ${targetWh.name}.`
        : `تم حفظ إذن الإدخال ${entryNumber} وتحديث رصيد ${targetWh.name} بنجاح.`
    );
    return { ok: true, entry };
  };

  const receiveWarehouseEntry = (entryId: string) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    const entry = state.warehouseEntries.find((e) => e.id === entryId);
    if (!entry) return { ok: false, error: 'السند غير موجود.' };
    if (!hasBranchPermission(currentUser, entry.targetBranchId, 'canManageWarehouses')) {
      return { ok: false, error: 'لا تملك صلاحية استلام السندات المخزنية في هذا الفرع.' };
    }
    if (entry.status !== 'in_transit') return { ok: false, error: 'هذا السند معتمد أو ملغي مسبقاً.' };

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      const nextItems = prev.items.map((it) => ({
        ...it,
        stockByWarehouse: { ...it.stockByWarehouse },
      }));
      const touchedItemOps = new Map<string, { item: InventoryItem; op: 'INSERT' | 'UPDATE' }>();
      const newLedgerEntries: ProductLedgerEntry[] = [];

      for (const line of entry.lines) {
        const dstIdx = nextItems.findIndex(
          (i) => i.branchId === entry.targetBranchId && (i.id === line.itemId || i.code === line.itemCode)
        );
        if (dstIdx >= 0) {
          const cur = nextItems[dstIdx].stockByWarehouse[entry.targetWarehouseId] ?? 0;
          const nextQty = roundMoney(cur + line.quantity);
          nextItems[dstIdx].stockByWarehouse[entry.targetWarehouseId] = nextQty;
          if (line.expiryDate) nextItems[dstIdx].expiryDate = line.expiryDate;
          nextItems[dstIdx].syncFlag = 0;
          nextItems[dstIdx].updatedAt = nowIso;
          touchedItemOps.set(nextItems[dstIdx].id, {
            item: nextItems[dstIdx],
            op: touchedItemOps.get(nextItems[dstIdx].id)?.op || 'UPDATE',
          });
          newLedgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: entry.targetBranchId,
                warehouseId: entry.targetWarehouseId,
                itemId: nextItems[dstIdx].id,
                itemName: line.itemName,
                date: todayIso,
                movementType: 'transfer_in',
                referenceNumber: entry.entryNumber,
                qtyIn: roundMoney(line.quantity),
                qtyOut: 0,
                balanceAfter: nextQty,
                notes: `استلام توريد مخزني ${entry.entryNumber}`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: entry.targetBranchId, nowIso }
            )
          );
        } else {
          const srcTemplate = prev.items.find((i) => i.id === line.itemId);
          const createdItem: InventoryItem = stampSyncMetadata(
            {
              id: makeId('itm'),
              code: line.itemCode,
              branchId: entry.targetBranchId,
              name: line.itemName,
              activeIngredient: srcTemplate?.activeIngredient,
              unit: line.unit,
              itemType: line.itemType,
              costPrice: line.unitCost,
              sellPrice: line.sellPrice,
              minSellPrice: srcTemplate?.minSellPrice,
              reorderLevel: srcTemplate?.reorderLevel ?? 10,
              expiryDate: line.expiryDate,
              specialGroupId: null,
              stockByWarehouse: { [entry.targetWarehouseId]: line.quantity },
              createdAt: nowIso,
            },
            { userId: ownerUid, branchId: entry.targetBranchId, nowIso }
          );
          nextItems.push(createdItem);
          touchedItemOps.set(createdItem.id, { item: createdItem, op: 'INSERT' });
          newLedgerEntries.push(
            stampSyncMetadata(
              {
                id: makeId('led'),
                branchId: entry.targetBranchId,
                warehouseId: entry.targetWarehouseId,
                itemId: createdItem.id,
                itemName: line.itemName,
                date: todayIso,
                movementType: 'transfer_in',
                referenceNumber: entry.entryNumber,
                qtyIn: roundMoney(line.quantity),
                qtyOut: 0,
                balanceAfter: roundMoney(line.quantity),
                notes: `استلام توريد مخزني ${entry.entryNumber}`,
                createdAt: nowIso,
              },
              { userId: ownerUid, branchId: entry.targetBranchId, nowIso }
            )
          );
        }
      }

      let nextOutbox = prev.syncOutbox;
      for (const { item, op } of touchedItemOps.values()) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: op,
          recordId: item.id,
          globalId: item.globalId || item.id,
          payload: item,
          userId: ownerUid,
          branchId: item.branchId,
          nowIso,
        });
      }
      for (const le of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: le.id,
          globalId: le.globalId || le.id,
          payload: le,
          userId: ownerUid,
          branchId: le.branchId,
          nowIso,
        });
      }

      const audit = makeAudit(
        currentUser,
        'receive',
        'استلام توريد مخزن رئيسي',
        entry.id,
        entry.entryNumber,
        'في الطريق',
        `تم الاستلام وإضافة ${entry.totalQuantity} وحدة إلى المخزن المستلم`,
        entry.targetBranchId
      );
      return {
        ...prev,
        items: nextItems,
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        warehouseEntries: prev.warehouseEntries.map((e) =>
          e.id === entryId
            ? {
                ...e,
                status: 'posted',
                receivedByName: currentUser.fullName,
                receivedAt: nowIso,
              }
            : e
        ),
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    pushToast('success', `تم تأكيد استلام التوريد ${entry.entryNumber} وإضافة الكميات للمخزون.`);
    return { ok: true };
  };

  const deleteWarehouseEntry = (entryId: string) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    const entry = state.warehouseEntries.find((e) => e.id === entryId);
    if (!entry) return { ok: false, error: 'السند غير موجود.' };
    if (!hasBranchPermission(currentUser, entry.targetBranchId, 'canManageWarehouses')) {
      return { ok: false, error: 'لا تملك صلاحية حذف السندات المخزنية في هذا الفرع.' };
    }

    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      const nextItems = prev.items.map((it) => ({
        ...it,
        stockByWarehouse: { ...it.stockByWarehouse },
      }));
      const touchedItems = new Map<string, InventoryItem>();
      const newLedgerEntries: ProductLedgerEntry[] = [];

      for (const line of entry.lines) {
        if (entry.status === 'posted') {
          const dstIdx = nextItems.findIndex(
            (i) => i.branchId === entry.targetBranchId && (i.id === line.itemId || i.code === line.itemCode)
          );
          if (dstIdx >= 0) {
            const cur = nextItems[dstIdx].stockByWarehouse[entry.targetWarehouseId] ?? 0;
            const nextQty = roundMoney(Math.max(0, cur - line.quantity));
            nextItems[dstIdx].stockByWarehouse[entry.targetWarehouseId] = nextQty;
            nextItems[dstIdx].syncFlag = 0;
            nextItems[dstIdx].updatedAt = nowIso;
            touchedItems.set(nextItems[dstIdx].id, nextItems[dstIdx]);
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: entry.targetBranchId,
                  warehouseId: entry.targetWarehouseId,
                  itemId: nextItems[dstIdx].id,
                  itemName: line.itemName,
                  date: todayIso,
                  movementType: 'adjustment',
                  referenceNumber: `${entry.entryNumber}-REV`,
                  qtyIn: 0,
                  qtyOut: roundMoney(line.quantity),
                  balanceAfter: nextQty,
                  notes: `عكس حذف السند المخزني ${entry.entryNumber}`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: entry.targetBranchId, nowIso }
              )
            );
          }
        }
        if (entry.kind === 'branch_dispatch' && entry.sourceWarehouseId) {
          const srcIdx = nextItems.findIndex((i) => i.id === line.itemId);
          if (srcIdx >= 0) {
            const cur = nextItems[srcIdx].stockByWarehouse[entry.sourceWarehouseId] ?? 0;
            const nextQty = roundMoney(cur + line.quantity);
            nextItems[srcIdx].stockByWarehouse[entry.sourceWarehouseId] = nextQty;
            nextItems[srcIdx].syncFlag = 0;
            nextItems[srcIdx].updatedAt = nowIso;
            touchedItems.set(nextItems[srcIdx].id, nextItems[srcIdx]);
            newLedgerEntries.push(
              stampSyncMetadata(
                {
                  id: makeId('led'),
                  branchId: nextItems[srcIdx].branchId,
                  warehouseId: entry.sourceWarehouseId,
                  itemId: nextItems[srcIdx].id,
                  itemName: nextItems[srcIdx].name,
                  date: todayIso,
                  movementType: 'adjustment',
                  referenceNumber: `${entry.entryNumber}-REV`,
                  qtyIn: roundMoney(line.quantity),
                  qtyOut: 0,
                  balanceAfter: nextQty,
                  notes: `استرجاع كمية بعد إلغاء سند ${entry.entryNumber}`,
                  createdAt: nowIso,
                },
                { userId: ownerUid, branchId: nextItems[srcIdx].branchId, nowIso }
              )
            );
          }
        }
      }

      let nextOutbox = prev.syncOutbox;
      for (const item of touchedItems.values()) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'inventory_items',
          operation: 'UPDATE',
          recordId: item.id,
          globalId: item.globalId || item.id,
          payload: item,
          userId: ownerUid,
          branchId: item.branchId,
          nowIso,
        });
      }
      for (const le of newLedgerEntries) {
        nextOutbox = enqueueOutboxEntry(nextOutbox, {
          tableName: 'product_ledger',
          operation: 'INSERT',
          recordId: le.id,
          globalId: le.globalId || le.id,
          payload: le,
          userId: ownerUid,
          branchId: le.branchId,
          nowIso,
        });
      }

      const nextAccounts =
        entry.kind === 'branch_dispatch'
          ? prev.accounts
          : prev.accounts.map((a) =>
              a.id === 'acc-104' ? { ...a, balance: roundMoney(Math.max(0, a.balance - entry.totalValue)) } : a
            );

      const audit = makeAudit(
        currentUser,
        'delete',
        'إلغاء سند مخزني',
        entry.id,
        entry.entryNumber,
        `${entry.totalQuantity} وحدة (${entry.totalValue.toLocaleString('en-US')} ${prev.settings.currencySymbol})`,
        'تم الحذف وعكس الحركة المخزنية',
        entry.targetBranchId
      );

      return {
        ...prev,
        items: nextItems,
        accounts: nextAccounts,
        warehouseEntries: prev.warehouseEntries.filter((e) => e.id !== entryId),
        productLedger: [...newLedgerEntries, ...(prev.productLedger || [])],
        syncOutbox: nextOutbox,
        auditLogs: [audit, ...prev.auditLogs],
      };
    });

    pushToast('info', `تم حذف السند ${entry.entryNumber} وعكس أثره المخزني.`);
    return { ok: true };
  };

  const quickAddCustomerAtLocation: StoreContextValue['quickAddCustomerAtLocation'] = (input) => {
    if (!currentUser) return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    if (!hasBranchPermission(currentUser, workingBranchId, 'canCreate')) {
      return { ok: false, error: 'لا تملك صلاحية إضافة عملاء جدد في هذا الفرع.' };
    }
    const name = input.name.trim();
    if (!name) return { ok: false, error: 'يرجى إدخال اسم العميل أو المزرعة.' };
    const brId = workingBranchId;
    const region =
      state.regions.find((r) => r.id === input.regionId) ??
      state.regions.find((r) => r.branchId === brId) ??
      state.regions[0];
    const group =
      state.customerGroups.find((g) => g.branchId === brId) ?? state.customerGroups[0];
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const code = `C-${101 + state.customers.length}`;
    const newCus: Customer = stampSyncMetadata(
      {
        id: makeId('cus'),
        code,
        branchId: brId,
        name,
        phone: input.phone.trim() || '770000000',
        regionId: region?.id ?? '',
        groupId: group?.id ?? '',
        openingBalance: 0,
        balance: 0,
        lastPaymentDate: null,
        notes: input.notes?.trim() || 'تمت الإضافة مباشرة من خريطة جوجل',
        location: input.location,
        createdAt: nowIso,
      },
      { userId: ownerUid, branchId: brId, nowIso }
    );
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => {
        if (u.id !== currentUser.id || !u.restrictToAssignedCustomers) return u;
        return { ...u, assignedCustomerIds: Array.from(new Set([...(u.assignedCustomerIds || []), newCus.id])) };
      }),
      customers: [newCus, ...prev.customers],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customers',
        operation: 'INSERT',
        recordId: newCus.id,
        globalId: newCus.globalId!,
        payload: newCus,
        userId: ownerUid,
        branchId: brId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'عميل جديد (من الخريطة)',
          newCus.id,
          newCus.name,
          null,
          `إحداثيات: ${input.location.lat.toFixed(5)}, ${input.location.lng.toFixed(5)}`,
          brId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تمت إضافة العميل "${newCus.name}" وتثبيت موقعه مباشرة على الخريطة.`);
    return { ok: true, customer: newCus };
  };

  const restoreBackup: StoreContextValue['restoreBackup'] = (jsonText, options) => {
    try {
      const parsed = JSON.parse(jsonText) as AppState;
      if (!parsed || !Array.isArray(parsed.branches) || !Array.isArray(parsed.users) || !parsed.settings) {
        return { ok: false, error: 'ملف النسخة الاحتياطية غير صالح أو ناقص.' };
      }
      const nowIso = new Date().toISOString();
      const existingLogs = currentUser
        ? [
            makeAudit(
              currentUser,
              'restore',
              'نسخة احتياطية',
              'system',
              'استعادة قاعدة البيانات',
              null,
              `تمت الاستعادة (${parsed.invoices?.length ?? 0} فاتورة، ${parsed.customers?.length ?? 0} عميل)`,
              null
            ),
            ...(parsed.auditLogs || []),
          ]
        : parsed.auditLogs || [];
      const nextSettings = options?.markLicenseActivated
        ? {
            ...parsed.settings,
            syncConfig: {
              ...(parsed.settings.syncConfig || getDefaultSyncConfig(parsed.settings.companyEmail)),
              licenseLockedLocally: true,
              licenseActivatedViaImportAt: nowIso,
              masterKeyRequiredForAdminOverride: true,
              lastOrgFileImportAt: nowIso,
            },
          }
        : parsed.settings;
      setState({ ...parsed, settings: nextSettings, auditLogs: existingLogs });
      pushToast('success', 'تمت استعادة النسخة الاحتياطية بنجاح.');
      return { ok: true };
    } catch {
      return { ok: false, error: 'تعذّر قراءة ملف JSON. تأكد من صحة الملف.' };
    }
  };

  const importFullDatabaseAndLogin: StoreContextValue['importFullDatabaseAndLogin'] = ({
    stateJson,
    selectedBranchId,
    username,
    password,
    sourceLabel,
  }) => {
    try {
      const parsed = JSON.parse(stateJson) as AppState;
      if (!parsed || !Array.isArray(parsed.branches) || !Array.isArray(parsed.users) || !parsed.settings) {
        return { ok: false, error: 'ملف قاعدة البيانات غير صالح أو ناقص.' };
      }
      const auth = matchUserCredentials({
        users: parsed.users,
        branches: parsed.branches,
        username,
        password,
        selectedBranchId: selectedBranchId || 'auto',
      });
      if (!auth.ok) {
        return { ok: false, error: auth.error };
      }
      const matchedUser = auth.user;
      const branch = auth.branch;
      const targetBranchId = auth.targetBranchId;

      const auditEntry = makeAudit(
        matchedUser,
        'restore',
        'تحميل قاعدة بيانات',
        'system',
        parsed.settings.databaseName || parsed.settings.companyName || 'قاعدة بيانات',
        null,
        `تحميل قاعدة البيانات (${sourceLabel || 'Google Drive / ملف'}) والدخول إلى ${
          targetBranchId === 'all' ? 'جميع الفروع' : branch?.name || targetBranchId
        }`,
        targetBranchId === 'all' ? matchedUser.branchId : targetBranchId
      );

      const nowIso = new Date().toISOString();
      const baseSyncCfg =
        parsed.settings.syncConfig || getDefaultSyncConfig(parsed.settings.companyEmail);
      const isBranchDevice = matchedUser.role !== 'admin' || Boolean(baseSyncCfg.lockedBranchId);
      const effectiveLockedBranch =
        baseSyncCfg.lockedBranchId && parsed.branches.some((b) => b.id === baseSyncCfg.lockedBranchId)
          ? baseSyncCfg.lockedBranchId
          : isBranchDevice && targetBranchId !== 'all'
            ? targetBranchId
            : undefined;
      setState({
        ...parsed,
        settings: {
          ...parsed.settings,
          syncConfig: {
            ...baseSyncCfg,
            deviceRole: isBranchDevice ? 'branch_offline' : 'hq_admin',
            lockedBranchId: effectiveLockedBranch,
            licenseLockedLocally: true,
            licenseActivatedViaImportAt: baseSyncCfg.licenseActivatedViaImportAt || nowIso,
            masterKeyRequiredForAdminOverride: true,
            lastOrgFileImportAt: nowIso,
          },
        },
        auditLogs: [auditEntry, ...(parsed.auditLogs || [])],
      });
      setCurrentUserId(matchedUser.id);
      setActiveBranchIdState(effectiveLockedBranch || targetBranchId);
      setActiveNav('dashboard');
      try {
        localStorage.setItem(SESSION_KEY, matchedUser.id);
      } catch {
        // ignore
      }
      pushToast(
        'success',
        `تم تحميل قاعدة البيانات (${parsed.settings.companyName}) وتسجيل دخول ${matchedUser.fullName} بنجاح.`
      );
      return {
        ok: true,
        branchName: targetBranchId === 'all' ? 'جميع الفروع' : branch?.name,
        userFullName: matchedUser.fullName,
      };
    } catch {
      return { ok: false, error: 'تعذّر قراءة بيانات القاعدة المحمّلة.' };
    }
  };

  const assignCustomersToRegion: StoreContextValue['assignCustomersToRegion'] = (
    regionId,
    customerIds
  ) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageRegions')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة المناطق.' };
    }
    const region = state.regions.find((r) => r.id === regionId);
    if (!region) return { ok: false, error: 'المنطقة غير موجودة.' };
    const idSet = new Set(customerIds);
    const prevCount = state.customers.filter((c) => c.regionId === regionId).length;
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => {
        if (idSet.has(c.id)) return { ...c, regionId };
        if (c.regionId === regionId && !idSet.has(c.id)) return { ...c, regionId: '' };
        return c;
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'منطقة',
          region.id,
          region.name,
          `عدد العملاء سابقاً: ${prevCount}`,
          `عدد العملاء بعد التحديث: ${idSet.size}`,
          region.branchId,
          'تحديث ربط العملاء بالمنطقة',
          {
            fieldChanges: [
              { field: 'العملاء المرتبطون', before: String(prevCount), after: String(idSet.size) },
            ],
            targetNav: 'regions',
            targetRecordId: region.id,
          }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم حفظ ربط ${idSet.size} عميل بمنطقة "${region.name}".`);
    return { ok: true };
  };

  const closeOrCountCashbox: StoreContextValue['closeOrCountCashbox'] = (cashboxId, input) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageCashboxes')) {
      return { ok: false, error: 'ليست لديك صلاحية جرد أو إقفال الصندوق.' };
    }
    const cb = state.cashboxes.find((c) => c.id === cashboxId);
    if (!cb) return { ok: false, error: 'الصندوق غير موجود.' };
    const counted = roundMoney(input.countedBalance);
    const nextBalance = input.zeroOut ? 0 : cb.balance;
    const variance = roundMoney(counted - cb.balance);
    const currentMonth = todayIso.slice(0, 7);
    const diffs = computeFieldChanges(
      {
        counted: cb.countedBalance ?? cb.balance,
        lastClosedDate: cb.lastClosedDate || 'غير مقفل',
        lastClosedMonth: cb.lastClosedMonth || 'غير مقفل',
        balance: cb.balance,
      },
      {
        counted: input.zeroOut ? 0 : counted,
        lastClosedDate: input.closeDaily ? todayIso : cb.lastClosedDate || 'غير مقفل',
        lastClosedMonth: input.closeMonthly ? currentMonth : cb.lastClosedMonth || 'غير مقفل',
        balance: nextBalance,
      },
      {
        counted: 'الجرد الفعلي',
        lastClosedDate: 'آخر إقفال يومي',
        lastClosedMonth: 'آخر إقفال شهري',
        balance: 'الرصيد الدفتري',
      }
    );
    setState((prev) => ({
      ...prev,
      cashboxes: prev.cashboxes.map((c) =>
        c.id === cashboxId
          ? {
              ...c,
              balance: nextBalance,
              countedBalance: input.zeroOut ? 0 : counted,
              lastClosedDate: input.closeDaily ? todayIso : c.lastClosedDate,
              lastClosedMonth: input.closeMonthly ? currentMonth : c.lastClosedMonth,
              closingNotes: input.notes ?? c.closingNotes,
            }
          : c
      ),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'صندوق',
          cb.id,
          cb.name,
          `دفتري: ${cb.balance} | فعلي: ${cb.countedBalance ?? cb.balance}`,
          `دفتري: ${nextBalance} | فعلي: ${input.zeroOut ? 0 : counted} | الفرق: ${variance}`,
          cb.branchId,
          input.notes,
          { fieldChanges: diffs, targetNav: 'accounting', targetTab: 'cashboxes', targetRecordId: cb.id }
        ),
        ...prev.auditLogs,
      ],
    }));
    if (variance < 0 && !input.zeroOut) {
      pushToast('warning', `تم تسجيل جرد "${cb.name}" بوجود عجز قدره ${Math.abs(variance).toLocaleString('en-US')}.`);
    } else {
      pushToast('success', `تم حفظ جرد وإقفال "${cb.name}" بنجاح.`);
    }
    return { ok: true };
  };

  const saveOpeningBalanceCustomer: StoreContextValue['saveOpeningBalanceCustomer'] = (input) => {
    if (!currentUser || !hasBranchPermission(currentUser, workingBranchId, 'canManageOpeningBalances')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة الأرصدة الافتتاحية في هذا الفرع.' };
    }
    const cust = state.customers.find((c) => c.id === input.customerId);
    if (!cust) return { ok: false, error: 'العميل غير موجود.' };
    const newOpening = roundMoney(input.amount);
    const isTransfer =
      input.isLedgerTransfer === true ||
      (input.isLedgerTransfer === undefined && cust.accountOrigin === 'ledger_transfer');
    const originCheck = resolveOpeningBalanceByOrigin({
      accountOrigin: isTransfer ? 'ledger_transfer' : 'new_account',
      openingBalance: newOpening,
      ledgerBookRef: input.ledgerBookRef ?? cust.ledgerBookRef,
      requireRefWhenNonZero: false,
    });
    if (!originCheck.ok) {
      return { ok: false, error: originCheck.error };
    }
    const delta = roundMoney(newOpening - cust.openingBalance);
    const nextBalance = roundMoney(cust.balance + delta);
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedCust = stampSyncMetadata(
      {
        ...cust,
        accountOrigin: newOpening !== 0 ? ('ledger_transfer' as const) : isTransfer ? ('ledger_transfer' as const) : ('new_account' as const),
        ledgerBookRef: input.ledgerBookRef?.trim() || cust.ledgerBookRef,
        ledgerTransferDate: newOpening !== 0 ? input.date || todayIso : cust.ledgerTransferDate,
        currencyCode: input.currencyCode || cust.currencyCode,
        openingBalance: newOpening,
        balance: nextBalance,
      },
      { userId: ownerUid, branchId: cust.branchId, syncFlag: 0, nowIso }
    );
    const rec: OpeningBalanceRecord = {
      id: makeId('ob'),
      kind: 'customer',
      branchId: cust.branchId,
      date: input.date || todayIso,
      entityId: cust.id,
      entityName: cust.name,
      amount: newOpening,
      sourceKind: isTransfer ? 'ledger_transfer' : 'new_account',
      ledgerBookRef: input.ledgerBookRef?.trim() || cust.ledgerBookRef || undefined,
      currencyCode: input.currencyCode || cust.currencyCode || state.settings.currencySymbol,
      notes:
        input.notes?.trim() ||
        (isTransfer ? 'نقل رصيد حساب عميل من الدفاتر القديمة' : 'تصفير الرصيد الافتتاحي'),
      createdByName: currentUser.fullName,
      createdAt: nowIso,
    };
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) => (c.id === cust.id ? updatedCust : c)),
      openingBalances: [rec, ...prev.openingBalances],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'customers',
        operation: 'UPDATE',
        recordId: updatedCust.id,
        globalId: updatedCust.globalId!,
        payload: updatedCust,
        userId: ownerUid,
        branchId: updatedCust.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'update',
          'رصيد افتتاحي عميل (نقل دفاتر)',
          cust.id,
          cust.name,
          `افتتاحي: ${cust.openingBalance} | رصيد: ${cust.balance}`,
          `افتتاحي: ${newOpening} | رصيد: ${nextBalance}${rec.ledgerBookRef ? ` | مرجع: ${rec.ledgerBookRef}` : ''}`,
          cust.branchId,
          input.notes,
          {
            fieldChanges: [
              { field: 'الرصيد الافتتاحي', before: String(cust.openingBalance), after: String(newOpening) },
              { field: 'الرصيد الحالي', before: String(cust.balance), after: String(nextBalance) },
            ],
            targetNav: 'accounting',
            targetTab: 'opening_balances',
            targetRecordId: rec.id,
          }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم اعتماد الرصيد الافتتاحي المرحّل من الدفاتر للعميل "${cust.name}".`);
    return { ok: true };
  };

  const saveOpeningBalanceCurrencyAccount: StoreContextValue['saveOpeningBalanceCurrencyAccount'] = (input) => {
    if (!currentUser || !hasBranchPermission(currentUser, workingBranchId, 'canManageOpeningBalances')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة الأرصدة الافتتاحية في هذا الفرع.' };
    }
    if (!input.accountName.trim()) {
      return { ok: false, error: 'يرجى إدخال اسم حساب العملة.' };
    }
    const amt = roundMoney(input.amount);
    const originCheck = resolveOpeningBalanceByOrigin({
      accountOrigin: input.isLedgerTransfer ? 'ledger_transfer' : 'new_account',
      openingBalance: amt,
      ledgerBookRef: input.ledgerBookRef,
      requireRefWhenNonZero: true,
    });
    if (!originCheck.ok) {
      return { ok: false, error: originCheck.error };
    }
    const targetBranchId = input.branchId || workingBranchId;
    const rec: OpeningBalanceRecord = {
      id: makeId('ob'),
      kind: 'currency_account',
      branchId: targetBranchId,
      date: input.date || todayIso,
      entityId: makeId('curacc'),
      entityName: `${input.accountName.trim()} (${input.currencyCode})`,
      amount: originCheck.effectiveOpeningBalance,
      sourceKind: originCheck.effectiveOrigin,
      ledgerBookRef: input.ledgerBookRef?.trim() || undefined,
      currencyCode: input.currencyCode,
      notes: input.notes?.trim() || 'نقل رصيد حساب عملة للفرع من الدفاتر القديمة',
      createdByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      openingBalances: [rec, ...prev.openingBalances],
      auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'رصيد افتتاحي حساب عملة فرع',
          rec.id,
          rec.entityName,
          null,
          `${rec.amount} ${rec.currencyCode}${rec.ledgerBookRef ? ` | مرجع: ${rec.ledgerBookRef}` : ''}`,
          targetBranchId
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم تسجيل حساب العملة "${rec.entityName}" كرصيد افتتاحي مرحّل من الدفاتر.`);
    return { ok: true };
  };

  const saveOpeningBalanceItem: StoreContextValue['saveOpeningBalanceItem'] = (input) => {
    if (!currentUser || !hasPermission(currentUser, 'canManageOpeningBalances')) {
      return { ok: false, error: 'ليست لديك صلاحية إدارة الأرصدة الافتتاحية.' };
    }
    const item = state.items.find((i) => i.id === input.itemId);
    const wh = state.warehouses.find((w) => w.id === input.warehouseId);
    if (!item || !wh) return { ok: false, error: 'الصنف أو المخزن غير موجود.' };
    const qty = Number(input.quantity) || 0;
    const cost = roundMoney(input.unitCost);
    if (qty <= 0) return { ok: false, error: 'يجب إدخال كمية أكبر من صفر.' };
    const prevQty = item.stockByWarehouse[wh.id] || 0;
    const nextQty = prevQty + qty;
    const totalVal = roundMoney(qty * cost);
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedItem = stampSyncMetadata(
      {
        ...item,
        costPrice: cost > 0 ? cost : item.costPrice,
        stockByWarehouse: { ...item.stockByWarehouse, [wh.id]: nextQty },
      },
      { userId: ownerUid, branchId: item.branchId, syncFlag: 0, nowIso }
    );
    const rec: OpeningBalanceRecord = {
      id: makeId('ob'),
      kind: 'item',
      branchId: wh.branchId,
      date: input.date || todayIso,
      entityId: item.id,
      entityName: item.name,
      warehouseId: wh.id,
      warehouseName: wh.name,
      quantity: qty,
      unitCost: cost,
      amount: totalVal,
      notes: input.notes?.trim() || 'رصيد افتتاحي للبضاعة',
      createdByName: currentUser.fullName,
      createdAt: nowIso,
    };
    setState((prev) => ({
      ...prev,
      items: prev.items.map((i) => (i.id === item.id ? updatedItem : i)),
      openingBalances: [rec, ...prev.openingBalances],
      syncOutbox: enqueueOutboxEntry(prev.syncOutbox, {
        tableName: 'inventory_items',
        operation: 'UPDATE',
        recordId: updatedItem.id,
        globalId: updatedItem.globalId!,
        payload: updatedItem,
        userId: ownerUid,
        branchId: updatedItem.branchId,
        nowIso,
      }),
      auditLogs: [
        makeAudit(
          currentUser,
          'create',
          'رصيد افتتاحي بضاعة',
          item.id,
          `${item.name} — ${wh.name}`,
          `الكمية: ${prevQty}`,
          `الكمية: ${nextQty} (+${qty} × ${cost})`,
          wh.branchId,
          input.notes,
          {
            fieldChanges: [
              { field: `مخزون ${wh.name}`, before: String(prevQty), after: String(nextQty) },
              { field: 'تكلفة الوحدة', before: String(item.costPrice), after: String(cost) },
            ],
            targetNav: 'accounting',
            targetTab: 'opening_balances',
            targetRecordId: rec.id,
          }
        ),
        ...prev.auditLogs,
      ],
    }));
    pushToast('success', `تم إضافة رصيد افتتاحي (${qty} ${item.unit}) للصنف "${item.name}".`);
    return { ok: true };
  };

  const deleteOpeningBalance: StoreContextValue['deleteOpeningBalance'] = (id) => {
    if (!currentUser || !hasPermission(currentUser, 'canDelete')) {
      return { ok: false, error: 'ليست لديك صلاحية الحذف.' };
    }
    setState((prev) => ({
      ...prev,
      openingBalances: prev.openingBalances.filter((r) => r.id !== id),
    }));
    pushToast('info', 'تم حذف سجل الرصيد الافتتاحي.');
    return { ok: true };
  };

  const saveTickerAnnouncement: StoreContextValue['saveTickerAnnouncement'] = (input) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'فقط مدير النظام يمكنه إدارة شريط الأخبار والتنبيهات.' };
    }
    if (!input.text.trim()) return { ok: false, error: 'أدخل نص التنبيه أولاً.' };
    if (input.id) {
      setState((prev) => ({
        ...prev,
        tickerAnnouncements: prev.tickerAnnouncements.map((t) =>
          t.id === input.id ? { ...t, text: input.text.trim(), level: input.level, branchId: input.branchId, isActive: input.isActive } : t
        ),
      }));
      pushToast('success', 'تم تحديث خبر الشريط.');
    } else {
      const created: TickerAnnouncement = {
        id: makeId('tck'),
        text: input.text.trim(),
        level: input.level,
        branchId: input.branchId,
        isActive: input.isActive,
        createdByName: currentUser.fullName,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        tickerAnnouncements: [created, ...prev.tickerAnnouncements],
      }));
      pushToast('success', 'تم نشر التنبيه في الشريط العلوي.');
    }
    return { ok: true };
  };

  const toggleTickerAnnouncement = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    setState((prev) => ({
      ...prev,
      tickerAnnouncements: prev.tickerAnnouncements.map((t) =>
        t.id === id ? { ...t, isActive: !t.isActive } : t
      ),
    }));
  };

  const deleteTickerAnnouncement = (id: string) => {
    if (!currentUser || currentUser.role !== 'admin') return;
    setState((prev) => ({
      ...prev,
      tickerAnnouncements: prev.tickerAnnouncements.filter((t) => t.id !== id),
    }));
    pushToast('info', 'تم حذف الخبر من الشريط.');
  };

  const logCustomerMessage: StoreContextValue['logCustomerMessage'] = (input) => {
    if (!currentUser) return;
    const entry: CustomerMessageLog = {
      id: makeId('msg'),
      branchId: workingBranchId,
      customerId: input.customerId,
      customerName: input.customerName,
      phone: input.phone,
      channel: input.channel,
      mode: input.mode,
      body: input.body,
      createdAt: new Date().toISOString(),
      sentByName: currentUser.fullName,
    };
    setState((prev) => ({
      ...prev,
      messageLogs: [entry, ...prev.messageLogs],
    }));
  };

  const resetDemoData = () => {
    const fresh = createCleanInitialState();
    setState(fresh);
    setCurrentUserId('usr-admin');
    setActiveBranchIdState('all');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      localStorage.setItem(SESSION_KEY, 'usr-admin');
    } catch {
      // ignore
    }
    pushToast('info', 'تم تصفير قاعدة البيانات بنجاح (خالية من البيانات التجريبية — حساب مدير النظام فقط).');
  };

  // ==================== OFFLINE-FIRST SYNC, DELTA MERGE & TAMPER ALERTS ====================

  const updateSyncConfig: StoreContextValue['updateSyncConfig'] = (partial) => {
    setState((prev) => {
      const current = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
      const next: OrganizationSyncConfig = {
        ...current,
        ...partial,
        orgSyncEmail:
          partial.orgSyncEmail !== undefined
            ? normalizeSyncEmail(partial.orgSyncEmail)
            : current.orgSyncEmail,
      };
      return {
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: next,
        },
      };
    });
    pushToast('success', 'تم حفظ إعدادات المزامنة والبريد الموحّد للمؤسسة.');
  };

  const updateBranchDocRange: StoreContextValue['updateBranchDocRange'] = (branchId, start, end) => {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end <= start) {
      return { ok: false, error: 'يجب أن يكون نطاق الأرقام صحيحاً (النهاية أكبر من البداية).' };
    }
    const overlap = state.branches.find((b, idx) => {
      if (b.id === branchId) return false;
      const r = getBranchNumberRange(b, idx);
      return start <= r.end && end >= r.start;
    });
    if (overlap) {
      return {
        ok: false,
        error: `النطاق (${start}–${end}) يتداخل مع نطاق فرع (${overlap.name}). اختر نطاقاً فريداً لكل فرع.`,
      };
    }
    const targetBr = state.branches.find((b) => b.id === branchId);
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);
    const updatedBr = targetBr
      ? stampSyncMetadata(
          { ...targetBr, docNumberRangeStart: Math.floor(start), docNumberRangeEnd: Math.floor(end) },
          { userId: ownerUid, branchId: targetBr.id, syncFlag: 0, nowIso }
        )
      : null;
    setState((prev) => ({
      ...prev,
      branches: prev.branches.map((b) =>
        b.id === branchId
          ? updatedBr || { ...b, docNumberRangeStart: Math.floor(start), docNumberRangeEnd: Math.floor(end) }
          : b
      ),
      syncOutbox: updatedBr
        ? enqueueOutboxEntry(prev.syncOutbox, {
            tableName: 'branches',
            operation: 'UPDATE',
            recordId: updatedBr.id,
            globalId: updatedBr.globalId!,
            payload: updatedBr,
            userId: ownerUid,
            branchId: updatedBr.id,
            nowIso,
          })
        : prev.syncOutbox,
    }));
    pushToast('success', `تم تحديث نطاق ترقيم المستندات (${start}–${end}).`);
    return { ok: true };
  };

  const exportOrganizationFile: StoreContextValue['exportOrganizationFile'] = ({
    orgSyncEmail,
    targetBranchId = 'all',
  }) => {
    const cleanEmail = normalizeSyncEmail(orgSyncEmail);
    if (!isValidEmail(cleanEmail)) {
      return { ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح لربط المؤسسة وجميع الفروع.' };
    }
    const nowIso = new Date().toISOString();
    const actorName = currentUser?.fullName || 'مدير النظام';
    const pkg = buildOrganizationSetupPackage({
      state,
      exportedBy: actorName,
      orgSyncEmail: cleanEmail,
      targetBranchId,
      nowIso,
    });
    const json = JSON.stringify(pkg, null, 2);
    const brObj =
      targetBranchId === 'all'
        ? null
        : state.branches.find((b) => b.id === targetBranchId) || null;
    const filename = buildTimestampedBackupFilename({
      dbSlug: state.settings.databaseName || state.settings.companyName || 'alkahlani_erp',
      branchCode: targetBranchId === 'all' ? 'ALL' : brObj?.code || targetBranchId,
      branchName: brObj?.name,
      kind: 'org_setup',
      date: nowIso,
    });

    setState((prev) => {
      const curCfg = prev.settings.syncConfig || getDefaultSyncConfig(cleanEmail);
      const logEntry = {
        id: makeId('sync'),
        direction: 'export_org' as const,
        timestamp: nowIso,
        actorName,
        branchId: targetBranchId,
        branchName:
          targetBranchId === 'all'
            ? 'جميع الفروع'
            : prev.branches.find((b) => b.id === targetBranchId)?.name || targetBranchId,
        orgSyncEmail: cleanEmail,
        newInvoicesCount: 0,
        skippedInvoicesCount: 0,
        newVouchersCount: 0,
        skippedVouchersCount: 0,
        newCustomersCount: pkg.customers.length,
        lateEditsDetectedCount: 0,
        packageChecksum: pkg.checksum,
        notes: `تصدير ملف المؤسسة (${pkg.branches.length} فرع / ${pkg.users.length} مستخدم)`,
      };
      return {
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: {
            ...curCfg,
            orgSyncEmail: cleanEmail,
            lastOrgFileExportAt: nowIso,
          },
        },
        syncHistory: [logEntry, ...(prev.syncHistory || [])],
      };
    });
    pushToast('success', `تم إنشاء ملف المؤسسة (${filename}) مختوماً ببصمة SHA-256.`);
    return { ok: true, pkg, json, filename };
  };

  const importOrganizationFile: StoreContextValue['importOrganizationFile'] = ({
    jsonText,
    selectedBranchId,
    username,
    password,
  }) => {
    const check = validateOrganizationSetupPackage(jsonText);
    if (!check.ok) return { ok: false, error: check.error };
    const { pkg } = check;
    const auth = matchUserCredentials({
      users: pkg.users,
      branches: pkg.branches,
      username,
      password,
      selectedBranchId: selectedBranchId || 'auto',
    });
    if (!auth.ok) {
      return { ok: false, error: auth.error };
    }
    const matchedUser = auth.user;
    const branch = auth.branch || pkg.branches.find((b) => b.id === selectedBranchId) || pkg.branches[0];
    if (!branch) return { ok: false, error: 'الفرع المختار غير موجود داخل ملف المؤسسة.' };

    const nowIso = new Date().toISOString();
    const isBranchDevice = matchedUser.role !== 'admin';

    setState((prev) => {
      const nextSyncCfg: OrganizationSyncConfig = {
        orgId: pkg.orgId,
        orgSyncEmail: normalizeSyncEmail(pkg.orgSyncEmail),
        deviceRole: isBranchDevice ? 'branch_offline' : 'hq_admin',
        lockedBranchId: isBranchDevice ? branch.id : undefined,
        lateEditMergePolicy: pkg.settings.syncConfig?.lateEditMergePolicy || 'freeze_for_review',
        licenseLockedLocally: true,
        licenseActivatedViaImportAt: nowIso,
        masterKeyRequiredForAdminOverride: true,
        lastOrgFileImportAt: nowIso,
      };
      const logEntry = {
        id: makeId('sync'),
        direction: 'import_org' as const,
        timestamp: nowIso,
        actorName: matchedUser.fullName,
        branchId: branch.id,
        branchName: branch.name,
        orgSyncEmail: pkg.orgSyncEmail,
        newInvoicesCount: 0,
        skippedInvoicesCount: 0,
        newVouchersCount: 0,
        skippedVouchersCount: 0,
        newCustomersCount: pkg.customers.length,
        lateEditsDetectedCount: 0,
        packageChecksum: pkg.checksum,
        notes: isBranchDevice
          ? `تفعيل فرع (${branch.name}) محلياً للعمل بدون إنترنت`
          : 'استيراد ملف المؤسسة على جهاز المدير العام',
      };
      return {
        ...prev,
        branches: pkg.branches,
        warehouses: pkg.warehouses,
        cashboxes: pkg.cashboxes,
        regions: pkg.regions,
        customerGroups: pkg.customerGroups,
        specialGroups: pkg.specialGroups,
        items: pkg.items,
        accounts: pkg.accounts,
        users: pkg.users,
        customers: pkg.customers,
        suppliers: pkg.suppliers,
        ownerConfig: { ...prev.ownerConfig, ...pkg.ownerConfig },
        settings: {
          ...prev.settings,
          ...pkg.settings,
          syncConfig: nextSyncCfg,
        },
        syncHistory: [logEntry, ...(prev.syncHistory || [])],
      };
    });

    setCurrentUserId(matchedUser.id);
    setActiveBranchIdState(isBranchDevice ? branch.id : 'all');
    setActiveNav('dashboard');
    try {
      localStorage.setItem(SESSION_KEY, matchedUser.id);
    } catch {
      // ignore
    }
    pushToast(
      'success',
      `تم تفعيل الفرع (${branch.name}) وربطه بالبريد الموحّد (${pkg.orgSyncEmail}) بنجاح — يعمل الآن بدون إنترنت!`
    );
    return { ok: true, branchName: branch.name, userFullName: matchedUser.fullName };
  };

  const exportBranchDeltaPackage: StoreContextValue['exportBranchDeltaPackage'] = (params) => {
    const branchId = params?.branchId || workingBranchId;
    const includeAllBranchRecords = Boolean(params?.includeAllBranchRecords);
    const nowIso = new Date().toISOString();
    const actorName = currentUser?.fullName || 'موظف الفرع';
    const res = buildDeltaPackage({
      state,
      branchId,
      exportedBy: actorName,
      includeAllBranchRecords,
      nowIso,
    });
    if (!res.ok) return { ok: false, error: res.error };

    const { pkg } = res;
    const exportedInvIds = new Set(pkg.invoices.map((i) => i.id));
    const exportedVchIds = new Set(pkg.vouchers.map((v) => v.id));
    const exportedEditIds = new Set(pkg.editsLog.map((e) => e.id));
    const filename = buildTimestampedBackupFilename({
      dbSlug: state.settings.databaseName || state.settings.companyName || 'alkahlani_erp',
      branchCode: pkg.branchCode,
      branchName: pkg.branchName,
      kind: 'branch_delta',
      date: nowIso,
    });

    setState((prev) => {
      const curCfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
      const logEntry = {
        id: makeId('sync'),
        direction: 'export_delta' as const,
        timestamp: nowIso,
        actorName,
        branchId: pkg.branchId,
        branchName: pkg.branchName,
        orgSyncEmail: pkg.orgSyncEmail,
        newInvoicesCount: pkg.invoices.length,
        skippedInvoicesCount: 0,
        newVouchersCount: pkg.vouchers.length,
        skippedVouchersCount: 0,
        newCustomersCount: pkg.customers.length,
        lateEditsDetectedCount: pkg.editsLog.length,
        packageChecksum: pkg.checksum,
        notes: `تصدير حزمة دلتا (${pkg.invoices.length} فاتورة، ${pkg.vouchers.length} سند، ${pkg.editsLog.length} سجل تعديل متأخر)`,
      };
      return {
        ...prev,
        invoices: prev.invoices.map((i) =>
          exportedInvIds.has(i.id)
            ? {
                ...i,
                uuid: ensureRecordUuid('inv', i),
                isSynced: true,
                syncedAt: i.syncedAt || nowIso,
                isModifiedAfterSync: false,
              }
            : i
        ),
        vouchers: prev.vouchers.map((v) =>
          exportedVchIds.has(v.id)
            ? {
                ...v,
                uuid: ensureRecordUuid('vch', v),
                isSynced: true,
                syncedAt: v.syncedAt || nowIso,
                isModifiedAfterSync: false,
              }
            : v
        ),
        pendingBranchEditsLog: (prev.pendingBranchEditsLog || []).filter(
          (e) => !exportedEditIds.has(e.id)
        ),
        settings: {
          ...prev.settings,
          syncConfig: {
            ...curCfg,
            lastDeltaExportAt: nowIso,
          },
        },
        syncHistory: [logEntry, ...(prev.syncHistory || [])],
      };
    });

    pushToast(
      'success',
      `تم تجهيز حزمة الفرع (${pkg.branchName}): ${pkg.invoices.length} فاتورة و ${pkg.vouchers.length} سند.`
    );
    return { ok: true, pkg, json: JSON.stringify(pkg, null, 2), filename };
  };

  const mergeDeltaPackageJson: StoreContextValue['mergeDeltaPackageJson'] = ({
    jsonText,
    policy,
    fileName,
  }) => {
    const validated = validateDeltaPackage(jsonText);
    if (!validated.ok) return { ok: false, error: validated.error };

    const mergedByName = currentUser?.fullName || 'مدير النظام';
    const nowIso = new Date().toISOString();
    const result = mergeDeltaPackageIntoState({
      hqState: state,
      delta: validated.pkg,
      mergedByName,
      policy,
      nowIso,
    });
    if (!result.ok) return { ok: false, error: result.error };

    const fileTs = validated.pkg.generatedAt || nowIso;
    const prevCfg = result.nextState.settings.syncConfig || getDefaultSyncConfig(state.settings.companyEmail);
    const updatedCursors = updateBranchSyncCursor({
      existingMap: prevCfg.branchLastSyncMap,
      pkg: validated.pkg,
      fileName:
        fileName ||
        buildTimestampedBackupFilename({
          dbSlug: state.settings.databaseName || state.settings.companyName,
          branchCode: validated.pkg.branchCode,
          kind: 'branch_delta',
          date: fileTs,
        }),
      fileTimestampIso: fileTs,
      mergedInvoices: result.summary.newInvoicesCount,
      mergedVouchers: result.summary.newVouchersCount,
    });

    setState({
      ...result.nextState,
      settings: {
        ...result.nextState.settings,
        syncConfig: {
          ...prevCfg,
          lastSyncAt: fileTs,
          branchLastSyncMap: updatedCursors,
          processedFileChecksums: appendProcessedChecksums(prevCfg.processedFileChecksums, [
            validated.pkg.checksum,
          ]),
        },
      },
    });
    if (result.newAlerts.length > 0) {
      pushToast(
        'warning',
        `⚠️ تم الدمج مع رصد ${result.newAlerts.length} تعديل/حذف متأخر بعد المزامنة! راجع الشريط الأمني الأحمر.`
      );
    } else {
      pushToast(
        'success',
        `تم دمج حزمة (${result.summary.branchName}): ${result.summary.newInvoicesCount} فاتورة جديدة، ${result.summary.newVouchersCount} سند جديد (تم تخطي ${result.summary.skippedInvoicesCount + result.summary.skippedVouchersCount} مكرر بالـ UUID).`
      );
    }
    return { ok: true, summary: result.summary, newAlerts: result.newAlerts };
  };

  const mergeDeltaBatchIncremental: StoreContextValue['mergeDeltaBatchIncremental'] = ({
    candidates,
    policy,
    folderKey,
    ignoreTimestampCursor,
  }) => {
    const actorName = currentUser?.fullName || 'مدير النظام';
    const effectivePolicy =
      policy || state.settings.syncConfig?.lateEditMergePolicy || 'freeze_for_review';
    const batchRes = runIncrementalBatchMerge({
      hqState: state,
      candidates,
      policy: effectivePolicy,
      actorName,
      folderKey,
      ignoreTimestampCursor,
    });

    if (batchRes.mergedFilesCount > 0) {
      setState(batchRes.nextState);
      if (batchRes.allNewAlerts.length > 0) {
        pushToast(
          'warning',
          `تم دمج ${batchRes.mergedFilesCount} ملف جديد مع رصد ${batchRes.allNewAlerts.length} تعديل/حذف متأخر بعد الرفع!`
        );
      } else {
        pushToast(
          'success',
          `تم دمج ${batchRes.mergedFilesCount} ملف جديد (${batchRes.totalNewInvoices} فاتورة، ${batchRes.totalNewVouchers} سند) وتجاهل ${batchRes.filterReport.skippedOlder.length + batchRes.filterReport.skippedDuplicate.length} ملف قديم/مكرر.`
        );
      }
    } else if (
      batchRes.filterReport.skippedOlder.length + batchRes.filterReport.skippedDuplicate.length >
      0
    ) {
      pushToast(
        'info',
        `جميع الملفات المفحوصة (${batchRes.filterReport.totalScanned}) تمت مزامنتها مسبقاً أو أقدم من آخر مزامنة.`
      );
    } else {
      pushToast('error', 'لم يُعثر على ملفات مزامنة صالحة (.alk-delta.json) للدمج.');
    }

    return batchRes;
  };

  const updateBranchDriveSubfolder: StoreContextValue['updateBranchDriveSubfolder'] = (
    branchId,
    folderUrl
  ) => {
    const br = state.branches.find((b) => b.id === branchId);
    if (!br) return;
    setState((prev) => {
      const cfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
      const map = { ...(cfg.branchLastSyncMap || {}) };
      const existing = map[branchId];
      map[branchId] = {
        branchId: br.id,
        branchCode: br.code,
        branchName: br.name,
        lastSyncAt: existing?.lastSyncAt || '',
        lastFileName: existing?.lastFileName,
        lastChecksum: existing?.lastChecksum,
        driveSubfolderUrl: folderUrl.trim(),
        totalMergedFiles: existing?.totalMergedFiles ?? 0,
        totalMergedInvoices: existing?.totalMergedInvoices ?? 0,
        totalMergedVouchers: existing?.totalMergedVouchers ?? 0,
      };
      return {
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: { ...cfg, branchLastSyncMap: map },
        },
      };
    });
    pushToast('success', `تم حفظ رابط مجلد Google Drive لفرع «${br.name}».`);
  };

  const resetBranchSyncCursor: StoreContextValue['resetBranchSyncCursor'] = (branchId) => {
    const br = state.branches.find((b) => b.id === branchId);
    setState((prev) => {
      const cfg = prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail);
      const map = { ...(cfg.branchLastSyncMap || {}) };
      if (map[branchId]) {
        map[branchId] = {
          ...map[branchId],
          lastSyncAt: '',
          lastFileName: undefined,
          lastChecksum: undefined,
        };
      }
      return {
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: {
            ...cfg,
            branchLastSyncMap: map,
            processedFileChecksums: [],
          },
        },
      };
    });
    pushToast('info', `تمت إعادة ضبط مؤشر آخر مزامنة لفرع «${br?.name || branchId}» — سيبقى منع التكرار بالـ UUID فعالاً.`);
  };

  const resolveLateModAlert: StoreContextValue['resolveLateModAlert'] = ({
    alertId,
    decision,
    reviewNote,
  }) => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'فقط المدير العام يملك صلاحية اعتماد أو استرجاع التعديلات المتأخرة.' };
    }
    const alert = (state.lateModAlerts || []).find((a) => a.id === alertId);
    if (!alert) return { ok: false, error: 'التنبيه غير موجود.' };
    const nowIso = getTrustedIsoTimestamp();
    const ownerUid = resolveOwnerUserId(state);

    setState((prev) => {
      let invoices = prev.invoices;
      let vouchers = prev.vouchers;
      let customers = prev.customers;
      let suppliers = prev.suppliers;
      let cashboxes = prev.cashboxes;
      let items = prev.items.map((it) => ({ ...it, stockByWarehouse: { ...it.stockByWarehouse } }));
      let nextOutbox = prev.syncOutbox;

      const touchedItemIds = new Set<string>();
      const touchedCustomerIds = new Set<string>();
      const touchedSupplierIds = new Set<string>();
      const touchedCashboxIds = new Set<string>();
      const stockSign = (type: Invoice['type']) =>
        type === 'sale' || type === 'purchase_return' ? -1 : 1;

      const applyInvoiceStockDelta = (
        whId: string,
        lines: Invoice['lines'],
        invType: Invoice['type'],
        multiplier: 1 | -1
      ) => {
        const dir = stockSign(invType) * multiplier;
        for (const ln of lines) {
          const itemIdx = items.findIndex((it) => it.id === ln.itemId);
          if (itemIdx >= 0) {
            const qty = roundMoney(ln.quantityInBaseUnit || ln.quantity);
            const cur = items[itemIdx].stockByWarehouse[whId] ?? 0;
            items[itemIdx].stockByWarehouse[whId] = roundMoney(Math.max(0, cur + dir * qty));
            items[itemIdx].syncFlag = 0;
            items[itemIdx].updatedAt = nowIso;
            touchedItemIds.add(items[itemIdx].id);
          }
        }
      };

      const applyInvoiceFinanceDelta = (inv: Invoice, signedDelta: number) => {
        if (signedDelta === 0) return;
        const isCredit = inv.paymentMethod === 'credit';
        const isSaleSide = inv.type === 'sale' || inv.type === 'sale_return';
        const isReturn = inv.type === 'sale_return' || inv.type === 'purchase_return';
        const sign = isReturn ? -1 : 1;
        if (isCredit) {
          if (isSaleSide && inv.partyId !== 'cash_customer') {
            customers = customers.map((c) => {
              if (c.id !== inv.partyId) return c;
              touchedCustomerIds.add(c.id);
              return { ...c, balance: roundMoney(c.balance + sign * signedDelta), syncFlag: 0 as const, updatedAt: nowIso };
            });
          } else if (!isSaleSide) {
            suppliers = suppliers.map((s) => {
              if (s.id !== inv.partyId) return s;
              touchedSupplierIds.add(s.id);
              return { ...s, balance: roundMoney(s.balance + sign * signedDelta), syncFlag: 0 as const, updatedAt: nowIso };
            });
          }
        } else if (inv.cashboxId) {
          const cbDir = isSaleSide ? 1 : -1;
          cashboxes = cashboxes.map((cb) => {
            if (cb.id !== inv.cashboxId) return cb;
            touchedCashboxIds.add(cb.id);
            return { ...cb, balance: roundMoney(cb.balance + cbDir * sign * signedDelta), syncFlag: 0 as const, updatedAt: nowIso };
          });
        }
      };

      if (alert.entityType === 'invoice') {
        const currentInv = prev.invoices.find(
          (i) => i.id === alert.entityId || ensureRecordUuid('inv', i) === alert.uuid
        );
        const snapOld = alert.oldSnapshot as Partial<Invoice> | undefined;
        const snapNew = alert.newSnapshot as Partial<Invoice> | undefined;

        if (decision === 'approved') {
          if (alert.action === 'deleted_after_sync' && currentInv) {
            applyInvoiceFinanceDelta(currentInv, -currentInv.netTotal);
            applyInvoiceStockDelta(currentInv.warehouseId, currentInv.lines, currentInv.type, -1);
            invoices = invoices.filter((i) => i.id !== currentInv.id);
            const tbl = currentInv.type === 'sale_return' || currentInv.type === 'purchase_return' ? 'returns' : 'invoices';
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: tbl,
              operation: 'DELETE',
              recordId: currentInv.id,
              globalId: currentInv.globalId || currentInv.uuid || currentInv.id,
              payload: { id: currentInv.id, globalId: currentInv.globalId || currentInv.uuid || currentInv.id, syncFlag: 2 },
              userId: ownerUid,
              branchId: currentInv.branchId,
              nowIso,
            });
          } else if (currentInv) {
            const targetNet = typeof snapNew?.netTotal === 'number' ? snapNew.netTotal : alert.newAmount;
            const delta = roundMoney(targetNet - currentInv.netTotal);
            applyInvoiceFinanceDelta(currentInv, delta);
            if (snapNew?.lines && Array.isArray(snapNew.lines)) {
              applyInvoiceStockDelta(currentInv.warehouseId, currentInv.lines, currentInv.type, -1);
              applyInvoiceStockDelta(snapNew.warehouseId || currentInv.warehouseId, snapNew.lines, currentInv.type, 1);
            }
            const updatedInv: Invoice = {
              ...currentInv,
              lines: snapNew?.lines ? snapNew.lines : currentInv.lines,
              warehouseId: snapNew?.warehouseId || currentInv.warehouseId,
              date: snapNew?.date || currentInv.date,
              subtotal: typeof snapNew?.subtotal === 'number' ? snapNew.subtotal : currentInv.subtotal,
              netTotal: targetNet,
              discount: typeof snapNew?.discount === 'number' ? snapNew.discount : currentInv.discount,
              notes: snapNew?.notes !== undefined ? snapNew.notes : alert.newNotes ?? currentInv.notes,
              version: Math.max(currentInv.version || 1, (snapNew?.version || 1)),
              isModifiedAfterSync: false,
              frozenForReview: false,
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            invoices = invoices.map((i) => (i.id === currentInv.id ? updatedInv : i));
            const tbl = updatedInv.type === 'sale_return' || updatedInv.type === 'purchase_return' ? 'returns' : 'invoices';
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: tbl,
              operation: 'UPDATE',
              recordId: updatedInv.id,
              globalId: updatedInv.globalId || updatedInv.uuid || updatedInv.id,
              payload: updatedInv,
              userId: ownerUid,
              branchId: updatedInv.branchId,
              nowIso,
            });
          }
        } else {
          if (currentInv) {
            const origNet = typeof snapOld?.netTotal === 'number' ? snapOld.netTotal : alert.oldAmount;
            const delta = roundMoney(origNet - currentInv.netTotal);
            applyInvoiceFinanceDelta(currentInv, delta);
            if (snapOld?.lines && Array.isArray(snapOld.lines)) {
              applyInvoiceStockDelta(currentInv.warehouseId, currentInv.lines, currentInv.type, -1);
              applyInvoiceStockDelta(snapOld.warehouseId || currentInv.warehouseId, snapOld.lines, currentInv.type, 1);
            }
            const revertedInv: Invoice = {
              ...currentInv,
              lines: snapOld?.lines ? snapOld.lines : currentInv.lines,
              warehouseId: snapOld?.warehouseId || currentInv.warehouseId,
              date: snapOld?.date || currentInv.date,
              subtotal: typeof snapOld?.subtotal === 'number' ? snapOld.subtotal : currentInv.subtotal,
              netTotal: origNet,
              discount: typeof snapOld?.discount === 'number' ? snapOld.discount : currentInv.discount,
              notes: snapOld?.notes !== undefined ? snapOld.notes : alert.oldNotes ?? currentInv.notes,
              isModifiedAfterSync: false,
              isDeletedAfterSync: false,
              frozenForReview: false,
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            invoices = invoices.map((i) => (i.id === currentInv.id ? revertedInv : i));
            const tbl = revertedInv.type === 'sale_return' || revertedInv.type === 'purchase_return' ? 'returns' : 'invoices';
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: tbl,
              operation: 'UPDATE',
              recordId: revertedInv.id,
              globalId: revertedInv.globalId || revertedInv.uuid || revertedInv.id,
              payload: revertedInv,
              userId: ownerUid,
              branchId: revertedInv.branchId,
              nowIso,
            });
          } else if (snapOld && snapOld.id) {
            const restored: Invoice = {
              ...(snapOld as Invoice),
              isModifiedAfterSync: false,
              isDeletedAfterSync: false,
              frozenForReview: false,
              syncFlag: 0 as const,
              updatedAt: nowIso,
            };
            applyInvoiceFinanceDelta(restored, restored.netTotal);
            applyInvoiceStockDelta(restored.warehouseId, restored.lines, restored.type, 1);
            invoices = [restored, ...invoices];
            const tbl = restored.type === 'sale_return' || restored.type === 'purchase_return' ? 'returns' : 'invoices';
            nextOutbox = enqueueOutboxEntry(nextOutbox, {
              tableName: tbl,
              operation: 'INSERT',
              recordId: restored.id,
              globalId: restored.globalId || restored.uuid || restored.id,
              payload: restored,
              userId: ownerUid,
              branchId: restored.branchId,
              nowIso,
            });
          }
        }
      } else if (alert.entityType === 'voucher') {
        const currentVch = prev.vouchers.find(
          (v) => v.id === alert.entityId || ensureRecordUuid('vch', v) === alert.uuid
        );
        const snapOld = alert.oldSnapshot as Partial<Voucher> | undefined;
        if (decision === 'approved' && alert.action === 'deleted_after_sync' && currentVch) {
          vouchers = vouchers.filter((v) => v.id !== currentVch.id);
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'expenses',
            operation: 'DELETE',
            recordId: currentVch.id,
            globalId: currentVch.globalId || currentVch.uuid || currentVch.id,
            payload: { id: currentVch.id, globalId: currentVch.globalId || currentVch.uuid || currentVch.id, syncFlag: 2 },
            userId: ownerUid,
            branchId: currentVch.branchId,
            nowIso,
          });
        } else if (currentVch) {
          const targetAmt = decision === 'approved' ? alert.newAmount : alert.oldAmount;
          const delta = roundMoney(targetAmt - currentVch.amount);
          if (delta !== 0 && currentVch.cashboxId) {
            const sign = currentVch.direction === 'in' ? 1 : -1;
            cashboxes = cashboxes.map((cb) => {
              if (cb.id !== currentVch.cashboxId) return cb;
              touchedCashboxIds.add(cb.id);
              return { ...cb, balance: roundMoney(cb.balance + sign * delta), syncFlag: 0 as const, updatedAt: nowIso };
            });
          }
          const updatedVch: Voucher = {
            ...currentVch,
            amount: targetAmt,
            notes: decision === 'approved' ? alert.newNotes || currentVch.notes : snapOld?.notes || currentVch.notes,
            isModifiedAfterSync: false,
            isDeletedAfterSync: false,
            frozenForReview: false,
            syncFlag: 0 as const,
            updatedAt: nowIso,
          };
          vouchers = vouchers.map((v) => (v.id === currentVch.id ? updatedVch : v));
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'expenses',
            operation: 'UPDATE',
            recordId: updatedVch.id,
            globalId: updatedVch.globalId || updatedVch.uuid || updatedVch.id,
            payload: updatedVch,
            userId: ownerUid,
            branchId: updatedVch.branchId,
            nowIso,
          });
        }
      }

      for (const itId of touchedItemIds) {
        const it = items.find((x) => x.id === itId);
        if (it) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'inventory_items',
            operation: 'UPDATE',
            recordId: it.id,
            globalId: it.globalId || it.id,
            payload: it,
            userId: ownerUid,
            branchId: it.branchId,
            nowIso,
          });
        }
      }
      for (const cId of touchedCustomerIds) {
        const c = customers.find((x) => x.id === cId);
        if (c) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'customers',
            operation: 'UPDATE',
            recordId: c.id,
            globalId: c.globalId || c.id,
            payload: c,
            userId: ownerUid,
            branchId: c.branchId,
            nowIso,
          });
        }
      }
      for (const sId of touchedSupplierIds) {
        const s = suppliers.find((x) => x.id === sId);
        if (s) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'suppliers',
            operation: 'UPDATE',
            recordId: s.id,
            globalId: s.globalId || s.id,
            payload: s,
            userId: ownerUid,
            branchId: s.branchId,
            nowIso,
          });
        }
      }
      for (const cbId of touchedCashboxIds) {
        const cb = cashboxes.find((x) => x.id === cbId);
        if (cb) {
          nextOutbox = enqueueOutboxEntry(nextOutbox, {
            tableName: 'cashboxes',
            operation: 'UPDATE',
            recordId: cb.id,
            globalId: cb.globalId || cb.id,
            payload: cb,
            userId: ownerUid,
            branchId: cb.branchId,
            nowIso,
          });
        }
      }

      const nextAlerts = (prev.lateModAlerts || []).map((a) =>
        a.id === alertId
          ? {
              ...a,
              status: decision,
              reviewedBy: currentUser.fullName,
              reviewedAt: nowIso,
              reviewNote: reviewNote?.trim() || undefined,
            }
          : a
      );

      const auditEntry = makeAudit(
        currentUser,
        decision === 'approved' ? 'update' : 'override',
        decision === 'approved' ? 'اعتماد تعديل فرع متأخر' : 'استرجاع النسخة الأصلية (رفض تعديل متأخر)',
        alert.entityId,
        alert.docNumber,
        `أصل المركز: ${alert.oldAmount} | تعديل الفرع: ${alert.newAmount}`,
        `القرار: ${decision === 'approved' ? 'معتمد' : 'مسترجع للأصل'}${reviewNote ? ` | ${reviewNote}` : ''}`,
        alert.branchId
      );

      return {
        ...prev,
        invoices,
        vouchers,
        customers,
        suppliers,
        cashboxes,
        items,
        syncOutbox: nextOutbox,
        lateModAlerts: nextAlerts,
        auditLogs: [auditEntry, ...prev.auditLogs],
      };
    });

    pushToast(
      decision === 'approved' ? 'success' : 'info',
      decision === 'approved'
        ? `تم اعتماد تعديل المستند ${alert.docNumber} وفك التجميد.`
        : `تم رفض التعديل واسترجاع النسخة الأصلية للمستند ${alert.docNumber} بنجاح.`
    );
    return { ok: true };
  };

  const simulateDemoLateEditMerge: StoreContextValue['simulateDemoLateEditMerge'] = () => {
    const syncCfg = state.settings.syncConfig || getDefaultSyncConfig(state.settings.companyEmail);
    const branch = state.branches[0];
    if (!branch) return { ok: false, error: 'لا يوجد فرع في النظام لإجراء المحاكاة.' };

    const nowIso = new Date().toISOString();
    const yesterdayIso = new Date(Date.now() - 86400_000).toISOString();
    const baseInv = state.invoices.find((i) => i.branchId === branch.id) || state.invoices[0];
    const targetBranch = baseInv
      ? state.branches.find((b) => b.id === baseInv.branchId) || branch
      : branch;

    let workingHqState = state;
    let targetInv: Invoice;

    if (baseInv) {
      const stableUuid = ensureRecordUuid('inv', baseInv);
      targetInv = {
        ...baseInv,
        uuid: stableUuid,
        isSynced: true,
        syncedAt: baseInv.syncedAt || yesterdayIso,
        version: baseInv.version || 1,
      };
      workingHqState = {
        ...state,
        invoices: state.invoices.map((i) => (i.id === baseInv.id ? targetInv : i)),
      };
    } else {
      const cust = state.customers[0];
      const wh = state.warehouses[0];
      targetInv = {
        id: 'inv-sim-1055',
        uuid: ensureRecordUuid('inv', { id: 'inv-sim-1055', branchId: targetBranch.id }),
        invoiceNumber: `SL-${nowIso.slice(0, 4)}-1055`,
        type: 'sale',
        branchId: targetBranch.id,
        warehouseId: wh?.id || 'wh-1',
        date: yesterdayIso.slice(0, 10),
        partyId: cust?.id || 'cash_customer',
        partyName: cust?.name || 'عميل نقدي',
        paymentMethod: 'credit',
        lines: [],
        subtotal: 50000,
        discount: 0,
        netTotal: 50000,
        totalCost: 38000,
        notes: 'فاتورة مبيعات معتمدة ومرفوعة أمس',
        createdByUserId: 'usr-branch-demo',
        createdByName: 'أحمد صالح (محاسب الفرع)',
        createdByRole: 'trusted',
        createdAt: yesterdayIso,
        updatedAt: yesterdayIso,
        version: 1,
        isSynced: true,
        syncedAt: yesterdayIso,
      };
      workingHqState = {
        ...state,
        invoices: [targetInv, ...state.invoices],
      };
    }

    const oldNet = targetInv.netTotal;
    const tamperedDiscount = roundMoney((targetInv.discount || 0) + Math.max(500, Math.round(oldNet * 0.1)));
    const tamperedNet = Math.max(0, roundMoney(oldNet - Math.max(500, Math.round(oldNet * 0.1))));

    const tamperedInv: Invoice = {
      ...targetInv,
      discount: tamperedDiscount,
      netTotal: tamperedNet,
      notes: `${targetInv.notes ? targetInv.notes + ' | ' : ''}تم إضافة خصم إضافي بعد المزامنة`,
      updatedAt: nowIso,
      version: (targetInv.version || 1) + 1,
      isSynced: true,
      isModifiedAfterSync: true,
      createdByName: 'أحمد صالح (محاسب الفرع)',
    };

    const simulatedBranchState: AppState = {
      ...workingHqState,
      settings: {
        ...workingHqState.settings,
        syncConfig: syncCfg,
      },
      invoices: [tamperedInv],
      vouchers: [],
      pendingBranchEditsLog: [
        {
          id: makeId('sim-lmod'),
          uuid: targetInv.uuid!,
          entityType: 'invoice',
          entityId: targetInv.id,
          docNumber: targetInv.invoiceNumber,
          branchId: targetBranch.id,
          branchName: targetBranch.name,
          action: 'modified_after_sync',
          modifiedByUserId: 'usr-branch-demo',
          modifiedByUserName: 'أحمد صالح (محاسب الفرع)',
          modifiedAt: nowIso,
          syncedAt: yesterdayIso,
          oldAmount: oldNet,
          newAmount: tamperedNet,
          oldNotes: targetInv.notes,
          newNotes: tamperedInv.notes,
          oldSnapshot: { ...targetInv } as unknown as Record<string, unknown>,
          newSnapshot: { ...tamperedInv } as unknown as Record<string, unknown>,
          fieldChanges: [
            {
              field: 'الخصم',
              before: String(targetInv.discount || 0),
              after: String(tamperedDiscount),
            },
            {
              field: 'صافي الفاتورة',
              before: String(oldNet),
              after: String(tamperedNet),
            },
          ],
          status: 'pending_review',
        },
      ],
    };

    const built = buildDeltaPackage({
      state: simulatedBranchState,
      branchId: targetBranch.id,
      exportedBy: 'أحمد صالح (محاسب الفرع)',
      nowIso,
    });
    if (!built.ok) return { ok: false, error: built.error };

    const merged = mergeDeltaPackageIntoState({
      hqState: workingHqState,
      delta: built.pkg,
      mergedByName: currentUser?.fullName || 'مدير النظام',
      nowIso,
    });
    if (!merged.ok) return { ok: false, error: merged.error };

    setState(merged.nextState);
    pushToast(
      'warning',
      `⚠️ محاكاة ناجحة: تم دمج حزمة (${targetBranch.name}) ورصد تعديل متأخر على الفاتورة ${targetInv.invoiceNumber}!`
    );
    return { ok: true, summary: merged.summary, newAlerts: merged.newAlerts };
  };

  const runAutoLocalBackupNow: StoreContextValue['runAutoLocalBackupNow'] = async (
    label = 'نسخة محلية يدوية فورية'
  ) => {
    const snap = await saveSafetySnapshot(state, label);
    const nowIso = new Date().toISOString();
    try {
      localStorage.setItem('alkahlani_last_auto_local_backup_iso', nowIso);
    } catch {
      // ignore
    }
    if (snap) {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          syncConfig: {
            ...(prev.settings.syncConfig || getDefaultSyncConfig(prev.settings.companyEmail)),
            lastAutoLocalBackupAt: nowIso,
          },
        },
      }));
      pushToast('success', 'تم حفظ نسخة الأمان المحلية الفورية بنجاح.');
      return true;
    }
    pushToast('error', 'تعذّر حفظ نسخة الأمان المحلية على هذا المتصفح.');
    return false;
  };

  return (
    <StoreContext.Provider
      value={{
        state,
        currentUser,
        activeBranchId,
        setActiveBranchId,
        workingBranchId,
        activeNav,
        setActiveNav,
        deepLink,
        jumpToRecord,
        clearDeepLink,
        alertsModalOpen,
        setAlertsModalOpen,
        alerts,
        cashboxAlerts,
        duplicateAlerts,
        unseenAdminOverrides,
        acknowledgeAdminOverride,
        isOwnerPortal,
        isOwnerPreviewingSubscriber,
        isPlatformOwnerSession,
        freeTrialStatus,
        loginOwnerPortal,
        logoutOwnerPortal,
        enterSubscriberPreview,
        returnToOwnerPortal,
        quickSetCustomerRegion,
        updateCustomerDueDate,
        todayIso,
        toasts,
        pushToast,
        dismissToast,
        connectivity,
        isCloudSyncing,
        lastCloudSyncSummary,
        syncOutboxCount,
        pendingSyncBreakdown,
        offlineSyncHealth,
        runCloudSyncNow,
        signInCloudSession,
        refreshCloudTokenNow,
        joinBranchWithKey,
        syncRemoteSubscriptionsNow,
        runSyncRepair,
        login,
        loginEmployee,
        registerOwner,
        logout,
        createInvoice,
        updateInvoice,
        deleteInvoice,
        createVoucher,
        submitExpenseApprovalRequest,
        deleteVoucher,
        createStockTransfer,
        receiveStockTransfer,
        cancelStockTransfer,
        createCashTransfer,
        receiveCashTransfer,
        cancelCashTransfer,
        reconcileTransfer,
        decideBranchApproval,
        createDailyShiftClosing,
        transferCustomer,
        createWarehouseEntry,
        receiveWarehouseEntry,
        deleteWarehouseEntry,
        saveItem,
        deleteItem,
        reconcileAndSyncInventoryQuantities,
        saveSpecialGroup,
        deleteSpecialGroup,
        saveWarehouse,
        saveCustomer,
        toggleCustomerSuspension,
        deleteCustomer,
        saveSupplier,
        deleteSupplier,
        saveRegion,
        deleteRegion,
        saveCustomerGroup,
        deleteCustomerGroup,
        saveAccount,
        deleteAccount,
        saveCashbox,
        saveBudget,
        deleteBudget,
        saveBranch,
        deleteBranch,
        generateBranchOneTimeToken,
        regenerateBranchJoinKey,
        saveUser,
        deleteUser,
        saveSubscription,
        renewSubscription,
        toggleSubscriptionStatus,
        deleteSubscription,
        setOwnerSubscriptions,
        updateOwnerConfig,
        updateOwnerPackages,
        saveDeveloperAnnouncement,
        deleteDeveloperAnnouncement,
        runAutoLocalBackupNow,
        updateCustomerLocation,
        updateBranchLocation,
        quickAddCustomerAtLocation,
        saveCurrency,
        deleteCurrency,
        saveRemittance,
        updateRemittanceStatus,
        deleteRemittance,
        saveCheck,
        updateCheckStatus,
        deleteCheck,
        saveQuote,
        updateQuoteStatus,
        deleteQuote,
        convertQuoteToInvoice,
        saveEmployee,
        deleteEmployee,
        postMonthlyPayroll,
        checkInEmployee,
        addAttendancePermission,
        returnFromPermission,
        checkOutEmployee,
        markEmployeeAbsent,
        deleteAttendanceRecord,
        saveHoliday,
        deleteHoliday,
        updateBranchWorkSchedule,
        updateEmployeeWorkSchedule,
        saveExpenseCategory,
        deleteExpenseCategory,
        updateBranchExpenseLimit,
        pendingStocktakeAlerts,
        saveStocktakeReport,
        notifyAdminStocktake,
        approveAndSettleStocktake,
        rejectStocktake,
        deleteStocktakeReport,
        saveReminder,
        toggleReminderDone,
        deleteReminder,
        saveNetworkPartner,
        deleteNetworkPartner,
        assignCustomersToRegion,
        closeOrCountCashbox,
        saveOpeningBalanceCustomer,
        saveOpeningBalanceCurrencyAccount,
        saveOpeningBalanceItem,
        deleteOpeningBalance,
        saveCustomRole,
        deleteCustomRole,
        saveRoleDefinition,
        deleteRoleDefinition,
        saveTickerAnnouncement,
        toggleTickerAnnouncement,
        deleteTickerAnnouncement,
        logCustomerMessage,
        updateSettings,
        restoreBackup,
        importFullDatabaseAndLogin,
        resetDemoData,
        pendingLateModAlerts,
        updateSyncConfig,
        updateBranchDocRange,
        updateBranchDriveSubfolder,
        resetBranchSyncCursor,
        exportOrganizationFile,
        importOrganizationFile,
        exportBranchDeltaPackage,
        mergeDeltaPackageJson,
        mergeDeltaBatchIncremental,
        resolveLateModAlert,
        simulateDemoLateEditMerge,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
