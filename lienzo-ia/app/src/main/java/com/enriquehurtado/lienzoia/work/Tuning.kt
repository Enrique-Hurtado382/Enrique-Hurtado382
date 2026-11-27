package com.enriquehurtado.lienzoia.work

/**
 * Ajustes del decodificador VAE (el paso que más RAM pide), medidos a 512×768:
 *  - sin mosaicos y convolución directa (por defecto): ~1 GB extra, imagen idéntica, el más rápido.
 *  - modo ahorro: mosaicos de 256 px con 25 % de solape: ~180 MB extra, algo más lento
 *    y con diferencias leves en la imagen (la VAE pierde un poco de contexto global).
 * La convolución directa se activa siempre en el contexto nativo (lienzo_engine.h).
 */
object Tuning {
    fun vaeTiling(width: Int, height: Int, lowMemory: Boolean): Boolean = lowMemory
    fun vaeTileSize(lowMemory: Boolean): Int = 256
    fun vaeTileOverlap(lowMemory: Boolean): Float = 0.25f
}
