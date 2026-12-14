# حماية جسر JavaScript بين WebView و Android (تصدير الملفات والطباعة)
-keepclassmembers class com.alkahlani.accounting.erp.MainActivity$AlKahlaniBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
-keepattributes *Annotation*
