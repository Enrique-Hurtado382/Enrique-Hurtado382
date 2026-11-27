package com.enriquehurtado.lienzoia

import android.app.Application
import com.enriquehurtado.lienzoia.data.HistoryRepository
import com.enriquehurtado.lienzoia.data.ModelStore
import com.enriquehurtado.lienzoia.data.SettingsStore
import com.enriquehurtado.lienzoia.engine.EngineManager
import com.enriquehurtado.lienzoia.translate.PromptTranslator
import com.enriquehurtado.lienzoia.work.Notifications

/** Dependencias compartidas de la app (una sola instancia de cada cosa). */
object AppGraph {
    lateinit var app: Application
        private set
    val settings by lazy { SettingsStore(app) }
    val models by lazy { ModelStore(app) }
    val history by lazy { HistoryRepository(app) }
    val engine by lazy { EngineManager(app) }
    val translator by lazy { PromptTranslator() }

    fun init(application: Application) {
        app = application
    }
}

class LienzoApp : Application() {
    override fun onCreate() {
        super.onCreate()
        AppGraph.init(this)
        Notifications.createChannels(this)
        // Si la app se cerró en mitad de un trabajo con GPU, la GPU no es estable en este
        // teléfono: se vuelve a la CPU automáticamente y se avisa al usuario.
        val settings = AppGraph.settings
        if (settings.gpuRunInProgress) {
            settings.gpuRunInProgress = false
            settings.gpuCrashNotice = true
            settings.update { it.copy(useGpu = false) }
        }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        AppGraph.engine.onTrimMemory(level)
    }
}
