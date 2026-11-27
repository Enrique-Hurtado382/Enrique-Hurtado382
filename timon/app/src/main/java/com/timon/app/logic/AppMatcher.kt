package com.timon.app.logic

data class InstalledApp(val label: String, val packageName: String)

/** Encuentra la app que el usuario nombró por voz ("abre tik tok", "abre el WhatsApp"). */
object AppMatcher {
    /** Nombres hablados habituales -> nombres (o paquetes) reales. */
    private val aliases: Map<String, List<String>> = mapOf(
        "tiktok" to listOf("tiktok", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill"),
        "whatsapp" to listOf("whatsapp", "com.whatsapp", "com.whatsapp.w4b"),
        "guasap" to listOf("whatsapp", "com.whatsapp"),
        "wasap" to listOf("whatsapp", "com.whatsapp"),
        "insta" to listOf("instagram", "com.instagram.android"),
        "face" to listOf("facebook", "com.facebook.katana"),
        "feis" to listOf("facebook", "com.facebook.katana"),
        "youtube" to listOf("youtube", "com.google.android.youtube"),
        "yutub" to listOf("youtube", "com.google.android.youtube"),
        "mapas" to listOf("maps", "com.google.android.apps.maps"),
        "google maps" to listOf("maps", "com.google.android.apps.maps"),
        "correo" to listOf("gmail", "com.google.android.gm"),
        "camara" to listOf("camara", "camera", "com.android.camera"),
        "ajustes" to listOf("ajustes", "configuracion", "settings", "com.android.settings"),
        "configuracion" to listOf("ajustes", "configuracion", "settings", "com.android.settings"),
        "galeria" to listOf("galeria", "gallery", "fotos", "com.miui.gallery"),
        "fotos" to listOf("fotos", "google fotos", "photos", "com.google.android.apps.photos", "galeria"),
        "navegador" to listOf("chrome", "com.android.chrome", "navegador", "browser", "com.mi.globalbrowser"),
        "chrome" to listOf("chrome", "com.android.chrome"),
        "calculadora" to listOf("calculadora", "calculator", "com.miui.calculator"),
        "reloj" to listOf("reloj", "clock", "com.android.deskclock"),
        "alarma" to listOf("reloj", "clock", "com.android.deskclock"),
        "telefono" to listOf("telefono", "phone", "com.android.contacts", "com.google.android.dialer"),
        "mensajes" to listOf("mensajes", "messages", "com.google.android.apps.messaging"),
        "play store" to listOf("play store", "com.android.vending"),
        "tienda" to listOf("play store", "com.android.vending"),
        "spotify" to listOf("spotify", "com.spotify.music"),
        "netflix" to listOf("netflix", "com.netflix.mediaclient"),
        "telegram" to listOf("telegram", "org.telegram.messenger"),
        "twitter" to listOf("x", "com.twitter.android"),
        "equis" to listOf("x", "com.twitter.android"),
        "messenger" to listOf("messenger", "com.facebook.orca"),
    )

    fun find(spoken: String, apps: List<InstalledApp>): InstalledApp? {
        val q = Text.normalize(spoken)
        if (q.isEmpty() || apps.isEmpty()) return null
        val qc = q.replace(" ", "")
        val byPackage = apps.associateBy { it.packageName }

        // 1. Alias conocidos: primero por paquete exacto, luego por nombre.
        (aliases[q] ?: aliases[qc])?.let { targets ->
            for (t in targets) {
                byPackage[t]?.let { return it }
                apps.firstOrNull { Text.compact(it.label) == t.replace(" ", "") }?.let { return it }
            }
        }

        // 2. Nombre exacto (sin tildes ni espacios).
        apps.firstOrNull { Text.compact(it.label) == qc }?.let { return it }

        // 3. Empieza por / contiene lo dicho (se prefiere el nombre más corto).
        apps.filter { Text.compact(it.label).startsWith(qc) }.minByOrNull { it.label.length }?.let { return it }
        if (qc.length >= 3) {
            apps.filter { Text.compact(it.label).contains(qc) }.minByOrNull { it.label.length }?.let { return it }
        }

        // 4. Parecido aproximado (errores del reconocimiento de voz).
        val best = apps.map { it to Text.similarity(Text.compact(it.label), qc) }.maxByOrNull { it.second }
        return if (best != null && best.second >= 0.72) best.first else null
    }
}
