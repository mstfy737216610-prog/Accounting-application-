/**
 * إعدادات مالك النظام الأساسي (صاحب شركة الكحلاني للحسابات) — Al-Kahlani Accounting ERP
 * منفصلة تماماً عن إعدادات المشتركين. لا تخزّن أي كلمات مرور أو مفاتيح سرية كنص صريح؛
 * يتم التحقق عبر بصمات SHA-256 المملّحة + Supabase Auth (super_admin).
 */
import type {
  DeveloperAnnouncement,
  OwnerSubscriptionSettings,
  SubscriptionPackagePlan,
} from '../types/accounting';

export const DEFAULT_OWNER_PORTAL_EMAIL = 'mstfyahmed737@gmail.com';
export const DEFAULT_OWNER_PASSWORD_HASH =
  '6e7dd8402c453033b1a2fcc9936f338bedf3f54adebb822143f75d8f4be4545a';
export const DEFAULT_OWNER_MASTER_KEY_HASH =
  '02a067e8519befe15a1acf8cb7661b113fc6e1752f765901ca2492bd2de26f6d';

export type SubscriptionPackagePlanSeed = SubscriptionPackagePlan;
export type OwnerConfig = OwnerSubscriptionSettings;

export const DEFAULT_SUBSCRIPTION_PACKAGES: SubscriptionPackagePlan[] = [
  {
    id: 'pkg-starter-1',
    name: 'الباقة الأساسية (فرع واحد)',
    maxBranches: 1,
    priceUsd: 45,
    annualPriceLocal: 25000,
    billingLabel: 'اشتراك سنوي لفرع واحد',
    features: ['فرع واحد ومخزن وصندوق', 'مبيعات ومشتريات وسندات كاملة', 'نسخ احتياطي ومزامنة سحابية'],
    isActive: true,
  },
  {
    id: 'pkg-branches-3',
    name: 'باقة الفروع المتعددة (3 فروع)',
    maxBranches: 3,
    priceUsd: 100,
    annualPriceLocal: 54000,
    billingLabel: 'حتى 3 فروع — $100 سنوياً',
    badge: 'الأكثر طلباً',
    features: ['إدارة حتى 3 فروع مترابطة', 'كشوفات أفضلية وتحويلات بين الفروع', 'رقابة المصروفات وصلاحيات مخصصة'],
    isActive: true,
  },
  {
    id: 'pkg-enterprise-10',
    name: 'باقة المؤسسات والشركات (10 فروع)',
    maxBranches: 10,
    priceUsd: 250,
    annualPriceLocal: 135000,
    billingLabel: 'حتى 10 فروع — $250 سنوياً',
    features: ['إدارة حتى 10 فروع متزامنة', 'دعم مالي وإداري متقدم', 'لوحة تحكم تنفيذية موحّدة ومنفصلة'],
    isActive: true,
  },
];

export const DEFAULT_DEVELOPER_ANNOUNCEMENTS: DeveloperAnnouncement[] = [];

export const DEFAULT_OWNER_CONFIG: OwnerSubscriptionSettings = {
  brandNameAr: 'شركة الكحلاني للحسابات',
  brandNameEn: 'Al-Kahlani Accounting ERP',
  ownerName: 'مصطفى احمد سيف عبده',
  ownerPhone: '737216610',
  ownerWhatsApp: '967737216610',
  paymentAccountName: 'مصطفى احمد سيف عبده',
  paymentBankOrWallet: 'بنك الكريمي — حساب قعيطي',
  paymentAccountNumber: '3121989572',
  paymentAccountOldLabel: 'بنك الكريمي — حساب قديم',
  paymentAccountOldNumber: '3122058653',
  defaultAnnualPrice: 25000,
  defaultSemiAnnualPrice: 14000,
  defaultMonthlyPrice: 3000,
  defaultTrialDays: 14,
  renewalReminderDays: 7,
  supportEmail: DEFAULT_OWNER_PORTAL_EMAIL,
  ownerPortalUsername: 'مصطفى احمد سيف عبده',
  ownerPortalEmail: DEFAULT_OWNER_PORTAL_EMAIL,
  ownerPortalPasswordHash: DEFAULT_OWNER_PASSWORD_HASH,
  ownerPortalActivationKeyHash: DEFAULT_OWNER_MASTER_KEY_HASH,
  packages: DEFAULT_SUBSCRIPTION_PACKAGES,
  announcements: DEFAULT_DEVELOPER_ANNOUNCEMENTS,
};

/** أسعار الباقات الثابتة الرسمية بالريال (السنوي 25,000 ثابت) */
export const FIXED_PLAN_PRICES = {
  monthly: 3000,
  quarterly: 8000,
  semi_annual: 14000,
  annual: 25000,
  two_years: 45000,
  three_years: 65000,
  four_years: 80000,
  five_years: 95000,
  lifetime: 150000,
} as const;

export function getFixedLicensePrice(years: number, annualBase = FIXED_PLAN_PRICES.annual): number {
  const y = Math.max(1, Math.floor(years));
  if (annualBase === FIXED_PLAN_PRICES.annual) {
    if (y === 1) return FIXED_PLAN_PRICES.annual;
    if (y === 2) return FIXED_PLAN_PRICES.two_years;
    if (y === 3) return FIXED_PLAN_PRICES.three_years;
    if (y === 4) return FIXED_PLAN_PRICES.four_years;
    if (y === 5) return FIXED_PLAN_PRICES.five_years;
  }
  const discountRate = y >= 5 ? 0.76 : y === 4 ? 0.8 : y === 3 ? 0.87 : y === 2 ? 0.9 : 1;
  return Math.round(y * annualBase * discountRate);
}
