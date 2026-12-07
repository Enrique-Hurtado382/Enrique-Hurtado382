#!/usr/bin/env node
// Dibuja una skin de prueba original (64×64, formato clásico) para la vista
// previa: pelo, cara, sudadera, vaqueros y zapatillas, con capa exterior.
// Uso: node tools/testskin.mjs  → docs/skin-de-prueba.png
import { PNG } from 'pngjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rng } from './lib/util.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const png = new PNG({ width: 64, height: 64 });
png.data.fill(0);
const rand = rng(99);
const set = (x, y, c) => {
  const i = (y * 64 + x) * 4;
  png.data[i] = c[0]; png.data[i + 1] = c[1]; png.data[i + 2] = c[2]; png.data[i + 3] = c[3] ?? 255;
};
const shade = (c, k) => c.map((v, i) => (i < 3 ? Math.max(0, Math.min(255, Math.round(v * k))) : v));
const noisy = (c, a = 0.08) => shade(c, 1 + (rand() * 2 - 1) * a);

/** Pinta las 6 caras de una caja en formato "box UV". fn(cara, x, y, w, h) → color o null. */
function box(u, v, w, h, d, fn) {
  const faces = {
    up: [u + d, v, w, d], down: [u + d + w, v, w, d],
    right: [u, v + d, d, h], front: [u + d, v + d, w, h], left: [u + d + w, v + d, d, h], back: [u + 2 * d + w, v + d, w, h],
  };
  for (const [f, [x0, y0, fw, fh]] of Object.entries(faces)) {
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const c = fn(f, x, y, fw, fh);
      if (c) set(x0 + x, y0 + y, c);
    }
  }
}

const SKIN = [226, 172, 130], HAIR = [74, 46, 28], HOOD = [196, 58, 52], JEANS = [52, 78, 140], SHOE = [236, 236, 230], SOLE = [70, 66, 66];

// Cabeza
box(0, 0, 8, 8, 8, (f, x, y) => {
  if (f === 'up') return noisy(HAIR, 0.15);
  if (f === 'down') return shade(SKIN, 0.85);
  if (y < 2 || (f !== 'front' && y < 4) || (f === 'back')) return noisy(HAIR, 0.15);
  if (f === 'front') {
    if (y === 4 && (x === 1 || x === 6)) return [250, 250, 250];
    if (y === 4 && (x === 2 || x === 5)) return [60, 110, 200];
    if (y === 6 && x >= 3 && x <= 4) return [150, 80, 70];
    if (y === 2 && (x < 2 || x > 5)) return noisy(HAIR, 0.15);
  }
  return noisy(SKIN, 0.04);
});
// Cuerpo (sudadera con bolsillo y cordones)
box(16, 16, 8, 12, 4, (f, x, y) => {
  if (f === 'front') {
    if (y < 4 && (x === 3 || x === 4)) return y < 3 ? [240, 240, 240] : shade(HOOD, 0.8);
    if (y >= 7 && y <= 9 && x >= 1 && x <= 6) return shade(HOOD, y === 7 ? 0.75 : 0.88);
  }
  if (y === 11) return shade(HOOD, 0.75);
  return noisy(f === 'back' ? shade(HOOD, 0.92) : HOOD, 0.05);
});
// Brazos (manga y mano)
const arm = (f, x, y) => {
  if (f === 'down' || y >= 10) return noisy(SKIN, 0.04);
  if (f === 'up') return noisy(HOOD, 0.05);
  return noisy(y === 9 ? shade(HOOD, 0.75) : HOOD, 0.05);
};
box(40, 16, 4, 12, 4, arm);
box(32, 48, 4, 12, 4, arm);
// Piernas (vaqueros y zapatillas)
const leg = (f, x, y) => {
  if (f === 'down') return SOLE;
  if (y >= 10) return y === 11 ? SOLE : SHOE;
  if (f === 'up') return JEANS;
  if (f === 'front' && x === 1 && y > 1) return shade(JEANS, 0.8);
  return noisy(JEANS, 0.07);
};
box(0, 16, 4, 12, 4, leg);
box(16, 48, 4, 12, 4, leg);
// Capa exterior: capucha caída sobre la nuca y flequillo.
box(32, 0, 8, 8, 8, (f, x, y) => {
  if (f === 'front' && y === 2 && x >= 2 && x <= 5 && (x + y) % 2) return shade(HAIR, 1.2);
  if (f === 'back' && y >= 6) return shade(HOOD, 0.85);
  return null;
});
box(16, 32, 8, 12, 4, (f, x, y) => (f === 'back' && y < 3 ? shade(HOOD, 0.85) : null));

mkdirSync(join(ROOT, 'docs'), { recursive: true });
writeFileSync(join(ROOT, 'docs/skin-de-prueba.png'), PNG.sync.write(png));
console.log('docs/skin-de-prueba.png');
