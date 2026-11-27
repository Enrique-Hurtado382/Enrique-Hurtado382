package com.timon.app

import android.app.ActivityManager
import android.app.Application
import android.os.Build
import android.os.Process
import com.timon.app.core.Http
import com.timon.app.core.Notifier
import com.timon.app.core.ReportStore
import com.timon.app.core.SettingsStore
import com.timon.app.gestures.GestureBridge
import com.timon.app.logic.GeminiClient

class TimonApp : Application() {
    lateinit var settings: SettingsStore
        private set
    lateinit var notifier: Notifier
        private set
    lateinit var reports: ReportStore
        private set
    lateinit var gemini: GeminiClient
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        settings = SettingsStore(this)
        notifier = Notifier(this).also { it.createChannels() }
        reports = ReportStore(filesDir)
        gemini = GeminiClient(transport = Http, apiKey = { settings.apiKey() }, model = { settings.current.model })
        if (isMainProcess()) GestureBridge.register(this)
    }

    private fun isMainProcess(): Boolean {
        val name = if (Build.VERSION.SDK_INT >= 28) {
            getProcessName()
        } else {
            getSystemService(ActivityManager::class.java)?.runningAppProcesses
                ?.firstOrNull { it.pid == Process.myPid() }?.processName
        }
        return name == null || name == packageName
    }

    companion object {
        lateinit var instance: TimonApp
            private set
    }
}
