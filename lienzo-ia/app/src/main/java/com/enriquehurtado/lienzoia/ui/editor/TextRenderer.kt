package com.enriquehurtado.lienzoia.ui.editor

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.core.content.res.ResourcesCompat
import com.enriquehurtado.lienzoia.R
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin

/**
 * Una capa de texto. Posición y tamaños son relativos a la imagen, así el mismo diseño
 * se dibuja igual en la vista previa (pantalla) y en la imagen final (resolución completa).
 */
data class TextLayer(
    val id: Long,
    val text: String = "Tu texto",
    val fontIndex: Int = 1,
    /** Tamaño de letra como fracción del ancho de la imagen. */
    val sizeFrac: Float = 0.11f,
    val color: Int = 0xFFFFFFFF.toInt(),
    val opacity: Float = 1f,
    val strokeEnabled: Boolean = true,
    val strokeColor: Int = 0xFF000000.toInt(),
    /** Grosor del borde como fracción del tamaño de letra. */
    val strokeFrac: Float = 0.08f,
    val shadowEnabled: Boolean = false,
    val shadowColor: Int = 0xCC000000.toInt(),
    /** Difuminado y distancia de la sombra como fracción del tamaño de letra. */
    val shadowBlurFrac: Float = 0.08f,
    val shadowDistFrac: Float = 0.06f,
    val rotation: Float = 0f,
    val cx: Float = 0.5f,
    val cy: Float = 0.15f,
)

data class EditorFont(val label: String, val resId: Int?, val system: Typeface? = null)

object EditorFonts {
    val all = listOf(
        EditorFont("Sistema", null, Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)),
        EditorFont("Anton", R.font.anton),
        EditorFont("Bebas Neue", R.font.bebas_neue),
        EditorFont("Bangers", R.font.bangers),
        EditorFont("Oswald", R.font.oswald),
        EditorFont("Righteous", R.font.righteous),
        EditorFont("Lobster", R.font.lobster),
        EditorFont("Pacifico", R.font.pacifico),
        EditorFont("Dancing Script", R.font.dancing_script),
        EditorFont("Caveat", R.font.caveat),
        EditorFont("Permanent Marker", R.font.permanent_marker),
        EditorFont("Playfair Display", R.font.playfair_display),
        EditorFont("Special Elite", R.font.special_elite),
        EditorFont("Creepster", R.font.creepster),
        EditorFont("Press Start 2P", R.font.press_start),
        EditorFont("Serif", null, Typeface.create(Typeface.SERIF, Typeface.BOLD)),
    )

    private val cache = HashMap<Int, Typeface>()

    @Synchronized
    fun typeface(context: Context, index: Int): Typeface {
        val i = index.coerceIn(0, all.lastIndex)
        return cache.getOrPut(i) {
            val f = all[i]
            f.system ?: f.resId?.let { ResourcesCompat.getFont(context, it) } ?: Typeface.DEFAULT_BOLD
        }
    }

    fun composeFamily(index: Int): FontFamily {
        val f = all[index.coerceIn(0, all.lastIndex)]
        return when {
            f.resId != null -> FontFamily(Font(f.resId))
            f.label == "Serif" -> FontFamily.Serif
            else -> FontFamily.SansSerif
        }
    }

    fun composeWeight(index: Int): FontWeight? = if (all[index.coerceIn(0, all.lastIndex)].resId == null) FontWeight.Bold else null
}

/** Dibuja capas de texto sobre un Canvas de Android (pantalla o mapa de bits final). */
object TextRenderer {
    class Measured(val fill: StaticLayout, val stroke: StaticLayout?, val width: Float, val height: Float, val pad: Float)

    private fun withAlpha(color: Int, opacity: Float): Int {
        val a = ((color ushr 24) * opacity.coerceIn(0f, 1f)).toInt().coerceIn(0, 255)
        return (color and 0x00FFFFFF) or (a shl 24)
    }

    fun measure(layer: TextLayer, imageWidth: Int, typeface: Typeface): Measured {
        val textSize = max(1f, layer.sizeFrac * imageWidth)
        val text = layer.text.ifEmpty { " " }
        val fill = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            this.typeface = typeface
            this.textSize = textSize
            color = withAlpha(layer.color, layer.opacity)
        }
        val strokeWidth = if (layer.strokeEnabled) layer.strokeFrac * textSize * 2f else 0f
        val stroke = if (layer.strokeEnabled && strokeWidth > 0f) {
            TextPaint(fill).apply {
                style = Paint.Style.STROKE
                this.strokeWidth = strokeWidth
                strokeJoin = Paint.Join.ROUND
                strokeCap = Paint.Cap.ROUND
                color = withAlpha(layer.strokeColor, layer.opacity)
            }
        } else {
            null
        }
        if (layer.shadowEnabled) {
            val radius = max(0.5f, layer.shadowBlurFrac * textSize)
            val dist = layer.shadowDistFrac * textSize
            (stroke ?: fill).setShadowLayer(radius, dist, dist, withAlpha(layer.shadowColor, layer.opacity))
        }
        val lineWidth = text.lines().maxOf { fill.measureText(it) }
        val width = ceil(lineWidth).toInt().coerceAtLeast(1) + 2
        fun build(p: TextPaint) = StaticLayout.Builder.obtain(text, 0, text.length, p, width)
            .setAlignment(Layout.Alignment.ALIGN_CENTER)
            .setIncludePad(true)
            .build()
        val fillLayout = build(fill)
        val strokeLayout = stroke?.let { build(it) }
        return Measured(fillLayout, strokeLayout, width.toFloat(), fillLayout.height.toFloat(), strokeWidth / 2f + textSize * 0.08f)
    }

    fun draw(canvas: Canvas, layer: TextLayer, imageWidth: Int, imageHeight: Int, typeface: Typeface) {
        val m = measure(layer, imageWidth, typeface)
        canvas.save()
        canvas.translate(layer.cx * imageWidth, layer.cy * imageHeight)
        canvas.rotate(layer.rotation)
        canvas.translate(-m.width / 2f, -m.height / 2f)
        m.stroke?.draw(canvas)
        m.fill.draw(canvas)
        canvas.restore()
    }

    /** ¿El punto (en píxeles de la imagen) cae dentro de la capa (teniendo en cuenta el giro)? */
    fun hitTest(layer: TextLayer, imageWidth: Int, imageHeight: Int, typeface: Typeface, x: Float, y: Float): Boolean {
        val m = measure(layer, imageWidth, typeface)
        val dx = x - layer.cx * imageWidth
        val dy = y - layer.cy * imageHeight
        val rad = Math.toRadians(-layer.rotation.toDouble())
        val lx = (dx * cos(rad) - dy * sin(rad)).toFloat()
        val ly = (dx * sin(rad) + dy * cos(rad)).toFloat()
        val slack = imageWidth * 0.02f
        return kotlin.math.abs(lx) <= m.width / 2f + m.pad + slack && kotlin.math.abs(ly) <= m.height / 2f + m.pad + slack
    }
}
