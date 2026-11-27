package com.enriquehurtado.lienzoia.work

import android.graphics.Bitmap
import com.enriquehurtado.lienzoia.engine.RgbImage

object ImageUtils {
    fun rgbToBitmap(rgb: ByteArray, width: Int, height: Int, channels: Int = 3): Bitmap {
        val px = IntArray(width * height)
        var j = 0
        for (i in px.indices) {
            val r = rgb[j].toInt() and 0xFF
            val g = rgb[j + 1].toInt() and 0xFF
            val b = rgb[j + 2].toInt() and 0xFF
            px[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
            j += channels
        }
        return Bitmap.createBitmap(px, width, height, Bitmap.Config.ARGB_8888)
    }

    fun rgbToBitmap(img: RgbImage): Bitmap = rgbToBitmap(img.rgb, img.width, img.height)

    fun bitmapToRgb(bitmap: Bitmap): RgbImage {
        val w = bitmap.width
        val h = bitmap.height
        val px = IntArray(w * h)
        bitmap.getPixels(px, 0, w, 0, 0, w, h)
        val rgb = ByteArray(w * h * 3)
        var j = 0
        for (p in px) {
            rgb[j] = (p shr 16 and 0xFF).toByte()
            rgb[j + 1] = (p shr 8 and 0xFF).toByte()
            rgb[j + 2] = (p and 0xFF).toByte()
            j += 3
        }
        return RgbImage(w, h, rgb)
    }
}
