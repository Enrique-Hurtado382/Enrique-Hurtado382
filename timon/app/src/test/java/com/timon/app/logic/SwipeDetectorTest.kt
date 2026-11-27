package com.timon.app.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SwipeDetectorTest {
    private fun hand(y: Float, x: Float = 0.5f, g: String? = "None", score: Float = 0.9f) = HandSample(x, y, g, score)

    @Test fun manoHaciaArribaEsSiguiente() {
        val d = SwipeDetector(GestureMode.MOTION, minTravel = 0.2f)
        assertNull(d.onFrame(0, hand(0.7f)))
        assertNull(d.onFrame(100, hand(0.6f)))
        assertEquals(HandGesture.NEXT, d.onFrame(200, hand(0.45f)))
    }

    @Test fun manoHaciaAbajoEsAnterior() {
        val d = SwipeDetector(GestureMode.MOTION, minTravel = 0.2f)
        d.onFrame(0, hand(0.3f)); d.onFrame(100, hand(0.4f))
        assertEquals(HandGesture.PREVIOUS, d.onFrame(200, hand(0.55f)))
    }

    @Test fun movimientoLentoOHorizontalNoCuenta() {
        val d = SwipeDetector(GestureMode.MOTION, minTravel = 0.2f)
        // Lento: 0.3 de recorrido en 1,5 s (fuera de la ventana de 650 ms).
        for (i in 0..15) assertNull(d.onFrame(i * 100L, hand(0.7f - i * 0.02f)))
        val h = SwipeDetector(GestureMode.MOTION, minTravel = 0.2f)
        h.onFrame(0, hand(0.5f, x = 0.2f)); h.onFrame(100, hand(0.4f, x = 0.5f))
        assertNull(h.onFrame(200, hand(0.3f, x = 0.8f)))
    }

    @Test fun pausaTrasGestoEvitaRebote() {
        val d = SwipeDetector(GestureMode.MOTION, minTravel = 0.2f)
        d.onFrame(0, hand(0.7f)); d.onFrame(100, hand(0.6f))
        assertEquals(HandGesture.NEXT, d.onFrame(200, hand(0.45f)))
        // La mano vuelve a bajar justo después: no debe contar como "anterior".
        assertNull(d.onFrame(300, hand(0.55f)))
        assertNull(d.onFrame(400, hand(0.7f)))
        assertNull(d.onFrame(800, hand(0.72f)))
    }

    @Test fun pulgarMantenidoTresFotogramas() {
        val d = SwipeDetector(GestureMode.THUMB)
        assertNull(d.onFrame(0, hand(0.5f, g = "Thumb_Up")))
        assertNull(d.onFrame(80, hand(0.5f, g = "Thumb_Up")))
        assertEquals(HandGesture.NEXT, d.onFrame(160, hand(0.5f, g = "Thumb_Up")))
        // Mantenerlo no repite el gesto.
        assertNull(d.onFrame(2000, hand(0.5f, g = "Thumb_Up")))
        d.onFrame(2100, null)
        d.onFrame(2200, hand(0.5f, g = "Thumb_Down")); d.onFrame(2280, hand(0.5f, g = "Thumb_Down"))
        assertEquals(HandGesture.PREVIOUS, d.onFrame(2360, hand(0.5f, g = "Thumb_Down")))
    }

    @Test fun sensibilidad() {
        assertEquals(0.32f, SwipeDetector.travelFor(0f), 0.001f)
        assertEquals(0.12f, SwipeDetector.travelFor(1f), 0.001f)
    }
}
