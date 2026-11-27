package com.timon.app

import android.app.Application
import com.timon.app.core.Http
import com.timon.app.core.Notifier
import com.timon.app.core.ReportStore
import com.timon.app.core.SettingsStore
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
    }

    companion object {
        lateinit var instance: TimonApp
            private set
    }
}
