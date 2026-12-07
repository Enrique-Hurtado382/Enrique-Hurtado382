// Utilidades compartidas por el generador.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** PRNG determinista (mulberry32): el pack generado es siempre idéntico. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Redondea a 3 decimales y evita "-0". */
export function r3(n) {
  const v = Math.round(n * 1000) / 1000;
  return Object.is(v, -0) ? 0 : v;
}

/** Literal numérico para Molang. */
export function ml(n) {
  // Los negativos van entre paréntesis: así nunca sale "x--3" ni "x*-3".
  const v = r3(n);
  return v < 0 ? `(${v})` : String(v);
}

export function writeJson(path, obj, indent = 0) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(obj, null, indent || undefined) + '\n');
}

export function writeText(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** Escala del modelo del jugador (player.entity.json: scripts.scale = 0.9375). */
export const PLAYER_SCALE = 0.9375;
/** Píxeles de modelo por bloque del mundo. */
export const PX_PER_BLOCK = 16 / PLAYER_SCALE;
