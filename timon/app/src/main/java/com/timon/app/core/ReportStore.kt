package com.timon.app.core

import com.timon.app.logic.ResearchReport
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.Json
import java.io.File

/** Guarda las investigaciones terminadas en el teléfono (máximo 30). */
class ReportStore(filesDir: File) {
    private val dir = File(filesDir, "investigaciones").apply { mkdirs() }
    private val json = Json { ignoreUnknownKeys = true; prettyPrint = false }
    private val _reports = MutableStateFlow(load())
    val reports: StateFlow<List<ResearchReport>> = _reports

    private fun load(): List<ResearchReport> =
        dir.listFiles { f -> f.extension == "json" }.orEmpty()
            .mapNotNull { f -> runCatching { json.decodeFromString(ResearchReport.serializer(), f.readText()) }.getOrNull() }
            .sortedByDescending { it.createdAt }

    fun get(id: String): ResearchReport? = _reports.value.firstOrNull { it.id == id }

    @Synchronized
    fun save(report: ResearchReport) {
        File(dir, "${report.id}.json").writeText(json.encodeToString(ResearchReport.serializer(), report))
        val all = load()
        all.drop(MAX).forEach { File(dir, "${it.id}.json").delete() }
        _reports.value = all.take(MAX)
    }

    @Synchronized
    fun delete(id: String) {
        File(dir, "$id.json").delete()
        _reports.value = load()
    }

    companion object { const val MAX = 30 }
}
