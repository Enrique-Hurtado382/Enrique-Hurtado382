// Estado visual del cuerpo de píxeles de un jugador.
//
// Cada "racimo" (2×2×2 píxeles de la skin) puede estar:
//   * pegado al cuerpo (Set A, sigue las animaciones vanilla);
//   * suelto (Set B), yendo de una posición a otra.
// Una "transición" mueve a la vez todos los racimos sueltos desde un extremo
// hasta otro, con un retardo escalonado por racimo. Los extremos son formas
// fijas (reposo, barca, blob, enjambre, cubo) o posiciones propias que se
// calculan aquí: en el mundo (ancladas a un punto) o como desplazamiento en el
// modelo. Todo se manda a la entidad pixelpiel:cuerpo por el canal de net.js.

import { system } from '@minecraft/server';
import { CLUSTERS, LAYOUT } from './data/clusters.js';
import { Channel } from './net.js';
import { K, add, sub, norm, v3, copy, fromArr, modelToWorld, rand, clamp, len } from './lib/vec.js';

/** @typedef {import('@minecraft/server').Vector3} Vector3 */
/**
 * @typedef {object} ClusterCmd
 * @property {number} [d] 0 pegado · 1 suelto · 2 suelto hasta acabar su movimiento
 * @property {number} [m] extremo de salida: 0 forma global · 1 mundo anclado · 2 desplazamiento en el modelo
 * @property {number} [n] extremo de llegada (igual que m)
 * @property {number[]} [f] posición de salida (px)
 * @property {number[]} [t] posición de llegada (px)
 * @property {number} [q] retardo propio (s)
 */
/**
 * @typedef {object} TransitionOptions
 * @property {number} [lf] forma de salida
 * @property {number} [lt] forma de llegada
 * @property {number} [dur] duración del vuelo de cada racimo (s)
 * @property {number} [stag] escalonado máximo entre racimos (s)
 * @property {number} [arc] altura del arco (px)
 * @property {number} [tum] volteretas durante el vuelo
 * @property {number} [yo] 1 = ir y volver (onda, corte)
 * @property {number} [ra] 1 = todos se vuelven a pegar al acabar
 * @property {number} [all] 1 = todos sueltos (formas)
 * @property {number} [delay] espera antes de empezar (s)
 */

export const N = CLUSTERS.length;
const R = LAYOUT.REST;

export class Body {
  /**
   * @param {import('@minecraft/server').Player} player
   * @param {() => import('@minecraft/server').Entity|undefined} target entidad que dibuja el cuerpo
   */
  constructor(player, target) {
    this.player = player;
    this.ch = new Channel(target, () => (player.isValid ? player : undefined));
    /** Forma base (LAYOUT.*). */
    this.shape = R;
    /** Racimos tirados por el suelo: posición en el mundo de su centro. @type {(Vector3|null)[]} */
    this.lying = new Array(N).fill(null);
    /** @type {Vector3|null} */
    this.anchor = null;
    this.slim = false;
    /** Cuerpo destrozado: todos los racimos van sueltos aunque la forma sea el cubo. */
    this.hideGear = false;
    /** Enseña el cuerpo de píxeles aunque esté entero y quieto (prueba). */
    this.forceOn = false;
    this.busyUntil = 0;
    this.needSettle = false;
    /** Posiciones de llegada del último viaje (px relativos al ancla). @type {number[][]|null} */
    this.arrived = null;
  }

  get busy() {
    return system.currentTick < this.busyUntil;
  }

  anyLying() {
    return this.lying.some(Boolean);
  }

  /** Centro en reposo del racimo i (px de modelo). @param {number} i */
  rest(i) {
    const c = CLUSTERS[i];
    return fromArr(this.slim && c.rs ? c.rs : c.r);
  }

  /** Normal del racimo i en el modelo. @param {number} i */
  normal(i) {
    return fromArr(CLUSTERS[i].n);
  }

  /**
   * Dónde está el racimo i en el mundo con el cuerpo en reposo.
   * @param {number} i @param {Vector3} [loc] @param {number} [yaw]
   */
  restWorld(i, loc, yaw) {
    const l = loc ?? this.player.location;
    const y = yaw ?? this.player.getRotation().y;
    return add(l, modelToWorld(this.rest(i), y));
  }

  /** Posición del mundo → px relativos al ancla. @param {Vector3} w */
  px(w) {
    const a = this.anchor ?? v3(0, 0, 0);
    return [(w.x - a.x) * K, (w.y - a.y) * K, (w.z - a.z) * K];
  }

  /**
   * Lanza una transición.
   * @param {TransitionOptions} o
   * @param {(i:number) => ClusterCmd|undefined} per
   */
  transition(o, per) {
    const ch = this.ch;
    const g = { lf: this.shape, lt: this.shape, dur: 0.5, stag: 0, arc: 0, tum: 0, yo: 0, ra: 0, ...o };
    for (const k of /** @type {const} */ (['lf', 'lt', 'dur', 'stag', 'arc', 'tum', 'yo', 'ra'])) ch.set(`pp_${k}`, g[k]);
    ch.time('pp_t0', g.delay ?? 0);
    if (this.anchor) {
      ch.set('pp_ax', this.anchor.x);
      ch.set('pp_ay', this.anchor.y);
      ch.set('pp_az', this.anchor.z);
    }
    let maxQ = 0;
    let anyDet = false;
    for (let i = 0; i < N; i++) {
      const c = per(i) ?? {};
      const d = c.d ?? 0;
      if (d) anyDet = true;
      ch.set(`pp_d${i}`, d);
      ch.set(`pp_m${i}`, c.m ?? 0);
      ch.set(`pp_n${i}`, c.n ?? 0);
      ch.set(`pp_q${i}`, c.q ?? 0);
      maxQ = Math.max(maxQ, c.q ?? 0);
      if (c.f) {
        ch.set(`pp_fx${i}`, c.f[0]);
        ch.set(`pp_fy${i}`, c.f[1]);
        ch.set(`pp_fz${i}`, c.f[2]);
      }
      if (c.t) {
        ch.set(`pp_tx${i}`, c.t[0]);
        ch.set(`pp_ty${i}`, c.t[1]);
        ch.set(`pp_tz${i}`, c.t[2]);
      }
    }
    const all = o.all ?? (this.shape !== R || this.hideGear ? 1 : 0);
    ch.set('pp_all', all);
    ch.set('pp_on', 1);
    if (anyDet && !all) ch.set('pp_dmg', 1);
    ch.flush();
    const total = (g.delay ?? 0) + g.stag + g.dur + maxQ;
    this.busyUntil = system.currentTick + Math.ceil(total * 20) + 2;
    this.needSettle = true;
  }

  /** Deja las variables limpias cuando acaba una transición. */
  settle() {
    this.needSettle = false;
    const ch = this.ch;
    const lying = this.anyLying();
    for (let i = 0; i < N; i++) {
      if (this.lying[i]) continue;
      ch.set(`pp_d${i}`, 0);
      ch.set(`pp_m${i}`, 0);
      ch.set(`pp_n${i}`, 0);
      ch.set(`pp_q${i}`, 0);
    }
    const all = this.shape !== R || this.hideGear;
    ch.set('pp_lf', this.shape);
    ch.set('pp_lt', this.shape);
    ch.set('pp_ra', 0);
    ch.set('pp_yo', 0);
    ch.set('pp_all', all);
    ch.set('pp_on', all || lying || this.forceOn);
    ch.set('pp_dmg', lying);
    ch.flush();
  }

  /** Llamar en cada tick. */
  update() {
    if (this.needSettle && !this.busy) this.settle();
  }

  // ------------------------------------------------------------------
  // Cambios de forma
  // ------------------------------------------------------------------

  /**
   * Pasa a otra forma fija. Los racimos que estaban por el suelo se suman.
   * @param {number} shape @param {TransitionOptions} [o]
   */
  setShape(shape, o = {}) {
    const from = this.shape;
    if (from === shape && !this.anyLying()) return;
    this.shape = shape;
    const lying = [...this.lying];
    this.lying.fill(null);
    this.transition(
      {
        lf: from, lt: shape, dur: 0.45, stag: 0.35, arc: 4, tum: 0.4,
        ra: shape === R ? 1 : 0,
        all: from !== R || shape !== R || this.hideGear ? 1 : 0,
        ...o,
      },
      (i) => (lying[i] ? { d: 1, m: 1, f: this.px(lying[i]) } : undefined),
    );
  }

  // ------------------------------------------------------------------
  // Golpes: racimos que salen volando y caen al suelo
  // ------------------------------------------------------------------

  /**
   * Suelta los racimos S: salen volando en la dirección que diga dirFn y caen
   * justo sobre el suelo (losas, escaleras… incluidas).
   * @param {number[]} S
   * @param {(i:number, start:Vector3) => Vector3} dirFn dirección en el mundo
   * @param {{power:number, dur?:number, stag?:number, arc?:number, tum?:number, lf?:number}} o
   */
  scatter(S, dirFn, o) {
    const p = this.player;
    const loc = copy(p.location);
    const yaw = p.getRotation().y;
    const dim = p.dimension;
    const old = [...this.lying];
    this.anchor = loc;
    /** @type {Map<number, Vector3>} */
    const targets = new Map();
    for (const i of S) {
      if (old[i]) continue;
      const start = this.restWorld(i, loc, yaw);
      const d = dirFn(i, start);
      const h = Math.hypot(d.x, d.z);
      const dir = h > 1e-4 ? v3(d.x / h, 0, d.z / h) : v3(rand(), 0, rand());
      let dist = o.power * (0.35 + Math.random() * 0.9);
      const wall = rayDistance(dim, start, norm(dir), dist + 0.2);
      if (wall !== null) dist = Math.max(0, wall - 0.15);
      const tx = start.x + dir.x * dist;
      const tz = start.z + dir.z * dist;
      const y = groundY(dim, tx, Math.max(start.y, loc.y + 0.3) + 0.2, tz, loc.y - 4);
      targets.set(i, v3(tx, y + 1 / K + Math.random() * 0.01, tz));
    }
    this.transition(
      { lf: o.lf ?? this.shape, dur: o.dur ?? 0.6, stag: o.stag ?? 0.25, arc: o.arc ?? 10, tum: o.tum ?? 1 },
      (i) => {
        const t = targets.get(i);
        if (t) return { d: 1, n: 1, t: this.px(t) };
        const l = old[i];
        if (l) return { d: 1, m: 1, n: 1, f: this.px(l), t: this.px(l) };
        return undefined;
      },
    );
    for (const [i, t] of targets) this.lying[i] = t;
    return targets.size;
  }

  /** Los racimos del suelo vuelven a su sitio (aunque el jugador se mueva). */
  reassemble(o = {}) {
    if (!this.anyLying()) return;
    const lying = [...this.lying];
    this.lying.fill(null);
    this.transition(
      { dur: 0.55, stag: 0.6, arc: 8, tum: 0.6, ra: this.shape === R ? 1 : 0, ...o },
      (i) => (lying[i] ? { d: 1, m: 1, f: this.px(lying[i]) } : undefined),
    );
  }

  // ------------------------------------------------------------------
  // Efectos de ida y vuelta (ondas, cortes, agujeros que se cierran)
  // ------------------------------------------------------------------

  /**
   * @param {Map<number, {t:number[], q?:number}>} moves desplazamientos en el modelo (px)
   * @param {number} dur
   */
  wobble(moves, dur) {
    if (this.shape !== R || this.busy || !moves.size) return;
    const lying = this.lying;
    this.transition({ dur, yo: 1 }, (i) => {
      const l = lying[i];
      if (l) return { d: 1, m: 1, n: 1, f: this.px(l), t: this.px(l) };
      const w = moves.get(i);
      if (w) return { d: 2, n: 2, t: w.t, q: w.q ?? 0 };
      return undefined;
    });
  }

  // ------------------------------------------------------------------
  // Viajes: los píxeles vuelan a otro sitio y el jugador aparece allí
  // ------------------------------------------------------------------

  /**
   * Todos los racimos vuelan, uno a uno, a su sitio alrededor de dest.
   * Devuelve los segundos que tarda.
   * @param {Vector3} dest @param {TransitionOptions} o
   */
  flyTo(dest, o) {
    const yaw = this.player.getRotation().y;
    this.anchor = copy(dest);
    this.hideGear = true;
    const lying = [...this.lying];
    this.lying.fill(null);
    const targets = [];
    for (let i = 0; i < N; i++) targets.push(this.px(this.restWorld(i, dest, yaw)));
    const g = { dur: 0.4, stag: 0.8, arc: 0, tum: 0.3, ...o };
    this.transition({ ...g, lt: this.shape, all: 1 }, (i) =>
      lying[i] ? { d: 1, m: 1, n: 1, f: this.px(lying[i]), t: targets[i] } : { d: 1, n: 1, t: targets[i] },
    );
    this.arrived = targets;
    return (g.delay ?? 0) + g.stag + g.dur;
  }

  /** Tras teletransportar al jugador a dest: los racimos se vuelven a pegar. */
  land() {
    const targets = this.arrived ?? [];
    this.arrived = null;
    this.shape = R;
    this.hideGear = false;
    this.transition({ lf: R, lt: R, dur: 0.15, ra: 1, all: 1 }, (i) => ({ d: 1, m: 1, f: targets[i] }));
  }
}

/**
 * Distancia hasta el primer bloque sólido en una dirección, o null.
 * @param {import('@minecraft/server').Dimension} dim @param {Vector3} from @param {Vector3} dir @param {number} max
 */
export function rayDistance(dim, from, dir, max) {
  if (max <= 0.01) return null;
  try {
    const hit = dim.getBlockFromRay(from, dir, { maxDistance: max, includeLiquidBlocks: false, includePassableBlocks: false });
    if (!hit) return null;
    const p = add(hit.block.location, hit.faceLocation);
    return len(sub(p, from));
  } catch {
    return null;
  }
}

/**
 * Altura exacta del suelo (cara de arriba del bloque, con losas y escaleras).
 * @param {import('@minecraft/server').Dimension} dim
 */
export function groundY(dim, x, yTop, z, yMin) {
  try {
    const hit = dim.getBlockFromRay(v3(x, yTop, z), v3(0, -1, 0), {
      maxDistance: Math.max(1, yTop - yMin),
      includeLiquidBlocks: true,
      includePassableBlocks: false,
    });
    if (hit) return hit.block.location.y + hit.faceLocation.y;
  } catch {
    // fuera del mundo cargado
  }
  return yMin;
}

/** Elige los n racimos con mayor puntuación. @param {(i:number)=>number} score @param {number} n */
export function pickClusters(score, n) {
  const idx = [...Array(N).keys()];
  idx.sort((a, b) => score(b) - score(a));
  return idx.slice(0, clamp(Math.round(n), 0, N));
}

