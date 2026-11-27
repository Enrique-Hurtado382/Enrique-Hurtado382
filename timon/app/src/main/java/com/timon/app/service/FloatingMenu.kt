package com.timon.app.service

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.timon.app.R
import kotlin.math.abs

/**
 * Menú flotante encima de cualquier app: burbuja del micrófono, botón de gestos y botón de
 * detener (solo durante una tarea), más un aviso de estado arriba de la pantalla.
 * Se dibuja como "overlay de accesibilidad", así funciona también sobre los ajustes del sistema.
 */
class FloatingMenu(private val context: Context, private val listener: Listener) {

    interface Listener {
        fun onMicTap()
        fun onGestureTap()
        fun onStopTap()
        fun onMicLongPress()
        fun onMoved(x: Int, y: Int)
    }

    enum class Mode { IDLE, LISTENING, WORKING, PAUSED }

    private val wm = context.getSystemService(WindowManager::class.java)
    private val handler = Handler(Looper.getMainLooper())
    private val dp = context.resources.displayMetrics.density
    private fun px(v: Int) = (v * dp).toInt()

    private val pill = LinearLayout(context)
    private val mic = ImageView(context)
    private val hand = ImageView(context)
    private val stop = ImageView(context)
    private val banner = TextView(context)
    private val bannerFrame = FrameLayout(context)
    private var pulse: ObjectAnimator? = null

    private var shown = false
    private var bannerShown = false
    private var bannerSticky = false
    private var mode = Mode.IDLE
    private var gestures = false

    private val pillParams = baseParams().apply {
        gravity = Gravity.TOP or Gravity.START
        x = 0
        y = px(220)
    }
    private val bannerParams = baseParams().apply {
        gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        y = px(56)
        flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
    }

    private fun baseParams() = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
        PixelFormat.TRANSLUCENT,
    )

    init {
        pill.orientation = LinearLayout.VERTICAL
        pill.gravity = Gravity.CENTER_HORIZONTAL
        pill.setPadding(px(6), px(6), px(6), px(6))
        pill.background = GradientDrawable().apply {
            cornerRadius = px(32).toFloat()
            setColor(Color.parseColor("#D91B1F24"))
        }
        pill.elevation = px(6).toFloat()

        setupButton(mic, R.drawable.ic_mic, 54, "Hablar con Timón")
        setupButton(hand, R.drawable.ic_hand, 42, "Activar o desactivar gestos con la cámara")
        setupButton(stop, R.drawable.ic_stop, 42, "Detener la tarea")
        pill.addView(mic)
        pill.addView(hand, LinearLayout.LayoutParams(px(42), px(42)).apply { topMargin = px(8) })
        pill.addView(stop, LinearLayout.LayoutParams(px(42), px(42)).apply { topMargin = px(8) })
        stop.visibility = View.GONE

        banner.setTextColor(Color.WHITE)
        banner.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
        banner.maxLines = 4
        banner.ellipsize = TextUtils.TruncateAt.END
        banner.setPadding(px(16), px(10), px(16), px(10))
        banner.maxWidth = (context.resources.displayMetrics.widthPixels * 0.88).toInt()
        banner.background = GradientDrawable().apply {
            cornerRadius = px(18).toFloat()
            setColor(Color.parseColor("#EE202124"))
        }
        bannerFrame.addView(banner)

        attachTouch(mic, onTap = { listener.onMicTap() }, onLong = { listener.onMicLongPress() })
        attachTouch(hand, onTap = { listener.onGestureTap() })
        attachTouch(stop, onTap = { listener.onStopTap() })
        render()
    }

    private fun setupButton(v: ImageView, icon: Int, sizeDp: Int, description: String) {
        v.setImageResource(icon)
        v.scaleType = ImageView.ScaleType.CENTER
        v.contentDescription = description
        v.layoutParams = LinearLayout.LayoutParams(px(sizeDp), px(sizeDp))
        v.background = GradientDrawable().apply { shape = GradientDrawable.OVAL }
    }

    private fun tint(v: ImageView, bg: String, iconColor: Int = Color.WHITE) {
        (v.background as GradientDrawable).setColor(Color.parseColor(bg))
        v.setColorFilter(iconColor)
    }

    private fun render() {
        when (mode) {
            Mode.IDLE -> { mic.setImageResource(R.drawable.ic_mic); tint(mic, "#1F4E79") }
            Mode.LISTENING -> { mic.setImageResource(R.drawable.ic_mic); tint(mic, "#D93025") }
            Mode.WORKING -> { mic.setImageResource(R.drawable.ic_sparkle); tint(mic, "#F2A900", Color.parseColor("#2D1600")) }
            Mode.PAUSED -> { mic.setImageResource(R.drawable.ic_lock); tint(mic, "#E8710A") }
        }
        tint(hand, if (gestures) "#1E8E3E" else "#455A64")
        tint(stop, "#B3261E")
        pulse?.cancel()
        mic.scaleX = 1f; mic.scaleY = 1f; mic.alpha = 1f
        if (mode == Mode.LISTENING || mode == Mode.PAUSED || mode == Mode.WORKING) {
            pulse = ObjectAnimator.ofFloat(mic, if (mode == Mode.WORKING) "alpha" else "scaleX", 1f, if (mode == Mode.WORKING) 0.65f else 1.12f).apply {
                duration = if (mode == Mode.LISTENING) 450 else 800
                repeatMode = ValueAnimator.REVERSE
                repeatCount = ValueAnimator.INFINITE
                addUpdateListener { if (mode != Mode.WORKING) mic.scaleY = mic.scaleX }
                start()
            }
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun attachTouch(v: View, onTap: () -> Unit, onLong: (() -> Unit)? = null) {
        val slop = ViewConfiguration.get(context).scaledTouchSlop
        var downX = 0f; var downY = 0f; var startX = 0; var startY = 0
        var dragging = false
        var longFired = false
        val longRunnable = Runnable { if (!dragging) { longFired = true; onLong?.invoke() } }
        v.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = e.rawX; downY = e.rawY; startX = pillParams.x; startY = pillParams.y
                    dragging = false; longFired = false
                    v.alpha = 0.8f
                    if (onLong != null) handler.postDelayed(longRunnable, 650)
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = e.rawX - downX
                    val dy = e.rawY - downY
                    if (!dragging && (abs(dx) > slop || abs(dy) > slop)) { dragging = true; handler.removeCallbacks(longRunnable) }
                    if (dragging) {
                        pillParams.x = (startX + dx).toInt()
                        pillParams.y = (startY + dy).toInt().coerceAtLeast(0)
                        if (shown) runCatching { wm.updateViewLayout(pill, pillParams) }
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    handler.removeCallbacks(longRunnable)
                    v.alpha = 1f
                    if (dragging) snapToEdge()
                    else if (!longFired && e.actionMasked == MotionEvent.ACTION_UP) { v.performClick(); onTap() }
                }
            }
            true
        }
    }

    private fun snapToEdge() {
        val screenW = context.resources.displayMetrics.widthPixels
        val target = if (pillParams.x + pill.width / 2 < screenW / 2) 0 else screenW - pill.width
        ValueAnimator.ofInt(pillParams.x, target).apply {
            duration = 180
            addUpdateListener {
                pillParams.x = it.animatedValue as Int
                if (shown) runCatching { wm.updateViewLayout(pill, pillParams) }
            }
            start()
        }
        listener.onMoved(target, pillParams.y)
    }

    fun setPosition(x: Int, y: Int) {
        pillParams.x = x; pillParams.y = y
        if (shown) runCatching { wm.updateViewLayout(pill, pillParams) }
    }

    fun show() {
        if (shown) return
        runCatching { wm.addView(pill, pillParams); shown = true }
    }

    fun hide() {
        if (shown) runCatching { wm.removeView(pill) }
        shown = false
    }

    val isShown: Boolean get() = shown

    fun destroy() {
        pulse?.cancel()
        hide()
        hideBanner()
        handler.removeCallbacksAndMessages(null)
    }

    fun setMode(m: Mode) { mode = m; render() }

    fun setGestures(on: Boolean) { gestures = on; render() }

    fun setBusy(busy: Boolean) {
        stop.visibility = if (busy) View.VISIBLE else View.GONE
    }

    /** La burbuja deja pasar los toques mientras inyectamos un gesto. */
    fun passThrough(on: Boolean) {
        if (!shown) return
        val f = if (on) pillParams.flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        else pillParams.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE.inv()
        if (f != pillParams.flags) {
            pillParams.flags = f
            runCatching { wm.updateViewLayout(pill, pillParams) }
        }
    }

    private val hideBannerRunnable = Runnable { hideBanner() }

    /** Muestra un aviso arriba. [durationMs] = 0 lo deja fijo hasta el siguiente aviso. */
    fun banner(text: String, durationMs: Long = 3500) {
        banner.text = text
        if (!bannerShown) runCatching { wm.addView(bannerFrame, bannerParams); bannerShown = true }
        handler.removeCallbacks(hideBannerRunnable)
        bannerSticky = durationMs <= 0
        if (durationMs > 0) handler.postDelayed(hideBannerRunnable, durationMs)
    }

    /** Al terminar una tarea, un aviso fijo se quita solo tras [delayMs]. */
    fun settleBanner(delayMs: Long = 4000) {
        if (bannerShown && bannerSticky) {
            bannerSticky = false
            handler.removeCallbacks(hideBannerRunnable)
            handler.postDelayed(hideBannerRunnable, delayMs)
        }
    }

    fun hideBanner() {
        handler.removeCallbacks(hideBannerRunnable)
        if (bannerShown) runCatching { wm.removeView(bannerFrame) }
        bannerShown = false
    }

    /** Vista del menú para las capturas de prueba. */
    internal fun previewViews(): Pair<View, View> = pill to bannerFrame
}
