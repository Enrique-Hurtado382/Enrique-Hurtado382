// Canal de datos servidor → clientes, hacia la entidad pixelpiel:cuerpo.
//
// Dos vías:
//   * Propiedades de la entidad (pp_on, pp_blk, pp_mob, pp_slim): el juego
//     las sincroniza solo con cada cliente, también con los que llegan tarde.
//     Deciden QUÉ se dibuja.
//   * Variables Molang para todo lo demás (posiciones, tiempos…). Bedrock no
//     deja que un script las escriba, así que se lanza con playAnimation una
//     animación vacía cuya "stop expression" asigna las variables y devuelve 1
//     (se para en el primer fotograma). Cada cliente que ve la entidad la
//     ejecuta y se queda con los valores. Se mandan solo los que cambian, en
//     trozos de tamaño limitado, cada uno con su propio controlador para que no
//     se pisen.
// Los instantes se escriben con el reloj de la propia entidad (v.pp_t, que su
// pre_animation copia de q.life_time), así principio y final de una animación
// se miden siempre con el mismo reloj. Al volver a mandar el estado (resync)
// se descuenta lo que ya ha pasado: una transición a medias sigue donde iba.

import { system } from '@minecraft/server';
import { PROPS } from './data/entity.js';

const ANIM = 'animation.pixelpiel.data';
const MAX_CHARS = 3600;
const SLOTS = 32;
/** Propiedades booleanas (el resto son enteros). */
const BOOL = new Set(['pp_on', 'pp_slim']);

/** @typedef {import('@minecraft/server').Entity} Entity */
/** @typedef {{delay:number, tick:number}} Instant un instante: "dentro de delay s", pedido en el tick tick */
/** @typedef {import('@minecraft/server').Player} Player */

/** Un instante en Molang, descontando lo que ya ha pasado. @param {Instant} v */
function instant(v) {
  const d = Math.round((v.delay - (system.currentTick - v.tick) / 20) * 1000) / 1000;
  if (d === 0) return 'v.pp_t';
  return d > 0 ? `v.pp_t+${d}` : `v.pp_t-${-d}`;
}

export class Channel {
  /**
   * @param {() => Entity|undefined} target la entidad que dibuja (si existe)
   * @param {() => Player|undefined} owner su dueño
   */
  constructor(target, owner) {
    this.target = target;
    this.owner = owner;
    /** @type {Map<string, number|Instant>} lo último que se mandó */
    this.sent = new Map();
    /** @type {Map<string, number|Instant>} */
    this.queue = new Map();
    this.slot = 0;
  }

  /** @param {string} name @param {number|boolean} value */
  set(name, value) {
    const n = typeof value === 'boolean' ? (value ? 1 : 0) : Math.round(value * 1000) / 1000;
    this.queue.set(name, Object.is(n, -0) ? 0 : n);
  }

  /**
   * Instante del reloj del cliente: ahora + delay segundos. Siempre se manda.
   * @param {string} name @param {number} [delay]
   */
  time(name, delay = 0) {
    this.queue.set(name, { delay, tick: system.currentTick });
  }

  /** @param {string} name */
  get(name) {
    const v = this.queue.has(name) ? this.queue.get(name) : this.sent.get(name);
    return typeof v === 'number' ? v : 0;
  }

  flush() {
    const parts = [];
    for (const [k, v] of this.queue) {
      if (typeof v === 'number' && this.sent.get(k) === v) continue;
      this.sent.set(k, v);
      if (PROPS[k]) this.prop(k, /** @type {number} */ (v));
      else parts.push(`v.${k}=${typeof v === 'number' ? v : instant(v)};`);
    }
    this.queue.clear();
    this.send(parts);
  }

  /** @param {string} k @param {number} v */
  prop(k, v) {
    const e = this.target();
    if (!e) return;
    try {
      e.setProperty(PROPS[k], BOOL.has(k) ? v !== 0 : Math.max(0, Math.round(v)));
    } catch {
      // entidad descargada: applyProps() lo repone al volver
    }
  }

  /** Vuelve a poner todas las propiedades (entidad recién creada). */
  applyProps() {
    for (const k of Object.keys(PROPS)) this.prop(k, this.get(k));
  }

  /**
   * Vuelve a mandar todo el estado (clientes que acaban de ver la entidad,
   * entidad nueva). Los ceros no hacen falta: es lo que vale una variable
   * que el cliente no tiene.
   */
  resync() {
    this.flush();
    this.applyProps();
    const parts = [];
    for (const [k, v] of this.sent) {
      if (PROPS[k]) continue;
      if (typeof v !== 'number') parts.push(`v.${k}=${instant(v)};`);
      else if (v !== 0) parts.push(`v.${k}=${v};`);
    }
    this.send(parts);
    // Solo el cliente del dueño sabe que el cuerpo es suyo (primera persona).
    const owner = this.owner();
    if (owner) this.send(['v.pp_own=1;'], [owner]);
  }

  /** Olvida lo enviado (el cliente lo ha perdido). */
  forget() {
    this.sent.clear();
  }

  /** @param {string[]} parts @param {Player[]} [players] */
  send(parts, players) {
    if (!parts.length) return;
    const e = this.target();
    if (!e) return; // sin entidad: al crearla se manda todo (resync)
    const chunks = [];
    let cur = '';
    for (const p of parts) {
      if (cur.length + p.length > MAX_CHARS) {
        chunks.push(cur);
        cur = '';
      }
      cur += p;
    }
    if (cur) chunks.push(cur);
    for (const c of chunks) {
      try {
        /** @type {import('@minecraft/server').PlayAnimationOptions} */
        const opts = {
          controller: `controller.animation.pixelpiel.d${this.slot}`,
          stopExpression: `${c}return 1;`,
          blendOutTime: 0,
        };
        if (players) opts.players = players;
        e.playAnimation(ANIM, opts);
      } catch {
        // La entidad puede no estar lista; el siguiente resync lo arregla.
      }
      this.slot = (this.slot + 1) % SLOTS;
    }
  }
}
