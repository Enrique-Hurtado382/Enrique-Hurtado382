#!/usr/bin/env node
// Dibuja los iconos del add-on (arte original en píxeles).
// Uso: node tools/icons.mjs
import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rng } from './lib/util.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RP = join(ROOT, 'packs', 'PielDePixeles_RP');
const BP = join(ROOT, 'packs', 'PielDePixeles_BP');

function image(w, h) {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  const set = (x, y, [r, g, b, a = 255]) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = a;
  };
  const rect = (x, y, rw, rh, c) => { for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) set(x + i, y + j, c); };
  return { png, set, rect };
}
const save = (png, path) => writeFileSync(path, PNG.sync.write(png));

// ---- Icono del pack: un muñeco de píxeles que se deshace en cuadraditos ----
{
  const G = 16, S = 16; // rejilla 16×16, cada celda 16 px → 256×256
  const { png, rect } = image(G * S, G * S);
  const cell = (x, y, c) => rect(x * S, y * S, S, S, c);
  const bg1 = [32, 26, 54], bg2 = [44, 36, 74];
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) cell(x, y, (x + y) % 2 ? bg1 : bg2);
  const hair = [92, 58, 34], skin = [232, 182, 140], eye = [40, 40, 60], shirt = [38, 170, 160], pants = [112, 72, 168], shoe = [60, 50, 50];
  const fig = [
    '....HHHH....',
    '....HSSH....',
    '....SESE....',
    '....SSSS....',
    '..TTTTTTTT..',
    '..TTTTTTTT..',
    '..S.TTTT.S..',
    '..S.TTTT.S..',
    '....PPPP....',
    '....PP.PP...',
    '....PP..P...',
    '....KK..K...',
  ];
  const col = { H: hair, S: skin, E: eye, T: shirt, P: pants, K: shoe };
  const ox = 1, oy = 2;
  const rand = rng(7);
  fig.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    // La mitad derecha del muñeco se escapa en píxeles hacia la derecha.
    if (x >= 7 && y >= 4 && rand() < 0.6) {
      const dx = 1 + Math.floor(rand() * 4), dy = Math.floor(rand() * 3) - 1;
      rect((ox + x + dx) * S + 3, (oy + y + dy) * S + 3, S - 6, S - 6, col[ch]);
      return;
    }
    cell(ox + x, oy + y, col[ch]);
  }));
  save(png, join(RP, 'pack_icon.png'));
  save(png, join(BP, 'pack_icon.png'));
}

// ---- Núcleo de píxeles (objeto) ----
{
  const { png, set } = image(16, 16);
  const rand = rng(11);
  const glow = [120, 255, 230];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const dx = x - 7.5, dy = y - 7.5;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d <= 4.5) {
        const t = rand();
        const base = t < 0.33 ? [38, 170, 160] : t < 0.66 ? [112, 72, 168] : [232, 182, 140];
        const lit = d <= 1.5 ? glow : base;
        set(x, y, lit);
      } else if (d <= 5.5) set(x, y, [24, 20, 40]);
      else if (rand() < 0.12) set(x, y, [...glow, 200]);
    }
  }
  save(png, join(RP, 'textures/items/pixelpiel_nucleo.png'));
}

// ---- Partículas: retícula de destino y mota de píxel ----
{
  const { png, set } = image(16, 16);
  for (let i = 0; i < 16; i++) {
    for (const [x, y] of [[i, 0], [i, 15], [0, i], [15, i]]) if (i < 5 || i > 10) set(x, y, [255, 255, 255]);
  }
  for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) set(x, y, [255, 255, 255]);
  save(png, join(RP, 'textures/particle/pixelpiel_target.png'));
}
{
  const { png, rect } = image(4, 4);
  rect(0, 0, 4, 4, [255, 255, 255]);
  save(png, join(RP, 'textures/particle/pixelpiel_speck.png'));
}
console.log('Iconos listos');
