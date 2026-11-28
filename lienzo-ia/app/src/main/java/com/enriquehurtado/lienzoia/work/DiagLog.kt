package com.enriquehurtado.lienzoia.work

import android.app.ActivityManager
import android.content.Context
import android.os.PowerManager
import android.util.Log
import com.enriquehurtado.lienzoia.engine.CpuInfo
import java.text.SimpleDateFormat
import java.util.ArrayDeque
import java.util.Date
import java.util.Locale

/** Registro de diagnóstico de la app (se ve en Ajustes › Ver registro técnico). */
object DiagLog {
    private val lines = ArrayDeque<String>()
    private val time = SimpleDateFormat("HH:mm:ss", Locale.US)

    @Synchronized
    fun add(line: String) {
        Log.i("LienzoDiag", line)
        lines.addLast(time.format(Date()) + "  " + line)
        while (lines.size > 400) lines.removeFirst()
    }

    @Synchronized
    fun text(): String = lines.joinToString("\n")

    /** Estado del teléfono: pantalla, núcleos permitidos, temperatura y memoria libre. */
    fun deviceState(context: Context): String {
        val pm = context.getSystemService(PowerManager::class.java)
        val screen = if (pm.isInteractive) "pantalla encendida" else "pantalla APAGADA"
        val thermal = when (pm.currentThermalStatus) {
            PowerManager.THERMAL_STATUS_NONE -> "temp. normal"
            PowerManager.THERMAL_STATUS_LIGHT -> "temp. algo alta"
            PowerManager.THERMAL_STATUS_MODERATE -> "temp. alta"
            PowerManager.THERMAL_STATUS_SEVERE -> "temp. MUY alta"
            else -> "temp. crítica"
        }
        val saver = if (pm.isPowerSaveMode) " · AHORRO DE BATERÍA" else ""
        val am = context.getSystemService(ActivityManager::class.java)
        val mem = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        return "$screen · CPUs ${CpuInfo.allowedCpuList()} · $thermal$saver · RAM libre ${mem.availMem / 1_048_576} MB"
    }
}
