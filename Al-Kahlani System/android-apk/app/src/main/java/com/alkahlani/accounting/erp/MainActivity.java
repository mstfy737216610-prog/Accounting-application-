package com.alkahlani.accounting.erp;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;

/**
 * الحاوية الأصلية لتطبيق الكحلاني للمحاسبة (Al-Kahlani Accounting ERP)
 * - يعمل أوفلاين 100% مباشرة من file:///android_asset/www/index.html بدون WebViewAssetLoader
 * - يحفظ جميع البيانات والاشتراكات والتراخيص محلياً في localStorage
 * - يدعم استيراد ملفات المؤسسة وحزم الفروع (.alk-org.json / .alk-delta.json) والشعارات
 * - يدعم تصدير وحفظ الملفات في Downloads/AlKahlani/ والطباعة المباشرة (A4 / 80mm)
 * - يدعم GPS للخرائط وفتح روابط WhatsApp / SMS / الهاتف
 */
public class MainActivity extends AppCompatActivity {

    private static final int REQ_LOCATION = 1001;
    private static final String START_URL = "file:///android_asset/www/index.html";

    private WebView webView;
    private ValueCallback<Uri[]> pendingFileCallback;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;
    private long lastBackPressMs = 0L;

    private final ActivityResultLauncher<Intent> filePickerLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (pendingFileCallback == null) return;
                Uri[] uris = null;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    ClipData clip = data.getClipData();
                    if (clip != null && clip.getItemCount() > 0) {
                        uris = new Uri[clip.getItemCount()];
                        for (int i = 0; i < clip.getItemCount(); i++) {
                            uris[i] = clip.getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        uris = new Uri[]{data.getData()};
                    }
                }
                pendingFileCallback.onReceiveValue(uris);
                pendingFileCallback = null;
            });

    /** ملتقط الاسترداد المباشر من تطبيق Google Drive أو الجهاز (يدعم .db الحقيقي و .alkdb و .json و .sql) */
    private final ActivityResultLauncher<Intent> nativeRestoreLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
                    deliverNativeRestoreResult(false, true, "", "", false, "تم إلغاء اختيار الملف.");
                    return;
                }
                final Uri uri = result.getData().getData();
                new Thread(() -> handlePickedBackupUri(uri)).start();
            });

    private void handlePickedBackupUri(Uri uri) {
        File tmpDb = null;
        try {
            String displayName = queryDisplayName(uri);
            byte[] bytes = readAllBytesFromUri(uri);
            if (bytes.length == 0) {
                deliverNativeRestoreResult(false, false, displayName, "", false, "الملف المختار فارغ.");
                return;
            }
            if (bytes.length >= 2 && (bytes[0] & 0xFF) == 0x1F && (bytes[1] & 0xFF) == 0x8B) {
                try (GZIPInputStream gis = new GZIPInputStream(new ByteArrayInputStream(bytes));
                     ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] gzBuf = new byte[16384];
                    int r;
                    while ((r = gis.read(gzBuf)) != -1) {
                        bos.write(gzBuf, 0, r);
                    }
                    bytes = bos.toByteArray();
                }
            }
            boolean isSqliteHeader = bytes.length >= 16
                    && new String(bytes, 0, 15, StandardCharsets.US_ASCII).equals("SQLite format 3");
            String lower = displayName.toLowerCase();
            if (isSqliteHeader || lower.endsWith(".db") || lower.endsWith(".db.gz") || lower.endsWith(".sqlite")) {
                tmpDb = new File(getCacheDir(), "restore_tmp_" + System.currentTimeMillis() + ".db");
                try (FileOutputStream fos = new FileOutputStream(tmpDb)) {
                    fos.write(bytes);
                    fos.flush();
                }
                String payloadJson = AlKahlaniDatabaseHelper.extractPayloadFromExternalDb(tmpDb);
                deliverNativeRestoreResult(true, false, displayName, payloadJson, true, "");
            } else {
                String text = new String(bytes, StandardCharsets.UTF_8);
                deliverNativeRestoreResult(true, false, displayName, text, false, "");
            }
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : "تعذّرت قراءة ملف النسخة الاحتياطية.";
            deliverNativeRestoreResult(false, false, "", "", false, msg);
        } finally {
            if (tmpDb != null && tmpDb.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tmpDb.delete();
            }
        }
    }

    private String queryDisplayName(Uri uri) {
        String name = "backup";
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String found = cursor.getString(idx);
                    if (found != null && !found.trim().isEmpty()) name = found.trim();
                }
            }
        } catch (Exception ignored) {
        }
        return name;
    }

    private byte[] readAllBytesFromUri(Uri uri) throws java.io.IOException {
        try (InputStream is = getContentResolver().openInputStream(uri);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            if (is == null) throw new java.io.IOException("تعذّر فتح الملف المختار من Google Drive.");
            byte[] buf = new byte[16384];
            int r;
            while ((r = is.read(buf)) != -1) {
                bos.write(buf, 0, r);
            }
            return bos.toByteArray();
        }
    }

    private void deliverNativeRestoreResult(
            boolean ok,
            boolean cancelled,
            String fileName,
            String content,
            boolean isSqliteDb,
            String error
    ) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            obj.put("cancelled", cancelled);
            obj.put("fileName", fileName != null ? fileName : "");
            obj.put("content", content != null ? content : "");
            obj.put("isSqliteDb", isSqliteDb);
            obj.put("error", error != null ? error : "");
            String b64 = Base64.encodeToString(obj.toString().getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
            runOnUiThread(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "(function(){try{if(typeof window.__onAlkNativeBackupPicked==='function'){window.__onAlkNativeBackupPicked('" + b64 + "');}}catch(e){console.error(e);}})()",
                            null
                    );
                }
            });
        } catch (Exception ignored) {
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @SuppressWarnings("deprecation")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().getDecorView().setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        getWindow().setStatusBarColor(ContextCompat.getColor(this, R.color.brand_dark));

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setSupportZoom(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AlKahlaniBridge(this), "AlKahlaniAndroid");

        // WebViewClient بسيط ومباشر بدون WebViewAssetLoader لتفادي ERR_INVALID_RESPONSE
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";

                if ("file".equals(scheme)) {
                    return false;
                }
                if ("tel".equals(scheme) || "sms".equals(scheme) || "mailto".equals(scheme)
                        || "whatsapp".equals(scheme) || host.contains("wa.me")
                        || host.contains("api.whatsapp.com")
                        || host.contains("drive.google.com")
                        || host.contains("docs.google.com")
                        || host.contains("drive.usercontent.google.com")
                        || host.contains("dropbox.com")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "لا يوجد تطبيق مناسب لفتح الرابط", Toast.LENGTH_SHORT).show();
                    }
                    return true;
                }
                return false;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = filePathCallback;
                boolean allowMultiple = fileChooserParams != null
                        && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                try {
                    Intent docIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    docIntent.addCategory(Intent.CATEGORY_OPENABLE);
                    docIntent.setType("*/*");
                    if (allowMultiple) {
                        docIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    filePickerLauncher.launch(docIntent);
                } catch (Exception ex) {
                    Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                    fallback.addCategory(Intent.CATEGORY_OPENABLE);
                    fallback.setType("*/*");
                    if (allowMultiple) {
                        fallback.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    filePickerLauncher.launch(Intent.createChooser(fallback, "اختر ملفاً"));
                }
                return true;
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin,
                    GeolocationPermissions.Callback callback
            ) {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                            REQ_LOCATION
                    );
                }
            }
        });

        webView.loadUrl(START_URL);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_LOCATION && pendingGeoCallback != null) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ try { return (typeof window.__alkahlaniGoBack === 'function' && window.__alkahlaniGoBack()) ? 'handled' : 'exit'; } catch(e) { return 'exit'; } })()",
                    value -> {
                        if (value != null && value.contains("handled")) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackPressMs < 2000L) {
                            MainActivity.super.onBackPressed();
                        } else {
                            lastBackPressMs = now;
                            Toast.makeText(MainActivity.this, "اضغط رجوع مرة أخرى للخروج من نظام الكحلاني", Toast.LENGTH_SHORT).show();
                        }
                    }
            );
            return;
        }
        super.onBackPressed();
    }

    /** جسر JavaScript لحفظ ملفات SQLite (.db) والمزامنة والرفع المباشر إلى Google Drive والطباعة PDF */
    public class AlKahlaniBridge {
        private final Context context;
        private final AlKahlaniDatabaseHelper dbHelper;

        AlKahlaniBridge(Context context) {
            this.context = context;
            this.dbHelper = new AlKahlaniDatabaseHelper(context);
        }

        @JavascriptInterface
        public long monotonicClock() {
            return SystemClock.elapsedRealtime();
        }

        @JavascriptInterface
        public boolean saveSqliteState(String stateJson, String checksum) {
            return dbHelper.saveStateAtomic(stateJson, checksum);
        }

        @JavascriptInterface
        public boolean saveSqliteSnapshot(String label, String stateJson, String checksum) {
            return dbHelper.saveRollingSnapshot(label, stateJson, checksum);
        }

        @JavascriptInterface
        public String loadSqliteState() {
            return dbHelper.loadLatestState();
        }

        @JavascriptInterface
        public String checkSqliteIntegrity() {
            return dbHelper.checkIntegrityJson();
        }

        @JavascriptInterface
        public boolean exportSqliteDbFile(String filename) {
            try {
                String safeName = (filename != null && !filename.trim().isEmpty() ? filename : "alkahlani_erp.db")
                        .replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                if (!safeName.endsWith(".db") && !safeName.endsWith(".sqlite")) {
                    safeName = safeName + ".db";
                }
                File tmp = new File(context.getCacheDir(), safeName);
                dbHelper.copyDatabaseFileTo(tmp);
                byte[] bytes = readFileBytes(tmp);
                writeBytesToDownloads(safeName, bytes, "application/x-sqlite3");
                final String finalName = safeName;
                runOnUiThread(() ->
                        Toast.makeText(context, "تم تصدير قاعدة SQLite إلى التنزيلات/AlKahlani/" + finalName, Toast.LENGTH_LONG).show()
                );
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر تصدير ملف SQLite: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        @JavascriptInterface
        public boolean shareSqliteToGoogleDrive(String filename) {
            try {
                String safeName = (filename != null && !filename.trim().isEmpty() ? filename : "alkahlani_erp.db")
                        .replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                if (!safeName.endsWith(".db") && !safeName.endsWith(".sqlite")) {
                    safeName = safeName + ".db";
                }
                File shareDir = new File(context.getCacheDir(), "backups");
                File outFile = new File(shareDir, safeName);
                dbHelper.copyDatabaseFileTo(outFile);
                launchDriveOrShareIntent(outFile, "application/octet-stream", safeName);
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّرت مشاركة ملف قاعدة البيانات: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        /** تصدير ورفع قاعدة بيانات SQLite (.db) باسم فرع محدد مباشرة إلى نافذة «تحميل إلى Drive» */
        @JavascriptInterface
        public boolean shareBranchSqliteToGoogleDrive(String filename, String stateJson, String checksum) {
            try {
                String safeName = (filename != null && !filename.trim().isEmpty() ? filename : "alkahlani_branch.db")
                        .replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                if (!safeName.endsWith(".db") && !safeName.endsWith(".sqlite")) {
                    safeName = safeName + ".db";
                }
                File shareDir = new File(context.getCacheDir(), "backups");
                File outFile = new File(shareDir, safeName);
                AlKahlaniDatabaseHelper.writeStandaloneSqliteDb(outFile, stateJson, checksum);
                // Save a local copy in Downloads/AlKahlani as extra safety
                try {
                    writeBytesToDownloads(safeName, readFileBytes(outFile), "application/x-sqlite3");
                } catch (Exception ignored) {
                }
                launchDriveOrShareIntent(outFile, "application/octet-stream", safeName);
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر تجهيز ملف الفرع (.db): " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        /** فتح ملتقط Google Drive الأصلي مباشرة للاسترداد بدون متصفح أو تسجيل دخول (يدعم .db / .alkdb / .json / .sql) */
        @JavascriptInterface
        public boolean pickBackupFromGoogleDrive(boolean preferDriveOnly) {
            runOnUiThread(() -> {
                if (preferDriveOnly) {
                    try {
                        Intent drivePick = new Intent(Intent.ACTION_GET_CONTENT);
                        drivePick.addCategory(Intent.CATEGORY_OPENABLE);
                        drivePick.setType("*/*");
                        drivePick.setPackage("com.google.android.apps.docs");
                        nativeRestoreLauncher.launch(drivePick);
                        return;
                    } catch (Exception ignored) {
                        // Fallback to SAF document picker pointed at Google Drive provider
                    }
                }
                try {
                    Intent docIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    docIntent.addCategory(Intent.CATEGORY_OPENABLE);
                    docIntent.setType("*/*");
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && preferDriveOnly) {
                        docIntent.putExtra(
                                DocumentsContract.EXTRA_INITIAL_URI,
                                Uri.parse("content://com.google.android.apps.docs.storage/document/acc%3D1%3Bdoc%3Dencoded%3D")
                        );
                    }
                    nativeRestoreLauncher.launch(docIntent);
                } catch (Exception ex) {
                    Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                    fallback.addCategory(Intent.CATEGORY_OPENABLE);
                    fallback.setType("*/*");
                    nativeRestoreLauncher.launch(Intent.createChooser(fallback, "استرداد قاعدة البيانات من Google Drive أو الهاتف"));
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean shareTextToGoogleDrive(String filename, String content, String mimeType) {
            try {
                String safeName = filename.replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                File shareDir = new File(context.getCacheDir(), "backups");
                if (!shareDir.exists()) //noinspection ResultOfMethodCallIgnored
                    shareDir.mkdirs();
                File outFile = new File(shareDir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                }
                launchDriveOrShareIntent(outFile, mimeType != null ? mimeType : "application/octet-stream", "نسخة احتياطية — نظام الكحلاني");
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر الإرسال إلى Google Drive: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        @JavascriptInterface
        public boolean shareTextToAnyApp(String filename, String content, String mimeType) {
            try {
                String safeName = filename.replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                File shareDir = new File(context.getCacheDir(), "backups");
                if (!shareDir.exists()) //noinspection ResultOfMethodCallIgnored
                    shareDir.mkdirs();
                File outFile = new File(shareDir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(content.getBytes(StandardCharsets.UTF_8));
                }
                runOnUiThread(() -> {
                    try {
                        Uri contentUri = androidx.core.content.FileProvider.getUriForFile(
                                context,
                                context.getPackageName() + ".fileprovider",
                                outFile
                        );
                        Intent chooserIntent = new Intent(Intent.ACTION_SEND);
                        chooserIntent.setType(mimeType != null ? mimeType : "application/octet-stream");
                        chooserIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                        chooserIntent.putExtra(Intent.EXTRA_SUBJECT, "قاعدة بيانات نظام الكحلاني — " + safeName);
                        chooserIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(chooserIntent, "مشاركة النسخة (Google Drive / واتساب / تيليجرام)"));
                    } catch (Exception e) {
                        Toast.makeText(context, "تعذّرت المشاركة: " + e.getMessage(), Toast.LENGTH_LONG).show();
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean openExternalUrl(String url) {
            if (url == null || url.trim().isEmpty()) return false;
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
                    startActivity(i);
                } catch (Exception e) {
                    Toast.makeText(context, "تعذّر فتح الرابط: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean saveBase64File(String filename, String base64Data, String mimeType) {
            try {
                String safeName = filename.replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                byte[] bytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT);
                writeBytesToDownloads(safeName, bytes, mimeType != null ? mimeType : "application/octet-stream");
                runOnUiThread(() ->
                        Toast.makeText(context, "تم الحفظ في التنزيلات/AlKahlani/" + safeName, Toast.LENGTH_LONG).show()
                );
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر حفظ الملف: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveTextFile(String filename, String content, String mimeType) {
            try {
                String safeName = filename.replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
                byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
                writeBytesToDownloads(safeName, bytes, mimeType != null ? mimeType : "application/json");
                runOnUiThread(() ->
                        Toast.makeText(context, "تم الحفظ في التنزيلات/AlKahlani/" + safeName, Toast.LENGTH_LONG).show()
                );
                return true;
            } catch (Exception e) {
                runOnUiThread(() ->
                        Toast.makeText(context, "تعذّر حفظ الملف: " + e.getMessage(), Toast.LENGTH_LONG).show()
                );
                return false;
            }
        }

        private void launchDriveOrShareIntent(File file, String mimeType, String subject) {
            runOnUiThread(() -> {
                try {
                    Uri contentUri = androidx.core.content.FileProvider.getUriForFile(
                            context,
                            context.getPackageName() + ".fileprovider",
                            file
                    );
                    // 1) Try Google Drive's native "تحميل إلى Drive" dialog directly (no browser login!)
                    try {
                        Intent directDrive = new Intent(Intent.ACTION_SEND);
                        directDrive.setType(mimeType != null ? mimeType : "application/octet-stream");
                        directDrive.putExtra(Intent.EXTRA_STREAM, contentUri);
                        directDrive.putExtra(Intent.EXTRA_TITLE, file.getName());
                        directDrive.putExtra(Intent.EXTRA_SUBJECT, file.getName());
                        directDrive.setClipData(ClipData.newRawUri(file.getName(), contentUri));
                        directDrive.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        directDrive.setPackage("com.google.android.apps.docs");
                        startActivity(directDrive);
                        return;
                    } catch (Exception ignored) {
                        // Drive app not installed or blocked — open native Android chooser
                    }

                    // 2) Fallback: native Android Share Sheet (user can tap Drive / WhatsApp / Telegram)
                    Intent chooserIntent = new Intent(Intent.ACTION_SEND);
                    chooserIntent.setType(mimeType != null ? mimeType : "application/octet-stream");
                    chooserIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                    chooserIntent.putExtra(Intent.EXTRA_TITLE, file.getName());
                    chooserIntent.putExtra(Intent.EXTRA_SUBJECT, subject != null ? subject : file.getName());
                    chooserIntent.setClipData(ClipData.newRawUri(file.getName(), contentUri));
                    chooserIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(chooserIntent, "تحميل إلى Google Drive أو مشاركة النسخة"));
                } catch (Exception e) {
                    Toast.makeText(context, "تعذّر فتح Google Drive: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }

        private byte[] readFileBytes(File file) throws java.io.IOException {
            byte[] data = new byte[(int) file.length()];
            try (java.io.FileInputStream fis = new java.io.FileInputStream(file)) {
                int offset = 0;
                while (offset < data.length) {
                    int r = fis.read(data, offset, data.length - offset);
                    if (r == -1) break;
                    offset += r;
                }
            }
            return data;
        }

        private void writeBytesToDownloads(String safeName, byte[] bytes, String mimeType) throws java.io.IOException {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/AlKahlani");
                Uri uri = context.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new java.io.IOException("تعذّر إنشاء الملف في التنزيلات");
                try (OutputStream os = context.getContentResolver().openOutputStream(uri)) {
                    if (os != null) os.write(bytes);
                }
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "AlKahlani");
                if (!dir.exists()) //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
            }
        }

        @JavascriptInterface
        public void printPage(String jobName) {
            runOnUiThread(() -> {
                try {
                    PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (pm == null) {
                        Toast.makeText(context, "خدمة الطباعة غير متوفرة على هذا الجهاز", Toast.LENGTH_LONG).show();
                        return;
                    }
                    String title = (jobName != null && !jobName.trim().isEmpty())
                            ? jobName.trim()
                            : "Al-Kahlani-Document";
                    PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(title);
                    PrintAttributes attributes = new PrintAttributes.Builder()
                            .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                            .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                            .build();
                    pm.print(title, adapter, attributes);
                } catch (Exception e) {
                    Toast.makeText(context, "تعذّر فتح نافذة الطباعة / PDF: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }
    }
}
