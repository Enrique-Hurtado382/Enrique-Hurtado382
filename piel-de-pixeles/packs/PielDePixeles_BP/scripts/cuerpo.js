// La entidad pixelpiel:cuerpo de cada jugador: la que dibuja el cuerpo de
// píxeles, el disfraz de bloque y los mobs.
//
// Va siempre donde está el jugador (se teletransporta cada tick), no gira (su
// modelo gira con la propiedad pixelpiel:yaw) y no se puede golpear ni
// estorba. Si desaparece (/kill, cambio de dimensión) se crea otra.

import { system, world } from '@minecraft/server';
import { ENTITY, PROP_YAW, PROP_PITCH } from './data/entity.js';

/** @typedef {import('@minecraft/server').Entity} Entity */
/** @typedef {import('@minecraft/server').Player} Player */

const OWNER = 'pixelpiel:dueno';
const ZERO_ROT = { x: 0, y: 0 };

/** Ids de las entidades que pertenecen a un jugador conectado. */
const owned = new Set();

export class Cuerpo {
  /** @param {Player} player @param {(e: Entity) => void} onSpawn */
  constructor(player, onSpawn) {
    this.player = player;
    this.onSpawn = onSpawn;
    /** @type {Entity|undefined} */
    this.entity = undefined;
    /** Último error al crearla (para /pixelpiel:prueba). */
    this.error = '';
    this.retryAt = 0;
    this.spawns = 0;
    /** @type {{x:number,y:number,z:number}|null} */
    this.last = null;
    this.yaw = NaN;
    this.pitch = NaN;
  }

  /** La entidad, si existe. @returns {Entity|undefined} */
  get() {
    const e = this.entity;
    try {
      return e && e.isValid ? e : undefined;
    } catch {
      return undefined;
    }
  }

  /** Llamar en cada tick: la crea si hace falta y la pega al jugador. */
  update() {
    const p = this.player;
    if (!p.isValid) return;
    let e = this.get();
    if (this.entity && !e) this.drop();
    if (e && e.dimension.id !== p.dimension.id) {
      this.remove();
      e = undefined;
    }
    if (!e) {
      if (system.currentTick < this.retryAt) return;
      e = this.spawn();
      if (!e) return;
    }
    const l = p.location;
    const last = this.last;
    if (!last || Math.abs(l.x - last.x) + Math.abs(l.y - last.y) + Math.abs(l.z - last.z) > 1e-4) {
      try {
        e.teleport(l, { rotation: ZERO_ROT, keepVelocity: false, checkForBlocks: false });
        this.last = { x: l.x, y: l.y, z: l.z };
      } catch {
        // fuera del mundo cargado: se reintenta el siguiente tick
      }
    }
    const r = p.getRotation();
    const yaw = Math.max(-180, Math.min(180, r.y));
    const pitch = Math.max(-90, Math.min(90, r.x));
    try {
      if (!(Math.abs(yaw - this.yaw) < 0.5)) {
        e.setProperty(PROP_YAW, yaw);
        this.yaw = yaw;
      }
      if (!(Math.abs(pitch - this.pitch) < 1)) {
        e.setProperty(PROP_PITCH, pitch);
        this.pitch = pitch;
      }
    } catch {
      // nada
    }
  }

  /** @returns {Entity|undefined} */
  spawn() {
    const p = this.player;
    try {
      const e = p.dimension.spawnEntity(ENTITY, p.location);
      owned.add(e.id);
      this.entity = e;
      this.error = '';
      this.spawns++;
      this.last = null;
      this.yaw = NaN;
      this.pitch = NaN;
      try {
        e.setDynamicProperty(OWNER, p.id);
      } catch {
        // no es imprescindible
      }
      this.onSpawn(e);
      return e;
    } catch (err) {
      this.error = String(err);
      this.retryAt = system.currentTick + 40;
      return undefined;
    }
  }

  /** Olvida una entidad que ya no existe. */
  drop() {
    if (this.entity) owned.delete(this.entity.id);
    this.entity = undefined;
  }

  /** Quita la entidad del mundo. */
  remove() {
    const e = this.get();
    this.drop();
    try {
      e?.remove();
    } catch {
      // ya no existe
    }
  }
}

/** Quita una entidad pixelpiel:cuerpo que no es de nadie (quedó guardada en el mundo). @param {Entity} e */
export function purgeStray(e) {
  try {
    if (e.typeId === ENTITY && !owned.has(e.id)) e.remove();
  } catch {
    // nada
  }
}

/** Quita todas las que no son de nadie. */
export function purgeAll() {
  for (const id of ['minecraft:overworld', 'minecraft:nether', 'minecraft:the_end']) {
    try {
      for (const e of world.getDimension(id).getEntities({ type: ENTITY })) purgeStray(e);
    } catch {
      // dimensión no disponible
    }
  }
}
