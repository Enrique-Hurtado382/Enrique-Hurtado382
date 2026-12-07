// Imitación mínima de @minecraft/server para las pruebas.
import { readFileSync } from 'node:fs';

const signal = () => ({ subs: [], subscribe(f) { this.subs.push(f); return f; } });
export const system = {
  currentTick: 0,
  run(f) { f(); },
  runTimeout(f) { f(); },
  runInterval() {},
  beforeEvents: { startup: signal() },
};
/** @type {Map<string, any>} */
const dimensions = new Map();
export const world = {
  afterEvents: new Proxy({}, { get: (o, k) => (o[k] ??= signal()) }),
  beforeEvents: new Proxy({}, { get: (o, k) => (o[k] ??= signal()) }),
  getAllPlayers: () => [],
  getDimension(id) {
    const d = dimensions.get(id);
    if (!d) throw new Error(`sin dimensión ${id}`);
    return d;
  },
};
export const InputPermissionCategory = { Movement: 2 };
export const InputButton = { Jump: 'Jump', Sneak: 'Sneak' };
export const ButtonState = { Pressed: 'Pressed', Released: 'Released' };
export const Direction = { Up: 'Up', Down: 'Down', North: 'North', South: 'South', East: 'East', West: 'West' };
export const EquipmentSlot = { Mainhand: 'Mainhand' };
export const CommandPermissionLevel = { Any: 0 };
export const CustomCommandParamType = { Enum: 'Enum' };
export const CustomCommandStatus = { Success: 0, Failure: 1 };
export const EntityDamageCause = { fall: 'fall', entityExplosion: 'entityExplosion', blockExplosion: 'blockExplosion', projectile: 'projectile', entityAttack: 'entityAttack' };
export class ItemStack { constructor(typeId, amount) { this.typeId = typeId; this.amount = amount; } }

// Propiedades declaradas en el behavior pack: setProperty las valida como el juego.
const bpEntity = JSON.parse(readFileSync(new URL('../../packs/PielDePixeles_BP/entities/cuerpo.json', import.meta.url), 'utf8'))['minecraft:entity'];
const CUERPO = bpEntity.description.identifier;
const PROP_DEFS = bpEntity.description.properties;

let nextId = 100;
/** Entidad pixelpiel:cuerpo de prueba: guarda animaciones, propiedades y teletransportes. */
function makeCuerpo(dim, location) {
  const props = {};
  for (const [k, d] of Object.entries(PROP_DEFS)) props[k] = d.default;
  const e = {
    id: String(nextId++), typeId: CUERPO, isValid: true, location: { ...location }, rotation: { x: 0, y: 0 },
    dimension: dim, anims: [], props, dyn: {}, teleports: 0,
    playAnimation(name, opts) {
      if (!e.isValid) throw new Error('entidad no válida');
      e.anims.push({ name, ...opts });
    },
    setProperty(k, v) {
      const d = PROP_DEFS[k];
      if (!d) throw new Error(`propiedad desconocida ${k}`);
      if (d.type === 'bool' && typeof v !== 'boolean') throw new Error(`${k} espera bool`);
      if (d.type === 'int' && (!Number.isInteger(v) || v < d.range[0] || v > d.range[1])) throw new Error(`${k} fuera de rango: ${v}`);
      if (d.type === 'float' && (typeof v !== 'number' || v < d.range[0] || v > d.range[1])) throw new Error(`${k} fuera de rango: ${v}`);
      props[k] = v;
    },
    getProperty: (k) => props[k],
    setDynamicProperty(k, v) { e.dyn[k] = v; },
    teleport(loc, opts = {}) {
      if (!e.isValid) throw new Error('entidad no válida');
      e.location = { ...loc };
      if (opts.rotation) e.rotation = { ...opts.rotation };
      if (opts.dimension) e.dimension = opts.dimension;
      e.teleports++;
    },
    remove() { e.isValid = false; },
  };
  return e;
}

/** Mundo de prueba: suelo de hierba bajo y = 64; extra = bloques sueltos ("x,y,z": tipo). */
export function makeDimension(extra = {}, id = 'minecraft:overworld') {
  const typeAt = (x, y, z) => {
    const k = `${x},${y},${z}`;
    if (extra[k]) return extra[k];
    if (y < 64) return 'minecraft:grass_block';
    return 'minecraft:air';
  };
  const block = (x, y, z) => {
    const typeId = typeAt(x, y, z);
    return {
      typeId, location: { x, y, z }, isAir: typeId === 'minecraft:air', isLiquid: /water/.test(typeId),
      localizationKey: `tile.${typeId.split(':')[1]}.name`, hasTag: () => false,
    };
  };
  const height = (t) => (t === 'minecraft:air' ? 0 : t.endsWith('_slab') ? 0.5 : 1);
  const dim = {
    id,
    entities: [],
    /** Si se pone a un texto, spawnEntity falla con ese error (pack sin cargar). */
    failSpawn: '',
    getBlock: ({ x, y, z }) => block(Math.floor(x), Math.floor(y), Math.floor(z)),
    getBlockFromRay(from, dir, opts) {
      const max = opts?.maxDistance ?? 10;
      for (let d = 0; d <= max; d += 0.02) {
        const p = { x: from.x + dir.x * d, y: from.y + dir.y * d, z: from.z + dir.z * d };
        const b = block(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
        if (b.isAir || (b.isLiquid && !opts?.includeLiquidBlocks)) continue;
        const h = height(b.typeId);
        if (p.y - b.location.y > h) continue;
        const face = dir.y < -0.5 ? 'Up' : 'North';
        return { block: b, face, faceLocation: { x: p.x - b.location.x, y: dir.y < -0.5 ? h : p.y - b.location.y, z: p.z - b.location.z } };
      }
      return undefined;
    },
    getEntities: ({ type } = {}) => dim.entities.filter((e) => e.isValid && (!type || e.typeId === type)),
    playSound() {},
    spawnEntity(typeId, location) {
      if (typeId === CUERPO) {
        if (dim.failSpawn) throw new Error(dim.failSpawn);
        const e = makeCuerpo(dim, location);
        dim.entities.push(e);
        return e;
      }
      return { typeId, location, getComponent: () => ({ shoot(v) { this.v = v; }, owner: undefined }) };
    },
  };
  dimensions.set(id, dim);
  return dim;
}

export function makePlayer(dim, over = {}) {
  const anims = [];
  /** @type {Record<string, {until:number, total:number, amplifier:number, showParticles:boolean}>} */
  const effects = {};
  const p = {
    id: '1', typeId: 'minecraft:player', isValid: true,
    location: { x: 0.5, y: 64, z: 0.5 }, rot: { x: 0, y: 0 }, vel: { x: 0, y: 0, z: 0 },
    isSneaking: false, isOnGround: true, isInWater: false,
    dimension: dim, anims, props: {}, movement: true, mv: { x: 0, y: 0 }, effects, messages: [],
    getRotation() { return this.rot; },
    getVelocity() { return this.vel; },
    getHeadLocation() { return { x: this.location.x, y: this.location.y + 1.62, z: this.location.z }; },
    inputInfo: { getMovementVector: () => p.mv, getButtonState: () => 'Released' },
    inputPermissions: { setPermissionCategory: (c, on) => { p.movement = on; } },
    onScreenDisplay: { setActionBar: (m) => { p.actionbar = m; } },
    playAnimation: (name, opts) => anims.push({ name, ...opts }),
    getComponent: (id) => (id === 'minecraft:health' ? { currentValue: 20 } : undefined),
    getDynamicProperty: (k) => p.props[k],
    setDynamicProperty: (k, v) => { p.props[k] = v; },
    spawnParticle() {},
    teleport(loc) { p.location = { ...loc }; },
    applyKnockback(h, v) { p.vel = { x: p.vel.x + h.x, y: p.vel.y + v, z: p.vel.z + h.z }; },
    getBlockFromViewDirection: () => undefined,
    // Efectos como en el juego: uno más corto no sustituye al que ya hay.
    addEffect(type, duration, opts = {}) {
      const now = system.currentTick;
      const cur = effects[type];
      if (cur && cur.until - now >= duration) return;
      effects[type] = { until: now + duration, total: duration, amplifier: opts.amplifier ?? 0, showParticles: opts.showParticles ?? true };
    },
    getEffect(type) {
      const e = effects[type];
      if (!e || e.until <= system.currentTick) return undefined;
      return { typeId: type, duration: e.until - system.currentTick, amplifier: e.amplifier };
    },
    removeEffect(type) {
      const had = !!effects[type];
      delete effects[type];
      return had;
    },
    /** ¿Es invisible ahora? */
    get invisible() { return !!p.getEffect('invisibility'); },
    sendMessage(m) { p.messages.push(m); },
    ...over,
  };
  return p;
}
