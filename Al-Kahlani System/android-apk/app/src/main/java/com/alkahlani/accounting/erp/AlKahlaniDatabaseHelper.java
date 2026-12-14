package com.alkahlani.accounting.erp;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;

/**
 * محرك قاعدة بيانات SQLite الأصلي لنظام الكحلاني للمحاسبة (alkahlani_erp.db)
 * - يعمل بوضع WAL (Write-Ahead Logging) لحماية البيانات من التلف عند انطفاء الهاتف المفاجئ
 * - معاملات ACID كاملة (إما يُحفظ القيد كاملاً أو لا يُحفظ شيء)
 * - يحتفظ تلقائياً بآخر 5 لقطات استرداد داخلية للحماية من فقدان البيانات
 * - يدعم فحص السلامة الفعلي PRAGMA integrity_check وتصدير ملف .db الحقيقي
 */
public class AlKahlaniDatabaseHelper extends SQLiteOpenHelper {

    public static final String DB_NAME = "alkahlani_erp.db";
    private static final int DB_VERSION = 2;
    private static final int MAX_SNAPSHOTS = 5;

    private final Context appContext;

    public AlKahlaniDatabaseHelper(Context context) {
        super(context.getApplicationContext(), DB_NAME, null, DB_VERSION);
        this.appContext = context.getApplicationContext();
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        // تفعيل WAL لمنع تلف قاعدة البيانات عند انقطاع الكهرباء أو إغلاق التطبيق المفاجئ
        db.enableWriteAheadLogging();
        db.execSQL("PRAGMA foreign_keys=ON;");
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
                "CREATE TABLE IF NOT EXISTS erp_state (" +
                        "id INTEGER PRIMARY KEY CHECK (id = 1)," +
                        "payload TEXT NOT NULL," +
                        "checksum TEXT NOT NULL," +
                        "updated_at INTEGER NOT NULL" +
                        ");"
        );
        db.execSQL(
                "CREATE TABLE IF NOT EXISTS erp_snapshots (" +
                        "id INTEGER PRIMARY KEY AUTOINCREMENT," +
                        "label TEXT NOT NULL," +
                        "payload TEXT NOT NULL," +
                        "checksum TEXT NOT NULL," +
                        "created_at INTEGER NOT NULL" +
                        ");"
        );
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_snapshots_created ON erp_snapshots(created_at DESC);");

        String[] syncTables = new String[]{
                "users", "branches", "employees", "roles", "invoices", "returns",
                "customers", "suppliers", "inventory_items", "product_ledger",
                "expenses", "cash_transfers", "stock_transfers",
                "transfer_reconciliations", "branch_approvals", "daily_shift_closings"
        };
        for (String tbl : syncTables) {
            db.execSQL(
                    "CREATE TABLE IF NOT EXISTS " + tbl + " (" +
                            "id TEXT PRIMARY KEY," +
                            "global_id TEXT UNIQUE NOT NULL," +
                            "sync_flag INTEGER NOT NULL DEFAULT 0," +
                            "created_at TEXT NOT NULL," +
                            "updated_at TEXT NOT NULL," +
                            "last_sync_time INTEGER NOT NULL DEFAULT 0," +
                            "user_id TEXT NOT NULL," +
                            "branch_id TEXT NOT NULL," +
                            "payload_json TEXT NOT NULL DEFAULT '{}'" +
                            ");"
            );
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_" + tbl + "_sync ON " + tbl + "(sync_flag, updated_at);");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_" + tbl + "_tenant ON " + tbl + "(user_id, branch_id);");
        }

        db.execSQL(
                "CREATE TABLE IF NOT EXISTS sync_outbox (" +
                        "id TEXT PRIMARY KEY," +
                        "global_id TEXT NOT NULL," +
                        "table_name TEXT NOT NULL," +
                        "operation TEXT NOT NULL," +
                        "record_id TEXT NOT NULL," +
                        "payload_json TEXT NOT NULL," +
                        "user_id TEXT NOT NULL," +
                        "branch_id TEXT NOT NULL," +
                        "created_at TEXT NOT NULL," +
                        "updated_at TEXT NOT NULL," +
                        "retry_count INTEGER NOT NULL DEFAULT 0," +
                        "last_error TEXT," +
                        "status TEXT NOT NULL DEFAULT 'pending'" +
                        ");"
        );
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_sync_outbox_status ON sync_outbox(status, created_at);");

        db.execSQL(
                "CREATE TABLE IF NOT EXISTS monotonic_sync_anchor (" +
                        "id INTEGER PRIMARY KEY CHECK (id = 1)," +
                        "wall_clock_ms INTEGER NOT NULL," +
                        "elapsed_realtime_ms INTEGER NOT NULL," +
                        "boot_epoch INTEGER NOT NULL DEFAULT 1," +
                        "updated_at TEXT NOT NULL" +
                        ");"
        );
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        onCreate(db);
    }

    /** حفظ ذرّي (ACID Transaction) لحالة النظام مع بصمة SHA-256 */
    public synchronized boolean saveStateAtomic(String payload, String checksum) {
        if (payload == null || payload.isEmpty()) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            ContentValues cv = new ContentValues();
            cv.put("id", 1);
            cv.put("payload", payload);
            cv.put("checksum", checksum != null ? checksum : "");
            cv.put("updated_at", System.currentTimeMillis());
            db.insertWithOnConflict("erp_state", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
            db.setTransactionSuccessful();
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            db.endTransaction();
        }
    }

    /** حفظ لقطة استرداد داخلية والاحتفاظ بآخر 5 لقطات فقط لتوفير مساحة الهاتف */
    public synchronized boolean saveRollingSnapshot(String label, String payload, String checksum) {
        if (payload == null || payload.isEmpty()) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            ContentValues cv = new ContentValues();
            cv.put("label", label != null ? label : "auto");
            cv.put("payload", payload);
            cv.put("checksum", checksum != null ? checksum : "");
            cv.put("created_at", System.currentTimeMillis());
            db.insert("erp_snapshots", null, cv);

            db.execSQL(
                    "DELETE FROM erp_snapshots WHERE id NOT IN (" +
                            "SELECT id FROM erp_snapshots ORDER BY id DESC LIMIT " + MAX_SNAPSHOTS +
                            ");"
            );
            db.setTransactionSuccessful();
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            db.endTransaction();
        }
    }

    /** استرجاع أحدث حالة سليمة من SQLite */
    public synchronized String loadLatestState() {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT payload FROM erp_state WHERE id = 1 LIMIT 1", null)) {
            if (c.moveToFirst()) {
                return c.getString(0);
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    /** فحص سلامة ملف SQLite الحقيقي عبر PRAGMA integrity_check */
    public synchronized String checkIntegrityJson() {
        String status = "unknown";
        int snapshots = 0;
        long sizeBytes = 0L;
        boolean ok = false;
        try {
            SQLiteDatabase db = getReadableDatabase();
            try (Cursor c = db.rawQuery("PRAGMA integrity_check;", null)) {
                if (c.moveToFirst()) {
                    status = c.getString(0);
                    ok = "ok".equalsIgnoreCase(status);
                }
            }
            try (Cursor c2 = db.rawQuery("SELECT COUNT(*) FROM erp_snapshots;", null)) {
                if (c2.moveToFirst()) {
                    snapshots = c2.getInt(0);
                }
            }
            File dbFile = appContext.getDatabasePath(DB_NAME);
            if (dbFile != null && dbFile.exists()) {
                sizeBytes = dbFile.length();
            }
        } catch (Exception e) {
            status = e.getMessage() != null ? e.getMessage().replace("\"", "'") : "error";
        }
        long sizeKb = Math.max(1L, sizeBytes / 1024L);
        return "{\"ok\":" + ok + ",\"status\":\"" + status + "\",\"sizeKb\":" + sizeKb +
                ",\"snapshots\":" + snapshots + ",\"journalMode\":\"WAL\",\"engine\":\"Android SQLite\"}";
    }

    /** دمج سجل WAL في الملف الأساسي ونسخ ملف .db الحقيقي إلى مسار الوجهة */
    public synchronized File copyDatabaseFileTo(File destFile) throws IOException {
        SQLiteDatabase db = getWritableDatabase();
        try (Cursor c = db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE);", null)) {
            c.moveToFirst();
        } catch (Exception ignored) {
        }
        File src = appContext.getDatabasePath(DB_NAME);
        if (src == null || !src.exists()) {
            throw new IOException("ملف قاعدة البيانات غير موجود بعد — قم بحفظ حركة واحدة أولاً.");
        }
        File parent = destFile.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(destFile)) {
            byte[] buf = new byte[8192];
            int len;
            while ((len = in.read(buf)) > 0) {
                out.write(buf, 0, len);
            }
            out.flush();
        }
        return destFile;
    }

    /** إنشاء ملف SQLite (.db) مستقل ونظيف لفرع محدد جاهز للرفع المباشر إلى Google Drive */
    public static File writeStandaloneSqliteDb(File destFile, String payload, String checksum) throws IOException {
        if (payload == null || payload.isEmpty()) {
            throw new IOException("لا توجد بيانات صالحة لتصدير قاعدة البيانات.");
        }
        File parent = destFile.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }
        if (destFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            destFile.delete();
        }
        SQLiteDatabase outDb = null;
        try {
            outDb = SQLiteDatabase.openOrCreateDatabase(destFile, null);
            outDb.execSQL(
                    "CREATE TABLE IF NOT EXISTS erp_state (" +
                            "id INTEGER PRIMARY KEY CHECK (id = 1)," +
                            "payload TEXT NOT NULL," +
                            "checksum TEXT NOT NULL," +
                            "updated_at INTEGER NOT NULL" +
                            ");"
            );
            ContentValues cv = new ContentValues();
            cv.put("id", 1);
            cv.put("payload", payload);
            cv.put("checksum", checksum != null ? checksum : "");
            cv.put("updated_at", System.currentTimeMillis());
            outDb.insertWithOnConflict("erp_state", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
        } finally {
            if (outDb != null) {
                try {
                    outDb.close();
                } catch (Exception ignored) {
                }
            }
        }
        return destFile;
    }

    /** التحقق من ملف SQLite (.db) خارجي مستورد من Google Drive واستخراج حالة النظام JSON منه بأمان */
    public static String extractPayloadFromExternalDb(File externalDbFile) throws IOException {
        if (externalDbFile == null || !externalDbFile.exists() || externalDbFile.length() < 100) {
            throw new IOException("ملف قاعدة البيانات (.db) فارغ أو غير صالح.");
        }
        SQLiteDatabase extDb = null;
        try {
            extDb = SQLiteDatabase.openDatabase(
                    externalDbFile.getAbsolutePath(),
                    null,
                    SQLiteDatabase.OPEN_READONLY
            );
            try (Cursor ic = extDb.rawQuery("PRAGMA integrity_check;", null)) {
                if (ic.moveToFirst()) {
                    String status = ic.getString(0);
                    if (!"ok".equalsIgnoreCase(status)) {
                        throw new IOException("ملف SQLite تالف أو غير مكتمل: " + status);
                    }
                }
            }
            // Primary table: erp_state (created by Android APK)
            try (Cursor c = extDb.rawQuery("SELECT payload FROM erp_state WHERE id = 1 LIMIT 1;", null)) {
                if (c.moveToFirst()) {
                    String json = c.getString(0);
                    if (json != null && !json.trim().isEmpty()) {
                        return json;
                    }
                }
            } catch (Exception ignored) {
            }
            // Fallback table: erp_full_snapshot (created by Web sqliteBinary or .sql dump)
            try (Cursor c2 = extDb.rawQuery("SELECT payload_json FROM erp_full_snapshot WHERE id = 1 LIMIT 1;", null)) {
                if (c2.moveToFirst()) {
                    String json = c2.getString(0);
                    if (json != null && !json.trim().isEmpty()) {
                        return json;
                    }
                }
            } catch (Exception ignored) {
            }
            try (Cursor c3 = extDb.rawQuery("SELECT state_json FROM erp_full_snapshot WHERE id = 1 LIMIT 1;", null)) {
                if (c3.moveToFirst()) {
                    String json = c3.getString(0);
                    if (json != null && !json.trim().isEmpty()) {
                        return json;
                    }
                }
            } catch (Exception ignored) {
            }
            throw new IOException("ملف SQLite المختار لا يحتوي على بيانات نظام الكحلاني (erp_state).");
        } finally {
            if (extDb != null) {
                try {
                    extDb.close();
                } catch (Exception ignored) {
                }
            }
        }
    }
}
