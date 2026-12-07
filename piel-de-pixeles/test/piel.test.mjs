// Prueba de las mecánicas con una imitación del juego: se simula el servidor
// tick a tick y un "cliente" que ejecuta el Molang real de la entidad
// pixelpiel:cuerpo con lo que le manda el script; con las animaciones
// generadas se calcula dónde se dibuja cada píxel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { system, makeDimension, makePlayer } from '@minecraft/server';
import { Piel } from '../packs/PielDePixeles_BP/scripts/piel.js';
import { purgeAll } from '../packs/PielDePixeles_BP/scripts/cuerpo.js';
import { CLUSTERS } from '../packs/PielDePixeles_BP/scripts/data/clusters.js';
import { MOBS } from '../packs/PielDePixeles_BP/scripts/data/mobs.js';
import { BLOCKS } from '../packs/PielDePixeles_BP/scripts/data/blocks.js';
import { client } from './support/client.mjs';

const K = 16 / 0.9375;

function setup(extraBlocks = {}, over = {}, clientOpts = {}) {
  system.currentTick = 1000;
  const dim = makeDimension(extraBlocks);
  const player = makePlayer(dim, over);
  const piel = new Piel(player, () => {});
  const cl = client(player, {}, clientOpts);
  const run = (n) => {
    for (let k = 0; k < n; k++) {
      system.currentTick++;
      piel.tick();
      cl.sync();
    }
  };
  // El jugador lleva un rato en el mundo: su entidad ya existe.
  run(30);
  return { dim, player, piel, cl, run };
}

test('explosión fuerte: todo el cuerpo cae al suelo (también sobre una losa) y se recompone', () => {
  // Azar con semilla (prueba repetible) y losas en media llanura hacia donde salen volando.
  let seed = 12345;
  const realRandom = Math.random;
  Math.random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const slabs = {};
  for (let x = 1; x <= 9; x++) for (let z = -9; z <= 9; z++) slabs[`${x},64,${z}`] = 'minecraft:stone_slab';
  const { player, piel, cl, run } = setup(slabs);
  piel.onExplosion(14, { x: -1, y: 64.5, z: -1 });
  cl.sync();
  assert.equal(player.movement, false, 'hecho pedazos: no se puede mover');
  run(40);
  let onSlab = 0;
  for (let i = 0; i < CLUSTERS.length; i++) {
    const { detached, w } = cl.where(i);
    assert.ok(detached);
    const bx = Math.floor(w.x), bz = Math.floor(w.z);
    const slab = bx >= 1 && bx <= 9 && bz >= -9 && bz <= 9 && w.y > 64.25;
    const ground = slab ? 64.5 : 64;
    if (slab) onSlab++;
    assert.ok(Math.abs(w.y - (ground + 1 / K)) < 0.03, `racimo ${i} a y=${w.y.toFixed(3)} en ${bx},${bz}`);
  }
  Math.random = realRandom;
  assert.ok(onSlab > 0 && onSlab < CLUSTERS.length, `en losas: ${onSlab}`);
  assert.equal(player.invisible, true, 'mientras se ven los píxeles el jugador es invisible');
  run(120);
  for (let i = 0; i < CLUSTERS.length; i++) assert.equal(cl.where(i).detached, false);
  assert.equal(cl.V.pp_on, 0);
  assert.deepEqual(cl.shows(), { body: false, block: false, mob: false });
  assert.equal(player.invisible, false, 'recompuesto: vuelve a verse su personaje');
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
  assert.equal(player.invisible, true);
  // El bloque queda centrado en su casilla y alineado con el mundo.
  const { center, worldYaw } = cl.block();
  assert.ok(Math.abs(center.x - 0.5) < 1e-6 && Math.abs(center.y - 64.5) < 1e-6 && Math.abs(center.z - 0.5) < 1e-6, JSON.stringify(center));
  assert.ok(Math.abs(worldYaw) < 1e-9);
  player.isSneaking = false;
  run(30);
  assert.equal(piel.form, 'cube');
  assert.equal(cl.V.pp_blk, 0);
  assert.equal(cl.V.pp_hide, 0);
  run(40);
  for (let i = 0; i < CLUSTERS.length; i++) assert.equal(cl.where(i).detached, false);
  assert.equal(player.invisible, false);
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

test('en reposo se ve el personaje de siempre: la entidad no dibuja nada', () => {
  const { player, cl, run } = setup();
  run(2);
  assert.deepEqual(cl.shows(), { body: false, block: false, mob: false });
  assert.equal(player.invisible, false);
});

test('la entidad acompaña al jugador: posición, giro, mirada y una sola por jugador', () => {
  const { dim, player, cl, run } = setup();
  assert.equal(dim.entities.length, 1);
  const e = cl.entity;
  assert.ok(e);
  assert.deepEqual(e.location, player.location);
  player.location = { x: 7.25, y: 66, z: -3.5 };
  player.rot = { x: 30, y: 120 };
  run(10);
  assert.deepEqual(e.location, player.location);
  assert.deepEqual(e.rotation, { x: 0, y: 0 }, 'la entidad no gira: gira su modelo');
  assert.equal(e.props['pixelpiel:yaw'], 120);
  assert.equal(e.props['pixelpiel:pitch'], 30);
  assert.ok(Math.abs(cl.V.pp_yaw - 120) < 0.01 && Math.abs(cl.V.pp_pitch - 30) < 0.01);
  // Girar de 170° a -170° va por el camino corto (20°), no da la vuelta entera.
  player.rot = { x: 0, y: 170 };
  run(20);
  player.rot = { x: 0, y: -170 };
  run(1);
  assert.ok(Math.abs(cl.V.pp_yaw) > 165, `giro por el camino largo: ${cl.V.pp_yaw}`);
  run(20);
  assert.ok(Math.abs(cl.V.pp_yaw + 170) < 0.01);
  assert.equal(dim.entities.filter((x) => x.isValid).length, 1);
});

test('al andar, el cuerpo de píxeles mueve brazos y piernas', () => {
  const { player, piel, cl, run } = setup();
  piel.body.forceOn = true;
  piel.body.settle();
  run(5);
  const swings = [];
  for (let k = 0; k < 20; k++) {
    player.location = { ...player.location, z: player.location.z + 0.2 };
    run(1);
    swings.push(cl.V.pp_tcos);
  }
  assert.ok(Math.max(...swings) > 20 && Math.min(...swings) < -20, `paso: ${swings.map((x) => x.toFixed(0))}`);
  run(40);
  assert.ok(Math.abs(cl.V.pp_tcos) < 2, 'quieto: brazos abajo');
});

test('los píxeles quedan en su sitio del mundo aunque el juego gire la entidad', () => {
  for (const bodyYaw of [0, 37, -90]) {
    const { player, piel, cl, run } = setup({}, { rot: { x: 0, y: 60 } }, { bodyYaw });
    piel.onFall(4);
    run(20);
    const lying = piel.body.lying;
    let n = 0;
    for (let i = 0; i < CLUSTERS.length; i++) {
      if (!lying[i]) continue;
      const { w } = cl.where(i);
      assert.ok(Math.hypot(w.x - lying[i].x, w.y - lying[i].y, w.z - lying[i].z) < 1e-3, `giro ${bodyYaw}: racimo ${i}`);
      n++;
    }
    assert.ok(n > 0);
    // En reposo el racimo de la cara mira hacia donde mira el jugador.
    run(200);
    // (Minecraft: giro 0 mira al sur, +Z; el brazo derecho queda al oeste.)
    const head = CLUSTERS.findIndex((c) => c.p === 0 && c.n[2] < -0.9);
    const arm = CLUSTERS.findIndex((c) => c.p === 2);
    const r = 60 * Math.PI / 180;
    const front = { x: -Math.sin(r), z: Math.cos(r) }, right = { x: -Math.cos(r), z: -Math.sin(r) };
    const along = (i, d) => {
      const w = cl.where(i).w;
      return (w.x - player.location.x) * d.x + (w.z - player.location.z) * d.z;
    };
    assert.ok(along(head, front) > 0.15, `giro ${bodyYaw}: la cara no mira al frente`);
    assert.ok(along(arm, right) > 0.25, `giro ${bodyYaw}: el brazo derecho no está a la derecha`);
  }
});

test('invisibilidad: no se quita la de una poción', () => {
  const { player, piel, run } = setup();
  player.addEffect('invisibility', 3600);
  piel.onFall(3);
  run(150);
  assert.equal(player.invisible, true, 'la poción sigue');
  assert.ok(player.getEffect('invisibility').duration > 3000);
});

test('primera persona: el dueño no ve su propio esqueleto, los demás sí', () => {
  const { player, piel, run } = setup();
  const near = client(player, {}, { camera: 1.6 });
  const other = client(player, {}, { camera: 1.6, own: false });
  piel.body.forceOn = true;
  piel.body.settle();
  run(5);
  for (let k = 0; k < 5; k++) { near.sync(); other.sync(); }
  assert.equal(near.V.pp_fp, 1);
  assert.equal(other.V.pp_fp, 0);
  // El dueño tampoco ve la entidad de otros jugadores como suya.
  assert.equal(other.V.pp_own, 0);
});

test('si la entidad desaparece (/kill) se crea otra con todo el estado', () => {
  const { dim, player, piel, cl, run } = setup();
  piel.changeForm('mob', MOBS[0]);
  run(10);
  cl.entity.remove();
  run(25);
  const alive = dim.entities.filter((x) => x.isValid);
  assert.equal(alive.length, 1);
  assert.equal(alive[0].props['pixelpiel:mob'], MOBS[0].id);
  assert.equal(cl.V.pp_mob, MOBS[0].id);
  assert.equal(cl.V.pp_own, 1);
  assert.equal(player.invisible, true);
});

test('las entidades que quedaron guardadas en el mundo se quitan', () => {
  const { dim, piel } = setup();
  const stray = dim.spawnEntity('pixelpiel:cuerpo', { x: 3, y: 64, z: 3 });
  purgeAll();
  assert.equal(stray.isValid, false);
  assert.equal(piel.cuerpo.get().isValid, true);
});

test('sin entidad (pack sin cargar) el jugador nunca se vuelve invisible', () => {
  system.currentTick = 1000;
  const dim = makeDimension();
  dim.failSpawn = 'Invalid entity identifier';
  const player = makePlayer(dim);
  const piel = new Piel(player, () => {});
  for (let k = 0; k < 5; k++) { system.currentTick++; piel.tick(); }
  piel.onFall(5);
  for (let k = 0; k < 5; k++) { system.currentTick++; piel.tick(); }
  assert.equal(player.invisible, false);
  piel.prueba();
  const last = JSON.stringify(player.messages.at(-1));
  assert.match(last, /pixelpiel\.test\.no_entity/);
  assert.match(last, /Invalid entity identifier/);
});

test('/pixelpiel:prueba enseña cuerpo, explosión, bloque y cerdo y deja todo como estaba', () => {
  const { player, piel, cl, run } = setup();
  piel.prueba();
  const seen = { body: false, block: false, mob: false, scattered: false };
  for (let k = 0; k < 1200 && piel.demo; k++) {
    run(1);
    const s = cl.shows();
    if (s.body && !piel.body.anyLying() && !s.block && !s.mob) seen.body = true;
    if (piel.body.anyLying()) seen.scattered = true;
    if (s.block) seen.block = true;
    if (s.mob) seen.mob = true;
  }
  assert.equal(piel.demo, false, 'la prueba termina');
  assert.deepEqual(seen, { body: true, block: true, mob: true, scattered: true });
  const keys = player.messages.map((m) => m.rawtext[0].translate);
  assert.deepEqual(keys, ['pixelpiel.test.start', 'pixelpiel.test.step1', 'pixelpiel.test.step2', 'pixelpiel.test.step3', 'pixelpiel.test.step4', 'pixelpiel.test.done']);
  run(40);
  assert.deepEqual(cl.shows(), { body: false, block: false, mob: false });
  assert.equal(player.invisible, false);
  assert.equal(player.movement, true);
});
