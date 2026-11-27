package com.enriquehurtado.lienzoia.ui

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.data.Format
import com.enriquehurtado.lienzoia.data.HistoryEntry
import com.enriquehurtado.lienzoia.data.Style
import com.enriquehurtado.lienzoia.engine.SdNative
import com.enriquehurtado.lienzoia.work.GenerationRequest
import com.enriquehurtado.lienzoia.work.Job
import com.enriquehurtado.lienzoia.work.JobRepository
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class CreateViewModel : ViewModel() {
    private val settings = AppGraph.settings

    var prompt by mutableStateOf(settings.draftPrompt)
        private set
    var negative by mutableStateOf(settings.draftNegative)
        private set
    /** Vacío = semilla aleatoria. */
    var seedText by mutableStateOf("")
    var translation by mutableStateOf<String?>(null)
        private set
    private var translateJob: kotlinx.coroutines.Job? = null

    init {
        scheduleTranslation()
    }

    fun onPromptChange(value: String) {
        prompt = value
        settings.draftPrompt = value
        scheduleTranslation()
    }

    fun onNegativeChange(value: String) {
        negative = value
        settings.draftNegative = value
    }

    /** Muestra debajo del campo cómo quedará el texto en inglés (se calcula en el teléfono). */
    fun scheduleTranslation() {
        translateJob?.cancel()
        val text = prompt
        if (text.isBlank() || !settings.current.translate) {
            translation = null
            return
        }
        translateJob = viewModelScope.launch {
            delay(700)
            translation = runCatching { AppGraph.translator.toEnglish(text) }.getOrNull()
        }
    }

    fun generate(context: Context) {
        val s = settings.current
        val request = GenerationRequest(
            prompt = prompt,
            negative = negative,
            useDefaultNegative = s.useDefaultNegative,
            defaultNegative = s.defaultNegative,
            translate = s.translate,
            style = s.style,
            width = s.format.width,
            height = s.format.height,
            steps = s.steps,
            cfg = s.cfg,
            seed = seedText.trim().toLongOrNull()?.takeIf { it >= 0 } ?: -1L,
            samplerMethod = s.samplerMethod,
            scheduler = s.scheduler,
        )
        JobRepository.enqueue(context, Job.Generate(request))
    }

    /** Copia los ajustes de una imagen del historial para repetirla o variarla. */
    fun reuse(e: HistoryEntry) {
        onPromptChange(e.prompt)
        onNegativeChange(e.negative)
        seedText = e.seed.toString()
        val format = Format.entries.firstOrNull { it.width == e.width / e.scale && it.height == e.height / e.scale }
        settings.update { s ->
            s.copy(
                steps = if (e.steps > 0) e.steps else s.steps,
                cfg = if (e.cfg > 0f) e.cfg else s.cfg,
                samplerMethod = e.sampler.ifBlank { s.samplerMethod },
                scheduler = e.scheduler.ifBlank { s.scheduler },
                style = runCatching { Style.valueOf(e.style) }.getOrDefault(s.style),
                format = format ?: s.format,
            )
        }
    }

    /** Segundos estimados según lo que tardaron las imágenes anteriores en este teléfono. */
    fun estimateSeconds(): Long? {
        val s = settings.current
        val backend = if (s.useGpu && SdNative.gpuLoaded && SdNative.hasVulkanDevice()) "Vulkan0" else "CPU"
        val mp = s.format.width * s.format.height / 1_000_000f
        val step = settings.estimateSeconds("step", backend, mp) ?: return null
        val decode = settings.estimateSeconds("decode", backend, mp) ?: (step * 3)
        return (step * s.steps + decode).toLong()
    }
}
