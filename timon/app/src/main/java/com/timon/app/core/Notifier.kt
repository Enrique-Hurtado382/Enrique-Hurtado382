package com.timon.app.core

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.timon.app.MainActivity
import com.timon.app.R

class Notifier(private val context: Context) {
    private val nm = NotificationManagerCompat.from(context)

    fun createChannels() {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannels(
            listOf(
                NotificationChannel(CH_UNLOCK, "Desbloqueo necesario", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Cuando una tarea necesita que desbloquees el teléfono o pongas tu PIN"
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                    enableVibration(true)
                },
                NotificationChannel(CH_GESTURES, "Cámara de gestos activa", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Visible mientras la cámara frontal detecta tus gestos"
                    setShowBadge(false)
                },
                NotificationChannel(CH_INFO, "Avisos del asistente", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "Límite de Gemini, tareas canceladas e investigaciones terminadas"
                },
            ),
        )
    }

    private fun canPost(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED ||
            android.os.Build.VERSION.SDK_INT < 33

    private fun openApp(extra: String? = null, value: String? = null, request: Int = 0): PendingIntent {
        val i = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        if (extra != null) i.putExtra(extra, value)
        return PendingIntent.getActivity(context, request, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun action(action: String, request: Int): PendingIntent =
        PendingIntent.getBroadcast(
            context, request, Intent(context, ActionReceiver::class.java).setAction(action),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    @SuppressLint("MissingPermission")
    fun showUnlock(text: String) {
        if (!canPost()) return
        val n = NotificationCompat.Builder(context, CH_UNLOCK)
            .setSmallIcon(R.drawable.ic_lock)
            .setContentTitle("Desbloquea para continuar")
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(0, "Ya está, continuar", action(ActionReceiver.CONTINUE, 1))
            .addAction(0, "Cancelar tarea", action(ActionReceiver.CANCEL, 2))
            .build()
        nm.notify(ID_UNLOCK, n)
    }

    fun cancelUnlock() = nm.cancel(ID_UNLOCK)

    fun gestureNotification(): Notification =
        NotificationCompat.Builder(context, CH_GESTURES)
            .setSmallIcon(R.drawable.ic_hand)
            .setContentTitle("Control por gestos activo")
            .setContentText("Cámara frontal encendida · mano arriba: siguiente · abajo: anterior")
            .setStyle(
                NotificationCompat.BigTextStyle().bigText(
                    "La cámara frontal está encendida y se procesa solo en tu teléfono, sin internet.\n" +
                        "Mano hacia arriba: siguiente vídeo · Mano hacia abajo: anterior.",
                ),
            )
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(openApp(request = 3))
            .addAction(0, "Desactivar cámara", action(ActionReceiver.STOP_GESTURES, 4))
            .build()

    @SuppressLint("MissingPermission")
    fun info(id: Int, title: String, text: String, extra: String? = null, value: String? = null) {
        if (!canPost()) return
        val n = NotificationCompat.Builder(context, CH_INFO)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setContentIntent(openApp(extra, value, request = 10 + id))
            .build()
        nm.notify(id, n)
    }

    companion object {
        const val CH_UNLOCK = "unlock"
        const val CH_GESTURES = "gestures"
        const val CH_INFO = "info"
        const val ID_UNLOCK = 10
        const val ID_GESTURES = 20
        const val ID_QUOTA = 30
        const val ID_TASK = 31
        const val ID_RESEARCH = 32
    }
}
