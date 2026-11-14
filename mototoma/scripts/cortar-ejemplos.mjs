// Corta un clip de ejemplo por toma a partir de los vídeos de referencia.
//
//   node scripts/cortar-ejemplos.mjs orbita-nocturna=/ruta/edit1.mp4 hora-dorada=/ruta/edit2.mp4 …
//
// Los clips van a ejemplos-privados/ (fuera de git: son trozos de vídeos de
// otros creadores, solo para uso personal). `npm run build` los mete en la app
// si la carpeta existe.
//
// Cada corte de la línea de tiempo del catálogo se ajusta al cambio de plano
// real más cercano del vídeo, y las apariciones de una misma toma se unen.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { EDITS } from '../src/catalog.js';

const root = new URL('..', import.meta.url).pathname;
const salida = `${root}ejemplos-privados`;
const LADO = 540;

function ffmpeg(args, opciones = {}) {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 1 << 28, ...opciones });
}

/** Puntuación de cambio de escena de cada fotograma: [{t, s}]. */
function puntuaciones(video) {
  const out = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', video, '-map', '0:v:0', '-vf', "select='gte(scene,0)',metadata=print:file=-", '-an', '-f', 'null', '-'], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  const res = [];
  let t = null;
  for (const linea of out.split('\n')) {
    const m = linea.match(/pts_time:([\d.]+)/);
    if (m) t = Number(m[1]);
    const s = linea.match(/lavfi\.scene_score=([\d.]+)/);
    if (s && t != null) res.push({ t, s: Number(s[1]) });
  }
  return res;
}

/** Ajusta un instante al cambio de plano más fuerte cercano (±0,15 s). */
function ajustar(t, cambios) {
  let mejor = null;
  for (const c of cambios) {
    if (Math.abs(c.t - t) <= 0.15 && c.s >= 0.08 && (!mejor || c.s > mejor.s)) mejor = c;
  }
  return mejor ? mejor.t : t;
}

function duracion(video) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video]).toString().trim());
}

const pares = process.argv.slice(2).map((a) => a.split('='));
if (!pares.length) {
  console.log('Uso: node scripts/cortar-ejemplos.mjs <edit>=<vídeo> …');
  process.exit(1);
}

rmSync(salida, { recursive: true, force: true });
mkdirSync(salida, { recursive: true });
const indice = {};

for (const [id, video] of pares) {
  const edit = EDITS.find((e) => e.id === id);
  if (!edit) throw new Error(`Edit desconocido: ${id}`);
  const total = duracion(video);
  const cambios = puntuaciones(video);
  // límites ajustados a los cortes reales
  const limites = new Map();
  for (const s of edit.estructura) {
    for (const t of [s.desde, s.hasta]) if (!limites.has(t)) limites.set(t, t <= 0 || t >= edit.duracion ? t : ajustar(t, cambios));
  }
  // tramos por toma, uniendo los que van seguidos
  const tramos = {};
  for (const s of edit.estructura) {
    if (!s.toma) continue;
    const a = limites.get(s.desde);
    const b = Math.min(limites.get(s.hasta), total);
    const lista = (tramos[s.toma] ||= []);
    const ultimo = lista.at(-1);
    if (ultimo && Math.abs(ultimo[1] - a) < 0.02) ultimo[1] = b;
    else lista.push([a, b]);
  }
  mkdirSync(`${salida}/${id}`, { recursive: true });
  indice[id] = {};
  for (const [toma, lista] of Object.entries(tramos)) {
    // un fotograma de margen en cada extremo para no colar el plano vecino
    const limpios = lista.map(([a, b]) => [a > 0 ? a + 0.04 : a, b - 0.04]).filter(([a, b]) => b - a > 0.12);
    const partes = limpios.map(([a, b], i) => `[0:v:0]trim=start=${a.toFixed(3)}:end=${b.toFixed(3)},setpts=PTS-STARTPTS[p${i}]`);
    const unir = `${limpios.map((_, i) => `[p${i}]`).join('')}concat=n=${limpios.length}:v=1:a=0[c]`;
    const escala = `[c]scale='if(gte(iw,ih),${LADO},-2)':'if(gte(iw,ih),-2,${LADO})',setsar=1[v]`;
    const archivo = `${salida}/${id}/${toma}.webm`;
    ffmpeg(['-i', video, '-filter_complex', `${partes.join(';')};${unir};${escala}`, '-map', '[v]', '-an',
      '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', archivo]);
    const segundos = limpios.reduce((n, [a, b]) => n + (b - a), 0);
    const poster = `${salida}/${id}/${toma}.jpg`;
    ffmpeg(['-ss', String(Math.min(segundos / 2, 1)), '-i', archivo, '-frames:v', '1', '-q:v', '5', poster]);
    indice[id][toma] = { video: `ejemplos/${id}/${toma}.webm`, poster: `ejemplos/${id}/${toma}.jpg`, segundos: +segundos.toFixed(2), tramos: limpios.length };
    console.log(`${id}/${toma}: ${segundos.toFixed(2)} s en ${limpios.length} tramo(s), ${Math.round(statSync(archivo).size / 1024)} KB`);
  }
}

writeFileSync(`${salida}/index.json`, JSON.stringify(indice, null, 2));
console.log(`Listo: ${salida}`);
