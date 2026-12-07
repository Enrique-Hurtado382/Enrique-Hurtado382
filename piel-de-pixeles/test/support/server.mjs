// Imitación mínima de @minecraft/server para las pruebas.
const signal = () => ({ subs: [], subscribe(f) { this.subs.push(f); return f; } });
export const system = {
  currentTick: 0,
  run(f) { f(); },
  runTimeout(f) { f(); },
  runInterval() {},
  beforeEvents: { startup: signal() },
};
export const world = {
  afterEvents: new Proxy({}, { get: (o, k) => (o[k] ??= signal()) }),
  beforeEvents: new Proxy({}, { get: (o, k) => (o[k] ??= signal()) }),
  getAllPlayers: () => [],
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

/** Mundo de prueba: suelo de piedra bajo y = 64, losa en (3, 64, 0), rejas en x = 10. */
export function makeDimension(extra = {}) {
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
  return {
    id: 'minecraft:overworld',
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
    playSound() {},
    spawnEntity(typeId, location) {
      return { typeId, location, getComponent: () => ({ shoot(v) { this.v = v; }, owner: undefined }) };
    },
  };
}

export function makePlayer(dim, over = {}) {
  const anims = [];
  const p = {
    id: '1', typeId: 'minecraft:player', isValid: true,
    location: { x: 0.5, y: 64, z: 0.5 }, rot: { x: 0, y: 0 }, vel: { x: 0, y: 0, z: 0 },
    isSneaking: false, isOnGround: true, isInWater: false,
    dimension: dim, anims, props: {}, movement: true, mv: { x: 0, y: 0 },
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
    addEffect() {},
    sendMessage() {},
    ...over,
  };
  return p;
}
