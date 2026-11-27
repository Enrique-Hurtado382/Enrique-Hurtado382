package com.enriquehurtado.lienzoia.translate

import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions
import kotlinx.coroutines.tasks.await

/**
 * Traduce del español al inglés con ML Kit, totalmente en el teléfono.
 * El modelo de idioma (~30 MB) se descarga una sola vez durante la preparación.
 */
class PromptTranslator {
    private val translator = Translation.getClient(
        TranslatorOptions.Builder()
            .setSourceLanguage(TranslateLanguage.SPANISH)
            .setTargetLanguage(TranslateLanguage.ENGLISH)
            .build(),
    )
    private val languageId = LanguageIdentification.getClient(
        LanguageIdentificationOptions.Builder().setConfidenceThreshold(0.6f).build(),
    )

    suspend fun isModelReady(): Boolean = runCatching {
        RemoteModelManager.getInstance()
            .isModelDownloaded(TranslateRemoteModel.Builder(TranslateLanguage.SPANISH).build())
            .await()
    }.getOrDefault(false)

    suspend fun downloadModel() {
        translator.downloadModelIfNeeded(DownloadConditions.Builder().build()).await()
    }

    /** Devuelve el texto en inglés. Si ya está en inglés (o vacío) lo deja tal cual. */
    suspend fun toEnglish(text: String): String {
        val clean = text.trim()
        if (clean.isEmpty()) return clean
        val lang = runCatching { languageId.identifyLanguage(clean).await() }.getOrDefault("und")
        if (lang == "en") return clean
        // Se traduce línea a línea para respetar los saltos de línea del usuario.
        val out = ArrayList<String>()
        for (line in clean.lines()) {
            out += if (line.isBlank()) line else translator.translate(line).await()
        }
        return out.joinToString("\n").trim()
    }
}
