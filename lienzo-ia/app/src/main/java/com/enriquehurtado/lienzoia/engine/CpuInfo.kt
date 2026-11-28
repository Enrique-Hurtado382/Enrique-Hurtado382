package com.enriquehurtado.lienzoia.engine

import java.io.File
import kotlin.math.max
import kotlin.math.min

/**
 * Información de los núcleos del procesador para elegir cuántos hilos usar.
 *
 * ggml sincroniza todos sus hilos tras cada operación (miles por paso) con una espera activa:
 * si algún hilo cae en un núcleo lento o el sistema le quita núcleos a la app (p. ej. al
 * bloquear la pantalla), todos esperan y un paso puede tardar decenas de veces más.
 * Por eso se usan solo los núcleos rápidos y nunca más de los que el sistema permite ahora.
 */
object CpuInfo {
    /** Frecuencia máxima de cada núcleo en kHz (vacío si el sistema no la expone). */
    fun maxFreqsKHz(): List<Long> {
        val dir = File("/sys/devices/system/cpu")
        val cpus = dir.listFiles { f -> f.name.matches(Regex("cpu\\d+")) }?.sortedBy { it.name.removePrefix("cpu").toInt() }
            ?: return emptyList()
        return cpus.mapNotNull { cpu ->
            runCatching { File(cpu, "cpufreq/cpuinfo_max_freq").readText().trim().toLong() }.getOrNull()
        }
    }

    /** Núcleos rápidos: todos menos el grupo más lento (si hay grupos distintos). */
    fun pickPerformanceCores(freqs: List<Long>, fallback: Int): Int {
        if (freqs.isEmpty()) return fallback.coerceIn(1, 8)
        val distinct = freqs.distinct().sortedDescending()
        val fast = if (distinct.size == 1) freqs.size else freqs.count { it > distinct.last() }
        return fast.coerceIn(min(2, freqs.size), 8)
    }

    fun performanceCores(): Int {
        val n = Runtime.getRuntime().availableProcessors()
        return pickPerformanceCores(maxFreqsKHz(), max(1, n / 2))
    }

    /** Lista de núcleos en los que el sistema deja correr a la app ahora mismo, p. ej. "0-7". */
    fun allowedCpuList(): String = runCatching {
        File("/proc/self/status").readLines().firstOrNull { it.startsWith("Cpus_allowed_list:") }
            ?.substringAfter(':')?.trim()
    }.getOrNull() ?: ""

    /** Cuenta núcleos de una lista como "0-3,6,7". */
    fun countCpuList(list: String): Int = list.split(',').map { it.trim() }.filter { it.isNotEmpty() }.sumOf { part ->
        val bounds = part.split('-').mapNotNull { it.trim().toIntOrNull() }
        when (bounds.size) {
            1 -> 1
            2 -> max(0, bounds[1] - bounds[0] + 1)
            else -> 0
        }
    }

    fun allowedCpuCount(): Int {
        val n = countCpuList(allowedCpuList())
        return if (n > 0) n else Runtime.getRuntime().availableProcessors()
    }

    /** Hilos a usar: los pedidos (0 = automático), sin pasar nunca de los núcleos permitidos. */
    fun effectiveThreads(requested: Int): Int {
        val wanted = if (requested <= 0) performanceCores() else requested
        return wanted.coerceAtMost(allowedCpuCount()).coerceAtLeast(1)
    }

    /** Descripción legible, p. ej. "8 núcleos: 1×3,40 + 3×3,20 + 4×2,20 GHz". */
    fun describe(): String {
        val freqs = maxFreqsKHz()
        if (freqs.isEmpty()) return "${Runtime.getRuntime().availableProcessors()} núcleos"
        val groups = freqs.groupingBy { it }.eachCount().toSortedMap(compareByDescending { it })
        return "${freqs.size} núcleos: " + groups.entries.joinToString(" + ") { (f, c) ->
            "$c×" + "%.2f".format(f / 1_000_000.0)
        } + " GHz"
    }
}
