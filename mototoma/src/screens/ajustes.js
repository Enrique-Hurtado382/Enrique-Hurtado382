import { ajustes, guardarAjustes } from '../storage.js';
import { activarVibracion, activarVoz, hablar } from '../native.js';
import { CALIDADES, comprobarCamara, nombreResolucion } from '../camera.js';
import { esc, ICONOS_UI, toast } from '../ui.js';

const INTERRUPTORES = [
  { k: 'voz', t: 'Indicaciones por voz', d: 'Te dice qué hacer mientras grabas.' },
  { k: 'vozGrabando', t: 'Voz también durante la grabación', d: 'La voz queda en el audio del clip. Desactívalo si quieres el sonido real limpio (motor, escape).' },
  { k: 'vibracion', t: 'Vibración', d: 'Vibra al empezar, al cortar y en los avisos.' },
  { k: 'pararSola', t: 'Parar sola', d: 'Corta la grabación cuando ya tienes los segundos necesarios.' },
  { k: 'cuadricula', t: 'Cuadrícula', d: 'Líneas de tercios para encuadrar.' },
  { k: 'fantasma', t: 'Transparencia de referencia', d: 'Muestra el fotograma de referencia encima de la cámara.' },
];

export function pantallaAjustes(root, { ir }) {
  const a = ajustes();
  root.innerHTML = `<main class="screen">
    <header class="topbar">
      <button class="btn-icon" data-atras aria-label="Volver">${ICONOS_UI.atras}</button>
      <h1>Ajustes</h1>
    </header>
    <div class="panel">
      ${INTERRUPTORES.map((s) => `<div class="setting"><div>${s.t}<small>${s.d}</small></div>
        <label class="switch"><input type="checkbox" data-k="${s.k}" ${a[s.k] ? 'checked' : ''} aria-label="${s.t}"><i></i></label></div>`).join('')}
      <div class="setting"><div>Calidad<small>4K y 2K se ven mejor pero ocupan mucho más. Si tu móvil no las da a la app, graba a la máxima que pueda y te avisa.</small></div>
        <select data-sel="calidad">
          <option value="2160">4K</option><option value="1440">2K</option><option value="1080">1080p</option><option value="720">720p</option>
        </select></div>
      <div class="setting"><div>Fotogramas por segundo<small>Automático usa 60 fps en las tomas de cámara lenta y 30 en el resto.</small></div>
        <select data-sel="fps"><option value="auto">Automático</option><option value="60">60 fps</option><option value="30">30 fps</option></select></div>
      <div class="setting"><div>Cuenta atrás<small>Segundos para colocarte antes de grabar.</small></div>
        <select data-sel="cuentaAtras"><option value="0">Sin cuenta</option><option value="3">3 s</option><option value="5">5 s</option></select></div>
    </div>
    <div class="row section">
      <button class="btn" data-probar>Probar la voz</button>
      <button class="btn" data-camara>Comprobar mi cámara</button>
    </div>
    <div class="panel section" data-resultado hidden></div>
    <section class="section">
      <h2>Sobre MotoToma</h2>
      <div class="panel small">
        <p style="margin-top:0">Versión 1.2. Los edits "De tus vídeos" se crearon analizando fotograma a fotograma los edits que compartiste: cortes, duración de cada plano, ritmo y efectos.</p>
        <p>La guía usa los sensores del móvil (inclinación, giro y temblor) y el movimiento de la imagen. Todo funciona sin internet y sin coste.</p>
      </div>
    </section>
  </main>`;

  root.querySelector('[data-atras]').addEventListener('click', () => ir('#/', true));
  root.querySelectorAll('[data-k]').forEach((i) => i.addEventListener('change', () => {
    guardarAjustes({ [i.dataset.k]: i.checked });
    if (i.dataset.k === 'voz') activarVoz(i.checked);
    if (i.dataset.k === 'vibracion') activarVibracion(i.checked);
  }));
  root.querySelectorAll('[data-sel]').forEach((s) => {
    s.value = String(a[s.dataset.sel]);
    s.addEventListener('change', () => {
      const v = s.dataset.sel === 'cuentaAtras' ? Number(s.value) : s.value;
      guardarAjustes({ [s.dataset.sel]: v });
    });
  });
  root.querySelector('[data-camara]').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    const panel = root.querySelector('[data-resultado]');
    btn.disabled = true;
    btn.textContent = 'Comprobando…';
    panel.hidden = false;
    panel.innerHTML = '<p class="muted" style="margin:0">Abriendo la cámara trasera…</p>';
    try {
      const r = await comprobarCamara();
      let algunaBien = false;
      const filas = r.pruebas.map((p) => {
        const c = CALIDADES[p.calidad];
        const logra = p.ancho && Math.min(p.ancho, p.alto) >= Math.min(c.w, c.h) * 0.9 && (p.fps || 0) >= p.fpsPedidos * 0.85;
        if (logra) algunaBien = true;
        const real = p.ancho ? `${nombreResolucion(p.ancho, p.alto)} · ${p.fps || '?'} fps` : 'no disponible';
        return `<tr><td>${c.nombre} ${p.fpsPedidos} fps</td><td>${logra ? '✓' : '✗'} ${esc(real)}</td></tr>`;
      }).join('');
      const max = r.maximo.ancho ? `hasta ${Math.max(r.maximo.ancho, r.maximo.alto)}×${Math.min(r.maximo.ancho, r.maximo.alto)} y hasta ${r.maximo.fps || '?'} fps (no siempre a la vez)` : 'sin datos';
      panel.innerHTML = `<h3 style="margin:0 0 6px">Tu cámara en MotoToma</h3>
        <p class="muted small" style="margin-top:0">Máximo que ofrece a la app: ${esc(max)}.</p>
        <table class="color"><tr><td><b>Pedido</b></td><td><b>Lo que da</b></td></tr>${filas}</table>
        <p class="muted small">${algunaBien ? 'Elige en Calidad la opción más alta marcada con ✓.' : 'Ninguna combinación llega a lo pedido. Elige la que más se acerque; la cámara te mostrará lo que da en cada toma.'}</p>`;
    } catch {
      panel.innerHTML = '<p style="margin:0">No pude abrir la cámara. Revisa el permiso de cámara de MotoToma.</p>';
    }
    btn.disabled = false;
    btn.textContent = 'Comprobar mi cámara';
  });
  root.querySelector('[data-probar]').addEventListener('click', () => {
    if (!ajustes().voz) {
      toast('La voz está desactivada');
      return;
    }
    hablar('Camina hacia tu izquierda rodeando la moto, despacio.');
  });
}
