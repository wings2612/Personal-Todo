package io.github.wings2612.wstodo

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.webkit.JavascriptInterface
import org.json.JSONObject

// Keep large photos below Android's CursorWindow limit, including on older phones.
class Store(private val context: Context): SQLiteOpenHelper(context,"ws.sqlite",null,1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE kv(k TEXT,part INTEGER,v BLOB NOT NULL,PRIMARY KEY(k,part))")
    }
    override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) {
        error("Unsupported data version")
    }

    fun read(key: String): String {
        val out = java.io.ByteArrayOutputStream()
        readableDatabase.rawQuery("SELECT v FROM kv WHERE k=? ORDER BY part", arrayOf(key)).use {
            while(it.moveToNext()) out.write(it.getBlob(0))
        }
        return out.toString("UTF-8")
    }

    private fun write(db: SQLiteDatabase, key: String, value: String) {
        require(key in setOf("workspace","avatar","wall") || key.matches(Regex("gallery-[a-f0-9]{32}")))
        db.delete("kv","k=?", arrayOf(key))
        val data = value.toByteArray()
        val block = 256 * 1024
        for (start in data.indices step block) {
            db.execSQL("INSERT INTO kv VALUES(?,?,?)",
                arrayOf(key,start/block,data.copyOfRange(start,minOf(start+block,data.size))))
        }
    }

    @JavascriptInterface
    @Synchronized
    fun call(json: String): String? = try {
        val request = JSONObject(json)
        if (request.has("get")) read(request.getString("get"))
        else {
            val db = writableDatabase
            val changes = request.getJSONObject("put")
            db.beginTransaction()
            try {
                for (key in changes.keys()) write(db,key,changes.getString(key))
                request.optJSONArray("keep")?.let { ids ->
                    val keep = (0 until ids.length()).map { ids.getString(it) }
                    val unused = mutableListOf<String>()
                    db.rawQuery("SELECT DISTINCT k FROM kv WHERE k LIKE 'gallery-%'",null).use {
                        while(it.moveToNext()) if(it.getString(0) !in keep) unused.add(it.getString(0))
                    }
                    for (key in unused) db.delete("kv","k=?",arrayOf(key))
                }
                db.setTransactionSuccessful()
            } finally { db.endTransaction() }
            if(changes.has("workspace")) runCatching { Reminders.schedule(context, changes.getString("workspace")) }
            "ok"
        }
    } catch (_: Exception) { null }
}
