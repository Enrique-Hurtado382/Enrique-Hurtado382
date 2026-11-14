// Vídeos de ejemplo de cada toma.
//
// Hay dos fuentes:
//  1. Clips ya cortados dentro de la app (www/ejemplos/index.json). Solo están
//     en el APK personal: son trozos de vídeos de otros creadores.
//  2. El vídeo de referencia que cargas desde tu móvil en la ficha del edit.
//     De él se reproducen los tramos de cada toma, sin copiarlo a ningún sitio.
import { guardarImagen, leerImagen } from './storage.js';

let indicePromesa = null;

function indice() {
  if (!indicePromesa) {
    indicePromesa = fetch('ejemplos/index.json')
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  return indicePromesa;
}

/** Tramos [desde, hasta] de una toma en el edit, uniendo los que van seguidos. */
export function tramosDeToma(edit, shotId) {
  const lista = [];
  for (const s of edit.estructura) {
    if (s.toma !== shotId) continue;
    const ultimo = lista.at(-1);
    if (ultimo && Math.abs(ultimo[1] - s.desde) < 0.02) ultimo[1] = s.hasta;
    else lista.push([s.desde, s.hasta]);
  }
  return lista;
}

export async function guardarVideoReferencia(editId, archivo) {
  await guardarImagen(`video:${editId}`, archivo);
}

export async function borrarVideoReferencia(editId) {
  await guardarImagen(`video:${editId}`, null);
}

const urlsReferencia = new Map();
async function urlReferencia(editId) {
  if (urlsReferencia.has(editId)) return urlsReferencia.get(editId);
  const blob = await leerImagen(`video:${editId}`);
  const url = blob instanceof Blob ? URL.createObjectURL(blob) : null;
  if (url) urlsReferencia.set(editId, url);
  return url;
}

/** Olvida la URL en memoria del vídeo de referencia (tras cargar otro o quitarlo). */
export function olvidarReferencia(editId) {
  const url = urlsReferencia.get(editId);
  if (url) URL.revokeObjectURL(url);
  urlsReferencia.delete(editId);
}

/**
 * Fuente del ejemplo de una toma:
 *   { tipo: 'clip', src, poster }  o  { tipo: 'tramos', src, tramos }  o  null.
 */
export async function fuenteEjemplo(edit, shot) {
  const idx = await indice();
  const clip = idx?.[edit.id]?.[shot.id];
  if (clip) return { tipo: 'clip', src: clip.video, poster: clip.poster };
  const tramos = tramosDeToma(edit, shot.id);
  if (!tramos.length) return null;
  const src = await urlReferencia(edit.id);
  return src ? { tipo: 'tramos', src, tramos } : null;
}

/** ¿Hay ejemplo para alguna toma de este edit? */
export async function hayEjemplos(edit) {
  const idx = await indice();
  if (idx?.[edit.id]) return true;
  return !!(await urlReferencia(edit.id));
}

/**
 * Crea un <video> que repite el ejemplo dentro de `contenedor`.
 * Devuelve una función para pararlo, o null si no hay ejemplo.
 */
export async function montarEjemplo(contenedor, edit, shot, { clase = '', controles = false } = {}) {
  const f = await fuenteEjemplo(edit, shot);
  if (!f || !contenedor.isConnected) return null;
  const v = document.createElement('video');
  v.className = clase;
  v.muted = true;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.autoplay = true;
  v.controls = controles;
  v.preload = 'auto';
  if (f.poster) v.poster = f.poster;
  let raf = 0;
  if (f.tipo === 'clip') {
    v.loop = true;
    v.src = f.src;
  } else {
    // Reproduce solo los tramos de la toma, uno detrás de otro, en bucle.
    let i = 0;
    const ir = (k) => {
      i = k % f.tramos.length;
      v.currentTime = f.tramos[i][0] + 0.04;
    };
    v.src = f.src;
    v.addEventListener('loadedmetadata', () => ir(0), { once: true });
    const vigilar = () => {
      if (!v.isConnected) return;
      if (!v.paused && v.currentTime >= f.tramos[i][1] - 0.05) ir(i + 1);
      raf = requestAnimationFrame(vigilar);
    };
    raf = requestAnimationFrame(vigilar);
    v.addEventListener('ended', () => {
      ir(0);
      v.play().catch(() => {});
    });
  }
  contenedor.appendChild(v);
  v.play().catch(() => {});
  return () => {
    cancelAnimationFrame(raf);
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.remove();
  };
}

/** Imagen fija del ejemplo (para listas), o null. */
export async function posterEjemplo(edit, shot) {
  const f = await fuenteEjemplo(edit, shot);
  if (f?.poster) return f.poster;
  return null;
}

/**
 * Ventana grande con el ejemplo de una toma. Se añade dentro de `root`
 * (así desaparece al cambiar de pantalla). alGrabar: botón opcional.
 */
export async function abrirEjemplo(root, edit, shot, { alGrabar = null, numero = null, alCerrar = null } = {}) {
  const capa = document.createElement('div');
  capa.className = 'ej-modal';
  capa.innerHTML = `<div class="ej-scrim" data-cerrar></div>
    <div class="ej-caja" role="dialog" aria-label="Ejemplo de la toma">
      <div class="ej-video"></div>
      <h3>${numero ? `Toma ${numero} · ` : ''}${escHTML(shot.nombre)}</h3>
      <p class="muted small">${escHTML(shot.objetivo)}</p>
      <div class="row">
        ${alGrabar ? '<button class="btn primary" data-grabar>Grabar esta toma</button>' : ''}
        <button class="btn" data-cerrar>Cerrar</button>
      </div>
    </div>`;
  root.appendChild(capa);
  let parar = await montarEjemplo(capa.querySelector('.ej-video'), edit, shot, { clase: 'ej-player' });
  if (!parar) capa.querySelector('.ej-video').innerHTML = '<p class="muted" style="padding:24px;text-align:center">No hay ejemplo para esta toma.</p>';
  const cerrar = () => {
    if (parar) parar();
    parar = null;
    capa.remove();
    if (alCerrar) alCerrar();
  };
  capa.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));
  capa.querySelector('[data-grabar]')?.addEventListener('click', () => {
    cerrar();
    alGrabar();
  });
  return cerrar;
}

function escHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
