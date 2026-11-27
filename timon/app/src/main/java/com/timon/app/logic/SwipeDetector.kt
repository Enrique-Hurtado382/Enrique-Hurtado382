package com.timon.app.logic

import kotlin.math.abs

enum class HandGesture { NEXT, PREVIOUS }

enum class GestureMode(val label: String) {
    MOTION("Mover la mano arriba / abajo"),
    THUMB("Pulgar arriba / abajo"),
    BOTH("Ambos"),
}

/** Posición de la palma en coordenadas normalizadas (0..1, y crece hacia abajo) y gesto de MediaPipe. */
data class HandSample(val x: Float, val y: Float, val gesture: String?, val score: Float)

/**
 * Convierte los fotogramas de MediaPipe en órdenes:
 * - Movimiento: la mano sube rápido -> NEXT (como deslizar hacia arriba en TikTok); baja -> PREVIOUS.
 * - Pulgar: "Thumb_Up" mantenido -> NEXT; "Thumb_Down" -> PREVIOUS.
 */
class SwipeDetector(
    var mode: GestureMode = GestureMode.BOTH,
    /** Recorrido mínimo, en fracción de la altura de la imagen. */
    var minTravel: Float = 0.2f,
    private val windowMs: Long = 650,
    private val cooldownMs: Long = 1100,
    private val thumbFrames: Int = 3,
    private val minScore: Float = 0.6f,
) {
    private val track = ArrayDeque<Pair<Long, HandSample>>()
    private var lastFire = Long.MIN_VALUE / 2
    private var thumbCandidate: String? = null
    private var thumbCount = 0
    private var thumbLatched: String? = null

    fun reset() {
        track.clear()
        thumbCandidate = null
        thumbCount = 0
        thumbLatched = null
    }

    fun onFrame(time: Long, hand: HandSample?): HandGesture? {
        if (hand == null) {
            reset()
            return null
        }
        val cooling = time - lastFire < cooldownMs

        if (mode != GestureMode.MOTION) {
            val g = hand.gesture?.takeIf { hand.score >= minScore && (it == THUMB_UP || it == THUMB_DOWN) }
            if (g == null) {
                thumbCandidate = null
                thumbCount = 0
                thumbLatched = null
            } else {
                if (g == thumbCandidate) thumbCount++ else { thumbCandidate = g; thumbCount = 1 }
                if (!cooling && thumbCount >= thumbFrames && thumbLatched != g) {
                    thumbLatched = g // hay que soltar el gesto para repetirlo
                    return fire(time, if (g == THUMB_UP) HandGesture.NEXT else HandGesture.PREVIOUS)
                }
            }
        }

        if (mode != GestureMode.THUMB) {
            // Durante la pausa tras un gesto ignoramos el movimiento de vuelta de la mano.
            if (cooling) {
                track.clear()
                return null
            }
            track.addLast(time to hand)
            while (track.isNotEmpty() && time - track.first().first > windowMs) track.removeFirst()
            if (!cooling && track.size >= 3) {
                val (_, first) = track.first()
                val dy = hand.y - first.y
                val dx = hand.x - first.x
                if (abs(dy) >= minTravel && abs(dx) < abs(dy) * 0.8f) {
                    return fire(time, if (dy < 0) HandGesture.NEXT else HandGesture.PREVIOUS)
                }
            }
        }
        return null
    }

    private fun fire(time: Long, g: HandGesture): HandGesture {
        lastFire = time
        track.clear()
        return g
    }

    companion object {
        const val THUMB_UP = "Thumb_Up"
        const val THUMB_DOWN = "Thumb_Down"

        /** Sensibilidad 0..1 (ajustes) -> recorrido mínimo. Más sensible = menos recorrido. */
        fun travelFor(sensitivity: Float): Float = 0.32f - 0.2f * sensitivity.coerceIn(0f, 1f)
    }
}
