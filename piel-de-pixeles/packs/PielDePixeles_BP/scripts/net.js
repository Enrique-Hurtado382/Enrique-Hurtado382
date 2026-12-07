// Canal de datos servidor → clientes.
//
// Bedrock no deja que un script escriba variables Molang de una entidad. El
// truco: lanzar con playAnimation una animación vacía cuya "stop expression"
// asigna las variables y devuelve 1 (se para en el primer fotograma). Cada
// cliente que ve al jugador la ejecuta y se queda con los valores.
// Se mandan solo los valores que cambian, en trozos de tamaño limitado, y cada
// trozo usa un controlador distinto para que no se pisen entre sí.

const ANIM = 'animation.pixelpiel.data';
const MAX_CHARS = 3600;
const SLOTS = 32;

export class Channel {
  /** @param {import('@minecraft/server').Player} player */
  constructor(player) {
    this.player = player;
    /** @type {Map<string, number|string>} lo último que se mandó */
    this.sent = new Map();
    /** @type {Map<string, number|string>} */
    this.queue = new Map();
    this.slot = 0;
  }

  /** @param {string} name @param {number|boolean} value */
  set(name, value) {
    const n = typeof value === 'boolean' ? (value ? 1 : 0) : Math.round(value * 1000) / 1000;
    this.queue.set(name, Object.is(n, -0) ? 0 : n);
  }

  /**
   * Variable calculada en el cliente (p. ej. un instante: 'q.life_time+0.2').
   * Siempre se manda.
   * @param {string} name @param {string} molang
   */
  expr(name, molang) {
    this.queue.set(name, molang);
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
      parts.push(`v.${k}=${v};`);
    }
    this.queue.clear();
    this.send(parts);
  }

  /**
   * Vuelve a mandar todo el estado (para clientes que acaban de ver al
   * jugador o tras cambiar de dimensión). Los instantes se mandan como "hace
   * mucho": todas las transiciones aparecen ya terminadas.
   */
  resync() {
    this.flush();
    const parts = [];
    for (const [k, v] of this.sent) {
      if (typeof v === 'string') parts.push(`v.${k}=-1000;`);
      else if (v !== 0) parts.push(`v.${k}=${v};`);
    }
    this.send(parts);
  }

  /** Olvida lo enviado (el cliente lo ha perdido, p. ej. al reaparecer). */
  forget() {
    this.sent.clear();
  }

  /** @param {string[]} parts */
  send(parts) {
    if (!parts.length) return;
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
        this.player.playAnimation(ANIM, {
          controller: `controller.animation.pixelpiel.d${this.slot}`,
          stopExpression: `${c}return 1;`,
          blendOutTime: 0,
        });
      } catch {
        // El jugador puede no estar cargado todavía; el siguiente resync lo arregla.
      }
      this.slot = (this.slot + 1) % SLOTS;
    }
  }
}
