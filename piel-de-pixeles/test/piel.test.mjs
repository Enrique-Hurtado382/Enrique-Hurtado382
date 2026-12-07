// Prueba de las mecánicas con una imitación del juego: se simula el servidor
// tick a tick y un "cliente" que aplica las variables Molang recibidas; con
// las animaciones generadas se calcula dónde se dibuja cada píxel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { system, makeDimension, makePlayer } from '@minecraft/server';
import { Piel } from '../packs/PielDePixeles_BP/scripts/piel.js';
import { CLUSTERS } from '../packs/PielDePixeles_BP/scripts/data/clusters.js';
import { MOBS } from '../packs/PielDePixeles_BP/scripts/data/mobs.js';
import { BLOCKS } from '../packs/PielDePixeles_BP/scripts/data/blocks.js';
import { evalChannel, compile } from '../tools/lib/molang.mjs';

const K = 16 / 0.9375;
const anims = JSON.parse(readFileSync(new URL('../packs/PielDePixeles_RP/animations/pixelpiel_player.animation.json', import.meta.url))).animations;
const setB = anims['animation.pixelpiel.setb'].bones;
const setA = anims['animation.pixelpiel.seta'].bones;

/** Cliente simulado: aplica las asignaciones de las stop expressions. */
function client(player) {
  const V = {};
  let seen = 0;
  return {
    V,
    sync() {
      for (; seen < player.anims.length; seen++) {
        const a = player.anims[seen];
        assert.equal(a.name, 'animation.pixelpiel.data');
        assert.ok(a.stopExpression.length < 4000, 'trozo demasiado largo');
        assert.ok(a.stopExpression.endsWith('return 1;'));
        const now = system.currentTick / 20;
        for (const part of a.stopExpression.slice(0, -'return 1;'.length).split(';').filter(Boolean)) {
          const m = /^v\.(pp_[a-z]+\d*)=(.+)$/.exec(part);
          assert.ok(m, `asignación rara: ${part}`);
          const val = m[2].startsWith('q.life_time') ? now + Number(m[2].slice('q.life_time'.length) || 0) : Number(m[2]);
          assert.ok(Number.isFinite(val), `valor raro: ${part}`);
          V[m[1]] = val;
        }
      }
    },
    /** Dónde se dibuja el racimo i (mundo) y si está suelto. */
    where(i) {
      const now = system.currentTick / 20;
      const yaw = player.rot.y;
      const Vv = { ...V, pp_t: now, pp_c: Math.cos((yaw * Math.PI) / 180), pp_s: Math.sin((yaw * Math.PI) / 180), pp_bs: 1 };
      Vv.pp_ox = ((V.pp_ax ?? 0) - player.location.x) * K;
      Vv.pp_oy = ((V.pp_ay ?? 0) - player.location.y) * K;
      Vv.pp_oz = ((V.pp_az ?? 0) - player.location.z) * K;
      const detached = compile(setB[`ppb${i}`].scale)(Vv) > 0;
      assert.equal(compile(setA[`ppa${i}`].scale)(Vv), detached ? 0 : 1);
      const off = evalChannel(setB[`ppb${i}`].position, Vv);
      const m = CLUSTERS[i].r.map((r, a) => r + off[a]);
      const r = (yaw * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
      const w = { x: player.location.x + (m[0] * c + m[2] * s) / K, y: player.location.y + m[1] / K, z: player.location.z + (m[0] * s - m[2] * c) / K };
      return { detached, w };
    },
  };
}

function setup(extraBlocks = {}, over = {}) {
  system.currentTick = 1000;
  const dim = makeDimension(extraBlocks);
  const player = makePlayer(dim, over);
  const piel = new Piel(player, () => {});
  const cl = client(player);
  const run = (n) => {
    for (let k = 0; k < n; k++) {
      system.currentTick++;
      piel.tick();
      cl.sync();
    }
  };
  cl.sync();
  return { dim, player, piel, cl, run };
}

test('explosión fuerte: todo el cuerpo cae al suelo (también sobre una losa) y se recompone', () => {
  const { player, piel, cl, run } = setup({ '1,64,0': 'minecraft:stone_slab', '1,64,1': 'minecraft:stone_slab', '0,64,1': 'minecraft:stone_slab' });
  piel.onExplosion(14, { x: -1, y: 64.5, z: -1 });
  cl.sync();
  assert.equal(player.movement, false, 'hecho pedazos: no se puede mover');
  run(40);
  let onSlab = 0;
  for (let i = 0; i < CLUSTERS.length; i++) {
    const { detached, w } = cl.where(i);
    assert.ok(detached);
    const bx = Math.floor(w.x), bz = Math.floor(w.z);
    const slab = ['1,1', '1,0', '0,1'].includes(`${bx},${bz}`) && w.y > 64.25;
    const ground = slab ? 64.5 : 64;
    if (slab) onSlab++;
    assert.ok(Math.abs(w.y - (ground + 1 / K)) < 0.03, `racimo ${i} a y=${w.y.toFixed(3)} en ${bx},${bz}`);
  }
  assert.ok(onSlab > 0, 'algún píxel tiene que caer sobre las losas');
  run(120);
  for (let i = 0; i < CLUSTERS.length; i++) assert.equal(cl.where(i).detached, false);
  assert.equal(cl.V.pp_on, 0);
  assert.equal(player.movement, true);
});

test('caída leve: solo se suelta parte del cuerpo y se puede andar mientras vuelve', () => {
  const { player, piel, cl, run } = setup();
  piel.onFall(3);
  run(10);
  const det = CLUSTERS.filter((_, i) => cl.where(i).detached).length;
  assert.ok(det > 20 && det < 200, `sueltos: ${det}`);
  assert.equal(player.movement, true);
  // anda mientras se recompone
  player.location = { x: 3.5, y: 64, z: 0.5 };
  run(60);
  run(60);
  for (let i = 0; i < CLUSTERS.length; i++) assert.equal(cl.where(i).detached, false);
});

test('disfraz al agacharse quieto y vuelta al soltar', () => {
  const { player, piel, cl, run } = setup();
  player.isSneaking = true;
  run(25);
  assert.equal(piel.form, 'block');
  assert.equal(cl.V.pp_blk, BLOCKS.findIndex((b) => b.key === 'grass_block') + 1);
  assert.equal(cl.V.pp_hide, 1);
  player.isSneaking = false;
  run(30);
  assert.equal(piel.form, 'cube');
  assert.equal(cl.V.pp_blk, 0);
  assert.equal(cl.V.pp_hide, 0);
  run(40);
  for (let i = 0; i < CLUSTERS.length; i++) assert.equal(cl.where(i).detached, false);
});

test('colarse por unas rejas', () => {
  const { player, piel, run } = setup({ '0,64,1': 'minecraft:iron_bars', '0,65,1': 'minecraft:iron_bars' });
  player.location = { x: 0.5, y: 64, z: 0.62 };
  player.mv = { x: 0, y: 1 };
  run(8);
  assert.equal(piel.form, 'squeeze');
  assert.equal(player.movement, false);
  run(60);
  assert.equal(piel.form, 'cube');
  assert.deepEqual(player.location, { x: 0.5, y: 64, z: 2.5 });
  assert.equal(player.movement, true);
});

test('enjambre: apuntar, ir y recomponerse en el destino', () => {
  const { player, piel, cl, run } = setup();
  player.getBlockFromViewDirection = () => ({ block: { location: { x: 6, y: 63, z: 4 } }, face: 'Up', faceLocation: { x: 0.5, y: 1, z: 0.5 } });
  piel.changeForm('swarm');
  run(30);
  assert.deepEqual(piel.aim, { x: 6.5, y: 64, z: 4.5 });
  piel.onCoreUse();
  assert.equal(piel.form, 'teleport');
  run(80);
  assert.equal(piel.form, 'cube');
  assert.deepEqual(player.location, { x: 6.5, y: 64, z: 4.5 });
  for (let i = 0; i < CLUSTERS.length; i++) assert.equal(cl.where(i).detached, false);
  assert.equal(player.movement, true);
});

test('enjambre: clic izquierdo cancela', () => {
  const { piel, run } = setup();
  piel.changeForm('swarm');
  run(20);
  piel.onSwing();
  assert.equal(piel.form, 'cube');
});

test('blob trepador: sube por una pared', () => {
  const { player, piel, cl, run } = setup({ '1,64,0': 'minecraft:stone', '1,65,0': 'minecraft:stone' });
  player.location = { x: 0.7, y: 64, z: 0.5 };
  piel.changeForm('climb');
  player.mv = { x: 0, y: 1 };
  run(2);
  assert.ok(player.vel.y > 0.1, 'debe subir');
  assert.equal(cl.V.pp_wnx, 1);
});

test('barca automática en el agua', () => {
  const water = {};
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (const y of [62, 63]) water[`${x},${y},${z}`] = 'minecraft:water';
  const { player, piel, cl, run } = setup(water);
  player.location = { x: 0.5, y: 63.4, z: 0.5 };
  player.isOnGround = false;
  run(3);
  assert.equal(piel.form, 'boat');
  run(30);
  assert.ok(cl.V.pp_wy !== undefined);
  player.mv = { x: 0, y: 1 };
  const before = player.vel.z;
  run(1);
  assert.ok(player.vel.z > before, 'remar empuja hacia delante');
});

test('golpes: corte, onda, flecha y agujero no rompen nada', () => {
  const { player, piel, run } = setup();
  const attacker = {
    getHeadLocation: () => ({ x: 0.5, y: 65.6, z: 2 }),
    getComponent: () => ({ getEquipment: () => ({ typeId: 'minecraft:iron_sword' }) }),
  };
  piel.onMelee(attacker);
  run(20);
  piel.onMelee({ ...attacker, getComponent: () => undefined });
  run(20);
  piel.onArrowPass({ getVelocity: () => ({ x: 0, y: 0, z: -2 }), getComponent: () => undefined, remove() {} }, { x: 0.5, y: 65, z: 0.8 }, { x: 0, y: 0, z: -1 });
  run(20);
  piel.onProjectileHole({ x: 0.5, y: 65, z: 0.8 }, { x: 0, y: 0, z: -1 });
  run(120);
  assert.equal(piel.body.anyLying(), false);
  assert.equal(player.movement, true);
});

test('transformarse en cada mob y volver', () => {
  const { piel, cl, run } = setup();
  for (const mob of MOBS) {
    piel.changeForm('mob', mob);
    run(15);
    assert.equal(cl.V.pp_mob, mob.id);
  }
  piel.changeForm('cube');
  run(40);
  assert.equal(cl.V.pp_mob, 0);
  assert.equal(cl.V.pp_hide, 0);
});

test('reaparecer deja todo limpio', () => {
  const { player, piel, cl, run } = setup();
  piel.onExplosion(20, null);
  run(5);
  piel.reset();
  cl.sync();
  run(5);
  assert.equal(player.movement, true);
  for (let i = 0; i < CLUSTERS.length; i++) assert.equal(cl.where(i).detached, false);
});
