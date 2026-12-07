// Lógica de Piel de Píxeles para un jugador: formas, habilidades y reacciones
// a golpes. Se llama a tick() en cada tick del servidor.
//
// Lo que se ve lo dibuja la entidad pixelpiel:cuerpo (cuerpo.js). Mientras
// enseña algo, el jugador lleva el efecto de invisibilidad; el resto del
// tiempo se ve su personaje de siempre, con su skin.

import { system, InputPermissionCategory, InputButton, ButtonState, Direction, EquipmentSlot } from '@minecraft/server';
import { Body, N, rayDistance, pickClusters } from './body.js';
import { Cuerpo } from './cuerpo.js';
import { LAYOUT } from './data/clusters.js';
import { BLOCKS, TAG_FALLBACKS } from './data/blocks.js';
import { MOBS } from './data/mobs.js';
import { loadSettings, saveSettings } from './settings.js';
import {
  K, v3, add, sub, mul, dot, cross, len, norm, copy, toArr, rand, clamp, modelToWorld, worldToModel, yawDir,
} from './lib/vec.js';

/** @typedef {import('@minecraft/server').Player} Player */
/** @typedef {import('@minecraft/server').Vector3} Vector3 */
/** @typedef {import('@minecraft/server').Dimension} Dimension */
/** @typedef {import('@minecraft/server').Block} Block */
/** @typedef {import('@minecraft/server').RawMessage} RawMessage */
/** @typedef {'cube'|'boat'|'climb'|'swarm'|'block'|'mob'|'squeeze'|'teleport'} Form */

const SHAPE = { cube: LAYOUT.REST, boat: LAYOUT.BOAT, climb: LAYOUT.BLOB, swarm: LAYOUT.SWARM, block: LAYOUT.CUBE, mob: LAYOUT.CUBE };
const SHAPE_ANIM = {
  cube: { dur: 0.45, stag: 0.4, arc: 4, tum: 0.4 },
  boat: { dur: 0.5, stag: 0.5, arc: 8, tum: 0.5 },
  climb: { dur: 0.4, stag: 0.35, arc: 3, tum: 0.3 },
  swarm: { dur: 0.5, stag: 0.4, arc: 6, tum: 1 },
};
const FORM_NAME = { boat: 'pixelpiel.form.boat', climb: 'pixelpiel.form.climb', swarm: 'pixelpiel.form.swarm', cube: 'pixelpiel.form.cube' };

/** Bloques con huecos por los que se cuelan los píxeles. */
const POROUS = /iron_bars|fence|glass_pane|_pane$|_door$|_trapdoor$|chain$|grate|cobweb|scaffolding|^minecraft:bars$/;
/** Bloques que no estorban (se puede estar dentro). */
const PASSABLE = /short_grass|tall_grass|^minecraft:grass$|fern|flower|tulip|poppy|dandelion|orchid|allium|azure_bluet|daisy|cornflower|lily_of_the_valley|torch|sapling|vine|dead_bush|snow_layer|carpet|button|lever|rail|pressure_plate|redstone_wire|_sign|banner|seagrass|kelp|sugar_cane|wheat|carrots|potatoes|beetroot|sweet_berry|mushroom$|light_block|structure_void|tripwire/;

const WEAPON = /_sword$|_axe$|trident|mace/;

/** Duración del efecto de invisibilidad que se pone (se renueva antes de acabar). */
const INVIS_TICKS = 60;

/** @param {Dimension} dim @param {Vector3} loc @returns {Block|undefined} */
function blockAt(dim, loc) {
  try {
    return dim.getBlock(v3(Math.floor(loc.x), Math.floor(loc.y), Math.floor(loc.z)));
  } catch {
    return undefined;
  }
}
/** @param {Block|undefined} b */
const isFree = (b) => !!b && (b.isAir || PASSABLE.test(b.typeId));
/** @param {Block|undefined} b */
const isPorous = (b) => !!b && POROUS.test(b.typeId);
/** @param {Block|undefined} b */
const isWater = (b) => !!b && /water/.test(b.typeId);

/** Índice del bloque de disfraz (o -1). @param {Block} b */
export function disguiseIndex(b) {
  const i = BLOCKS.findIndex((x) => x.ids.includes(b.typeId));
  if (i >= 0) return i;
  for (const [tag, key] of TAG_FALLBACKS) {
    try {
      if (b.hasTag(tag)) return BLOCKS.findIndex((x) => x.key === key);
    } catch {
      // sin etiquetas
    }
  }
  return -1;
}

const FACE = {
  [Direction.Up]: v3(0, 1, 0), [Direction.Down]: v3(0, -1, 0),
  [Direction.North]: v3(0, 0, -1), [Direction.South]: v3(0, 0, 1),
  [Direction.East]: v3(1, 0, 0), [Direction.West]: v3(-1, 0, 0),
};

/** Sitio donde se puede estar de pie junto al bloque apuntado. @param {Dimension} dim */
function standSpot(dim, hit) {
  let c = add(hit.block.location, FACE[hit.face] ?? v3(0, 1, 0));
  for (let k = 0; k < 4 && isFree(blockAt(dim, add(c, v3(0, -1, 0)))); k++) c = add(c, v3(0, -1, 0));
  if (!isFree(blockAt(dim, c)) || !isFree(blockAt(dim, add(c, v3(0, 1, 0))))) return null;
  return v3(c.x + 0.5, c.y, c.z + 0.5);
}

/** Altura de la superficie del agua en la que está el jugador, o null. @param {Dimension} dim @param {Vector3} loc */
function waterSurface(dim, loc) {
  let p = v3(loc.x, loc.y + 0.1, loc.z);
  if (!isWater(blockAt(dim, p))) {
    p = v3(loc.x, loc.y - 0.3, loc.z);
    if (!isWater(blockAt(dim, p))) return null;
  }
  let y = Math.floor(p.y);
  for (let k = 0; k < 4 && isWater(blockAt(dim, v3(loc.x, y + 1, loc.z))); k++) y++;
  return y + 0.89;
}

/** Dirección en el mundo de la palanca de movimiento. @param {Player} p */
function moveDir(p, mv) {
  const f = yawDir(p.getRotation().y);
  const right = v3(-f.z, 0, f.x);
  return norm(add(mul(f, mv.y), mul(right, -mv.x)));
}

export class Piel {
  /** @param {Player} player @param {(piel: Piel) => void} openMenu */
  constructor(player, openMenu) {
    this.player = player;
    this.openMenu = openMenu;
    this.cuerpo = new Cuerpo(player, () => this.onCuerpo());
    this.body = new Body(player, () => this.cuerpo.get());
    this.s = loadSettings(player);
    /** @type {Form} */
    this.form = 'cube';
    /** @type {{id:number, key:string, entity:string, name:string}|null} */
    this.mob = null;
    /** @type {{at:number, fn:() => void}[]} */
    this.timers = [];
    this.still = 0;
    this.push = 0;
    this.dry = 0;
    this.noBoatUntil = 0;
    this.locked = false;
    this.broken = false;
    this.reassembleAt = 0;
    /** @type {Vector3|null} */
    this.aim = null;
    this.wallKey = '';
    this.ceil = false;
    this.blockName = '';
    this.blockIdx = 0;
    /** @type {Vector3|null} */
    this.disguisePos = null;
    this.boatWy = -999;
    this.boatRamp = -1;
    /** La invisibilidad actual la puso el add-on (no una poción). */
    this.invisOurs = false;
    this.invisUntil = 0;
    /** /pixelpiel:prueba en marcha: no hay cambios de forma automáticos. */
    this.demo = false;
    this.applySettings();
  }

  get ch() {
    return this.body.ch;
  }

  // ------------------------------------------------------------------
  // Utilidades
  // ------------------------------------------------------------------

  /** @param {number} ticks @param {() => void} fn */
  after(ticks, fn) {
    this.timers.push({ at: system.currentTick + ticks, fn });
  }

  /** @param {boolean} on */
  lock(on) {
    this.locked = on;
    try {
      this.player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, !on);
    } catch {
      // jugador ya no válido
    }
  }

  /** @param {RawMessage} msg */
  hud(msg) {
    try {
      this.player.onScreenDisplay.setActionBar({ rawtext: [msg] });
    } catch {
      // nada
    }
  }

  /** @param {string} id */
  sound(id, pitch = 1) {
    try {
      this.player.dimension.playSound(id, this.player.location, { pitch, volume: 0.8 });
    } catch {
      // sonido desconocido
    }
  }

  saveSettings() {
    saveSettings(this.player, this.s);
    this.applySettings();
  }

  applySettings() {
    this.ch.set('pp_slim', this.s.slim);
    this.body.slim = this.s.slim;
    this.ch.flush();
  }

  /** Lo que se muestra en la barra de acción mientras dura la forma. @returns {RawMessage|null} */
  hudMessage() {
    if (this.broken) return { translate: 'pixelpiel.hud.destroyed' };
    switch (this.form) {
      case 'climb': return { translate: 'pixelpiel.hud.climbing' };
      case 'swarm': return { translate: 'pixelpiel.hud.aim' };
      case 'teleport': return { translate: 'pixelpiel.hud.swarming' };
      case 'squeeze': return { translate: 'pixelpiel.hud.squeeze' };
      case 'block': return { translate: 'pixelpiel.hud.disguised', with: { rawtext: [{ translate: this.blockName }] } };
      case 'mob': return { translate: 'pixelpiel.hud.form', with: { rawtext: [{ translate: this.mob?.name ?? '' }] } };
      case 'boat': return { translate: 'pixelpiel.hud.form', with: { rawtext: [{ translate: FORM_NAME.boat }] } };
      default: return null;
    }
  }

  /** Vuelve al estado inicial (al morir o reaparecer). */
  reset() {
    this.timers = [];
    this.form = 'cube';
    this.mob = null;
    this.aim = null;
    this.broken = false;
    this.reassembleAt = 0;
    this.still = this.push = this.dry = 0;
    this.wallKey = '';
    this.ceil = false;
    this.boatWy = -999;
    this.boatRamp = -1;
    this.demo = false;
    const b = this.body;
    b.shape = LAYOUT.REST;
    b.lying.fill(null);
    b.anchor = null;
    b.hideGear = false;
    b.forceOn = false;
    b.busyUntil = 0;
    b.needSettle = false;
    const ch = this.ch;
    ch.forget();
    for (const k of ['blk', 'mob', 'all', 'on', 'dmg', 'wnx', 'wnz', 'ceil', 'jit', 'spn', 'ra', 'yo', 'arc', 'tum', 'wy', 'ramp', 'xdir']) ch.set(`pp_${k}`, 0);
    ch.set('pp_lf', LAYOUT.REST);
    ch.set('pp_lt', LAYOUT.REST);
    for (let i = 0; i < N; i++) for (const k of ['d', 'm', 'n', 'q']) ch.set(`pp_${k}${i}`, 0);
    this.applySettings();
    // Lo que tenga la entidad en el cliente se vuelve a mandar entero.
    ch.resync();
    this.lock(false);
    this.syncVisibility();
  }

  /** Se acaba de crear la entidad que dibuja: hay que mandarle todo. */
  onCuerpo() {
    this.ch.applyProps();
    // El cliente tarda un poco en tener la entidad: se repite el estado.
    this.after(2, () => this.ch.resync());
    this.after(20, () => this.ch.resync());
  }

  /** ¿La entidad está enseñando algo? */
  get showing() {
    const ch = this.ch;
    return ch.get('pp_on') > 0 || ch.get('pp_blk') > 0 || ch.get('pp_mob') > 0;
  }

  /**
   * Mientras la entidad enseña algo, el jugador es invisible (si no, se verían
   * los dos). Si no hay entidad, el jugador nunca se vuelve invisible. No se
   * toca la invisibilidad de una poción.
   */
  syncVisibility() {
    const p = this.player;
    const t = system.currentTick;
    try {
      if (this.showing && this.cuerpo.get()) {
        if (!this.invisOurs) {
          const fx = p.getEffect('invisibility');
          if (fx && fx.duration > INVIS_TICKS) return; // ya es invisible por una poción
        }
        if (!this.invisOurs || t >= this.invisUntil - 20) {
          p.addEffect('invisibility', INVIS_TICKS, { amplifier: 0, showParticles: false });
          this.invisOurs = true;
          this.invisUntil = t + INVIS_TICKS;
        }
      } else if (this.invisOurs) {
        this.invisOurs = false;
        const fx = p.getEffect('invisibility');
        if (fx && fx.duration <= INVIS_TICKS) p.removeEffect('invisibility');
      }
    } catch {
      // jugador no válido
    }
  }

  // ------------------------------------------------------------------
  // Formas
  // ------------------------------------------------------------------

  /**
   * Cambia de forma.
   * @param {Form} next
   * @param {{id:number, key:string, entity:string, name:string}} [mob]
   */
  changeForm(next, mob) {
    if (this.locked || this.broken) return false;
    const b = this.body, ch = this.ch;
    const prev = this.form;
    if (prev === next && next !== 'mob') return false;
    if ((next === 'block' || next === 'swarm' || next === 'mob') && b.anyLying()) return false;
    if (prev === 'climb') this.setWall(null, false);
    this.aim = null;
    ch.set('pp_jit', next === 'swarm' ? 2.2 : next === 'climb' ? 0.25 : 0);
    ch.set('pp_spn', next === 'swarm' ? 1 : 0);
    const wasAlt = prev === 'block' || prev === 'mob';
    const isAlt = next === 'block' || next === 'mob';
    if (isAlt) {
      ch.set('pp_blk', next === 'block' ? this.blockIdx + 1 : 0);
      ch.set('pp_mob', next === 'mob' && mob ? mob.id : 0);
      ch.set('pp_xdir', 1);
      ch.time('pp_xt0');
      this.mob = next === 'mob' ? mob ?? null : null;
      if (b.shape !== LAYOUT.CUBE) b.setShape(LAYOUT.CUBE, { dur: 0.25, stag: 0.15, arc: 2, tum: 0 });
      else ch.flush();
    } else if (wasAlt) {
      ch.set('pp_xdir', -1);
      ch.time('pp_xt0');
      b.setShape(SHAPE[next], { delay: 0.2, dur: 0.35, stag: 0.3, arc: 3, tum: 0 });
      this.after(16, () => {
        if (this.form !== 'block' && this.form !== 'mob') {
          ch.set('pp_blk', 0);
          ch.set('pp_mob', 0);
          ch.flush();
        }
      });
      this.mob = null;
    } else {
      b.setShape(SHAPE[next], SHAPE_ANIM[next] ?? {});
    }
    this.form = next;
    if (next === 'boat') {
      this.boatWy = -999;
      this.boatRamp = -1;
      this.dry = 0;
    }
    const msg = this.hudMessage();
    if (msg) this.hud(msg);
    else if (next === 'cube') this.hud({ translate: 'pixelpiel.hud.form', with: { rawtext: [{ translate: FORM_NAME.cube }] } });
    this.sound(isAlt ? 'random.pop' : 'mob.slime.small', 1.4);
    return true;
  }

  /**
   * Prepara el cuerpo para un golpe fuerte. Los disfraces, los mobs y el
   * enjambre se deshacen del todo; la barca y el blob conservan su forma.
   * @returns {{lf:number, forceFull:boolean}} forma de la que salen los píxeles
   */
  prepareHit() {
    const b = this.body;
    const lf = b.shape;
    if (this.form === 'block' || this.form === 'mob' || this.form === 'swarm') {
      const ch = this.ch;
      ch.set('pp_blk', 0);
      ch.set('pp_mob', 0);
      ch.set('pp_jit', 0);
      ch.set('pp_spn', 0);
      this.form = 'cube';
      this.mob = null;
      this.aim = null;
      b.shape = LAYOUT.REST;
      return { lf, forceFull: true };
    }
    return { lf, forceFull: false };
  }

  /** Usar el Núcleo de píxeles. */
  onCoreUse() {
    if (this.form === 'swarm') return this.go();
    if (this.locked || this.broken) return;
    if (this.player.isSneaking) {
      this.changeForm(this.form === 'climb' ? 'cube' : 'climb');
      return;
    }
    this.openMenu(this);
  }

  /** Clic izquierdo. */
  onSwing() {
    if (this.form === 'swarm') this.changeForm('cube');
  }

  // ------------------------------------------------------------------
  // Tick
  // ------------------------------------------------------------------

  tick() {
    const t = system.currentTick;
    // La entidad que dibuja: se crea si falta y se pega al jugador.
    this.cuerpo.update();
    if (this.timers.length) {
      const due = this.timers.filter((x) => x.at <= t);
      this.timers = this.timers.filter((x) => x.at > t);
      for (const x of due) {
        try {
          x.fn();
        } catch (e) {
          console.warn(`[Piel de Píxeles] ${e}`);
        }
      }
    }
    this.body.update();
    if (this.reassembleAt && t >= this.reassembleAt && !this.body.busy) this.doReassemble();

    switch (this.form) {
      case 'cube': this.tickCube(); break;
      case 'boat': this.tickBoat(); break;
      case 'climb': this.tickClimb(); break;
      case 'swarm': this.tickAim(); break;
      case 'block': this.tickBlock(); break;
      case 'mob': this.tickMob(); break;
      default: break;
    }

    // Los clientes que acaban de ver al jugador necesitan el estado completo.
    if (t % 100 === 37 && !this.body.busy && !this.body.needSettle) this.ch.resync();
    if (t % 30 === 0) {
      const msg = this.hudMessage();
      if (msg) this.hud(msg);
    }
    this.syncVisibility();
  }

  tickCube() {
    const p = this.player;
    const b = this.body;
    if (this.broken || this.locked || this.demo) return;
    const mv = p.inputInfo.getMovementVector();
    const vel = p.getVelocity();
    const hs = Math.hypot(vel.x, vel.z);
    const intact = !b.anyLying() && !b.busy;

    // Barca automática.
    if (this.s.boat && intact && !p.isSneaking && system.currentTick >= this.noBoatUntil && !p.isOnGround &&
        waterSurface(p.dimension, p.location) !== null) {
      this.changeForm('boat');
      return;
    }

    // Disfraz: agachado y quieto un segundo.
    if (this.s.disguise && p.isSneaking && p.isOnGround && hs < 0.01 && Math.abs(mv.x) < 0.05 && Math.abs(mv.y) < 0.05) {
      if (++this.still >= 20 && intact) this.tryDisguise();
    } else {
      this.still = Math.min(this.still, 0) + (this.still < 0 ? 1 : 0);
    }

    // Colarse por rejas, vallas, puertas y huecos.
    if (this.s.squeeze && intact && p.isOnGround && mv.y > 0.6 && Math.abs(mv.x) < 0.5) {
      const dest = this.squeezeTarget();
      if (dest) {
        if (++this.push >= 6) {
          this.push = 0;
          this.squeeze(dest);
        }
      } else this.push = 0;
    } else this.push = 0;
  }

  // ---------------- Disfraz ----------------

  tryDisguise() {
    const p = this.player;
    const loc = p.location;
    const below = blockAt(p.dimension, v3(loc.x, loc.y - 0.01, loc.z));
    const idx = below ? disguiseIndex(below) : -1;
    if (!below || idx < 0) {
      this.still = -60;
      return;
    }
    this.blockIdx = idx;
    this.blockName = below.localizationKey;
    this.disguisePos = copy(loc);
    this.body.anchor = v3(Math.floor(loc.x) + 0.5, loc.y, Math.floor(loc.z) + 0.5);
    this.changeForm('block');
  }

  tickBlock() {
    if (this.demo) return;
    const p = this.player;
    const pos = this.disguisePos;
    if (!p.isSneaking || !pos || len(sub(p.location, pos)) > 0.2) {
      this.still = -10;
      this.changeForm('cube');
    }
  }

  // ---------------- Mobs ----------------

  tickMob() {
    const p = this.player;
    if (this.mob?.key === 'chicken' && !p.isOnGround && p.getVelocity().y < -0.15) {
      try {
        p.addEffect('slow_falling', 10, { showParticles: false });
      } catch {
        // nada
      }
    }
  }

  // ---------------- Barca ----------------

  tickBoat() {
    const p = this.player;
    const loc = p.location;
    const surf = waterSurface(p.dimension, loc);
    if (surf === null || p.isSneaking) {
      if (++this.dry > (p.isSneaking ? 0 : 5)) {
        this.noBoatUntil = system.currentTick + 40;
        this.changeForm('cube');
      }
      return;
    }
    this.dry = 0;
    const mv = p.inputInfo.getMovementVector();
    const vel = p.getVelocity();
    const moving = Math.abs(mv.x) > 0.1 || Math.abs(mv.y) > 0.1;
    if (moving) {
      // Remar: empuja hacia donde se mueve, hasta la velocidad de una barca.
      const md = moveDir(p, mv);
      const along = vel.x * md.x + vel.z * md.z;
      const push = clamp(0.38 - along, 0, 0.06);
      if (push > 0.002) p.applyKnockback({ x: md.x * push, z: md.z * push }, 0);
    }
    const depth = surf - loc.y;
    if (depth > 0.45) p.applyKnockback({ x: 0, z: 0 }, clamp(0.08 - vel.y, 0, 0.1));
    const wy = clamp(depth * K - 3, -8, 24);
    const ramp = moving ? 1 : 0.25;
    if (Math.abs(wy - this.boatWy) > 1.2 || ramp !== this.boatRamp) {
      this.boatWy = wy;
      this.boatRamp = ramp;
      this.ch.set('pp_wy', wy);
      this.ch.set('pp_ramp', ramp);
      this.ch.flush();
    }
  }

  // ---------------- Trepar ----------------

  /** @param {Vector3|null} wall @param {boolean} ceil */
  setWall(wall, ceil) {
    const key = `${wall ? `${wall.x},${wall.z}` : ''}|${ceil}`;
    if (key === this.wallKey) return;
    this.wallKey = key;
    this.ch.set('pp_wnx', wall ? wall.x : 0);
    this.ch.set('pp_wnz', wall ? wall.z : 0);
    this.ch.set('pp_ceil', ceil);
    this.ch.flush();
  }

  /** Pared más cercana (dirección hacia ella) o null. */
  findWall() {
    const p = this.player;
    const dim = p.dimension;
    let best = null;
    let bestD = 0.62;
    for (const d of [v3(1, 0, 0), v3(-1, 0, 0), v3(0, 0, 1), v3(0, 0, -1)]) {
      for (const h of [0.3, 1.1]) {
        const dist = rayDistance(dim, add(p.location, v3(0, h, 0)), d, 0.65);
        if (dist !== null && dist < bestD) {
          bestD = dist;
          best = d;
        }
      }
    }
    return best;
  }

  tickClimb() {
    const p = this.player;
    const dim = p.dimension;
    const mv = p.inputInfo.getMovementVector();
    const moving = Math.abs(mv.x) > 0.1 || Math.abs(mv.y) > 0.1;
    const jump = p.inputInfo.getButtonState(InputButton.Jump) === ButtonState.Pressed;
    const ceilDist = rayDistance(dim, add(p.location, v3(0, 1.0, 0)), v3(0, 1, 0), 1.4);
    const nearCeil = ceilDist !== null && ceilDist < 1.0;
    if (!this.ceil && jump && nearCeil) this.ceil = true;
    if (this.ceil && (p.isSneaking || !nearCeil)) this.ceil = false;
    const wall = this.ceil ? null : this.findWall();
    this.setWall(wall, this.ceil);
    const vel = p.getVelocity();
    if (this.ceil) {
      // Pegado al techo: se anda boca abajo.
      const md = moveDir(p, mv);
      const tx = md.x * 0.16, tz = md.z * 0.16;
      p.applyKnockback({ x: (tx - vel.x) * 0.5, z: (tz - vel.z) * 0.5 }, 0.06 - vel.y);
    } else if (wall && (moving || !p.isOnGround)) {
      // En la pared: mirar arriba/de frente sube, mirar abajo baja, sin moverse se queda pegado.
      let want = 0;
      if (moving) want = p.getRotation().x > 40 ? -0.15 : 0.2;
      else if (p.isSneaking) want = -0.12;
      p.applyKnockback({ x: 0, z: 0 }, want - vel.y);
    }
  }

  // ---------------- Enjambre ----------------

  tickAim() {
    const p = this.player;
    if (system.currentTick % 2) return;
    let hit;
    try {
      hit = p.getBlockFromViewDirection({ maxDistance: 48, includeLiquidBlocks: true, includePassableBlocks: false });
    } catch {
      hit = undefined;
    }
    this.aim = hit ? standSpot(p.dimension, hit) : null;
    if (this.aim) {
      try {
        p.spawnParticle('pixelpiel:target', add(this.aim, v3(0, 0.08, 0)));
      } catch {
        // partícula no cargada
      }
    }
  }

  go() {
    const p = this.player;
    const dest = this.aim;
    if (!dest) {
      this.hud({ translate: 'pixelpiel.hud.aim_none' });
      return;
    }
    this.form = 'teleport';
    this.lock(true);
    const dist = len(sub(dest, p.location));
    this.ch.set('pp_jit', 0.6);
    const secs = this.body.flyTo(dest, {
      dur: clamp(0.35 + dist * 0.025, 0.35, 1.3), stag: 0.6, arc: clamp(8 + dist * 2.5, 8, 90), tum: 1,
    });
    this.hud({ translate: 'pixelpiel.hud.swarming' });
    this.sound('mob.endermen.portal', 1.6);
    this.after(Math.ceil(secs * 20) + 1, () => this.arrive(dest));
  }

  /** @param {Vector3} dest */
  arrive(dest) {
    const p = this.player;
    try {
      p.teleport(dest, { keepVelocity: false });
    } catch {
      // destino no cargado
    }
    this.ch.set('pp_jit', 0);
    this.ch.set('pp_spn', 0);
    this.body.land();
    this.form = 'cube';
    this.after(4, () => this.lock(false));
  }

  // ---------------- Colarse ----------------

  /** Si hay rejas/valla/puerta/hueco delante y sitio detrás, devuelve el destino. */
  squeezeTarget() {
    const p = this.player;
    const f = yawDir(p.getRotation().y);
    const ax = Math.abs(f.x) > Math.abs(f.z);
    const dx = ax ? Math.sign(f.x) : 0, dz = ax ? 0 : Math.sign(f.z);
    const loc = p.location;
    const bx = Math.floor(loc.x), by = Math.floor(loc.y + 0.01), bz = Math.floor(loc.z);
    const edge = dx ? (dx > 0 ? bx + 1 - loc.x : loc.x - bx) : (dz > 0 ? bz + 1 - loc.z : loc.z - bz);
    if (edge > 0.45) return null;
    const vel = p.getVelocity();
    if (Math.abs(vel.x * dx + vel.z * dz) > 0.08) return null;
    const dim = p.dimension;
    /** @param {number} k @param {number} dy */
    const cell = (k, dy) => blockAt(dim, v3(bx + dx * k, by + dy, bz + dz * k));
    const feet1 = cell(1, 0), head1 = cell(1, 1);
    const porous = isPorous(feet1) || isPorous(head1);
    const gap = !porous && isFree(feet1) && !isFree(head1);
    if (!porous && !gap) return null;
    if (porous && !((isFree(feet1) || isPorous(feet1)) && (isFree(head1) || isPorous(head1)))) return null;
    for (let k = 2; k <= (gap ? 5 : 3); k++) {
      const f0 = cell(k, 0), h0 = cell(k, 1);
      if (isFree(f0) && isFree(h0)) return v3(bx + dx * k + 0.5, by, bz + dz * k + 0.5);
      if (!(isFree(f0) || isPorous(f0))) return null;
    }
    return null;
  }

  /** @param {Vector3} dest */
  squeeze(dest) {
    this.form = 'squeeze';
    this.lock(true);
    const secs = this.body.flyTo(dest, { dur: 0.3, stag: 1.0, arc: 0, tum: 0.2 });
    this.hud({ translate: 'pixelpiel.hud.squeeze' });
    this.sound('mob.slime.small', 0.8);
    this.after(Math.ceil(secs * 20) + 1, () => this.arrive(dest));
  }

  // ------------------------------------------------------------------
  // Golpes
  // ------------------------------------------------------------------

  /** Normal de un racimo en el mundo. @param {number} i @param {number} yaw */
  normalWorld(i, yaw) {
    return norm(modelToWorld(this.body.normal(i), yaw));
  }

  /** @param {boolean} full */
  afterBreak(full, waitTicks) {
    this.reassembleAt = system.currentTick + waitTicks;
    if (full) {
      this.broken = true;
      this.lock(true);
      this.hud({ translate: 'pixelpiel.hud.destroyed' });
    } else if (!this.broken) {
      this.hud({ translate: 'pixelpiel.hud.fine' });
    }
  }

  doReassemble() {
    this.reassembleAt = 0;
    const b = this.body;
    const wasBroken = this.broken;
    b.reassemble(wasBroken ? { dur: 0.7, stag: 0.9, arc: 10 } : {});
    b.hideGear = false;
    this.sound('mob.slime.small', 1.2);
    if (wasBroken) {
      this.after(Math.max(1, b.busyUntil - system.currentTick), () => {
        this.broken = false;
        if (this.form === 'cube' || this.form === 'boat' || this.form === 'climb') this.lock(false);
      });
    }
  }

  /** ¿Se puede golpear ahora? (no durante un viaje). */
  get vulnerable() {
    return this.form !== 'squeeze' && this.form !== 'teleport';
  }

  /**
   * Explosión: el cuerpo sale volando según de dónde venga.
   * @param {number} damage @param {Vector3|null} origin
   */
  onExplosion(damage, origin) {
    const p = this.player;
    if (!this.vulnerable) return;
    const health = p.getComponent('minecraft:health')?.currentValue ?? 20;
    const { lf, forceFull } = this.prepareHit();
    const full = forceFull || damage >= 10 || damage >= health || this.broken;
    const yaw = p.getRotation().y;
    const center = add(p.location, v3(0, 1, 0));
    const o = origin ?? add(p.location, v3(rand(-0.5, 0.5), -0.6, rand(-0.5, 0.5)));
    const toO = norm(sub(o, center));
    const power = clamp(1.5 + damage * 0.3, 1.5, 7);
    const S = full
      ? [...Array(N).keys()]
      : pickClusters((i) => -dot(this.normalWorld(i, yaw), toO) + Math.random() * 0.4, clamp(40 + damage * 18, 40, 180));
    if (full) this.body.hideGear = true;
    this.body.scatter(S, (i, start) => add(norm(sub(start, o)), add(mul(this.normalWorld(i, yaw), 0.5), v3(rand(-0.3, 0.3), 0, rand(-0.3, 0.3)))), {
      power, dur: 0.55 + power * 0.04, stag: 0.2, arc: 10 + power * 3, tum: 1, lf,
    });
    this.afterBreak(full, full ? 70 : 50);
  }

  /** Caída: el cuerpo se espachurra contra el suelo. @param {number} damage */
  onFall(damage) {
    const p = this.player;
    if (!this.vulnerable || this.form === 'climb') return;
    const health = p.getComponent('minecraft:health')?.currentValue ?? 20;
    const { lf, forceFull } = this.prepareHit();
    const full = forceFull || damage >= 8 || damage >= health || this.broken;
    const feet = copy(p.location);
    const S = full
      ? [...Array(N).keys()]
      : pickClusters((i) => -this.body.rest(i).y + Math.random() * 4, clamp(30 + damage * 25, 30, 170));
    if (full) this.body.hideGear = true;
    const power = clamp(0.8 + damage * 0.2, 0.8, 3.5);
    this.body.scatter(S, (i, start) => {
      const h = sub(start, feet);
      return v3(h.x + rand(-0.25, 0.25), 0, h.z + rand(-0.25, 0.25));
    }, { power, dur: 0.35, stag: 0.15, arc: 3, tum: 0.5, lf });
    this.sound('mob.slime.big', 0.8);
    this.afterBreak(full, full ? 40 : 30);
  }

  /** Agujero de un proyectil (no flecha). @param {Vector3} at @param {Vector3} hitVector */
  onProjectileHole(at, hitVector) {
    const p = this.player;
    const b = this.body;
    if (!this.s.hits || this.form !== 'cube' || b.busy || !this.vulnerable) return;
    const yaw = p.getRotation().y;
    const local = worldToModel(sub(at, p.location), yaw);
    const dist = (i) => len(sub(b.rest(i), local));
    const S = pickClusters((i) => -dist(i), 8).filter((i, k) => k < 3 || dist(i) < 3.5);
    const dir = norm(hitVector);
    b.scatter(S, () => dir, { power: 1.4, dur: 0.4, stag: 0.08, arc: 5, tum: 1 });
    this.reassembleAt = Math.max(this.reassembleAt, system.currentTick + 60);
  }

  /** Una flecha te atraviesa y sigue su camino. */
  onArrowPass(projectile, at, hitVector) {
    const p = this.player;
    const dim = p.dimension;
    let vel = v3(0, 0, 0);
    let owner;
    try {
      vel = projectile.getVelocity();
      owner = projectile.getComponent('minecraft:projectile')?.owner;
      projectile.remove();
    } catch {
      // ya no existe
    }
    let dir = norm(hitVector);
    if (len(dir) < 0.5) dir = norm(vel);
    if (len(dir) < 0.5) return;
    const speed = Math.max(len(vel), 1.6);
    try {
      const arrow = dim.spawnEntity('minecraft:arrow', add(at, mul(dir, 0.9)));
      const comp = arrow.getComponent('minecraft:projectile');
      if (comp) {
        if (owner) comp.owner = owner;
        comp.shoot(mul(dir, speed));
      }
    } catch {
      // fuera del mundo cargado
    }
    // Un túnel que se abre y se cierra por donde pasa la flecha.
    const b = this.body;
    if (!this.s.hits || this.form !== 'cube') return;
    const yaw = p.getRotation().y;
    const h = worldToModel(sub(at, p.location), yaw);
    const dm = norm(worldToModel(dir, yaw));
    /** @type {Map<number, {t:number[], q:number}>} */
    const moves = new Map();
    for (let i = 0; i < N; i++) {
      const r = sub(b.rest(i), h);
      const along = dot(r, dm);
      const perp = sub(r, mul(dm, along));
      const d = len(perp);
      if (d > 3.5) continue;
      moves.set(i, { t: toArr(mul(norm(perp), (3.5 - d) * 0.8 + 0.5)), q: clamp((along + 8) * 0.004, 0, 0.08) });
    }
    b.wobble(moves, 0.35);
    this.hud({ translate: 'pixelpiel.hud.arrow' });
  }

  /**
   * Golpe cuerpo a cuerpo: corte con espada/hacha, onda con la mano.
   * @param {import('@minecraft/server').Entity} attacker
   */
  onMelee(attacker) {
    const p = this.player;
    const b = this.body;
    if (!this.s.hits || this.form !== 'cube' || b.busy || !this.vulnerable) return;
    let item = '';
    try {
      item = attacker.getComponent('minecraft:equippable')?.getEquipment(EquipmentSlot.Mainhand)?.typeId ?? '';
    } catch {
      item = '';
    }
    const yaw = p.getRotation().y;
    const from = attacker.getHeadLocation();
    const dirW = norm(sub(add(p.location, v3(0, 1, 0)), from));
    const dm = norm(worldToModel(dirW, yaw));
    /** @type {Map<number, {t:number[], q?:number}>} */
    const moves = new Map();
    if (WEAPON.test(item)) {
      // Corte en diagonal: la parte de arriba resbala por el plano del tajo.
      const up = v3(0, 1, 0);
      const side = norm(cross(up, dm));
      const a = rand(0.5, 1.0) * (Math.random() < 0.5 ? -1 : 1);
      const swing = norm(add(mul(up, Math.cos(a)), mul(side, Math.sin(a))));
      const nP = norm(cross(dm, swing));
      const C = v3(0, 20, 0);
      for (let i = 0; i < N; i++) {
        const sd = dot(sub(b.rest(i), C), nP);
        if (sd < -1) continue;
        moves.set(i, { t: toArr(add(mul(swing, -2.2), mul(nP, sd < 1.5 ? 1.6 : 0.9))) });
      }
      b.wobble(moves, 0.45);
      this.sound('item.trident.hit', 1.5);
    } else {
      // Onda desde el punto del golpe.
      const hy = clamp((from.y - p.location.y) * K, 6, 28);
      const hit = add(v3(0, hy, 0), mul(dm, -4));
      for (let i = 0; i < N; i++) {
        const r = len(sub(b.rest(i), hit));
        const A = 1.6 * Math.exp(-r / 5);
        if (A < 0.12) continue;
        const off = r < 3 ? mul(dm, A) : mul(b.normal(i), A * 0.8);
        moves.set(i, { t: toArr(off), q: r * 0.012 });
      }
      b.wobble(moves, 0.3);
    }
  }

  // ------------------------------------------------------------------
  // /pixelpiel:prueba
  // ------------------------------------------------------------------

  /** Enseña cada cosa una tras otra (cuerpo, deshacerse, bloque, cerdo) y lo explica en el chat. */
  prueba() {
    const p = this.player;
    /** @param {string} key @param {string[]} [w] */
    const say = (key, w = []) => {
      try {
        p.sendMessage({ rawtext: [{ translate: key, with: w }] });
      } catch {
        // nada
      }
    };
    if (this.demo || this.locked || this.broken) {
      say('pixelpiel.test.busy');
      return;
    }
    const e = this.cuerpo.get() ?? this.cuerpo.spawn();
    if (!e) {
      say('pixelpiel.test.no_entity', [this.cuerpo.error || '?']);
      return;
    }
    say('pixelpiel.test.start');
    if (this.form !== 'cube') this.changeForm('cube');
    this.demo = true;
    const b = this.body;
    /** Espera a que el cuerpo esté entero y quieto. @param {() => void} fn */
    const whenReady = (fn) => {
      const go = () => {
        if (!this.demo) return;
        if (this.broken || b.busy || b.needSettle || b.anyLying()) this.after(10, go);
        else fn();
      };
      go();
    };
    this.after(30, () => whenReady(() => {
      say('pixelpiel.test.step1');
      b.forceOn = true;
      b.settle();
      this.after(80, () => whenReady(() => {
        say('pixelpiel.test.step2');
        b.forceOn = false;
        this.onExplosion(12, add(p.location, v3(0, -0.8, 0)));
        this.after(60, () => whenReady(() => {
          say('pixelpiel.test.step3');
          const l = p.location;
          this.blockIdx = Math.max(0, BLOCKS.findIndex((x) => x.key === 'stone'));
          this.blockName = 'tile.stone.stone.name';
          this.disguisePos = copy(l);
          b.anchor = v3(Math.floor(l.x) + 0.5, l.y, Math.floor(l.z) + 0.5);
          this.changeForm('block');
          this.after(80, () => whenReady(() => {
            say('pixelpiel.test.step4');
            const pig = MOBS.find((m) => m.key === 'pig');
            if (pig) this.changeForm('mob', pig);
            this.after(80, () => whenReady(() => {
              this.changeForm('cube');
              this.after(40, () => {
                this.demo = false;
                say('pixelpiel.test.done', [String(this.cuerpo.spawns)]);
              });
            }));
          }));
        }));
      }));
    }));
  }

  /** Deshacerse en píxeles a voluntad (menú). */
  fallApart() {
    if (this.locked || this.broken) return;
    this.onExplosion(12, add(this.player.location, v3(0, -0.8, 0)));
  }
}

export { MOBS };
