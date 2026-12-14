#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

# ==============================================================================
#  Al-Kahlani Accounting ERP — Termux Automated APK Builder
#  الكحلاني للمحاسبة — سكربت بناء تطبيق الأندرويد APK عبر Termux
#  Usage:
#    bash build-termux.sh debug              # يبني الويب + APK تجريبي
#    bash build-termux.sh release            # يبني الويب + APK نهائي
#    bash build-termux.sh debug --skip-web   # يستخدم dist/ أو assets/www/ الجاهز مباشرة
# ==============================================================================

BUILD_TYPE="debug"
SKIP_WEB="0"
for arg in "$@"; do
  case "$arg" in
    debug|release) BUILD_TYPE="$arg" ;;
    --skip-web) SKIP_WEB="1" ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STANDALONE_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
MONOREPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

if [ -f "$STANDALONE_ROOT/package.json" ]; then
  PROJECT_ROOT="$STANDALONE_ROOT"
elif [ -f "$MONOREPO_ROOT/package.json" ]; then
  PROJECT_ROOT="$MONOREPO_ROOT"
else
  PROJECT_ROOT="$STANDALONE_ROOT"
fi

WWW_DIR="$SCRIPT_DIR/app/src/main/assets/www"
OUT_DIR="$HOME/storage/downloads"

echo "=================================================="
echo "  Al-Kahlani ERP — Android APK Builder ($BUILD_TYPE)"
echo "  Project Root: $PROJECT_ROOT"
echo "=================================================="

# 1. Detect Gradle runner (prefer wrapper ./gradlew, fallback to system gradle)
GRADLE_CMD=""
if [ -x "$SCRIPT_DIR/gradlew" ]; then
  GRADLE_CMD="$SCRIPT_DIR/gradlew"
elif [ -f "$SCRIPT_DIR/gradlew" ]; then
  chmod +x "$SCRIPT_DIR/gradlew"
  GRADLE_CMD="$SCRIPT_DIR/gradlew"
elif command -v gradle >/dev/null 2>&1; then
  GRADLE_CMD="$(command -v gradle)"
else
  echo "❌ لم يتم العثور على ./gradlew ولا أداة gradle."
  echo "   قم بتثبيتها: pkg install gradle"
  exit 1
fi
echo "✅ Gradle: $GRADLE_CMD"

# 2. Verify Java
if ! command -v java >/dev/null 2>&1; then
  echo "❌ الأداة المطلوبة غير مثبتة: java"
  echo "   قم بتثبيتها: pkg install openjdk-17"
  exit 1
fi

# 3. Check ANDROID_HOME / Android SDK
if [ -z "${ANDROID_HOME:-}" ]; then
  if [ -d "$HOME/android-sdk" ]; then
    export ANDROID_HOME="$HOME/android-sdk"
  elif [ -d "$HOME/Android/Sdk" ]; then
    export ANDROID_HOME="$HOME/Android/Sdk"
  else
    echo "❌ متغير ANDROID_HOME غير مضبوط ولم يتم العثور على android-sdk."
    echo "   راجع دليل TERMUX_BUILD_GUIDE.md لتثبيت Android SDK على Termux."
    exit 1
  fi
fi
export ANDROID_SDK_ROOT="$ANDROID_HOME"
echo "✅ ANDROID_HOME = $ANDROID_HOME"

# 4. Detect Termux native aapt2 (critical on ARM64 Android!)
AAPT2_FLAG=""
if command -v aapt2 >/dev/null 2>&1; then
  TERMUX_AAPT2="$(command -v aapt2)"
  AAPT2_FLAG="-Pandroid.aapt2FromMavenOverride=$TERMUX_AAPT2"
  echo "✅ استخدام Termux aapt2: $TERMUX_AAPT2"
else
  echo "⚠️ لم يتم العثور على aapt2 في Termux. إذا فشل البناء نفذ: pkg install aapt2"
fi

# 5. Build or reuse pre-built web bundle
echo ""
if [ "$SKIP_WEB" = "1" ]; then
  echo "⏭️ [1/3] تم تخطي بناء الويب (--skip-web)."
elif [ -f "$PROJECT_ROOT/package.json" ]; then
  if [ ! -d "$PROJECT_ROOT/node_modules" ] && [ -f "$WWW_DIR/index.html" ]; then
    echo "ℹ️ [1/3] تم العثور على ملفات assets/www/ جاهزة مسبقاً — سيتم استخدامها مباشرة (مرّر إعادة التثبيت عبر npm install لإعادة بناء المصدر)."
    SKIP_WEB="1"
  else
    for cmd in node npm; do
      if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "❌ الأداة المطلوبة غير مثبتة: $cmd (pkg install nodejs-lts)"
        exit 1
      fi
    done
    echo "📦 [1/3] بناء حزمة الويب (BUILD_APK=1 npm run build)..."
    cd "$PROJECT_ROOT"
    if [ ! -d "node_modules" ]; then
      npm install --no-audit --no-fund
    fi
    BUILD_APK=1 npm run build
  fi
elif [ -f "$PROJECT_ROOT/dist/index.html" ] || [ -f "$WWW_DIR/index.html" ]; then
  echo "ℹ️ [1/3] استخدام ملفات الويب الجاهزة مسبقاً."
  SKIP_WEB="1"
else
  echo "❌ لم يتم العثور على package.json ولا dist/index.html ولا assets/www/index.html"
  exit 1
fi

# 6. Copy dist/ into Android assets/www/ if dist exists and we rebuilt (or www is missing)
echo ""
if [ "$SKIP_WEB" = "0" ] && [ -f "$PROJECT_ROOT/dist/index.html" ]; then
  echo "📂 [2/3] نسخ dist/ إلى app/src/main/assets/www/..."
  rm -rf "$WWW_DIR"
  mkdir -p "$WWW_DIR"
  cp -r "$PROJECT_ROOT/dist/." "$WWW_DIR/"
  echo "✅ تم نسخ $(find "$WWW_DIR" -type f | wc -l) ملف."
elif [ ! -f "$WWW_DIR/index.html" ] && [ -f "$PROJECT_ROOT/dist/index.html" ]; then
  echo "📂 [2/3] نسخ dist/ الجاهز إلى app/src/main/assets/www/..."
  rm -rf "$WWW_DIR"
  mkdir -p "$WWW_DIR"
  cp -r "$PROJECT_ROOT/dist/." "$WWW_DIR/"
  echo "✅ تم نسخ $(find "$WWW_DIR" -type f | wc -l) ملف."
elif [ -f "$WWW_DIR/index.html" ]; then
  echo "✅ [2/3] ملفات app/src/main/assets/www/ جاهزة ($(find "$WWW_DIR" -type f | wc -l) ملف)."
else
  echo "❌ لم يتم العثور على dist/index.html أو assets/www/index.html"
  exit 1
fi

# 7. Build APK with Gradle (low-RAM Termux settings)
echo ""
echo "🔨 [3/3] تجميع ملف APK عبر Gradle ($BUILD_TYPE)..."
cd "$SCRIPT_DIR"
export GRADLE_OPTS="-Xmx1536m -Dorg.gradle.daemon=false -Dorg.gradle.parallel=false"

if [ "$BUILD_TYPE" = "release" ]; then
  "$GRADLE_CMD" assembleRelease --no-daemon --max-workers=2 $AAPT2_FLAG
  APK_SRC="$SCRIPT_DIR/app/build/outputs/apk/release/app-release.apk"
  [ -f "$APK_SRC" ] || APK_SRC="$SCRIPT_DIR/app/build/outputs/apk/release/app-release-unsigned.apk"
  APK_NAME="app-release.apk"
else
  "$GRADLE_CMD" assembleDebug --no-daemon --max-workers=2 $AAPT2_FLAG
  APK_SRC="$SCRIPT_DIR/app/build/outputs/apk/debug/app-debug.apk"
  APK_NAME="app-debug.apk"
fi

if [ ! -f "$APK_SRC" ]; then
  echo "❌ لم يتم العثور على ملف APK الناتج."
  exit 1
fi

echo ""
echo "✅ تم بناء الـ APK بنجاح!"
echo "   المسار الداخلي: $APK_SRC"

# 8. Copy to Android Downloads folder if storage permission was granted
if [ -d "$OUT_DIR" ]; then
  cp "$APK_SRC" "$OUT_DIR/$APK_NAME"
  echo "📱 تم نسخ التطبيق إلى مجلد التنزيلات: Download/$APK_NAME"
else
  echo "ℹ️ لنسخ الملف تلقائياً إلى التنزيلات، نفّذ مرة واحدة: termux-setup-storage"
fi
