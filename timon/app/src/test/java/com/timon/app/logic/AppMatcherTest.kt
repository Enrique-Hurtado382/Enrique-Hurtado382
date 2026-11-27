package com.timon.app.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AppMatcherTest {
    private val apps = listOf(
        InstalledApp("TikTok", "com.zhiliaoapp.musically"),
        InstalledApp("WhatsApp", "com.whatsapp"),
        InstalledApp("WhatsApp Business", "com.whatsapp.w4b"),
        InstalledApp("YouTube", "com.google.android.youtube"),
        InstalledApp("YouTube Music", "com.google.android.apps.youtube.music"),
        InstalledApp("Cámara", "com.android.camera"),
        InstalledApp("Ajustes", "com.android.settings"),
        InstalledApp("Mercado Libre", "com.mercadolibre"),
        InstalledApp("Chrome", "com.android.chrome"),
    )

    private fun f(s: String) = AppMatcher.find(s, apps)?.packageName

    @Test fun nombresHabladosHabituales() {
        assertEquals("com.zhiliaoapp.musically", f("tik tok"))
        assertEquals("com.zhiliaoapp.musically", f("TikTok"))
        assertEquals("com.whatsapp", f("whatsapp"))
        assertEquals("com.whatsapp", f("guasap"))
        assertEquals("com.google.android.youtube", f("youtube"))
        assertEquals("com.android.camera", f("camara"))
        assertEquals("com.android.settings", f("configuración"))
        assertEquals("com.android.chrome", f("navegador"))
    }

    @Test fun prefijosYErroresDeVoz() {
        assertEquals("com.mercadolibre", f("mercado libre"))
        assertEquals("com.mercadolibre", f("mercado"))
        assertEquals("com.google.android.apps.youtube.music", f("youtube music"))
        assertEquals("com.mercadolibre", f("mercado libri"))
    }

    @Test fun siNoExisteDevuelveNull() {
        assertNull(f("spotify"))
        assertNull(f("volumen al maximo"))
        assertNull(f(""))
    }
}
