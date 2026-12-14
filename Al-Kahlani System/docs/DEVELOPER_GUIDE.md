# الدليل الشامل للمطوّر والإدارة العليا — نظام الكحلاني (Al-Kahlani ERP)

يوثق هذا الدليل البنية التقنية والمحاسبية والأمنية لنظام **الكحلاني المحاسبي المتكامل (Offline-First Multi-Tenant SaaS)** المخصص للويب وتطبيق الأندرويد (`WebView + SQLite`).

---

## 1. البنية المعمارية للنظام (Offline-First Multi-Tenant)

- **الواجهة والتشغيل المحلي**: مبني بتقنية `React + TypeScript + Vite` مع محرك تخزين محلي مزدوج يدعم العمل **100% بدون إنترنت** وحفظ نسخة أمان عبر `SQLite` على الأندرويد (`AlKahlaniAndroid`).
- **عزل المستأجرين (Tenant Isolation)**: كل مالك متجر يُسجّل حساباً يُنشأ له معرّف مستأجر مستقل (`tenant_id` / `user_id`) مع فرع رئيسي ومخزن رئيسي وصندوق رئيسي، وتُعزل جميع الفواتير والسندات والعملاء والأصناف وفق `tenant_id` و`branch_id`.
- **حماية الشاشة الخارجية**: جرى الحفاظ على كامل الهوية اللونية والتصميمية لجميع الشاشات المحاسبية (الفواتير، السندات، المخزون، الحسابات، العملاء والموردين، التقارير)، مع تحديث وتسهيل ثلاث واجهات رئيسية فقط:
  1. شاشة تسجيل الدخول والتسجيل (`components/LoginScreen.tsx`)
  2. شاشة المزامنة والنسخ الاحتياطي (`components/SyncMergeView.tsx`)
  3. تبويب إدارة الفروع (`components/AdminView.tsx`)

---

## 2. بوابة المالك الأعلى (Super Admin / Platform Owner)

- **الوصول الموحّد**: تُدار بوابة مالك المنصة في `config/ownerConfig.ts` و`utils/erpHelpers.ts` عبر التحقق بتجزئة **SHA-256** (دون تخزين كلمات مرور نصية مكشوفة في الكود أو المزامنة).
- **المعرّفات المعتمدة للمطور/المالك الأعلى**:
  - رقم الهاتف: `737216610`
  - البريد الإلكتروني: `mstfyahmed737@gmail.com`
- **تعيين/تغيير كلمة المرور ومفتاح التفعيل**: عبر دالة التجزئة `hashOwnerPortalPassword` و`hashMasterKey` (SHA-256).
- **إدارة الاشتراكات (`subscriptions`)**: يتحقق النظام محلياً وسحابياً من حالة اشتراك الشركة (`active` / `trial` / `suspended` / `expired`) والحد الأقصى للفروع (`maxBranches`) عند إضافة فرع جديد أو ربط جهاز فرع.

---

## 3. ربط Supabase والمخطط السحابي (`database/supabase_schema_rls.sql`)

> **تنبيه أمني**: يرتبط النظام حصرياً بمشروع Supabase الخاص بالمالك عبر الإعدادات المخفية في `utils/cloudSyncService.ts` ولا يظهر أي رابط مشروع أو مفتاح API في واجهة المستخدم.

1. افتح **SQL Editor** داخل لوحة تحكم مشروع Supabase الخاص بك.
2. تأكد من تفعيل **Anonymous Sign-Ins** من: `Authentication -> Providers -> Anonymous Sign-Ins` لكي تتمكن أجهزة الفروع المرتبطة بمفتاح الربط من فتح جلسة مزامنة آمنة دون إنشاء بريد/كلمة مرور تقنية.
3. نفّذ كامل محتوى الملف `Al-Kahlani System/database/supabase_schema_rls.sql` لإنشاء وتحديث:
   - الجداول السحابية الموزّعة (`companies`, `branches`, `warehouses`, `cashboxes`, `customers`, `suppliers`, `inventory_items`, `accounts`, `invoices`, `vouchers`, `returns`, `expenses`, `stock_transfers`, `cash_transfers`, `transfer_reconciliations`, `branch_approvals`, `daily_shift_closings`, `roles`, `employees`, `users`, `product_ledger`, `subscriptions`, و`branch_devices`).
   - عمود الرمز المؤقت على جدول الفروع: `branches.one_time_join_token` مع فهرس فريد جزئي (`idx_branches_one_time_join_token`).
   - سياسات **Row Level Security (RLS)** المعتمدة على `public.current_tenant_id()` وربط جلسات الفروع (`branch_devices`) لعزل بيانات كل تاجر تلقائياً ومنع خطأ `42501`.
   - دالة الربط الآمنة `public.verify_and_join_branch(p_join_key TEXT)`، ودالة ربط جلسة الفرع `public.bind_branch_device_session(...)`، ودالة تسجيل الدخول السحابي المرن `public.verify_cloud_user_login(...)`.

---

## 4. آلية التسجيل والمصادقة والمزامنة التلقائية

- **التسجيل بدون تعقيد (`registerOwner`)**:
  - تبدأ القاعدة النظيفة (`createCleanInitialState`) بصفر فروع ومستخدمين ومخازن (`hasRegisteredAccount: false`) دون أرقام وهمية قبل التسجيل.
  - يسجّل التاجر بالاسم الكامل، اسم المتجر، رقم الهاتف (مع رمز الدولة الافتراضي `+967`)، وكلمة المرور (والبريد اختياري).
  - إذا لم يُدخل التاجر بريداً إلكترونياً، يُشتق معرّف مصادقة سحابي داخلي تلقائياً بصيغة `u<digits>@alkahlani.app` عبر `derivePhoneAuthEmail`.
  - فور التسجيل أو تسجيل دخول المدير، يُنفّذ `ensureSupabaseAuthSession` في الخلفية لإنشاء/تجديد جلسة `Supabase Auth` دون إظهار أي نماذج مصادقة تقنية للمستخدم.
- **الدخول السحابي المرن من أي جهاز (`verifyCloudUserLoginRemote` + `matchUserCredentials`)**:
  - يستطيع المدير أو موظف الفرع تسجيل الدخول باستخدام **البريد الإلكتروني أو رقم الهاتف (مع أو بدون رمز الدولة) أو الاسم الكامل أو اسم المستخدم الداخلي**.
  - يتحقق الخادم عبر `verify_cloud_user_login` من تطابق التجزئة (`passwordHash`) ويجلب حزمة الحساب والفرع والاشتراك تلقائياً إلى الجهاز الجديد.
- **طابور العمليات المحلي (`syncOutbox`) والمزامنة التفاضلية (`runCloudSyncAll`)**:
  - كل عملية (`INSERT` / `UPDATE` / `DELETE`) على الفواتير، السندات، الأصناف، العملاء، الموردين، الفروع، المخازن، الصناديق، والموظفين تُسجّل في `syncOutbox` بوسم `syncFlag = 0`.
  - عند توفر الإنترنت، يعمل قفل التزامن (`runWithSyncLock`) تلقائياً لرفع الطابور (بمعامل `?on_conflict=id`) وجلب التحديثات الأحدث حسب مؤشرات التوقيت (`tableSyncWatermarks`) لكل جدول دون تدخل يدوي.
  - لا تُرفع أي كلمات مرور نصية أو رموز PIN في `payload_json` إلى السحابة (`stripSecretsFromPayload`).

---

## 5. ربط أجهزة الفروع بالرمز المؤقت وجلسة RLS

1. من شاشة **الإدارة ← الفروع**، يضغط المدير على **إنشاء رمز دخول** لفرع محدد.
2. يستدعي التطبيق `generateBranchOneTimeToken(branchId)` فيولّد رمز **UUID** فريد ويضعه في `syncOutbox` ليُرفع فوراً إلى `branches.one_time_join_token` في Supabase.
3. من جهاز الفرع، يختار الموظف **تسجيل دخول الفرع** في شاشة الدخول ويلصق الرمز المؤقت.
4. ينفّذ التطبيق:
   - التحقق عبر `verify_and_join_branch(p_join_key)` الذي **يُصفّر الرمز المؤقت فوراً (`NULL`)** بعد الاستخدام الأول.
   - فتح جلسة مجهولة عبر `ensureAnonymousSupabaseSession` ثم استدعاء `bindBranchDeviceSessionRemote` (`bind_branch_device_session`) لتسجيل `auth.uid()` في `branch_devices` لنفس `tenant_id` و`branch_id`.
   - دمج حزمة الفرع الكاملة محلياً ليتمكن الفرع من المزامنة السحابية ثنائية الاتجاه والعمل **100% أوفلاين** دون أخطاء `42501`.

---

## 6. صلاحيات الشاشات، عزل العملاء المخصصين، والترقيم النظيف

- **صلاحيات الشاشات (`canAccessScreen` في `utils/rbacNumbering.ts`)**:
  - يتم تقييد الوصول للشاشات من القائمة الجانبية وشريط المهام والبحث الشامل والتنبيهات وفق مفاتيح الصلاحيات (`canAccessSales`, `canAccessPurchases`, `canAccessReturns`, `canAccessVouchers`, `canAccessInventory`, `canAccessParties`, `canAccessRegions`, `canAccessAccounting`, `canAccessReports`, `canAccessWarehouses`, `canAccessOperations`, `canAccessSettings`).
  - تبقى شاشة الاشتراكات (`subscriptions`) محجوبة تماماً ما لم تكن الجلسة للمالك الأعلى (`isPlatformOwnerSession`).
- **تقييد العملاء المخصصين لكل موظف وفرع (`getVisibleCustomersForUser` / `canUserAccessCustomer`)**:
  - يمكن للمدير في تبويب المستخدمين تفعيل خيار **تقييد الموظف بعملاء محددين** (`restrictToAssignedCustomers`) وتحديد قائمة العملاء المسموحين (`assignedCustomerIds`) داخل كل فرع، وتُطبق التصفية في العملاء والمبيعات والسندات والخريطة والتقارير والتحويلات.
- **التحديث السريع لتاريخ استحقاق العملاء (`updateCustomerDueDate`)**:
  - يتوفر زر ونافذة سريعة (`+7 يوم`، `+30 يوم`، تاريخ مخصص، مسح) في جدول العملاء وبطاقات الجوال لتحديث `nextPaymentDueDate` بضغطة واحدة.
- **واجهة خالية من الرموز المعقدة**:
  - تعرض الجداول أرقاماً تسلسلية نظيفة (`1, 2, 3...`) بدلاً من رموز `EMP-001` أو `@username` أو `DHM` مع الحفاظ على الباركود وأرقام الفواتير والسندات المحاسبية داخلياً.
- **نظام الترقيم المعزول للفروع والتقارير**:
  - يملك كل فرع بادئة ترقيم خاصة ونطاق تسلسلي مستقل (`docNumberRangeStart` – `docNumberRangeEnd`) يمنع تصادم أرقام الفواتير والسندات عند العمل أوفلاين، مع منع حذف الفرع الرئيسي أو أي فرع مرتبط بحركات مالية.

---

## 7. النسخ الاحتياطي عبر Google Drive وجسر الأندرويد (`AlKahlaniAndroid`)

- **النسخة المضغوطة (`.db.gz`)**: تُضغط قاعدة البيانات بتقنية `GZip` مع بصمة تحقق `SHA-256` للحماية من التلف أو العبث، وتُنشأ تلقائياً لقطة أمان (`saveSafetySnapshot`) قبل أي عملية استعادة.
- **الطباعة على الأندرويد (`PrintPreviewModal.tsx`)**: يتحقق النظام صراحة من وجود `window.AlKahlaniAndroid?.printPage()` ويستدعيها مباشرة في تطبيق APK، مع الرجوع التلقائي إلى `window.print()` في متصفحات الويب.
- **بوابة استرداد ملفات Drive**: عبر `pickNativeBackupFromDrive` في `utils/driveTransfer.ts` ودالة الجسر الأصلية على أندرويد.

---

## 8. أوامر الفحص والبناء للمطور

```bash
# فحص أنواع TypeScript (يجب أن يعطي 0 أخطاء)
npx tsc --noEmit

# تشغيل اختبارات الوحدة لمنطق المزامنة والترخيص والصلاحيات والأمان
npx --yes tsx --test "Al-Kahlani System/utils/"*.test.ts

# بناء نسخة الويب والأندرويد (APK assets)
npm run build
npm run build:apk
```
