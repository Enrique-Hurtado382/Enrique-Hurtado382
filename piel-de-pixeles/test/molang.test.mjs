// Comprueba que las animaciones generadas colocan los píxeles donde el script
// espera (mundo ↔ modelo, formas, despegar/pegar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile, evalChannel } from '../tools/lib/molang.mjs';
import { CLUSTERS, LAYOUT } from '../packs/PielDePixeles_BP/scripts/data/clusters.js';

const K = 16 / 0.9375;
const anims = JSON.parse(readFileSync(new URL('../packs/PielDePixeles_RP/animations/pixelpiel_player.animation.json', import.meta.url))).animations;
const setB = anims['animation.pixelpiel.setb'].bones;
const setA = anims['animation.pixelpiel.seta'].bones;

/** Lo mismo que lib/vec.js del behavior pack. */
function worldToModel(w, yaw) {
  const r = (yaw * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [(w[0] * c + w[2] * s) * K, w[1] * K, (w[0] * s - w[2] * c) * K];
}

/** Variables como las calcula el pre_animation del cliente. */
function vars(extra, { pos = [0, 0, 0], yaw = 0, t = 100 } = {}) {
  const V = { pp_t: t, pp_t0: 0, pp_dur: 0.5, pp_stag: 0, pp_lf: 1, pp_lt: 1, ...extra };
  V.pp_c = Math.cos((yaw * Math.PI) / 180);
  V.pp_s = Math.sin((yaw * Math.PI) / 180);
  V.pp_ox = ((V.pp_ax ?? 0) - pos[0]) * K;
  V.pp_oy = ((V.pp_ay ?? 0) - pos[1]) * K;
  V.pp_oz = ((V.pp_az ?? 0) - pos[2]) * K;
  return V;
}

const close = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('en reposo ningún píxel se mueve', () => {
  for (const [name, ch] of Object.entries(setB)) {
    const p = evalChannel(ch.position, vars({}));
    p.forEach((x) => close(x, 0));
    assert.ok(name.startsWith('ppb'));
  }
});

test('posición anclada en el mundo → modelo, con cualquier giro y posición', () => {
  const i = 37;
  const R = CLUSTERS[i].r;
  const anchor = [10.5, 64, -3.25];
  const world = [12.2, 64.3, -1.1];
  for (const yaw of [0, 37, 90, -135, 180]) {
    const pos = [11, 64, -2.5];
    const tpx = world.map((w, a) => (w - anchor[a]) * K);
    const V = vars({ pp_ax: anchor[0], pp_ay: anchor[1], pp_az: anchor[2], [`pp_n${i}`]: 1, [`pp_tx${i}`]: tpx[0], [`pp_ty${i}`]: tpx[1], [`pp_tz${i}`]: tpx[2], pp_lt: 1 }, { pos, yaw });
    const got = evalChannel(setB[`ppb${i}`].position, V);
    const want = worldToModel(world.map((w, a) => w - pos[a]), yaw).map((m, a) => m - R[a]);
    got.forEach((g, a) => close(g, want[a]));
  }
});

test('la forma cubo deja todos los píxeles en la superficie de un bloque', () => {
  for (let i = 0; i < CLUSTERS.length; i++) {
    const R = CLUSTERS[i].r;
    const off = evalChannel(setB[`ppb${i}`].position, vars({ pp_lf: LAYOUT.CUBE, pp_lt: LAYOUT.CUBE }));
    const p = off.map((o, a) => o + R[a]);
    const m = Math.max(Math.abs(p[0]), Math.abs(p[1] - 8), Math.abs(p[2]));
    close(m, 7, 0.01);
  }
});

test('brazos finos: el mismo destino que con brazos normales', () => {
  for (let i = 0; i < CLUSTERS.length; i++) {
    if (!CLUSTERS[i].rs) continue;
    const V = vars({ pp_lf: LAYOUT.SWARM, pp_lt: LAYOUT.SWARM });
    const w = evalChannel(setB[`ppb${i}`].position, V).map((o, a) => o + CLUSTERS[i].r[a]);
    const s = evalChannel(setB[`ppb${i}s`].position, V).map((o, a) => o + CLUSTERS[i].rs[a]);
    w.forEach((x, a) => close(x, s[a]));
  }
});

test('transición: a mitad de camino y al final', () => {
  const i = 5;
  const V = (t) => vars({ pp_lf: 1, pp_lt: 1, [`pp_n${i}`]: 2, [`pp_tx${i}`]: 4, pp_dur: 1, pp_stag: 0 }, { t });
  close(evalChannel(setB[`ppb${i}`].position[0], V(0)), 0);
  close(evalChannel(setB[`ppb${i}`].position[0], V(0.5)), 2);
  close(evalChannel(setB[`ppb${i}`].position[0], V(5)), 4);
});

test('despegar y volver a pegar', () => {
  const i = 12;
  const a = (V) => compile(setA[`ppa${i}`].scale)(V);
  const b = (V) => compile(setB[`ppb${i}`].scale)({ ...V, pp_bs: 1 });
  const base = { pp_dur: 0.5, pp_stag: 0 };
  // pegado
  assert.equal(a(vars(base)), 1);
  assert.equal(b(vars(base)), 0);
  // suelto
  assert.equal(a(vars({ ...base, [`pp_d${i}`]: 1 })), 0);
  assert.equal(b(vars({ ...base, [`pp_d${i}`]: 1 })), 1);
  // d = 2: suelto solo mientras dura su movimiento
  assert.equal(a(vars({ ...base, [`pp_d${i}`]: 2 }, { t: 0.2 })), 0);
  assert.equal(a(vars({ ...base, [`pp_d${i}`]: 2 }, { t: 0.9 })), 1);
  // pp_all suelta todos; pp_ra los pega al acabar
  assert.equal(a(vars({ ...base, pp_all: 1 }, { t: 0.2 })), 0);
  assert.equal(a(vars({ ...base, pp_all: 1, pp_ra: 1 }, { t: 0.9 })), 1);
});

test('ida y vuelta (onda): vuelve al punto de partida', () => {
  const i = 20;
  const V = (t) => vars({ pp_yo: 1, [`pp_n${i}`]: 2, [`pp_ty${i}`]: 3, pp_dur: 0.4 }, { t });
  close(evalChannel(setB[`ppb${i}`].position[1], V(0.2)), 3);
  close(evalChannel(setB[`ppb${i}`].position[1], V(0.4)), 0);
});
