// Formas del cuerpo: dónde va cada racimo de píxeles en cada forma.
// Todas las posiciones están en píxeles de modelo (frente = -Z, derecha del
// personaje = -X). Cada eje es un número o una expresión Molang.
//
// Índices de forma (los usa la animación del Set B y el script):
export const LAYOUT = { CUSTOM: 0, REST: 1, BOAT: 2, BLOB: 3, SWARM: 4, CUBE: 5 };

import { rng, r3, ml } from '../lib/util.mjs';

const TAU = Math.PI * 2;

/** n puntos repartidos sobre una esfera (de arriba abajo). */
function fibSphere(n) {
  const out = [];
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    out.push([Math.cos(ga * i) * r, y, Math.sin(ga * i) * r]);
  }
  return out;
}

function ring(n, ax, az, y, phase = 0) {
  const out = [];
  for (let j = 0; j < n; j++) {
    const a = TAU * (j + phase) / n;
    out.push([ax * Math.sin(a), y, az * Math.cos(a)]);
  }
  return out;
}

/**
 * @param {{p:number, r:number[]}[]} clusters
 * @param {string[]} partKeys
 * @returns {{boat:any[], blob:any[], swarm:any[], cube:any[]}} por racimo: [x,y,z]
 */
export function buildLayouts(clusters, partKeys) {
  const byPart = {};
  clusters.forEach((c, i) => { (byPart[partKeys[c.p]] ||= []).push(i); });
  const boat = [], blob = [], swarm = [], cube = [];

  // ---------- Barca ----------
  // Casco: piernas + cuerpo en cuatro anillos; borde: cabeza; remos: brazos.
  const BY = 'v.pp_by';
  const hullPts = [
    ...ring(12, 1.5, 4.5, 1),
    ...ring(28, 3.5, 8, 1.5, 0.5),
    ...ring(28, 5, 9.8, 3.5),
    ...ring(28, 5.8, 10.8, 5.5, 0.5),
  ];
  const hull = [...byPart.rightLeg, ...byPart.leftLeg, ...byPart.body];
  hull.forEach((ci, k) => { boat[ci] = hullPts[k]; });
  const rim = ring(byPart.head.length, 6.4, 11.6, 7.2);
  byPart.head.forEach((ci, k) => { boat[ci] = rim[k]; });
  for (const [key, side] of [['rightArm', -1], ['leftArm', 1]]) {
    const idx = byPart[key];
    const half = Math.floor(idx.length / 2);
    idx.forEach((ci, k) => {
      let s, lat = 0;
      if (k < half) s = -0.15 + 0.75 * (k / (half - 1));
      else {
        const b = k - half;
        s = 0.62 + 0.38 * (Math.floor(b / 2) / (Math.ceil((idx.length - half) / 2) - 1));
        lat = b % 2 ? 1.1 : -1.1;
      }
      const L = 16;
      const x = side * (6.5 + 0.75 * L * s);
      const y0 = 7 - 0.55 * L * s;
      // El remo gira alrededor del escálamo: v.pp_rs/v.pp_rc salen del script de pre-animación.
      boat[ci] = [
        r3(x),
        `${ml(y0)}+${ml(0.12 * L * s)}*v.pp_rc`,
        `${ml(lat)}+${ml(0.45 * L * s)}*v.pp_rs`,
      ];
    });
  }
  for (const ci of clusters.keys()) {
    const p = boat[ci];
    boat[ci] = [p[0], typeof p[1] === 'number' ? `${ml(p[1])}+${BY}` : `${p[1]}+${BY}`, p[2]];
  }

  // ---------- Blob (trepar) ----------
  const core = [...byPart.head, ...byPart.body];
  const sph = fibSphere(core.length);
  core.forEach((ci, k) => {
    const d = sph[k];
    blob[ci] = [r3(d[0] * 6.5), r3(6.5 + d[1] * 5.5), r3(d[2] * 6.5)];
  });
  // Patas: brazos delante, piernas detrás; paso en diagonal.
  const limbs = [
    ['rightArm', [-4, 7, -3], [-11, 1, -8], 1],
    ['leftArm', [4, 7, -3], [11, 1, -8], -1],
    ['rightLeg', [-4, 6, 3], [-11, 1, 8], -1],
    ['leftLeg', [4, 6, 3], [11, 1, 8], 1],
  ];
  for (const [key, A, F, sg] of limbs) {
    const idx = byPart[key];
    const rows = Math.ceil(idx.length / 4);
    idx.forEach((ci, k) => {
      const row = Math.floor(k / 4);
      const s = rows > 1 ? row / (rows - 1) : 1;
      const ox = (k % 2 ? 0.9 : -0.9), oz = (Math.floor(k / 2) % 2 ? 0.9 : -0.9);
      const x = A[0] + (F[0] - A[0]) * s + ox * (1 - 0.4 * s);
      const y = A[1] + (F[1] - A[1]) * s + 10 * s * (1 - s);
      const z = A[2] + (F[2] - A[2]) * s + oz * (1 - 0.4 * s);
      const lift = sg > 0 ? 'v.pp_gu' : 'v.pp_gd';
      blob[ci] = [r3(x), `${ml(y)}+${ml(3 * s)}*${lift}`, `${ml(z)}+${ml(4 * s * sg)}*v.pp_gs`];
    });
  }

  // ---------- Enjambre ----------
  const rand = rng(4242);
  for (const ci of clusters.keys()) {
    let v;
    do v = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1]; while (Math.hypot(...v) > 1);
    swarm[ci] = [r3(v[0] * 13), r3(15 + v[1] * 11), r3(v[2] * 13)];
  }

  // ---------- Cubo (paso intermedio para disfraces y mobs) ----------
  const cs = fibSphere(clusters.length);
  const order = [...clusters.keys()].sort((a, b) => clusters[b].r[1] - clusters[a].r[1]);
  order.forEach((ci, k) => {
    const d = cs[k];
    const m = Math.max(...d.map(Math.abs));
    cube[ci] = [r3(d[0] / m * 7), r3(8 + d[1] / m * 7), r3(d[2] / m * 7)];
  });

  return { boat, blob, swarm, cube };
}
