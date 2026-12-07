#!/usr/bin/env node
// Vista previa de las formas del cuerpo de píxeles (fuera del juego).
// Evalúa las animaciones generadas con el mini-intérprete de Molang y dibuja
// cada racimo como un cubo de 2×2×2 con three.js. Guarda preview/formas.png.
// Uso: node tools/preview.mjs
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { evalChannel } from './lib/molang.mjs';
import { CLUSTERS, PART_KEYS, LAYOUT } from '../packs/PielDePixeles_BP/scripts/data/clusters.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const anims = JSON.parse(readFileSync(join(ROOT, 'packs/PielDePixeles_RP/animations/pixelpiel_player.animation.json'), 'utf8')).animations;
const setB = anims['animation.pixelpiel.setb'].bones;

// Colores de una skin de prueba según la parte y la altura.
function color(c) {
  const part = PART_KEYS[c.p];
  const y = c.r[1];
  if (part === 'head') return y > 29 ? 0x5c3a22 : c.n[2] < -0.5 && y > 26 && y < 29 ? 0x2a2a3c : 0xe8b68c;
  if (part === 'body') return 0x26aaa0;
  if (part.endsWith('Arm')) return y > 16 ? 0x26aaa0 : 0xe8b68c;
  return y > 2 ? 0x7048a8 : 0x3c3232;
}

const dyn = { pp_by: 0, pp_rs: 0.6, pp_rc: 0.3, pp_gs: 0.7, pp_gu: 0.6, pp_gd: 0, pp_t: 100 };
function shapePositions(L) {
  return CLUSTERS.map((c, i) => {
    const off = evalChannel(setB[`ppb${i}`].position, { ...dyn, pp_lf: L, pp_lt: L, pp_dur: 0.5 });
    return { p: c.r.map((r, a) => r + off[a]), col: color(c) };
  });
}

const scenes = [
  ['Cubo (reposo)', shapePositions(LAYOUT.REST)],
  ['Barca', shapePositions(LAYOUT.BOAT)],
  ['Blob trepador', shapePositions(LAYOUT.BLOB)],
  ['Enjambre', shapePositions(LAYOUT.SWARM)],
  ['Paso a bloque/mob', shapePositions(LAYOUT.CUBE)],
];

const threeSrc = readFileSync(join(ROOT, 'node_modules/three/build/three.module.js'), 'utf8');
const html = `<!doctype html><html><body style="margin:0;background:#1d1830">
<canvas id="c" width="1500" height="960"></canvas>
<script type="module">
import * as THREE from './three.module.js';
const scenes = ${JSON.stringify(scenes)};
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true });
r.setScissorTest(true);
const W = 300, H = 300;
scenes.forEach(([name, pts], k) => {
  for (const [row, view] of [[0, [-1.1, 0.75, -1.6]], [1, [1.4, 1.1, 0.9]], [2, [0, 1.9, -0.05]]]) {
    const s = new THREE.Scene();
    s.background = new THREE.Color(row ? 0x241d3a : 0x2c2448);
    s.add(new THREE.AmbientLight(0xffffff, 1.4));
    const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(-2, 4, -3); s.add(d);
    const g = new THREE.BoxGeometry(2, 2, 2);
    for (const { p, col } of pts) {
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: col }));
      m.position.set(-p[0], p[1], p[2]); // Bedrock dibuja el modelo con X invertida
      s.add(m);
    }
    const grid = new THREE.GridHelper(48, 12, 0x666688, 0x444466); s.add(grid);
    const cam = new THREE.PerspectiveCamera(40, W / H, 1, 500);
    cam.position.set(view[0] * 40, 16 + view[1] * 30, view[2] * 40);
    cam.lookAt(0, 12, 0);
    r.setViewport(k * W, 960 - (row + 1) * 320 + 20, W, H);
    r.setScissor(k * W, 960 - (row + 1) * 320 + 20, W, H);
    r.render(s, cam);
  }
});
const label = document.createElement('div');
label.style.cssText = 'position:absolute;top:0;left:0;width:1500px;display:flex;color:#fff;font:16px sans-serif';
label.innerHTML = scenes.map(([n]) => '<div style="width:300px;text-align:center;padding-top:2px">' + n + '</div>').join('');
document.body.appendChild(label);
window.done = true;
</script></body></html>`;

const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 960 }, deviceScaleFactor: 1 });
await page.route('http://preview.local/**', (route) => {
  const u = new URL(route.request().url()).pathname;
  const body = u.endsWith('three.module.js') ? threeSrc : html;
  route.fulfill({ body, contentType: u.endsWith('.js') ? 'text/javascript' : 'text/html' });
});
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto('http://preview.local/index.html');
await page.waitForFunction('window.done === true', null, { timeout: 30000 });
mkdirSync(join(ROOT, 'preview'), { recursive: true });
await page.screenshot({ path: join(ROOT, 'preview/formas.png') });
await browser.close();
console.log('preview/formas.png');
