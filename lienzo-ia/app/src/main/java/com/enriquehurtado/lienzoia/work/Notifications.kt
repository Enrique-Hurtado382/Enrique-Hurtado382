package com.enriquehurtado.lienzoia.work

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.enriquehurtado.lienzoia.MainActivity
import com.enriquehurtado.lienzoia.R

object Notifications {
    const val CHANNEL_PROGRESS = "progreso"
    const val CHANNEL_RESULTS = "resultados"
    const val ID_PROGRESS = 1
    const val ID_RESULT = 2

    fun createChannels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_PROGRESS, "Progreso", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Progreso de descargas y generación de imágenes"
                setShowBadge(false)
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_RESULTS, "Imágenes terminadas", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Aviso cuando una imagen está lista"
            },
        )
    }

    private fun openApp(context: Context, imageId: String? = null): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (imageId != null) putExtra(MainActivity.EXTRA_IMAGE_ID, imageId)
        }
        return PendingIntent.getActivity(
            context, imageId?.hashCode() ?: 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun cancelAction(context: Context): PendingIntent {
        val intent = Intent(context, WorkService::class.java).setAction(WorkService.ACTION_CANCEL)
        return PendingIntent.getService(context, 1, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun progress(context: Context, state: JobState): android.app.Notification {
        val b = NotificationCompat.Builder(context, CHANNEL_PROGRESS)
            .setSmallIcon(R.drawable.ic_stat_brush)
            .setContentTitle(state.title.ifBlank { "Lienzo IA" })
            .setContentText(state.detail)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(openApp(context))
            .addAction(0, "Cancelar", cancelAction(context))
        val p = state.progress
        if (p == null) b.setProgress(0, 0, true) else b.setProgress(1000, (p * 1000).toInt().coerceIn(0, 1000), false)
        state.preview?.let { b.setLargeIcon(it) }
        if (state.etaSeconds != null && state.etaSeconds > 0) b.setSubText("quedan " + formatDuration(state.etaSeconds))
        return b.build()
    }

    fun result(context: Context, title: String, text: String, imageId: String?, picture: Bitmap?) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val b = NotificationCompat.Builder(context, CHANNEL_RESULTS)
            .setSmallIcon(R.drawable.ic_stat_brush)
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .setContentIntent(openApp(context, imageId))
        if (picture != null) {
            b.setLargeIcon(picture)
            b.setStyle(NotificationCompat.BigPictureStyle().bigPicture(picture).bigLargeIcon(null as Bitmap?))
        }
        NotificationManagerCompat.from(context).notify(ID_RESULT, b.build())
    }
}

fun formatDuration(seconds: Long): String = when {
    seconds < 60 -> "$seconds s"
    seconds < 3600 -> "${seconds / 60} min ${seconds % 60} s"
    else -> "${seconds / 3600} h ${(seconds % 3600) / 60} min"
}
