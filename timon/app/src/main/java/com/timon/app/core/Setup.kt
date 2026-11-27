package com.timon.app.core

import android.Manifest
import android.annotation.SuppressLint
import android.app.AppOpsManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import androidx.core.content.ContextCompat
import com.timon.app.service.AssistantService

enum class StepId { MIC, CAMERA, NOTIFICATIONS, OVERLAY, ACCESSIBILITY, AUTOSTART, BATTERY, POPUPS, RECENTS, GEMINI }

enum class StepState { DONE, TODO, MANUAL }

data class SetupStep(
    val id: StepId,
    val title: String,
    val why: String,
    /** Cómo hacerlo en el Poco / HyperOS, paso a paso. */
    val how: String?,
    val state: StepState,
    val required: Boolean,
    val actionLabel: String,
    /** Android no deja comprobarlo: el usuario lo marca a mano. */
    val manual: Boolean = false,
    val secondaryLabel: String? = null,
)

object Setup {
    val isXiaomi: Boolean
        get() = Build.MANUFACTURER.equals("Xiaomi", true) ||
            Build.BRAND.lowercase() in setOf("xiaomi", "redmi", "poco")

    val deviceName: String get() = "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"

    fun runtimePermissionGranted(context: Context, permission: String): Boolean =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    fun accessibilityEnabled(context: Context): Boolean {
        if (Assistant.connected.value) return true
        val am = context.getSystemService(AccessibilityManager::class.java)
        val mine = ComponentName(context, AssistantService::class.java).flattenToString()
        val enabled = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES).orEmpty()
        return enabled.split(':').any { it.equals(mine, ignoreCase = true) } ||
            am.getEnabledAccessibilityServiceList(android.accessibilityservice.AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
                .any { it.resolveInfo.serviceInfo.packageName == context.packageName }
    }

    fun batteryUnrestricted(context: Context): Boolean =
        context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

    /**
     * Permisos propios de MIUI/HyperOS (10008 = inicio automático, 10021 = abrir ventanas en
     * segundo plano). No son API pública: si no se pueden leer devolvemos null.
     */
    @SuppressLint("DiscouragedPrivateApi")
    fun miuiOpAllowed(context: Context, op: Int, xiaomi: Boolean = isXiaomi): Boolean? {
        if (!xiaomi) return null
        return runCatching {
            val ops = context.getSystemService(AppOpsManager::class.java)
            val m = AppOpsManager::class.java.getMethod("checkOpNoThrow", Int::class.javaPrimitiveType, Int::class.javaPrimitiveType, String::class.java)
            (m.invoke(ops, op, Process.myUid(), context.packageName) as Int) == AppOpsManager.MODE_ALLOWED
        }.getOrNull()
    }

    fun steps(context: Context, settings: AppSettings, xiaomi: Boolean = isXiaomi): List<SetupStep> {
        fun st(ok: Boolean) = if (ok) StepState.DONE else StepState.TODO
        fun manual(id: StepId, detected: Boolean?): StepState = when {
            detected == true -> StepState.DONE
            id.name in settings.confirmedSteps -> StepState.DONE
            detected == false -> StepState.TODO
            else -> StepState.MANUAL
        }
        return buildList {
            add(
                SetupStep(
                    StepId.MIC, "Micrófono", "Para escuchar tus órdenes cuando tocas la burbuja.", null,
                    st(runtimePermissionGranted(context, Manifest.permission.RECORD_AUDIO)), true, "Permitir",
                ),
            )
            add(
                SetupStep(
                    StepId.CAMERA, "Cámara", "Para el control por gestos con la cámara frontal. Solo se enciende cuando tú activas los gestos.", null,
                    st(runtimePermissionGranted(context, Manifest.permission.CAMERA)), true, "Permitir",
                ),
            )
            if (Build.VERSION.SDK_INT >= 33) {
                add(
                    SetupStep(
                        StepId.NOTIFICATIONS, "Notificaciones", "Para avisarte con \"Desbloquea para continuar\" y mostrar que la cámara está encendida.", null,
                        st(runtimePermissionGranted(context, Manifest.permission.POST_NOTIFICATIONS)), true, "Permitir",
                    ),
                )
            }
            add(
                SetupStep(
                    StepId.OVERLAY, "Mostrar sobre otras apps", "Para que Timón pueda abrir apps y el navegador mientras usas otra app.",
                    "Busca Timón en la lista y activa \"Permitir mostrar sobre otras apps\".",
                    st(Settings.canDrawOverlays(context)), true, "Abrir ajustes",
                ),
            )
            add(
                SetupStep(
                    StepId.ACCESSIBILITY, "Servicio de accesibilidad",
                    "Es lo que permite a Timón leer la pantalla, mostrar la burbuja del micrófono y tocar, deslizar o escribir por ti.",
                    if (xiaomi) {
                        "Ajustes → Ajustes adicionales → Accesibilidad → Apps descargadas → Timón → actívalo y acepta.\n" +
                            "Si sale \"Ajuste restringido\": vuelve aquí, pulsa \"Info de la app\", toca ⋮ (arriba a la derecha) → " +
                            "\"Permitir ajustes restringidos\" y repite."
                    } else {
                        "Accesibilidad → Apps instaladas / descargadas → Timón → actívalo.\n" +
                            "Si sale \"Ajuste restringido\": pulsa \"Info de la app\", toca ⋮ → \"Permitir ajustes restringidos\" y repite."
                    },
                    st(accessibilityEnabled(context)), true, "Abrir accesibilidad", secondaryLabel = "Info de la app",
                ),
            )
            if (xiaomi) {
                add(
                    SetupStep(
                        StepId.AUTOSTART, "Inicio automático",
                        "HyperOS cierra las apps que no lo tienen. Sin él, la burbuja desaparece al rato.",
                        "Activa el interruptor de Timón en \"Inicio automático\". Si se abre la info de la app, búscalo en esa pantalla.",
                        manual(StepId.AUTOSTART, miuiOpAllowed(context, 10008, xiaomi)), true, "Abrir inicio automático", manual = true,
                    ),
                )
            }
            add(
                SetupStep(
                    StepId.BATTERY, "Batería sin restricciones",
                    "Para que el sistema no detenga el asistente en segundo plano.",
                    if (xiaomi) "Acepta el aviso. Después, en Info de la app → Ahorro de batería, elige \"Sin restricciones\"." else "Acepta el aviso para permitir que Timón funcione en segundo plano.",
                    if (xiaomi) manual(StepId.BATTERY, if (batteryUnrestricted(context)) null else false) else st(batteryUnrestricted(context)),
                    true, "Quitar restricción", manual = xiaomi, secondaryLabel = if (xiaomi) "Ahorro de batería" else null,
                ),
            )
            if (xiaomi) {
                add(
                    SetupStep(
                        StepId.POPUPS, "Ventanas emergentes en segundo plano",
                        "HyperOS lo pide para que Timón pueda abrir apps y el navegador desde la burbuja.",
                        "En \"Otros permisos\", activa \"Mostrar ventanas emergentes mientras se ejecuta en segundo plano\" " +
                            "y también \"Mostrar en la pantalla de bloqueo\".",
                        manual(StepId.POPUPS, miuiOpAllowed(context, 10021, xiaomi)), true, "Abrir otros permisos", manual = true,
                    ),
                )
                add(
                    SetupStep(
                        StepId.RECENTS, "Fijar Timón en recientes",
                        "Así HyperOS no lo cierra al limpiar la memoria.",
                        "Abre las apps recientes, mantén pulsada la tarjeta de Timón y toca el candado 🔒.",
                        manual(StepId.RECENTS, null), false, "Ya lo hice", manual = true,
                    ),
                )
            }
            add(
                SetupStep(
                    StepId.GEMINI, "Clave de Gemini (opcional)",
                    "Para órdenes complejas y el modo investigación. Sin clave, Timón funciona con los comandos básicos.",
                    "Crea una clave gratis en Google AI Studio y pégala en Ajustes.",
                    st(settings.hasApiKey), false, "Ir a ajustes",
                ),
            )
        }
    }

    fun requiredPending(steps: List<SetupStep>): Int = steps.count { it.required && it.state != StepState.DONE }

    // ----- Abrir las pantallas de ajustes correctas -----

    fun launch(context: Context, vararg intents: Intent): Boolean {
        for (i in intents) {
            try {
                context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return true
            } catch (_: ActivityNotFoundException) {
            } catch (_: SecurityException) {
            }
        }
        return false
    }

    fun appDetails(context: Context): Intent =
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))

    fun openOverlay(context: Context) = launch(
        context,
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")),
        appDetails(context),
    )

    fun openAccessibility(context: Context) = launch(
        context,
        Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS),
        appDetails(context),
    )

    fun openAutostart(context: Context) = launch(
        context,
        Intent().setComponent(ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")),
        appDetails(context),
    )

    @SuppressLint("BatteryLife")
    fun requestBattery(context: Context) = launch(
        context,
        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")),
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        appDetails(context),
    )

    fun openMiuiBatterySaver(context: Context) = launch(
        context,
        Intent().setComponent(ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"))
            .putExtra("package_name", context.packageName)
            .putExtra("package_label", "Timón"),
        appDetails(context),
    )

    fun openMiuiOtherPermissions(context: Context) = launch(
        context,
        Intent("miui.intent.action.APP_PERM_EDITOR")
            .setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity")
            .putExtra("extra_pkgname", context.packageName),
        Intent("miui.intent.action.APP_PERM_EDITOR").putExtra("extra_pkgname", context.packageName),
        appDetails(context),
    )

    fun openAiStudio(context: Context) = launch(context, Intent(Intent.ACTION_VIEW, Uri.parse("https://aistudio.google.com/apikey")))
}
