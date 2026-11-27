package com.enriquehurtado.lienzoia.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

enum class EntryKind { GENERATED, UPSCALED, EDITED }

data class HistoryEntry(
    val id: String,
    val kind: EntryKind,
    val createdAt: Long,
    val width: Int,
    val height: Int,
    val prompt: String = "",
    val promptEn: String = "",
    val negative: String = "",
    val negativeEn: String = "",
    val fullPrompt: String = "",
    val fullNegative: String = "",
    val style: String = "",
    val steps: Int = 0,
    val cfg: Float = 0f,
    val seed: Long = 0,
    val sampler: String = "",
    val scheduler: String = "",
    val durationMs: Long = 0,
    val parentId: String? = null,
    val scale: Int = 1,
) {
    val fileName get() = "$id.png"
    val thumbName get() = "${id}_thumb.jpg"

    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id); put("kind", kind.name); put("createdAt", createdAt)
        put("width", width); put("height", height)
        put("prompt", prompt); put("promptEn", promptEn)
        put("negative", negative); put("negativeEn", negativeEn)
        put("fullPrompt", fullPrompt); put("fullNegative", fullNegative)
        put("style", style); put("steps", steps); put("cfg", cfg.toDouble()); put("seed", seed)
        put("sampler", sampler); put("scheduler", scheduler); put("durationMs", durationMs)
        put("parentId", parentId ?: JSONObject.NULL); put("scale", scale)
    }

    companion object {
        fun fromJson(o: JSONObject) = HistoryEntry(
            id = o.getString("id"),
            kind = runCatching { EntryKind.valueOf(o.optString("kind")) }.getOrDefault(EntryKind.GENERATED),
            createdAt = o.optLong("createdAt"),
            width = o.optInt("width"), height = o.optInt("height"),
            prompt = o.optString("prompt"), promptEn = o.optString("promptEn"),
            negative = o.optString("negative"), negativeEn = o.optString("negativeEn"),
            fullPrompt = o.optString("fullPrompt"), fullNegative = o.optString("fullNegative"),
            style = o.optString("style"), steps = o.optInt("steps"), cfg = o.optDouble("cfg", 0.0).toFloat(),
            seed = o.optLong("seed"), sampler = o.optString("sampler"), scheduler = o.optString("scheduler"),
            durationMs = o.optLong("durationMs"),
            parentId = if (o.isNull("parentId")) null else o.optString("parentId"),
            scale = o.optInt("scale", 1),
        )
    }
}

/** Historial de imágenes: PNG + miniatura + un índice JSON en el almacenamiento privado de la app. */
class HistoryRepository(context: Context) {
    val dir: File = File(context.filesDir, "history").apply { mkdirs() }
    private val indexFile = File(dir, "index.json")
    private val _entries = MutableStateFlow(load())
    val entries: StateFlow<List<HistoryEntry>> = _entries.asStateFlow()

    private fun load(): List<HistoryEntry> = runCatching {
        if (!indexFile.isFile) return emptyList()
        val arr = JSONArray(indexFile.readText())
        (0 until arr.length()).map { HistoryEntry.fromJson(arr.getJSONObject(it)) }
            .filter { File(dir, it.fileName).isFile }
            .sortedByDescending { it.createdAt }
    }.getOrDefault(emptyList())

    private fun persist(list: List<HistoryEntry>) {
        val arr = JSONArray()
        list.forEach { arr.put(it.toJson()) }
        val tmp = File(dir, "index.json.tmp")
        tmp.writeText(arr.toString())
        tmp.renameTo(indexFile)
    }

    fun get(id: String): HistoryEntry? = _entries.value.firstOrNull { it.id == id }
    fun imageFile(e: HistoryEntry) = File(dir, e.fileName)
    fun thumbFile(e: HistoryEntry) = File(dir, e.thumbName)

    private fun newId(): String {
        val base = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        var id = base
        var n = 1
        while (File(dir, "$id.png").exists()) id = "${base}_${n++}"
        return id
    }

    /** Guarda la imagen (PNG sin pérdida) y su miniatura, y la añade al historial. */
    @Synchronized
    fun add(bitmap: Bitmap, template: HistoryEntry): HistoryEntry {
        dir.mkdirs()
        val id = newId()
        val entry = template.copy(id = id, createdAt = System.currentTimeMillis(), width = bitmap.width, height = bitmap.height)
        val tmp = File(dir, "$id.png.tmp")
        tmp.outputStream().buffered().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        tmp.renameTo(imageFile(entry))
        writeThumb(bitmap, thumbFile(entry))
        val list = listOf(entry) + _entries.value
        persist(list)
        _entries.value = list
        return entry
    }

    @Synchronized
    fun delete(id: String) {
        val e = get(id) ?: return
        imageFile(e).delete()
        thumbFile(e).delete()
        val list = _entries.value.filterNot { it.id == id }
        persist(list)
        _entries.value = list
    }

    @Synchronized
    fun clear() {
        dir.listFiles()?.forEach { it.delete() }
        persist(emptyList())
        _entries.value = emptyList()
    }

    private fun writeThumb(src: Bitmap, out: File) {
        val maxSide = 384f
        val s = maxSide / max(src.width, src.height)
        val thumb = if (s < 1f) {
            Bitmap.createScaledBitmap(src, (src.width * s).roundToInt(), (src.height * s).roundToInt(), true)
        } else {
            src
        }
        out.outputStream().buffered().use { thumb.compress(Bitmap.CompressFormat.JPEG, 88, it) }
        if (thumb !== src) thumb.recycle()
    }

    fun loadThumb(e: HistoryEntry): Bitmap? = runCatching {
        BitmapFactory.decodeFile(thumbFile(e).absolutePath)
    }.getOrNull()

    /** Carga la imagen reduciéndola si hace falta para no gastar memoria al mostrarla. */
    fun loadBitmap(e: HistoryEntry, maxSide: Int = Int.MAX_VALUE): Bitmap? = runCatching {
        val path = imageFile(e).absolutePath
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, opts)
        var sample = 1
        while (max(opts.outWidth, opts.outHeight) / (sample * 2) >= maxSide) sample *= 2
        BitmapFactory.decodeFile(path, BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        })
    }.getOrNull()
}
