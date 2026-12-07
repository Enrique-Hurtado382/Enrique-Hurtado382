#!/usr/bin/env node
// Vista previa fiel del cuerpo de píxeles, fuera del juego.
//
// Usa la geometría generada (cada tesela con su texel de la textura), el
// Molang real de la entidad pixelpiel:cuerpo y sus animaciones (con el
// mini-intérprete) y las mecánicas reales del behavior pack sobre una
// imitación del juego. Guarda docs/vista-previa.png.
//
// En el juego la textura es la de Steve o la de Alex (textures/entity/steve.png
// del juego base). Para verla igual, pásala como argumento:
// Uso: npm run preview -- [textura.png]
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';
import { system, makeDimension, makePlayer } from '@minecraft/server';
import { client } from '../test/support/client.mjs';
import { Piel } from '../packs/PielDePixeles_BP/scripts/piel.js';
import { CLUSTERS } from '../packs/PielDePixeles_BP/scripts/data/clusters.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const K = 16 / 0.9375;

const skinPath = process.argv[2] ?? join(ROOT, 'docs/skin-de-prueba.png');
const skin = PNG.sync.read(readFileSync(skinPath));
/** Color del texel (u, v) en coordenadas de 64×64 (vale para skins HD). */
function texel(u, v) {
  const sx = skin.width / 64, sy = skin.height / 64;
  const x = Math.min(skin.width - 1, Math.floor((u + 0.5) * sx));
  const y = Math.min(skin.height - 1, Math.floor((v + 0.5) * sy));
  const i = (y * skin.width + x) * 4;
  return skin.data[i + 3] < 128 ? null : [skin.data[i], skin.data[i + 1], skin.data[i + 2]];
}

const geo = JSON.parse(readFileSync(join(ROOT, 'packs/PielDePixeles_RP/models/entity/pixelpiel_player.geo.json'), 'utf8'))['minecraft:geometry'][0];
const bones = new Map(geo.bones.map((b) => [b.name, b]));

/** Cuadrados [4 vértices, color] de un cubo de Bedrock con UV por cara. */
function cubeQuads(c, offset = [0, 0, 0]) {
  const inf = c.inflate ?? 0;
  const lo = c.origin.map((o, a) => o - inf + offset[a]);
  const hi = c.origin.map((o, a) => o + c.size[a] + inf + offset[a]);
  const out = [];
  const faces = {
    north: [2, lo[2], 0, 1], south: [2, hi[2], 0, 1], east: [0, lo[0], 2, 1], west: [0, hi[0], 2, 1],
    up: [1, hi[1], 0, 2], down: [1, lo[1], 0, 2],
  };
  const done = new Set();
  for (const [key, [axis, at, ua, va]] of Object.entries(faces)) {
    const f = c.uv?.[key];
    if (!f) continue;
    const plane = `${axis}:${at}`;
    if (done.has(plane)) continue;
    done.add(plane);
    const [nu, nv] = [Math.max(1, Math.round(f.uv_size[0])), Math.max(1, Math.round(f.uv_size[1]))];
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const col = texel(f.uv[0] + i, f.uv[1] + j);
        if (!col) continue;
        const a0 = lo[ua] + ((hi[ua] - lo[ua]) * i) / nu, a1 = lo[ua] + ((hi[ua] - lo[ua]) * (i + 1)) / nu;
        const b1 = hi[va] - ((hi[va] - lo[va]) * j) / nv, b0 = hi[va] - ((hi[va] - lo[va]) * (j + 1)) / nv;
        const P = (a, b) => {
          const p = [0, 0, 0];
          p[axis] = at; p[ua] = a; p[va] = b;
          return p;
        };
        out.push([[P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)], col]);
      }
    }
  }
  return out;
}

/** Del modelo (px) al mundo visto con giro 0: el jugador mira a +Z. */
const m2w = (p) => [p[0], p[1], -p[2]];

/** Escena a partir del estado del cliente simulado. */
function sceneFrom(player, cl) {
  const quads = [];
  for (let i = 0; i < CLUSTERS.length; i++) {
    const { detached, off } = cl.where(i);
    if (!detached) {
      for (const c of bones.get(`ppa${i}`).cubes) for (const [vs, col] of cubeQuads(c)) quads.push([vs.map(m2w), col]);
    } else {
      for (const c of bones.get(`ppb${i}`).cubes) for (const [vs, col] of cubeQuads(c, off)) quads.push([vs.map(m2w), col]);
    }
  }
  const loc = player.location;
  return quads.map(([vs, col]) => [vs.map((p) => [p[0] + (loc.x - 0.5) * K, p[1] + (loc.y - 64) * K, p[2] + (loc.z - 0.5) * K]), col]);
}

const WATER = {};
for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) for (const y of [62, 63]) WATER[`${x},${y},${z}`] = 'minecraft:water';

function simulate(setupFn, ticks, extra = {}, blocks = { '-2,64,1': 'minecraft:stone_slab', '-2,64,2': 'minecraft:stone_slab' }, playerOver = {}) {
  system.currentTick = 1000;
  const player = makePlayer(makeDimension(blocks), playerOver);
  const piel = new Piel(player, () => {});
  const cl = client(player, extra);
  const run = (n) => {
    for (let k = 0; k < n; k++) {
      system.currentTick++;
      piel.tick();
      cl.sync();
    }
  };
  run(30); // la entidad que dibuja ya existe
  setupFn(piel, player);
  run(ticks);
  return sceneFrom(player, cl);
}

const dyn = { pp_gs: 0.7, pp_gu: 0.6, pp_gd: 0 };
const scenes = [
  ['Cuerpo de píxeles (/pixelpiel:prueba)', simulate((p) => { p.body.forceOn = true; p.body.settle(); }, 5)],
  ['Golpe leve: andas con huecos', simulate((p) => p.onFall(3), 20)],
  ['Explosión: píxeles en el suelo (y sobre una losa)', simulate((p) => p.onExplosion(12, { x: 1.4, y: 64.6, z: -0.6 }), 40)],
  ['Barca (en el agua)', simulate(() => {}, 40, dyn, WATER, { location: { x: 0.5, y: 63.4, z: 0.5 }, isOnGround: false })],
  ['Blob trepador', simulate((p) => p.changeForm('climb'), 40, dyn)],
  ['Enjambre', simulate((p) => p.changeForm('swarm'), 40, dyn)],
];

const toBuffers = (quads) => {
  const pos = [], col = [];
  for (const [v, c] of quads) {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...v[k].map((x) => Math.round(x * 100) / 100));
      col.push(...c.map((x) => Math.round((x / 255) * 1000) / 1000));
    }
  }
  return { pos, col };
};

const W = 330, H = 380;
const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#1d1830">
<canvas id="c" width="${W * 3}" height="${H * 2}"></canvas>
<script type="module">
import * as THREE from './three.module.js';
const scenes = ${JSON.stringify(scenes.map(([n, q]) => [n, toBuffers(q)]))};
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true });
r.setScissorTest(true);
scenes.forEach(([name, b], k) => {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x87b6e8);
  s.add(new THREE.AmbientLight(0xffffff, 1.7));
  const d = new THREE.DirectionalLight(0xffffff, 1.3); d.position.set(3, 6, 5); s.add(d);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.computeVertexNormals();
  s.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  // Suelo de hierba de 1 bloque = 17 px de modelo, con una losa y una escalera.
  const B = ${K};
  const grass = new THREE.MeshLambertMaterial({ color: 0x6aa84f });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(B * 9, 0.6, B * 9), grass);
  floor.position.set(0, k === 3 ? -2.3 * B : -0.3, 0); s.add(floor);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(B, B / 2, B), new THREE.MeshLambertMaterial({ color: 0x9a9a9a }));
  if (k !== 3) for (const z of [1, 2]) { const sl = slab.clone(); sl.position.set(-2.5 * B + 0.5 * B, B / 4, (z + 0.5) * B - 0.5 * B); s.add(sl); }
  if (k === 3) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(B * 9, 0.4, B * 9), new THREE.MeshLambertMaterial({ color: 0x2f6fd0, transparent: true, opacity: 0.75 }));
    w.position.set(0, (63.89 - 64) * B, 0); s.add(w);
  }
  const grid = new THREE.GridHelper(B * 9, 9, 0x4a7a3a, 0x4a7a3a); grid.position.y = 0.02; if (k !== 3) s.add(grid);
  const cam = new THREE.PerspectiveCamera(38, ${W} / ${H}, 1, 800);
  const far = k === 2 ? 1.9 : 1;
  cam.position.set(24 * far, 32 * far, 64 * far);
  cam.lookAt(k === 2 ? -12 : 0, k === 0 || k === 1 ? 16 : k === 3 ? -4 : 8, 0);
  const x = (k % 3) * ${W}, y = ${H} - Math.floor(k / 3) * ${H};
  r.setViewport(x, y, ${W}, ${H}); r.setScissor(x, y, ${W}, ${H});
  r.render(s, cam);
});
const label = document.createElement('div');
label.style.cssText = 'position:absolute;top:0;left:0;width:${W * 3}px;display:flex;flex-wrap:wrap;color:#fff;font:bold 15px sans-serif;text-shadow:0 1px 2px #000';
label.innerHTML = scenes.map(([n]) => '<div style="width:${W}px;height:${H}px;text-align:center;padding-top:6px;box-sizing:border-box">' + n + '</div>').join('');
document.body.appendChild(label);
window.done = true;
</script></body></html>`;

const threeSrc = readFileSync(join(ROOT, 'node_modules/three/build/three.module.js'), 'utf8');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: W * 3, height: H * 2 }, deviceScaleFactor: 1 });
await page.route('http://preview.local/**', (route) => {
  const u = new URL(route.request().url()).pathname;
  route.fulfill({ body: u.endsWith('.js') ? threeSrc : html, contentType: u.endsWith('.js') ? 'text/javascript' : 'text/html' });
});
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto('http://preview.local/index.html');
await page.waitForFunction('window.done === true', null, { timeout: 60000 });
mkdirSync(join(ROOT, 'docs'), { recursive: true });
await page.screenshot({ path: join(ROOT, 'docs/vista-previa.png') });
await browser.close();
console.log('docs/vista-previa.png');
