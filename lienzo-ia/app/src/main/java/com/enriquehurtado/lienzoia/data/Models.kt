package com.enriquehurtado.lienzoia.data

import android.content.Context
import java.io.File

/** Archivo descargable desde Hugging Face, fijado a una revisión concreta y verificado por SHA-256. */
data class ModelFile(
    val id: String,
    val title: String,
    val description: String,
    val url: String,
    val fileName: String,
    val sizeBytes: Long,
    val sha256: String,
)

object ModelCatalog {
    /**
     * Realistic Vision V6.0 B1 (SG161222): modelo de la comunidad basado en SD 1.5, conocido por
     * dibujar personas, manos y cuerpos mucho mejor que el original. Cuantizado a Q8_0 (GGUF)
     * por Second State para stable-diffusion.cpp; incluye su VAE.
     */
    val imageModel = ModelFile(
        id = "realistic-vision-v6",
        title = "Realistic Vision V6.0 B1",
        description = "Modelo de imagen (SD 1.5 de la comunidad, cuantizado Q8_0)",
        url = "https://huggingface.co/second-state/Realistic_Vision_V6.0_B1-GGUF/resolve/" +
            "81bf97de0845f1373bf99b7d9b541642deac3dab/realisticVisionV60B1_v51HyperVAE-Q8_0.gguf",
        fileName = "realisticVisionV60B1_v51HyperVAE-Q8_0.gguf",
        sizeBytes = 1_765_950_304L,
        sha256 = "1325806de9a9a552c143fee1912a21aface359e01b7330ac72dce5aca9c193da",
    )

    /** Real-ESRGAN x4plus (xinntao), en safetensors publicado por Comfy-Org. */
    val upscaler = ModelFile(
        id = "real-esrgan-x4plus",
        title = "Real-ESRGAN x4plus",
        description = "Mejora de resolución ×2 / ×4",
        url = "https://huggingface.co/Comfy-Org/Real-ESRGAN/resolve/" +
            "5fd49b7b278836f48af63ecd314d0f98ab336105/RealESRGAN_x4plus.safetensors",
        fileName = "RealESRGAN_x4plus.safetensors",
        sizeBytes = 66_857_836L,
        sha256 = "37f9a931c215f040aa6d50f711f2cb115f713c46df1d0d6469a8bd7bfe9a60bb",
    )

    val all = listOf(imageModel, upscaler)

    /** Tamaño aproximado del modelo de traducción de ML Kit (español <-> inglés). */
    const val TRANSLATOR_APPROX_BYTES = 30L * 1024 * 1024
}

class ModelStore(context: Context) {
    val dir: File = File(context.filesDir, "models").apply { mkdirs() }

    fun file(model: ModelFile) = File(dir, model.fileName)
    fun partFile(model: ModelFile) = File(dir, model.fileName + ".part")
    private fun marker(model: ModelFile) = File(dir, model.fileName + ".ok")

    /** El archivo está completo y su SHA-256 ya se comprobó al terminar la descarga. */
    fun isReady(model: ModelFile): Boolean {
        val f = file(model)
        return f.isFile && f.length() == model.sizeBytes && marker(model).isFile
    }

    fun markReady(model: ModelFile) {
        marker(model).writeText(model.sha256)
    }

    fun allReady(): Boolean = ModelCatalog.all.all { isReady(it) }

    fun delete(model: ModelFile) {
        file(model).delete()
        partFile(model).delete()
        marker(model).delete()
    }

    fun bytesOnDisk(): Long = dir.listFiles()?.sumOf { it.length() } ?: 0L
}
