package com.enriquehurtado.lienzoia.data

/** Textos y presets que se añaden en inglés (el idioma que entiende el modelo). */
object Prompts {
    /** Negativo por defecto: evita manos y dedos deformes y otros fallos de anatomía. */
    const val DEFAULT_NEGATIVE =
        "deformed hands, malformed hands, mutated hands, poorly drawn hands, bad hands, extra fingers, " +
            "missing fingers, fused fingers, too many fingers, extra digit, fewer digits, long fingers, " +
            "bad anatomy, bad proportions, deformed, disfigured, extra limbs, missing limbs, malformed limbs, " +
            "extra arms, extra legs, mutation, ugly, blurry, lowres, worst quality, low quality, " +
            "jpeg artifacts, watermark, signature, text"
}

enum class Style(val label: String, val prefix: String, val suffix: String) {
    NONE("Libre", "", ""),
    PHOTO("Foto", "RAW photo, ", ", 8k uhd, dslr, soft lighting, high quality, film grain"),
    PORTRAIT("Retrato", "close-up portrait photo, ", ", detailed skin, sharp focus, 85mm, bokeh, natural light"),
    CINEMA("Cine", "cinematic film still, ", ", dramatic lighting, anamorphic, shallow depth of field, film grain"),
    ILLUSTRATION("Ilustración", "digital illustration, ", ", vibrant colors, detailed, trending on artstation"),
    ANIME("Anime", "anime style illustration, ", ", cel shading, vibrant colors, clean lines"),
    OIL("Óleo", "oil painting, ", ", visible brush strokes, classical painting, rich colors"),
    WATERCOLOR("Acuarela", "watercolor painting, ", ", soft washes, paper texture, delicate"),
    RENDER3D("3D", "3d render, ", ", octane render, studio lighting, highly detailed"),
    FANTASY("Fantasía", "epic fantasy art, ", ", magical atmosphere, highly detailed, dramatic light"),
}

enum class Format(val label: String, val width: Int, val height: Int) {
    SQUARE("Cuadrado", 512, 512),
    PORTRAIT("Vertical", 512, 768),
    LANDSCAPE("Horizontal", 768, 512),
}

data class SamplerOption(val label: String, val method: String, val scheduler: String)

object Samplers {
    val all = listOf(
        SamplerOption("DPM++ 2M Karras (recomendado)", "dpm++2m", "karras"),
        SamplerOption("Euler a", "euler_a", "discrete"),
        SamplerOption("Euler", "euler", "discrete"),
        SamplerOption("DPM++ 2S a Karras", "dpm++2s_a", "karras"),
        SamplerOption("DPM++ 2M", "dpm++2m", "discrete"),
    )

    fun find(method: String, scheduler: String) =
        all.firstOrNull { it.method == method && it.scheduler == scheduler } ?: all.first()
}
