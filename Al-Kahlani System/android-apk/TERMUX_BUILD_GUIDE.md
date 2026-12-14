# دليل بناء تطبيق **الكحلاني للمحاسبة (Al-Kahlani ERP)** كملف APK منفصل

تم تجهيز مشروع أندرويد كامل بـ **Java الخالصة** (أسرع وأخف على الرام في Termux مقارنة بـ Kotlin/Capacitor) مع `WebViewAssetLoader` (نطاق آمن `https://appassets.androidplatform.net`) لدعم:
- العمل **بدون إنترنت (Offline-First)** وتخزين `localStorage` الدائم.
- استيراد وتصدير ملفات الدمج والمزامنة (`.alk-org.json` و `.alk-delta.json`) مباشرة إلى مجلد `Download/AlKahlani/`.
- الطباعة المباشرة عبر `Android PrintManager` (بلوتوث / PDF / Wi-Fi).
- تحديد مواقع العملاء بـ **GPS** وخرائط جوجل، وفتح روابط **واتساب / SMS / الاتصال** مباشرة.

---

## الطريقة الأولى: البناء مباشرة من هاتفك عبر Termux

### 1) تجهيز Termux (مرة واحدة فقط)
> يُنصح بتحميل **Termux من F-Droid أو GitHub** وليس من متجر Google Play.

```bash
termux-setup-storage
pkg update && pkg upgrade -y
pkg install -y git nodejs-lts openjdk-17 gradle aapt2 wget unzip
```

### 2) تثبيت Android SDK (Platform 34 + Build-Tools 34.0.0)
```bash
mkdir -p $HOME/android-sdk/cmdline-tools
cd $HOME/android-sdk/cmdline-tools
wget https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip -O tools.zip
unzip -q tools.zip && mv cmdline-tools latest && rm tools.zip

export ANDROID_HOME=$HOME/android-sdk
export PATH=$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools

echo 'export ANDROID_HOME=$HOME/android-sdk' >> ~/.bashrc
echo 'export PATH=$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools' >> ~/.bashrc

yes | sdkmanager --licenses
sdkmanager "platforms;android-34" "build-tools;34.0.0"
```

### 3) تشغيل سكربت البناء التلقائي
انقل مجلد المشروع إلى هاتفك (مثلاً `~/AlKahlaniERP`) ثم نفّذ:

```bash
cd ~/AlKahlaniERP
chmod +x "نظام الكحلاني/android-apk/build-termux.sh"

# لبناء نسخة تجريبية (Debug APK) جاهزة للتثبيت فوراً:
bash "نظام الكحلاني/android-apk/build-termux.sh" debug

# أو لبناء نسخة نهائية (Release APK):
bash "نظام الكحلاني/android-apk/build-termux.sh" release
```

سيتم نسخ ملف الـ APK تلقائياً إلى:
- `Download/AlKahlani-ERP-debug.apk` (أو `AlKahlani-ERP-release.apk`).

---

## الطريقة الثانية: التوقيع وتعديل الشعار عبر MT Manager
إذا قمت ببناء `app-release-unsigned.apk` (بدون مفتاح توقيع في Termux):
1. افتح تطبيق **MT Manager** وانتقل إلى ملف `AlKahlani-ERP-release.apk` في مجلد `Download`.
2. اضغط على الملف ← اختر **Function (وظائف)** ← **APK Sign (توقيع APK)**.
3. اختر مفتاح التوقيع الخاص بك (أو أنشئ مفتاح JKS جديد واحفظه لديك للتحديثات المستقبلية).
4. ثبّت النسخة الموقّعة مباشرة على أجهزة الفروع والعملاء.

### ملاحظة للتوقيع الرسمي من Termux (اختياري):
```bash
keytool -genkey -v -keystore ~/alkahlani.keystore -alias alkahlani -keyalg RSA -keysize 2048 -validity 10000
export ALK_KEYSTORE_PATH=$HOME/alkahlani.keystore
export ALK_KEYSTORE_PASS="كلمة_المرور"
export ALK_KEY_ALIAS="alkahlani"
export ALK_KEY_PASS="كلمة_المرور"
bash "نظام الكحلاني/android-apk/build-termux.sh" release
```

---

## الطريقة الثالثة: البناء السحابي المجاني عبر GitHub Actions (بدون استهلاك رام الهاتف)
1. ارفع المشروع إلى مستودع GitHub خاص بك.
2. انسخ الملف `نظام الكحلاني/android-apk/github-workflow-build-apk.yml` إلى المسار:
   `.github/workflows/build-apk.yml`
3. ادفع التغييرات إلى `main`، ثم افتح تبويب **Actions** وحمّل ملف **AlKahlani-ERP-Debug-APK** الجاهز خلال دقيقتين.

---

## حلول سريعة لأشهر مشاكل Termux
- **خطأ `AAPT2 daemon startup failed` على معالجات ARM64:** تأكد من تثبيت `pkg install aapt2` — السكربت يمرر `-Pandroid.aapt2FromMavenOverride=$(which aapt2)` تلقائياً.
- **خطأ نفاد الذاكرة `OutOfMemoryError`:** افتح `gradle.properties` وقلل `-Xmx1536m` إلى `-Xmx1024m` وأغلق التطبيقات الأخرى في الخلفية.
- **تغيير أيقونة التطبيق:** استبدل `app/src/main/res/drawable/ic_launcher_foreground.xml` بشعارك أو عدّل الأيقونة بسهولة من **MT Manager**.
