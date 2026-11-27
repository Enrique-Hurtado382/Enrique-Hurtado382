package com.enriquehurtado.lienzoia.ui.editor

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateRotation
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.data.EntryKind
import com.enriquehurtado.lienzoia.data.GallerySaver
import com.enriquehurtado.lienzoia.data.HistoryEntry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

/** Estado del editor: sobrevive a giros de pantalla. */
class EditorViewModel : ViewModel() {
    val layers = mutableStateListOf<TextLayer>()
    var selected by mutableStateOf<Long?>(null)
    private var nextId = 1L
    var initialized = false

    fun add(template: TextLayer? = null): TextLayer {
        val base = template?.copy(id = nextId++, cx = (template.cx + 0.04f).coerceAtMost(0.95f), cy = (template.cy + 0.06f).coerceAtMost(0.95f))
            ?: TextLayer(id = nextId++, cy = if (layers.isEmpty()) 0.15f else 0.85f)
        layers.add(base)
        selected = base.id
        return base
    }

    fun current(): TextLayer? = layers.firstOrNull { it.id == selected }

    fun update(transform: (TextLayer) -> TextLayer) {
        val i = layers.indexOfFirst { it.id == selected }
        if (i >= 0) layers[i] = transform(layers[i])
    }

    fun updateById(id: Long, transform: (TextLayer) -> TextLayer) {
        val i = layers.indexOfFirst { it.id == id }
        if (i >= 0) layers[i] = transform(layers[i])
    }

    fun removeSelected() {
        layers.removeAll { it.id == selected }
        selected = layers.lastOrNull()?.id
    }
}

private val palette = listOf(
    0xFFFFFFFF, 0xFF000000, 0xFF9E9E9E, 0xFFE53935, 0xFFFF7043, 0xFFFFA000, 0xFFFFEB3B, 0xFFC6FF00,
    0xFF43A047, 0xFF00BFA5, 0xFF00B8D4, 0xFF1E88E5, 0xFF3949AB, 0xFF8E24AA, 0xFFD81B60, 0xFFFF80AB,
    0xFF795548, 0xFFF5DEB3, 0xFFFFD700, 0xFF1A237E,
).map { it.toInt() }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TextEditorScreen(imageId: String, onBack: () -> Unit, onSaved: (String) -> Unit) {
    val context = LocalContext.current
    val entry = AppGraph.history.get(imageId)
    val vm: EditorViewModel = viewModel(key = "editor-$imageId")
    val scope = rememberCoroutineScope()
    var saving by rememberSaveable { mutableStateOf(false) }
    var tab by rememberSaveable { mutableIntStateOf(0) }

    if (!vm.initialized) {
        vm.initialized = true
        vm.add()
    }

    val preview by produceState<Bitmap?>(null, imageId) {
        value = withContext(Dispatchers.IO) { entry?.let { AppGraph.history.loadBitmap(it, 1600) } }
    }

    Scaffold(
        contentWindowInsets = WindowInsets(0),
        topBar = {
            TopAppBar(
                title = { Text("Añadir texto") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Atrás") } },
                actions = {
                    if (saving) {
                        CircularProgressIndicator(Modifier.size(24.dp).padding(end = 4.dp), strokeWidth = 2.dp)
                    } else {
                        TextButton(
                            enabled = entry != null && vm.layers.isNotEmpty(),
                            onClick = {
                                if (entry == null) return@TextButton
                                saving = true
                                scope.launch {
                                    val result = withContext(Dispatchers.Default) {
                                        runCatching { renderAndSave(context, entry, vm.layers.toList()) }
                                    }
                                    saving = false
                                    result.onSuccess { (newEntry, inGallery) ->
                                        Toast.makeText(
                                            context,
                                            if (inGallery) "Guardada en la galería (Imágenes › Lienzo IA)" else "Guardada en el historial",
                                            Toast.LENGTH_LONG,
                                        ).show()
                                        onSaved(newEntry.id)
                                    }.onFailure {
                                        Toast.makeText(context, "No se pudo guardar: ${it.message}", Toast.LENGTH_LONG).show()
                                    }
                                }
                            },
                        ) { Text("Guardar") }
                    }
                },
            )
        },
    ) { padding ->
        if (entry == null) {
            Box(Modifier.padding(padding).padding(24.dp)) { Text("La imagen ya no existe.") }
            return@Scaffold
        }
        Column(Modifier.fillMaxSize().padding(padding).navigationBarsPadding().imePadding()) {
            BoxWithConstraints(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .background(Color(0xFF101014)),
                contentAlignment = Alignment.Center,
            ) {
                val aspect = entry.width.toFloat() / entry.height
                val boxAspect = maxWidth.value / maxHeight.value
                val dispW = if (aspect > boxAspect) maxWidth else maxHeight * aspect
                val dispH = if (aspect > boxAspect) maxWidth / aspect else maxHeight
                val density = LocalDensity.current
                val scale = with(density) { dispW.toPx() } / entry.width
                Box(Modifier.size(dispW, dispH)) {
                    preview?.let {
                        Image(it.asImageBitmap(), null, Modifier.fillMaxSize())
                    }
                    EditorCanvas(vm, entry, scale)
                }
            }
            ControlsPanel(vm, tab, onTab = { tab = it })
        }
    }
}

@Composable
private fun EditorCanvas(vm: EditorViewModel, entry: HistoryEntry, scale: Float) {
    val context = LocalContext.current
    val currentScale by rememberUpdatedState(scale)
    val primary = MaterialTheme.colorScheme.primary
    Canvas(
        Modifier
            .fillMaxSize()
            .pointerInput(entry.id) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val s = currentScale
                    val px = down.position.x / s
                    val py = down.position.y / s
                    // Capa más alta bajo el dedo.
                    val hit = vm.layers.lastOrNull {
                        TextRenderer.hitTest(it, entry.width, entry.height, EditorFonts.typeface(context, it.fontIndex), px, py)
                    }
                    if (hit != null) vm.selected = hit.id
                    var moved = false
                    while (true) {
                        val event = awaitPointerEvent()
                        val pressed = event.changes.count { it.pressed }
                        if (pressed == 0) break
                        // Un dedo mueve la capa tocada; dos dedos escalan/giran la seleccionada.
                        val targetId = hit?.id ?: if (pressed >= 2) vm.selected else null
                        if (targetId != null) {
                            val pan = event.calculatePan()
                            val zoom = event.calculateZoom()
                            val rotation = event.calculateRotation()
                            if (pan != Offset.Zero || zoom != 1f || rotation != 0f) {
                                moved = true
                                vm.updateById(targetId) { l ->
                                    l.copy(
                                        cx = (l.cx + pan.x / s / entry.width).coerceIn(0f, 1f),
                                        cy = (l.cy + pan.y / s / entry.height).coerceIn(0f, 1f),
                                        sizeFrac = (l.sizeFrac * zoom).coerceIn(0.02f, 0.6f),
                                        rotation = normalizeAngle(l.rotation + rotation),
                                    )
                                }
                                event.changes.forEach { it.consume() }
                            }
                        }
                    }
                    if (hit == null && !moved) vm.selected = null
                }
            },
    ) {
        val s = scale
        drawContext.canvas.nativeCanvas.apply {
            save()
            scale(s, s)
            vm.layers.forEach { layer ->
                TextRenderer.draw(this, layer, entry.width, entry.height, EditorFonts.typeface(context, layer.fontIndex))
            }
            restore()
        }
        // Marco discontinuo de la capa seleccionada.
        vm.current()?.let { layer ->
            val m = TextRenderer.measure(layer, entry.width, EditorFonts.typeface(context, layer.fontIndex))
            val w = (m.width + m.pad * 2) * s
            val h = (m.height + m.pad * 2) * s
            val center = Offset(layer.cx * entry.width * s, layer.cy * entry.height * s)
            withTransform({ rotate(layer.rotation, pivot = center) }) {
                drawRect(
                    color = primary,
                    topLeft = Offset(center.x - w / 2, center.y - h / 2),
                    size = Size(w, h),
                    style = Stroke(width = 2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(14f, 10f))),
                )
            }
        }
    }
}

private fun normalizeAngle(a: Float): Float {
    var r = a % 360f
    if (r > 180f) r -= 360f
    if (r < -180f) r += 360f
    return r
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ControlsPanel(vm: EditorViewModel, tab: Int, onTab: (Int) -> Unit) {
    val tabs = listOf("Texto", "Fuente", "Color", "Borde", "Sombra", "Girar")
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            OutlinedButton(onClick = { vm.add() }) {
                Icon(Icons.Outlined.Add, null)
                Spacer(Modifier.width(4.dp))
                Text("Nuevo texto")
            }
            Spacer(Modifier.weight(1f))
            IconButton(onClick = { vm.current()?.let { vm.add(it) } }, enabled = vm.current() != null) {
                Icon(Icons.Outlined.ContentCopy, "Duplicar")
            }
            IconButton(onClick = { vm.removeSelected() }, enabled = vm.current() != null) {
                Icon(Icons.Outlined.Delete, "Eliminar")
            }
        }
        PrimaryScrollableTabRow(selectedTabIndex = tab, edgePadding = 8.dp, containerColor = MaterialTheme.colorScheme.surfaceContainer) {
            tabs.forEachIndexed { i, t -> Tab(selected = tab == i, onClick = { onTab(i) }, text = { Text(t) }) }
        }
        val layer = vm.current()
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = 250.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (layer == null) {
                Text("Toca un texto de la imagen para editarlo o pulsa «Nuevo texto».")
                return@Column
            }
            when (tab) {
                0 -> TextTab(vm, layer)
                1 -> FontTab(vm, layer)
                2 -> {
                    Label("Color del texto")
                    ColorPicker(layer.color) { c -> vm.update { it.copy(color = c) } }
                    Label("Opacidad: ${(layer.opacity * 100).roundToInt()} %")
                    Slider(value = layer.opacity, onValueChange = { v -> vm.update { it.copy(opacity = v) } }, valueRange = 0.1f..1f)
                }
                3 -> {
                    ToggleRow("Borde alrededor de las letras", layer.strokeEnabled) { v -> vm.update { it.copy(strokeEnabled = v) } }
                    if (layer.strokeEnabled) {
                        Label("Grosor")
                        Slider(value = layer.strokeFrac, onValueChange = { v -> vm.update { it.copy(strokeFrac = v) } }, valueRange = 0.01f..0.25f)
                        Label("Color del borde")
                        ColorPicker(layer.strokeColor) { c -> vm.update { it.copy(strokeColor = c) } }
                    }
                }
                4 -> {
                    ToggleRow("Sombra", layer.shadowEnabled) { v -> vm.update { it.copy(shadowEnabled = v) } }
                    if (layer.shadowEnabled) {
                        Label("Difuminado")
                        Slider(value = layer.shadowBlurFrac, onValueChange = { v -> vm.update { it.copy(shadowBlurFrac = v) } }, valueRange = 0.01f..0.4f)
                        Label("Distancia")
                        Slider(value = layer.shadowDistFrac, onValueChange = { v -> vm.update { it.copy(shadowDistFrac = v) } }, valueRange = 0f..0.3f)
                        Label("Color de la sombra")
                        ColorPicker(layer.shadowColor or 0xFF000000.toInt()) { c ->
                            vm.update { it.copy(shadowColor = (c and 0x00FFFFFF) or 0xCC000000.toInt()) }
                        }
                    }
                }
                5 -> {
                    Label("Rotación: ${layer.rotation.roundToInt()}°")
                    Slider(value = layer.rotation, onValueChange = { v -> vm.update { it.copy(rotation = v) } }, valueRange = -180f..180f)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { vm.update { it.copy(rotation = normalizeAngle(it.rotation - 15f)) } }) { Text("−15°") }
                        OutlinedButton(onClick = { vm.update { it.copy(rotation = 0f) } }) { Text("0°") }
                        OutlinedButton(onClick = { vm.update { it.copy(rotation = normalizeAngle(it.rotation + 15f)) } }) { Text("+15°") }
                    }
                    OutlinedButton(onClick = { vm.update { it.copy(cx = 0.5f) } }) { Text("Centrar horizontalmente") }
                    Text(
                        "También puedes girar y cambiar el tamaño con dos dedos sobre la imagen.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun TextTab(vm: EditorViewModel, layer: TextLayer) {
    OutlinedTextField(
        value = layer.text,
        onValueChange = { v -> vm.update { it.copy(text = v) } },
        label = { Text("Texto") },
        minLines = 1,
        maxLines = 4,
        modifier = Modifier.fillMaxWidth(),
    )
    Label("Tamaño: ${(layer.sizeFrac * 100).roundToInt()}")
    Slider(value = layer.sizeFrac, onValueChange = { v -> vm.update { it.copy(sizeFrac = v) } }, valueRange = 0.02f..0.4f)
    Text(
        "Arrastra el texto con el dedo para moverlo. Pellizca para cambiar el tamaño.",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FontTab(vm: EditorViewModel, layer: TextLayer) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        EditorFonts.all.forEachIndexed { i, f ->
            FilterChip(
                selected = layer.fontIndex == i,
                onClick = { vm.update { it.copy(fontIndex = i) } },
                label = {
                    Text(
                        f.label,
                        fontFamily = EditorFonts.composeFamily(i),
                        fontWeight = EditorFonts.composeWeight(i),
                        fontSize = 16.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
            )
        }
    }
}

@Composable
private fun ColorPicker(selected: Int, onPick: (Int) -> Unit) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        palette.forEach { c ->
            val isSel = (c or 0xFF000000.toInt()) == (selected or 0xFF000000.toInt())
            Box(
                Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .background(Color(c))
                    .border(
                        BorderStroke(if (isSel) 3.dp else 1.dp, if (isSel) MaterialTheme.colorScheme.primary else Color(0x55808080)),
                        CircleShape,
                    )
                    .clickable { onPick(c) },
            )
        }
    }
    // Cualquier tono con un deslizador.
    var hue by rememberSaveable { mutableStateOf(0f) }
    Label("Otro tono")
    Slider(
        value = hue,
        onValueChange = { h ->
            hue = h
            onPick(android.graphics.Color.HSVToColor(floatArrayOf(h, 0.85f, 1f)))
        },
        valueRange = 0f..360f,
    )
}

@Composable
private fun ToggleRow(title: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
private fun Label(text: String) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
}

/** Dibuja las capas sobre la imagen a resolución completa, la guarda en el historial y en la galería. */
private fun renderAndSave(context: Context, entry: HistoryEntry, layers: List<TextLayer>): Pair<HistoryEntry, Boolean> {
    val src = BitmapFactory.decodeFile(
        AppGraph.history.imageFile(entry).absolutePath,
        BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.ARGB_8888; inMutable = true },
    ) ?: error("No se pudo abrir la imagen")
    val canvas = android.graphics.Canvas(src)
    layers.forEach { layer ->
        TextRenderer.draw(canvas, layer, src.width, src.height, EditorFonts.typeface(context, layer.fontIndex))
    }
    val newEntry = AppGraph.history.add(
        src,
        entry.copy(id = "", kind = EntryKind.EDITED, parentId = entry.id, durationMs = 0),
    )
    src.recycle()
    val inGallery = runCatching {
        GallerySaver.save(context, AppGraph.history.imageFile(newEntry), "LienzoIA_${newEntry.id}.png")
    }.isSuccess
    return newEntry to inGallery
}
