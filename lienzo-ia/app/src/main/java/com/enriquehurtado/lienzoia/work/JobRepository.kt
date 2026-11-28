package com.enriquehurtado.lienzoia.work

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.core.content.ContextCompat
import com.enriquehurtado.lienzoia.data.Style
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean

enum class JobKind { DOWNLOAD, GENERATE, UPSCALE, BENCHMARK }

data class GenerationRequest(
    val prompt: String,
    val negative: String,
    val useDefaultNegative: Boolean,
    val defaultNegative: String,
    val translate: Boolean,
    val style: Style,
    val width: Int,
    val height: Int,
    val steps: Int,
    val cfg: Float,
    val seed: Long,
    val samplerMethod: String,
    val scheduler: String,
)

sealed class Job(val kind: JobKind) {
    data object Download : Job(JobKind.DOWNLOAD)
    data class Generate(val request: GenerationRequest) : Job(JobKind.GENERATE)
    data class Upscale(val sourceId: String, val factor: Int) : Job(JobKind.UPSCALE)
    data object Benchmark : Job(JobKind.BENCHMARK)
}

enum class JobPhase { IDLE, RUNNING, DONE, FAILED, CANCELLED }

data class JobState(
    val phase: JobPhase = JobPhase.IDLE,
    val kind: JobKind? = null,
    val title: String = "",
    val detail: String = "",
    /** 0..1, o null si es indeterminado. */
    val progress: Float? = null,
    val etaSeconds: Long? = null,
    val preview: Bitmap? = null,
    val sourceId: String? = null,
    val resultId: String? = null,
    val error: String? = null,
    val errorDetails: String? = null,
    val translatedPrompt: String? = null,
    val pending: Int = 0,
    val startedAt: Long = 0,
) {
    val running get() = phase == JobPhase.RUNNING
}

/** Cola de trabajos y estado observable compartido entre el servicio y la interfaz. */
object JobRepository {
    private val queue = ConcurrentLinkedQueue<Job>()
    private val _state = MutableStateFlow(JobState())
    val state: StateFlow<JobState> = _state.asStateFlow()
    val cancelRequested = AtomicBoolean(false)

    fun enqueue(context: Context, job: Job) {
        if (job is Job.Download && queue.any { it is Job.Download }) return
        if (job is Job.Benchmark && queue.any { it is Job.Benchmark }) return
        queue.add(job)
        _state.update { it.copy(pending = queue.size) }
        val intent = Intent(context, WorkService::class.java)
        ContextCompat.startForegroundService(context, intent)
    }

    fun poll(): Job? = queue.poll().also { _state.update { s -> s.copy(pending = queue.size) } }
    fun peek(): Job? = queue.peek()
    fun hasPending() = queue.isNotEmpty()

    fun update(transform: (JobState) -> JobState) = _state.update(transform)

    fun cancelAll() {
        queue.clear()
        cancelRequested.set(true)
        com.enriquehurtado.lienzoia.AppGraph.engine.cancel()
        _state.update { it.copy(pending = 0) }
    }

    /** La interfaz ya mostró el resultado o el error: vuelve a reposo. */
    fun dismiss() {
        _state.update { if (it.running) it else JobState(pending = queue.size) }
    }
}
