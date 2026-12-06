// Pasillo Rojo — entry point: loading, menus, shop, levels, the game loop,
// shooting (bullets, pellets, penetration), melee, objectives, HUD and saving.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar } from '@capacitor/status-bar';
import { App } from '@capacitor/app';
import { TextureBank } from './textures.js';
import { LEVELS, layoutLevel } from './levels.js';
import { World } from './world.js';
import { BodyKit, LIMB, LIMB_BONES } from './bodies.js';
import { Player, OUTFITS } from './player.js';
import { Zombies } from './zombies.js';
import { WEAPONS, ORDER, CAT_LABEL, weaponIcon } from './weapons.js';
import { Effects } from './fx.js';
import { Audio } from './audio.js';
import { Input, ThirdPerson, SideView } from './controls.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const native = Capacitor.isNativePlatform();
const isTouch = matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');

// ------------------------------------------------------------------ save
const SAVE_KEY = 'pasillo-rojo-v1';
const QUALITY = {
  baja: { label: 'Baja', ratio: 0.7, shadows: false, map: 512, lights: 4 },
  media: { label: 'Media', ratio: 1.0, shadows: true, map: 512, lights: 6 },
  alta: { label: 'Alta', ratio: 1.6, shadows: true, map: 1024, lights: 8 },
};
const GORE = { 0.5: 'Bajo', 1: 'Normal', 1.6: 'Extremo' };

function defaultSave() {
  return {
    v: 1,
    money: 400,
    owned: ['p9'],
    loadout: { side: 'p9', main1: null, main2: null, melee: null },
    reserve: { p9: 75 },
    unlocked: 1,
    best: {},
    medkits: 1,
    armor: 0,
    settings: { camera: '3d', quality: isTouch ? 'media' : 'alta', sens: 1, volume: 0.8, gore: 1, kind: 'm', outfit: 'superviviente' },
  };
}
function loadSave() {
  const base = defaultSave();
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && s.v === 1) return { ...base, ...s, settings: { ...base.settings, ...s.settings }, loadout: { ...base.loadout, ...s.loadout } };
  } catch { /* corrupt or missing */ }
  return base;
}
let save = loadSave();
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ } };

// ------------------------------------------------------------------ renderer
const canvas = $('#view');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
} catch (err) {
  $('#load-text').textContent = 'Este navegador no puede mostrar gráficos 3D (WebGL desactivado). Prueba con Chrome, Edge o Firefox actualizados y la aceleración por hardware activada.';
  $('.progress')?.remove();
  throw err;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 200);
const quality = () => QUALITY[save.settings.quality] ?? QUALITY.media;

function applyQuality() {
  const q = quality();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.ratio));
  renderer.shadowMap.enabled = q.shadows;
  flash.castShadow = q.shadows;
  flash.shadow.mapSize.set(q.map, q.map);
  flash.shadow.map?.dispose();
  flash.shadow.map = null;
  scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
  resize();
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// flashlight mounted on the weapon, and a faint light around the player
const flash = new THREE.SpotLight('#fff1d8', 0, 28, 0.44, 0.55, 1.4);
flash.shadow.bias = -0.0006;
flash.shadow.normalBias = 0.02;
flash.shadow.camera.near = 0.15;
flash.shadow.camera.far = 28;
scene.add(flash, flash.target);
const bounce = new THREE.PointLight('#ffe2c0', 0, 4.5, 2);
scene.add(bounce);
// soft light from the viewer's side in 2D so the characters read clearly
const fill2d = new THREE.DirectionalLight('#aab8c8', 0);
scene.add(fill2d, fill2d.target);

// ------------------------------------------------------------------ loading
const manager = new THREE.LoadingManager();
manager.onProgress = (_u, loaded, total) => {
  if (ui !== 'loading') return;
  $('#load-bar').style.width = `${Math.round((loaded / total) * 100)}%`;
  $('#load-text').textContent = `Cargando… ${loaded}/${total}`;
};
const gltfLoader = new GLTFLoader(manager);
const bank = new TextureBank(manager, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
let kit = null;
let clips = null;

async function loadAssets() {
  // a host page may serve the models from elsewhere (window.PR_MODELS = { name: url })
  const glb = (n) => gltfLoader.loadAsync(window.PR_MODELS?.[n] ?? `models/${n}.glb`);
  const [male, female, hairLong, hairBuns, anims] = await Promise.all([glb('male'), glb('female'), glb('hair-long'), glb('hair-buns'), glb('anims')]);
  kit = new BodyKit({ male, female, hairLong, hairBuns });
  clips = anims.animations;
}

// ------------------------------------------------------------------ systems
const audio = new Audio();
audio.setVolume(save.settings.volume);
const input = new Input($('#touch-layer'), canvas);
input.sensitivity = save.settings.sens;
const tp = new ThirdPerson(camera);
const side = new SideView(camera);
const icons = {};
const iconOf = (id) => (icons[id] ??= weaponIcon(renderer, id));

let ui = 'loading';
let returnTo = 'title';
let G = null; // the running level (or the menu backdrop)
let levelIndex = 0;

function show(id) {
  ui = id;
  for (const s of $$('.screen')) s.hidden = s.id !== id;
  $('#hud').hidden = !(G && !G.menu && ['play', 'pause', 'dead', 'win', 'settings'].includes(id));
  if (id !== 'play') input.reset();
  input.enabled = id === 'play';
  if (id !== 'play' && input.locked) { if (G) G.unlocking = true; document.exitPointerLock(); }
  $$('.money-val').forEach((e) => { e.textContent = save.money; });
}

function haptic(style = ImpactStyle.Light) {
  if (native) Haptics.impact({ style }).catch(() => {});
}

let toastT = 0;
function toast(text, ms = 2400, red = false) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  el.classList.toggle('red', red);
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), ms);
}

function feed(text, money = 0, extra = '') {
  const el = document.createElement('div');
  el.innerHTML = `${text}${extra ? `<em>${extra}</em>` : ''}${money ? `<b>+${money} $</b>` : ''}`;
  $('#feed').prepend(el);
  setTimeout(() => el.remove(), 3300);
  while ($('#feed').children.length > 5) $('#feed').lastChild.remove();
}

function hitmark(kill) {
  const el = $('#hitmark');
  el.classList.remove('on');
  el.classList.toggle('kill', kill);
  void el.offsetWidth;
  el.classList.add('on');
}

// ------------------------------------------------------------------ level lifecycle
function teardown() {
  if (!G) return;
  if (G.zombies) for (const z of [...G.zombies.list]) G.zombies.remove(z);
  G.fx?.dispose();
  if (G.player) {
    scene.remove(G.player.root);
    for (const m of Object.values(G.player.models)) m.group.removeFromParent();
  }
  G.world?.dispose();
  G = null;
  flash.intensity = 0;
  bounce.intensity = 0;
  fill2d.intensity = 0;
  renderer.toneMappingExposure = 1.2;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

function buildMenu() {
  teardown();
  const def = { ...LEVELS[0], seed: 5, length: 40 };
  const layout = layoutLevel(def);
  layout.zombies = [];
  layout.loot = [];
  // keep the camera's path clear
  layout.props = layout.props.filter((pr) => pr.x > 8.5 || pr.type === 'gurney');
  const world = new World(scene, layout, bank, { lights: 4 });
  const zombies = new Zombies(scene, kit, clips, world, {});
  const a = zombies.spawnAt('patient', 9.5, 0.55, { state: 'feeding', yaw: -1.2 });
  const b = zombies.spawnAt('walker', 13, -0.7, { state: 'idle', yaw: -Math.PI / 2 - 0.2 });
  const c = zombies.spawnAt('walker', 17, 0.3, { state: 'idle', yaw: -Math.PI / 2 + 0.3 });
  void a; void b; void c;
  G = { menu: true, world, zombies, time: 0, dummy: { pos: new THREE.Vector3(-60, 0, 0), alive: false } };
  camera.fov = 55;
  camera.updateProjectionMatrix();
}

function updateMenu(dt) {
  const g = G;
  g.time += dt;
  const x = 2.4 + (1 - Math.cos(g.time * 0.05)) * 2.2;
  camera.position.set(x, 1.6 + Math.sin(g.time * 0.4) * 0.02, 0.45);
  camera.lookAt(x + 10, 1.25, -0.25 + Math.sin(g.time * 0.13) * 0.4);
  g.zombies.update(dt, g.dummy, { mode2D: false, cutZ: 99 });
  g.world.update(dt, camera.position, {});
}

function objectiveText(def) {
  const o = def.objective;
  return {
    escape: 'Llega a la salida',
    keycard: 'Encuentra la tarjeta de seguridad y escapa',
    survive: `Resiste ${o.waves} oleadas`,
    clear: 'Elimina a todos los zombis',
    boss: 'Derrota al Coloso',
  }[o.type];
}

async function startLevel(index) {
  levelIndex = index;
  show('busy');
  await nextFrame();
  await nextFrame();
  teardown();
  const def = LEVELS[index];
  const layout = layoutLevel(def);
  const q = quality();
  const world = new World(scene, layout, bank, { lights: q.lights });
  const fx = new Effects(scene, world, { gore: save.settings.gore, sound: fxSound });
  const g = {
    def, layout, world, fx, time: 0, timers: [], mode: '3d',
    stats: { kills: 0, heads: 0, limbs: 0, shots: 0, hits: 0, earned: 0 },
    events: layout.events.map((e) => ({ ...e, done: false })),
    explosions: [], gibs: [], fireCd: 0, fireBuffer: 0, heat: 0, shoveCd: 0, reload: null, swing: null,
    sawRev: 0, sawTick: 0, lightOn: true, hasKey: false, won: false, dead: false, deadT: 0,
    wave: 0, waveZombies: [], waveBreak: 4, bossZ: null, exitMsgT: 0, heartT: 0, cutZ: 99, laneZ: 0, aimHit: null,
  };
  G = g;
  const zombies = new Zombies(scene, kit, clips, world, hooks);
  g.zombies = zombies;
  const player = new Player(kit, clips, { kind: save.settings.kind, outfit: save.settings.outfit });
  g.player = player;
  scene.add(player.root);
  player.pos.set(1.4, 0, 0);
  player.yaw = Math.PI / 2;
  player.aimPoint.set(8, 1.4, 0);
  player.hp = 100;
  player.armor = save.armor;
  player.onStep = (speed) => audio.play('step', player.pos, { vol: speed > 4 ? 1.5 : 1 });
  player.onMagDrop = dropMag;
  for (const zd of layout.zombies) {
    const z = zombies.spawnAt(zd.type, zd.x, zd.z, { state: zd.state, room: zd.room ?? null, boss: zd.boss });
    if (zd.boss) { g.bossZ = z; z.yaw = -Math.PI / 2; }
  }
  // weapons
  const lo = save.loadout;
  g.slots = [lo.side, lo.main1, lo.main2, lo.melee];
  g.ammo = {};
  for (const id of g.slots) {
    if (!id) continue;
    const w = WEAPONS[id];
    g.ammo[id] = { mag: w.mag ?? Infinity, reserve: w.mag ? Math.max(save.reserve[id] ?? w.mag * 3, id === 'p9' ? 45 : 0) : Infinity };
  }
  g.slot = g.slots[1] ? 1 : 0;
  g.lastSlot = 0;
  player.setWeapon(g.slots[g.slot]);
  world.setExitUnlocked(def.objective.type === 'escape');
  setMode(save.settings.camera, true);
  tp.reset(Math.PI / 2);
  side.reset();
  // compile shaders now to avoid hitches when the first zombie shows up
  camera.position.set(0, 1.6, 0);
  camera.lookAt(10, 1.4, 0);
  try { await renderer.compileAsync(scene, camera); } catch { renderer.compile(scene, camera); }
  $('#boss').hidden = true;
  $('#objective').textContent = objectiveText(def);
  updateSlotsHud();
  hud.cache = {};
  show('play');
  toast(`${def.name}\n${def.sub}`, 3000);
}

function finishLevel(won) {
  const g = G;
  save.money += g.stats.earned;
  g.stats.earned = 0;
  for (const [id, st] of Object.entries(g.ammo)) if (Number.isFinite(st.reserve)) save.reserve[id] = st.reserve + (won ? st.mag : 0);
  save.armor = won ? Math.round(g.player.armor) : 0;
  persist();
}

// ------------------------------------------------------------------ mode
function setMode(mode, quiet = false) {
  const g = G;
  if (!g || g.menu) return;
  g.mode = mode;
  save.settings.camera = mode;
  persist();
  g.world.setMode2D(mode === '2d');
  input.mode = mode;
  document.body.classList.toggle('mode2d', mode === '2d');
  $('#btn-cam').textContent = mode === '2d' ? '3D' : '2D';
  $('#pause-cam').textContent = mode === '2d' ? 'CÁMARA 3ª PERSONA' : 'CÁMARA 2D';
  if (mode === '2d') {
    if (input.locked) { g.unlocking = true; document.exitPointerLock(); }
    side.reset();
  } else {
    tp.reset(g.player.yaw);
    if (!quiet && !input.touch && ui === 'play') input.requestLock();
  }
  g.player.root.visible = true;
}

document.addEventListener('pointerlockchange', () => {
  if (!input.locked && G && !G.menu && ui === 'play' && G.mode === '3d' && !G.dead && !G.won) {
    if (G.unlocking) { G.unlocking = false; return; }
    pause();
  }
  if (G) G.unlocking = false;
});

function pause() {
  if (ui !== 'play') return;
  show('pause');
  audio.suspend();
}
function resume() {
  audio.resume();
  show('play');
  if (G && G.mode === '3d' && !input.touch) input.requestLock();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ------------------------------------------------------------------ zombie hooks
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0);

const hooks = {
  sound: (name, pos, z) => audio.play(name, pos, { z }),
  debris: (obj, pos, q, vel) => {
    obj.position.copy(pos);
    obj.quaternion.copy(q);
    G.fx.throwBody(obj, vel, { radius: 0.12, spin: 10, bleed: false, life: 30, clink: 'metal' });
    audio.play('metal', pos);
  },
  gib: (gib, center, dir, limb) => {
    const v = dir.clone().setY(0).normalize().multiplyScalar(2 + Math.random() * 3).add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1.6 + Math.random() * 2.4, (Math.random() - 0.5) * 1.5));
    const b = G.fx.throwBody(gib.root, v, { radius: limb === LIMB.head ? 0.11 : 0.07, spin: 12, bleed: true, life: 60 });
    b.isLimb = true;
    b.disposeMat = true;
    G.gibs.push(gib.uniforms);
    if (G.gibs.length > 16) G.gibs.shift();
    G.fx.bleed(center, dir, 2.2, { exit: true });
    G.stats.limbs++;
  },
  headExplode: (center, dir, z) => {
    G.fx.burst(center, dir, 1.3, { bone: 0.35, brain: true });
    audio.play('splat', center);
    audio.play('bone', center);
    G.stats.limbs++;
    if (G.player.pos.distanceTo(center) < 4) shake(0.25);
    void z;
  },
  onKill: (z, rec) => {
    const g = G;
    if (!g || g.menu) return;
    g.stats.kills++;
    const head = rec?.head || z.cut[LIMB.head];
    if (head) g.stats.heads++;
    const reward = Math.round(z.type.reward * (head ? 1.5 : 1));
    g.stats.earned += reward;
    feed(z.type.name, reward, head ? 'A LA CABEZA' : '');
    if (!z.cut[LIMB.head]) audio.play('death', z.pos, { z });
    later(0.9, () => G?.fx.pool(z.pos, z.type.brute ? 2.4 : 1.1 + Math.random() * 0.4));
    if (z === g.bossZ) {
      g.world.setExitUnlocked(true);
      toast('¡El Coloso ha caído!\nLa salida está abierta', 3500);
      $('#boss').hidden = true;
    }
  },
  explode: (z) => { G.explosions.push(z); },
  screamCall: (z) => {
    const g = G;
    toast('¡El chillido atrae a más!', 2200, true);
    for (let i = 0; i < 3; i++) later(0.8 + i * 0.6, () => spawnFrom(Math.random() < 0.5 ? 'ahead' : 'behind', pickType(g.def.mix), z.pos));
  },
  onPlayerHit: (dmg, z, push) => damagePlayer(dmg, push),
};

function fxSound(name, pos, kind) {
  if (name === 'shell') audio.play('shell', pos, { kind });
  else audio.play(name, pos);
}

function dropMag(pos, q) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.12, 0.05), new THREE.MeshStandardMaterial({ color: '#2a2c2f', roughness: 0.4, metalness: 0.8 }));
  m.position.copy(pos);
  m.quaternion.copy(q);
  m.castShadow = true;
  G.fx.throwBody(m, new THREE.Vector3(0, -0.6, 0), { radius: 0.03, spin: 4, bleed: false, life: 12, clink: 'shell' });
}

// ------------------------------------------------------------------ helpers
function later(t, fn) { G?.timers.push({ t, fn }); }

function shake(a) {
  tp.shake = Math.min(1.2, tp.shake + a);
  side.shake = Math.min(1.2, side.shake + a);
}

function pickType(mix) {
  const total = mix.reduce((a, [, w]) => a + w, 0);
  let v = Math.random() * total;
  for (const [k, w] of mix) { v -= w; if (v <= 0) return k; }
  return mix[0][0];
}

/** Spawns a zombie out of sight: ahead, behind, or dropping from a vent. */
function spawnFrom(from, type, near = null) {
  const g = G;
  if (!g || g.won) return null;
  const p = g.player;
  const ref = near ?? p.pos;
  const L = g.world.L;
  const W = g.world.W;
  const zr = (Math.random() - 0.5) * (W - 1.0);
  if (from === 'vent') {
    const vents = g.world.vents.filter((v) => v.pos.x > ref.x - 3 && v.pos.x < ref.x + 14).sort((a, b) => a.used - b.used);
    const v = vents[0];
    if (v) {
      v.used++;
      audio.play('vent', v.pos);
      return g.zombies.spawnAt(type, v.pos.x, v.pos.z, { state: 'drop', yaw: Math.random() * 6 });
    }
    from = 'ahead';
  }
  let x = from === 'behind' ? ref.x - 13 - Math.random() * 5 : ref.x + 15 + Math.random() * 6;
  if (x < 1) x = Math.min(L - 1.5, ref.x + 15 + Math.random() * 5);
  if (x > L - 1.2) x = Math.max(1, ref.x - 13 - Math.random() * 4);
  const z = g.zombies.spawnAt(type, x, zr, { state: 'chase', yaw: x > p.pos.x ? -Math.PI / 2 : Math.PI / 2 });
  z.lastSeen = p.pos.clone();
  return z;
}

function fireEvent(e) {
  e.done = true;
  if (e.msg) toast(e.msg, 2400, true);
  for (let i = 0; i < e.count; i++) later(i * 0.5 + Math.random() * 0.4, () => spawnFrom(e.from === 'vent' && i % 2 ? 'ahead' : e.from, pickType(e.mix)));
}

function startWave(n) {
  const g = G;
  g.wave = n;
  const e = g.events.find((ev) => ev.wave === n);
  const count = e ? e.count : 6 + n * 4;
  toast(`OLEADA ${n}`, 2200, true);
  audio.play('roar', new THREE.Vector3(g.player.pos.x + 12, 1.5, 0), { z: { kind: 'm', type: {} } });
  g.waveSpawning = count;
  for (let i = 0; i < count; i++) {
    later(1 + i * 0.85 + Math.random() * 0.4, () => {
      const r = Math.random();
      const z = spawnFrom(r < 0.42 ? 'ahead' : r < 0.84 ? 'behind' : 'vent', pickType(g.def.mix));
      if (z) { z.state = z.state === 'drop' ? 'drop' : 'chase'; z.lastSeen = g.player.pos.clone(); g.waveZombies.push(z); }
      g.waveSpawning--;
    });
  }
}

// ------------------------------------------------------------------ player damage
function damagePlayer(dmg, push) {
  const g = G;
  const p = g.player;
  if (!p.alive || g.won) return;
  let d = dmg;
  if (p.armor > 0) {
    const absorb = Math.min(p.armor, d * 0.6);
    p.armor -= absorb;
    d -= absorb;
  }
  p.hp -= d;
  p.hurt(d);
  shake(0.35 + d * 0.015);
  audio.play('hurt');
  haptic(ImpactStyle.Heavy);
  const dmgEl = $('#damage');
  dmgEl.style.transition = 'none';
  dmgEl.style.opacity = '0.9';
  void dmgEl.offsetWidth;
  dmgEl.style.transition = 'opacity 0.6s';
  dmgEl.style.opacity = p.hp < 30 ? '0.45' : '0';
  if (push) p.vel.add(push);
  g.fx.bleed(new THREE.Vector3(p.pos.x, 1.3, p.pos.z), new THREE.Vector3(0, 0.3, 0).add(push ? push.clone().normalize() : new THREE.Vector3()), 0.5);
  if (p.hp <= 0) killPlayer();
}

function killPlayer() {
  const g = G;
  const p = g.player;
  p.hp = 0;
  p.die();
  g.dead = true;
  g.deadT = 0;
  g.reload = null;
  audio.play('hurt');
  setTimeout(() => {
    if (G !== g) return;
    finishLevel(false);
    $('#dead-text').textContent = `${g.def.name} · ${g.stats.kills} zombis abatidos`;
    show('dead');
  }, 2800);
}

// ------------------------------------------------------------------ weapons
function weapon() { return WEAPONS[G.player.weaponId]; }

function switchTo(i) {
  const g = G;
  const p = g.player;
  const id = g.slots[i];
  if (!id || i === g.slot || p.switchT >= 0 || !p.alive) return;
  cancelReload();
  g.swing = null;
  p.switchT = 0;
  audio.play('slide', p.pos);
  const prev = g.slot;
  later(0.2, () => {
    if (G !== g) return;
    p.setWeapon(id);
    p.switchT = 0.45;
    g.lastSlot = prev;
    g.slot = i;
    g.fireCd = 0.15;
    updateSlotsHud();
  });
}

function cycleWeapon(dir) {
  const g = G;
  for (let k = 1; k <= 4; k++) {
    const i = (g.slot + dir * k + 8) % 4;
    if (g.slots[i]) { switchTo(i); return; }
  }
}

function cancelReload() {
  const g = G;
  if (!g.reload) return;
  g.reload = null;
  g.player.reloadT = -1;
}

function startReload() {
  const g = G;
  const p = g.player;
  const w = weapon();
  const st = g.ammo[p.weaponId];
  if (!w.mag || g.reload || st.mag >= w.mag || st.reserve <= 0 || p.switchT >= 0 || !p.alive) return;
  const pos = p.pos;
  if (w.perShell) {
    g.reload = { kind: 'shell', t: 0, dur: w.reload, snd: false };
    p.startReload(w.reload, 'shell');
    return;
  }
  const empty = st.mag === 0;
  g.reload = { kind: 'mag', t: 0, dur: w.reload, empty, marks: {} };
  p.startReload(w.reload, 'mag');
  if (p.weaponId === 'rev') {
    // dump the empty cases
    for (let i = 0; i < w.mag - st.mag; i++) later(0.25 + i * 0.03, () => G?.fx.shell(p.muzzle(_v).clone().add(new THREE.Vector3(0, -0.05, 0)), new THREE.Vector3((Math.random() - 0.5) * 0.6, -0.5, (Math.random() - 0.5) * 0.6), 'pistol'));
  }
  if (p.weaponId === 'rec') {
    for (let i = 0; i < w.mag - st.mag; i++) later(0.35, () => G?.fx.shell(p.muzzle(_v).clone(), new THREE.Vector3((Math.random() - 0.5), 1.2, (Math.random() - 0.5)), 'shotgun'));
  }
  void pos;
}

function updateReload(dt) {
  const g = G;
  const r = g.reload;
  if (!r) return;
  const p = g.player;
  const id = p.weaponId;
  const w = WEAPONS[id];
  const st = g.ammo[id];
  r.t += dt;
  const k = r.t / r.dur;
  if (r.kind === 'mag') {
    const mark = (name, at, snd) => { if (k >= at && !r.marks[name]) { r.marks[name] = true; audio.play(snd, p.pos); } };
    if (id === 'rev') { mark('a', 0.12, 'revolver'); mark('b', 0.75, 'magIn'); } else if (id === 'saw') { mark('a', 0.2, 'magOut'); mark('b', 0.7, 'magIn'); } else {
      mark('a', 0.2, 'magOut');
      mark('b', 0.76, 'magIn');
      if (r.empty || w.cat === 'pistol') mark('c', 0.9, w.bolt ? 'bolt' : 'slide');
    }
    if (k >= 1) {
      const take = Math.min(w.mag - st.mag, st.reserve);
      st.mag += take;
      st.reserve -= take;
      g.reload = null;
    }
  } else {
    if (k >= 0.7 && !r.snd) { r.snd = true; audio.play('shellIn', p.pos); }
    if (k >= 1) {
      st.mag++;
      st.reserve--;
      g.reload = null;
      if (st.mag < w.mag && st.reserve > 0 && !input.held.has('fire')) {
        g.reload = { kind: 'shell', t: 0, dur: w.reload, snd: false };
        p.startReload(w.reload, 'shell');
      } else if (w.pump) { pumpAction(false); }
    }
  }
}

function pumpAction(eject = true) {
  const p = G.player;
  p.pumpT = 0;
  later(0.06, () => audio.play('pump', p.pos));
  if (eject) later(0.2, () => ejectShell('shotgun'));
}

function ejectShell(kind) {
  const g = G;
  if (!g) return;
  const p = g.player;
  const w = p.wpn;
  if (!w || !kind) return;
  w.group.updateMatrixWorld(true);
  const pos = (w.eject ?? w.muzzle.clone().multiplyScalar(0.3)).clone().applyMatrix4(w.group.matrixWorld);
  const q = w.group.getWorldQuaternion(new THREE.Quaternion());
  const vel = new THREE.Vector3(-1.6 - Math.random() * 0.8, 1.4 + Math.random() * 0.8, -0.3 + Math.random() * 0.4).applyQuaternion(q);
  g.fx.shell(pos, vel, kind);
}

/** Random direction inside a cone around `base`. */
function cone(base, angle, uniform, out) {
  const u = Math.abs(base.y) < 0.9 ? UPV : new THREE.Vector3(1, 0, 0);
  const a = _v.crossVectors(base, u).normalize();
  const b = _w.crossVectors(base, a).normalize();
  const r = uniform ? angle * Math.sqrt(Math.random()) : angle * Math.min(2.2, Math.sqrt(-2 * Math.log(1 - Math.random() * 0.98))) * 0.5;
  const th = Math.random() * Math.PI * 2;
  return out.copy(base).addScaledVector(a, Math.cos(th) * r).addScaledVector(b, Math.sin(th) * r).normalize();
}

function currentSpread(w) {
  const g = G;
  const p = g.player;
  const aiming = input.aiming || (g.mode === '3d' && tp.aim > 0.6);
  let s = aiming ? w.aimSpread : w.spread;
  s *= 1 + Math.min(1.2, p.speed * 0.22);
  s *= 1 + g.heat * 0.8;
  if (g.mode === '2d') s *= 0.8;
  return s;
}

function shoot() {
  const g = G;
  const p = g.player;
  const id = p.weaponId;
  const w = WEAPONS[id];
  const st = g.ammo[id];
  st.mag--;
  g.stats.shots++;
  const muzzle = p.muzzle(new THREE.Vector3());
  const bdir = p.barrelDir(new THREE.Vector3());
  const chest = new THREE.Vector3(p.pos.x, 1.42, p.pos.z);
  // never shoot from inside a wall: use the chest if the muzzle pokes through
  let origin = g.world.clear(chest, muzzle) ? muzzle.clone() : chest.clone();
  if (g.mode === '2d') origin.z = p.pos.z;
  const base = p.aimPoint.clone().sub(origin);
  if (g.mode === '2d') base.z = 0;
  if (base.lengthSq() < 0.01) base.copy(bdir);
  base.normalize();
  const spread = currentSpread(w);
  g.zombies.beginShot(w, origin);
  g.shotSounds = 0;
  g.shotRicochets = 0;
  const dir = new THREE.Vector3();
  let firstEnd = null;
  for (let i = 0; i < w.pellets; i++) {
    cone(base, spread, w.pellets > 1, dir);
    if (g.mode === '2d') { dir.z = 0; dir.normalize(); }
    const end = traceBullet(origin, dir, w);
    if (!firstEnd) firstEnd = end;
    if (w.pellets === 1 && (w.cat === 'rifle' || w.cat === 'lmg' || w.cat === 'smg' || w.cat === 'sniper') && Math.random() < 0.45) g.fx.tracer(muzzle, end);
  }
  const events = g.zombies.endShot(w);
  for (const e of events) if (e.type === 'sever' || e.type === 'headExplode') g.stats.earned += 5;
  // effects
  g.fx.muzzleFlash(muzzle, bdir, w.flash, camera);
  audio.shot(w.sound, muzzle);
  g.zombies.noise(p.pos, w.noise);
  p.kick(w.recoil);
  g.heat = Math.min(1.5, g.heat + w.recoil * 2.2);
  if (g.mode === '3d') {
    tp.kick += w.recoil * 0.3;
    if (w.auto) tp.pitch -= w.recoil * 0.1;
    tp.shake = Math.min(1, tp.shake + w.recoil * 1.6);
  } else {
    side.kick += w.recoil * 2;
    side.shake = Math.min(1, side.shake + w.recoil * 1.2);
  }
  if (w.recoil > 0.15) haptic(ImpactStyle.Medium);
  if (w.pump) pumpAction(true);
  else if (w.bolt) {
    p.boltT = 0;
    later(0.05, () => audio.play('bolt', p.pos));
    later(0.3, () => ejectShell('rifle'));
  } else if (w.shell && id !== 'rec') ejectShell(w.shell);
  void firstEnd;
}

/** One bullet: zombies it passes through (penetration), then the wall. */
function traceBullet(origin, dir, w) {
  const g = G;
  const maxD = 90;
  const wall = g.world.raycast(origin, dir, maxD, { bullets: true });
  const wallT = wall ? wall.t : maxD;
  const skip = new Set();
  let pen = w.pen;
  let power = 1;
  for (;;) {
    const hit = g.zombies.raycast(origin, dir, wallT, { flat: g.mode === '2d', skip });
    if (!hit) break;
    skip.add(hit.z);
    const res = g.zombies.applyHit(hit, dir, hit.t, w, power);
    g.stats.hits++;
    bulletFx(hit, res, dir, w, power);
    if (res.deflect) return hit.point;
    if (pen <= 0) return hit.point;
    pen--;
    power *= 0.7;
  }
  if (wall) {
    if (wall.box.kind === 'prop') {
      g.fx.mist.spawn({ pos: wall.point, vel: wall.normal.clone().multiplyScalar(0.5), size: 0.1, grow: 0.6, life: 0.6, alpha: 0.3, color: new THREE.Color('#6d6a62'), drag: 2 });
    } else {
      g.fx.bulletHole(wall.point, wall.normal);
    }
    if (g.shotRicochets++ < 2) audio.play(wall.box.kind === 'door' || wall.box.kind === 'prop' ? 'metal' : 'ricochet', wall.point);
    if (wall.box.kind === 'door') {
      const d = g.world.doors.find((x) => x.box === wall.box);
      if (d) d.shake = Math.max(d.shake, 0.4);
    }
    return wall.point;
  }
  return origin.clone().addScaledVector(dir, maxD);
}

function bulletFx(hit, res, dir, w, power) {
  const g = G;
  const gp = w.gore.power;
  if (res.deflect) {
    for (let i = 0; i < 6; i++) g.fx.glow.spawn({ pos: hit.point, vel: dir.clone().multiplyScalar(-2).add(new THREE.Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5).multiplyScalar(4)), size: 0.03, life: 0.2, color: new THREE.Color('#ffc070'), gravity: 6, drag: 1 });
    audio.play('metal', hit.point);
    return;
  }
  const amount = (0.55 + gp * 0.35) * (w.pellets > 1 ? 0.45 : 1) * power;
  g.fx.bleed(hit.point, dir, amount);
  if (w.pen > 0 || gp >= 3) g.fx.bleed(hit.exit, dir, amount * 1.2, { exit: true });
  if (res.part === 'head' && gp >= 2.5 && Math.random() < 0.6) {
    for (let i = 0; i < 4; i++) g.fx.chunk(hit.exit, dir.clone().multiplyScalar(3).add(new THREE.Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5).multiplyScalar(2)), 0.012 + Math.random() * 0.015, Math.random() < 0.4 ? '#d9cfb8' : '#6a0d0b');
  }
  if (g.shotSounds++ < 2) audio.play(res.part === 'head' ? 'bone' : 'flesh', hit.point, { vol: 0.6 + gp * 0.15 });
  hitmark(res.killed);
}

/** Machete: a fan of short rays in a diagonal slash. */
function meleeHit(w) {
  const g = G;
  const p = g.player;
  const origin = new THREE.Vector3(p.pos.x, 1.35, p.pos.z);
  const aim = p.aimPoint.clone().sub(origin);
  if (g.mode === '2d') aim.z = 0;
  aim.normalize();
  const yaw = Math.atan2(aim.x, aim.z);
  const pitch = Math.asin(THREE.MathUtils.clamp(aim.y, -0.9, 0.9));
  g.zombies.beginShot(w, origin);
  const skip = new Set();
  let hits = 0;
  const N = 8;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const a = yaw + (0.5 - t) * w.melee.arc;
    const o = new THREE.Vector3(p.pos.x, 1.7 - t * 0.75, p.pos.z);
    const pt = pitch - 0.1 - t * 0.15 + (i === N - 1 ? -0.6 : 0);
    const dir = new THREE.Vector3(Math.sin(a) * Math.cos(pt), Math.sin(pt), Math.cos(a) * Math.cos(pt)).normalize();
    if (g.mode === '2d') { dir.z = 0; dir.normalize(); }
    const hit = g.zombies.raycast(o, dir, w.melee.range, { skip, flat: g.mode === '2d' });
    if (!hit || !g.world.clear(o, hit.point)) continue;
    skip.add(hit.z);
    const res = g.zombies.applyHit(hit, dir, 0.5, w, 1);
    g.fx.bleed(hit.point, dir, 1.6, { exit: true });
    audio.play(res.part === 'head' || res.part === 'neck' ? 'bone' : 'flesh', hit.point);
    hitmark(res.killed);
    hits++;
  }
  const events = g.zombies.endShot(w);
  for (const e of events) if (e.type === 'sever') g.stats.earned += 5;
  g.zombies.noise(p.pos, w.noise);
  if (hits) shake(0.12);
}

/** Chainsaw tick: short rays in front, pins zombies while cutting. */
function sawHit(w) {
  const g = G;
  const p = g.player;
  const tip = p.muzzle(new THREE.Vector3());
  const fwd = p.aimPoint.clone().sub(p.pos).setY(0).normalize();
  if (g.mode === '2d') { fwd.z = 0; fwd.normalize(); }
  g.zombies.beginShot(w, p.pos);
  const skip = new Set();
  let hit = 0;
  for (const h of [1.45, 1.15, 0.85, 0.35]) {
    const o = new THREE.Vector3(p.pos.x, h, p.pos.z);
    const dir = fwd.clone();
    dir.y = h < 0.5 ? -0.35 : (tip.y - h) * 0.3;
    dir.normalize();
    const r = g.zombies.raycast(o, dir, w.melee.range, { skip, flat: g.mode === '2d' });
    if (!r || !g.world.clear(o, r.point)) continue;
    skip.add(r.z);
    const res = g.zombies.applyHit(r, dir, 0.5, w, 1);
    g.fx.bleed(r.point, dir.clone().negate().add(new THREE.Vector3(0, 0.6, 0)).normalize(), 2.4, { exit: true });
    if (Math.random() < 0.5) g.fx.chunk(r.point, new THREE.Vector3((Math.random() - 0.5) * 4, 2 + Math.random() * 2, (Math.random() - 0.5) * 4), 0.01 + Math.random() * 0.02, '#6a0d0b');
    if (!r.z.type.brute && r.z.state !== 'dead' && !r.z.crawling) { r.z.state = 'stagger'; r.z.stateT = 0.2; }
    if (g.sawTick % 3 === 0) audio.play('flesh', r.point);
    hitmark(res.killed);
    hit++;
  }
  const events = g.zombies.endShot(w);
  for (const e of events) if (e.type === 'sever') g.stats.earned += 5;
  if (hit) shake(0.08);
  return hit;
}

function shove() {
  const g = G;
  const p = g.player;
  if (p.shoveT >= 0 || g.shoveCd > 0 || !p.alive) return;
  p.shoveT = 0;
  g.shoveCd = 0.8;
  audio.play('swish', p.pos);
  later(0.13, () => {
    if (G !== g) return;
    const fwd = p.aimPoint.clone().sub(p.pos).setY(0).normalize();
    for (const z of g.zombies.list) {
      if (z.state === 'dead') continue;
      const d = _v.copy(z.pos).sub(p.pos).setY(0);
      const dist = d.length();
      if (dist > 1.6) continue;
      if (g.mode === '2d' ? Math.sign(d.x) !== Math.sign(fwd.x) || Math.abs(d.z) > 1.2 : d.dot(fwd) < dist * 0.35) continue;
      audio.play('shove', z.pos);
      if (z.type.brute) continue;
      z.vel.addScaledVector(fwd, z.crawling ? 1.5 : 3.6);
      if (!z.crawling && ['chase', 'attack', 'idle', 'wander', 'bang'].includes(z.state)) {
        z.state = 'stagger';
        z.stateT = 0.9;
        g.zombies.play(z, 'hit', 0.05);
      }
    }
  });
}

function useMedkit() {
  const g = G;
  const p = g.player;
  if (save.medkits <= 0 || p.hp >= 100 || !p.alive) return;
  save.medkits--;
  p.hp = Math.min(100, p.hp + 50);
  audio.play('heal');
  toast('+50 salud', 1200);
}

function interact() {
  const g = G;
  const p = g.player;
  const door = g.world.doorNear(p.pos, 1.7);
  if (door && !door.broken) {
    if (g.world.toggleDoor(door)) {
      audio.play(door.target > 0.5 ? 'doorOpen' : 'doorClose', new THREE.Vector3(door.x, 1, door.zMid));
      g.zombies.noise(new THREE.Vector3(door.x, 0, door.zMid), 5);
    }
  }
}

// ------------------------------------------------------------------ per-frame weapon logic
function weaponLogic(dt, active) {
  const g = G;
  const p = g.player;
  g.fireCd -= dt;
  g.shoveCd -= dt;
  g.fireBuffer -= dt;
  g.heat = Math.max(0, g.heat - dt * 2.5);
  updateReload(dt);
  if (!active || !p.alive) { g.sawRev = Math.max(0, g.sawRev - dt * 3); return; }

  for (let i = 0; i < 4; i++) if (input.take(`slot${i}`)) switchTo(i);
  if (input.take('last')) {
    if (g.slots[g.lastSlot] && g.lastSlot !== g.slot) switchTo(g.lastSlot); else cycleWeapon(1);
  }
  const wh = input.consumeWheel();
  if (wh) cycleWeapon(wh > 0 ? 1 : -1);
  if (input.take('reload')) startReload();
  if (input.take('heal')) useMedkit();
  if (input.take('shove')) shove();
  if (input.take('use')) interact();
  if (input.take('light')) { g.lightOn = !g.lightOn; audio.play('ui'); }
  if (input.take('fire')) g.fireBuffer = 0.2;

  const id = p.weaponId;
  const w = WEAPONS[id];
  const st = g.ammo[id];
  const busy = p.switchT >= 0 || p.shoveT >= 0;

  // machete
  if (w.melee && !w.fuel) {
    if (g.swing) {
      g.swing.t += dt;
      if (!g.swing.hit && g.swing.t >= g.swing.dur * 0.36) { g.swing.hit = true; meleeHit(w); }
      if (g.swing.t >= g.swing.dur * 0.8) g.swing = null;
    } else if (!busy && (g.fireBuffer > 0 || input.held.has('fire'))) {
      g.fireBuffer = 0;
      const dur = p.anim.swing(1.35);
      g.swing = { t: 0, dur, hit: false };
      audio.play('swish', p.pos);
    }
    return;
  }

  // chainsaw
  if (w.fuel) {
    const cutting = input.held.has('fire') && st.mag > 0 && !busy && !g.reload;
    g.sawRev += ((cutting ? 1 : 0.15) - g.sawRev) * Math.min(1, dt * 8);
    if (cutting) {
      g.sawTick -= dt;
      if (g.sawTick <= 0) {
        g.sawTick = 0.09;
        sawHit(w);
        st.mag = Math.max(0, st.mag - 1);
        g.zombies.noise(p.pos, w.noise);
      }
    }
    if (st.mag <= 0 && st.reserve > 0 && !g.reload) startReload();
    return;
  }

  // guns
  const wantsFire = w.auto ? input.held.has('fire') || g.fireBuffer > 0 : g.fireBuffer > 0;
  if (!wantsFire) return;
  if (g.reload && g.reload.kind === 'shell' && st.mag > 0) cancelReload();
  if (busy || g.reload || g.fireCd > 0 || p.pumpT >= 0 || p.boltT >= 0) return;
  if (st.mag <= 0) {
    g.fireBuffer = 0;
    audio.play('empty', p.pos);
    g.fireCd = 0.25;
    if (st.reserve > 0) startReload();
    else if (g.ammoMsgT === undefined || g.time - g.ammoMsgT > 2) { g.ammoMsgT = g.time; toast('Sin munición', 1200, true); }
    return;
  }
  g.fireBuffer = 0;
  g.fireCd = 60 / w.rpm;
  g.firingT = 0.35;
  shoot();
  if (st.mag === 0 && st.reserve > 0 && !w.pump) later(0.25, () => { if (G === g && p.weaponId === id) startReload(); });
}

// ------------------------------------------------------------------ main update
const _aim = new THREE.Vector3();

function update(dt, active) {
  const g = G;
  const p = g.player;
  g.time += dt;
  for (let i = g.timers.length - 1; i >= 0; i--) {
    const t = g.timers[i];
    t.t -= dt;
    if (t.t <= 0) { g.timers.splice(i, 1); t.fn(); if (G !== g) return; }
  }
  if (active) {
    if (input.take('pause')) { pause(); return; }
    if (input.take('camera')) setMode(g.mode === '3d' ? '2d' : '3d');
  }
  g.firingT = Math.max(0, (g.firingT ?? 0) - dt);

  // ---- movement
  const look = active ? input.consumeLook() : { dx: 0, dy: 0 };
  const w = weapon();
  const aimingIn = active && input.aiming && p.alive;
  const zoom = w.zoom && aimingIn && g.mode === '3d' ? w.zoom : 1;
  if (g.mode === '3d') tp.applyLook(look, zoom);
  const mv = active && !g.won ? input.moveVector() : { x: 0, y: 0 };
  const sprint = active && input.sprint && !aimingIn && !input.held.has('fire') && !g.reload;
  p.move(dt, { x: mv.x, y: mv.y, sprint, aiming: aimingIn, mode: g.mode, camYaw: tp.yaw }, g.world);

  // ---- space, lane and cut plane (2D)
  const space = g.world.spaceAt(p.pos.x, p.pos.z);
  const lc = g.world.laneOf(space);
  g.laneZ = lc.lane;
  g.cutZ = lc.cut;

  // ---- camera + aim point
  if (g.mode === '3d') {
    tp.update(dt, p, g.world, { aiming: aimingIn, zoom });
    const ro = camera.position.clone();
    const rd = tp.forward(new THREE.Vector3());
    let t = 70;
    const wh = g.world.raycast(ro, rd, 70, { bullets: true });
    if (wh) t = wh.t;
    const zh = g.zombies.raycast(ro, rd, t);
    if (zh) t = zh.t;
    g.aimHit = zh;
    t = Math.max(t, (tp.distToPlayer ?? 2) + 1.0);
    p.aimPoint.copy(ro).addScaledVector(rd, t);
    const close = (tp.distToPlayer ?? 2) < 0.55;
    p.root.visible = !close;
    if (p.wpn) p.wpn.group.visible = !close;
  } else {
    const facing = Math.sign(p.aimPoint.x - p.pos.x) || 1;
    side.update(dt, p, g.world, { laneZ: g.laneZ, facing });
    let sx = null;
    let sy = null;
    if (input.touchAim) { sx = input.touchAim.x; sy = input.touchAim.y; if (input.touchAim.done) input.touchAim = null; } else if (!input.touch && input.mouse.inside) { sx = input.mouse.x; sy = input.mouse.y; }
    if (sx !== null) {
      side.screenToLane(sx, sy, p.pos.z, _aim);
      _aim.y = THREE.MathUtils.clamp(_aim.y, 0.05, g.world.H - 0.1);
      if (Math.abs(_aim.x - p.pos.x) < 0.55) _aim.x = p.pos.x + (_aim.x >= p.pos.x ? 0.55 : -0.55);
      p.aimPoint.copy(_aim);
    } else if (input.touch && mv.x) {
      p.aimPoint.set(p.pos.x + Math.sign(mv.x) * 6, 1.35, p.pos.z);
    }
    g.aimHit = null;
    p.root.visible = true;
    if (p.wpn) p.wpn.group.visible = true;
  }

  // ---- weapons
  weaponLogic(dt, active && !g.won);
  const aimPose = g.mode === '2d' ? !sprint || g.firingT > 0 : aimingIn;
  p.update(dt, { aiming: aimPose && p.alive, sprint, mode: g.mode, firing: g.firingT > 0 });

  // ---- flashlight
  const flashOn = g.lightOn && p.alive;
  const fdir = new THREE.Vector3();
  if (p.wpn && !p.wpn.melee) {
    p.barrelDir(fdir);
    const mpos = p.muzzle(_v).addScaledVector(fdir, -0.12);
    mpos.y -= 0.03;
    flash.position.copy(mpos);
  } else {
    const chest = p.bones.spine_03.getWorldPosition(_v);
    fdir.copy(p.aimPoint).sub(chest).normalize();
    flash.position.copy(chest).addScaledVector(fdir, 0.25);
  }
  if (g.mode === '2d') { fdir.z *= 0.3; fdir.normalize(); }
  flash.target.position.copy(flash.position).addScaledVector(fdir, 6);
  // the eye adapts: a body right in the beam does not burn out to white
  let nearZ = 9;
  for (const z of g.zombies.list) {
    if (z.state === 'dead') continue;
    _w.set(z.pos.x - flash.position.x, 0, z.pos.z - flash.position.z);
    const d = _w.length();
    if (d < nearZ && _w.dot(fdir) > d * 0.5) nearZ = d;
  }
  flash.intensity = flashOn ? 42 * THREE.MathUtils.clamp((nearZ - 0.3) / 2.4, 0.42, 1) : 0;
  bounce.position.set(p.pos.x, 2.0, p.pos.z + (g.mode === '2d' ? 0.6 : 0));
  bounce.intensity = flashOn ? 1.2 : 0.4;
  fill2d.intensity = g.mode === '2d' ? 0.85 : 0;
  fill2d.position.set(p.pos.x - 2, 2.6, g.laneZ + 6);
  fill2d.target.position.set(p.pos.x, 1, g.laneZ);
  renderer.toneMappingExposure = g.mode === '2d' ? 1.4 : 1.2;

  // ---- zombies
  const flatDir = fdir.clone().setY(0).normalize();
  g.zombies.update(dt, p, { mode2D: g.mode === '2d', cutZ: g.cutZ, flashOn, flashDir: flatDir });
  for (const u of g.gibs) u.uTime.value = g.zombies.time;
  // stumps pump blood
  for (const z of g.zombies.list) {
    if (!z.stumps) continue;
    for (const s of z.stumps) {
      if (s.t > 6) continue;
      const bone = z.bones[LIMB_BONES[s.limb][s.level] ?? LIMB_BONES[s.limb][1]];
      const pos = bone.getWorldPosition(new THREE.Vector3());
      const dir = pos.clone().sub(bone.parent.getWorldPosition(_w)).normalize();
      const k = (1 - s.t / 6) * (0.55 + 0.45 * Math.sin(g.time * 9 + s.limb));
      g.fx.spurt(pos, dir, k * (z.state === 'dead' ? 0.6 : 1));
    }
  }
  // bloaters bursting
  if (g.explosions.length) {
    const list = g.explosions;
    g.explosions = [];
    for (const z of list) burstBloater(z);
  }

  // ---- world, effects
  g.world.update(dt, p.pos, { laneZ: g.laneZ, cutZ: g.cutZ });
  g.fx.update(dt, camera, p.pos);
  const near = g.world.pool[0];
  const hum = near && near.intensity > 0 ? THREE.MathUtils.clamp(1 - near.position.distanceTo(p.pos) / 5, 0, 1) : 0;
  const right = g.mode === '3d' ? new THREE.Vector3(-Math.cos(tp.yaw), 0, Math.sin(tp.yaw)) : new THREE.Vector3(1, 0, 0);
  audio.setListener(g.mode === '3d' ? camera.position : p.pos, right);
  audio.update(dt, { hum, saw: w.fuel ? { rev: g.sawRev } : null });

  if (p.alive && !g.won) {
    pickups();
    triggers();
    objectives(dt);
  }
  if (p.alive && p.hp < 30) {
    g.heartT -= dt;
    if (g.heartT <= 0) { g.heartT = 0.85; audio.play('heartbeat'); }
  }
  hud(dt, active);
}

function burstBloater(z) {
  const g = G;
  const c = z.bones.spine_02.getWorldPosition(new THREE.Vector3());
  g.fx.burst(c, UPV.clone(), 2.4, { bone: 0.12 });
  audio.play('explode', c);
  audio.play('splat', c);
  z.uniforms.uFat.value = 0.35;
  g.zombies.sever(z, LIMB.armL, 2, new THREE.Vector3(-1, 0.5, 0));
  g.zombies.sever(z, LIMB.armR, 2, new THREE.Vector3(1, 0.5, 0));
  for (const o of g.zombies.list) {
    if (o === z || o.state === 'dead') continue;
    const d = o.pos.distanceTo(z.pos);
    if (d > 3) continue;
    o.hp -= 150 * (1 - d / 3);
    o.vel.add(o.pos.clone().sub(z.pos).setY(0).normalize().multiplyScalar(4 * (1 - d / 3)));
    if (o.hp <= 0) g.zombies.kill(o);
    else if (!o.type.brute && !o.crawling) g.zombies.knockDown(o);
  }
  const pd = g.player.pos.distanceTo(z.pos);
  if (pd < 3) damagePlayer(45 * (1 - pd / 3), g.player.pos.clone().sub(z.pos).setY(0).normalize().multiplyScalar(5));
  shake(pd < 8 ? 0.6 : 0.2);
}

function pickups() {
  const g = G;
  const p = g.player;
  for (const pk of g.world.pickups) {
    if (pk.taken) continue;
    const dx = pk.pos.x - p.pos.x;
    const dz = pk.pos.z - p.pos.z;
    if (dx * dx + dz * dz > 0.85 * 0.85) continue;
    if (pk.kind === 'medkit') {
      if (save.medkits >= 3) {
        if (p.hp >= 100) continue;
        p.hp = Math.min(100, p.hp + 50);
        toast('+50 salud', 1200);
        audio.play('heal');
      } else {
        save.medkits++;
        toast('Botiquín (H para usar)', 1400);
        audio.play('pickup');
      }
    } else if (pk.kind === 'ammo') {
      const parts = [];
      for (const id of g.slots) {
        if (!id) continue;
        const w = WEAPONS[id];
        if (!w.mag) continue;
        const add = id === p.weaponId ? Math.max(12, w.mag * 2) : Math.ceil(w.mag * 0.8);
        g.ammo[id].reserve += add;
        if (id === p.weaponId) parts.push(`+${add} ${w.fuel ? 'combustible' : 'balas'}`);
      }
      toast(parts[0] ?? 'Munición', 1200);
      audio.play('pickup');
    } else if (pk.kind === 'armor') {
      if (p.armor >= 100) continue;
      p.armor = 100;
      toast('Chaleco antibalas', 1200);
      audio.play('pickup');
    } else if (pk.kind === 'cash') {
      const m = 60 + Math.round(Math.random() * 12) * 10;
      g.stats.earned += m;
      feed('Dinero', m);
      audio.play('cash');
    } else if (pk.kind === 'keycard') {
      g.hasKey = true;
      g.world.setExitUnlocked(true);
      toast('¡Tarjeta de seguridad!\nVuelve a la salida', 3000);
      audio.play('beep');
    }
    g.world.removePickup(pk);
  }
}

function triggers() {
  const g = G;
  const p = g.player;
  for (const e of g.events) {
    if (e.done || e.x === undefined) continue;
    if (p.pos.x > e.x) fireEvent(e);
  }
  // exit
  const ex = g.world.exit;
  if (p.pos.distanceTo(ex.pos) < 1.4) {
    if (ex.unlocked) win();
    else if (g.time - g.exitMsgT > 3) {
      g.exitMsgT = g.time;
      const o = g.def.objective.type;
      toast(o === 'keycard' ? 'Salida bloqueada\nNecesitas la tarjeta' : o === 'boss' ? 'El Coloso guarda la salida' : o === 'clear' ? 'Quedan zombis en el ala' : 'Aguanta hasta que se abra', 2200, true);
      audio.play('empty', ex.pos);
    }
  }
}

function objectives(dt) {
  const g = G;
  const o = g.def.objective;
  let text = '';
  if (o.type === 'escape') text = `Llega a la salida · ${Math.max(0, Math.round(g.world.L - g.player.pos.x))} m`;
  else if (o.type === 'keycard') text = g.hasKey ? `Vuelve a la salida · ${Math.max(0, Math.round(g.world.L - g.player.pos.x))} m` : 'Encuentra la tarjeta de seguridad';
  else if (o.type === 'survive') {
    const alive = g.waveZombies.filter((z) => z.state !== 'dead').length;
    if (!g.world.exit.unlocked) {
      if (g.wave === 0 || (g.waveSpawning <= 0 && alive <= 1)) {
        if (g.wave >= o.waves) {
          if (alive === 0) { g.world.setExitUnlocked(true); toast('¡Has resistido!\nCorre a la salida', 3000); }
        } else {
          g.waveBreak -= dt;
          if (g.waveBreak <= 0) { g.waveBreak = 5; startWave(g.wave + 1); }
        }
      }
      text = g.wave === 0 ? 'Prepárate…' : `Oleada ${g.wave}/${o.waves} · quedan ${alive + Math.max(0, g.waveSpawning)}`;
    } else text = 'Salida abierta · ¡corre!';
  } else if (o.type === 'clear') {
    const left = g.zombies.list.filter((z) => z.state !== 'dead').length;
    const pending = g.events.some((e) => !e.done);
    if (!g.world.exit.unlocked && left === 0 && !pending) { g.world.setExitUnlocked(true); toast('¡Zona limpia!\nVe a la salida', 3000); }
    text = g.world.exit.unlocked ? 'Zona limpia · ve a la salida' : `Elimina a todos · quedan ${left}${pending ? '+' : ''}`;
  } else if (o.type === 'boss') {
    const b = g.bossZ;
    text = b && b.state !== 'dead' ? 'Derrota al Coloso' : 'Escapa por la salida';
    if (b && b.state !== 'dead' && (b.state !== 'idle' || b.pos.distanceTo(g.player.pos) < 16)) {
      $('#boss').hidden = false;
      $('#bar-boss').style.width = `${Math.max(0, (b.hp / b.maxHp) * 100)}%`;
    }
  }
  if (hud.cache.obj !== text) { hud.cache.obj = text; $('#objective').textContent = text; }
}

function win() {
  const g = G;
  if (g.won) return;
  g.won = true;
  g.world.exit.opening = true;
  audio.play('doorOpen', g.world.exit.pos);
  const reward = g.def.reward;
  g.stats.earned += reward;
  const st = g.stats;
  const earned = st.earned;
  finishLevel(true);
  save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, levelIndex + 2));
  const best = save.best[g.def.id] ?? {};
  save.best[g.def.id] = { kills: Math.max(best.kills ?? 0, st.kills), time: Math.min(best.time ?? 1e9, Math.round(g.time)) };
  persist();
  setTimeout(() => {
    if (G !== g) return;
    $('#win-name').textContent = `${g.def.name} · ${g.def.sub}`;
    const acc = st.shots ? Math.round((Math.min(st.hits, st.shots) / st.shots) * 100) : 0;
    const mm = Math.floor(g.time / 60);
    const ss = String(Math.floor(g.time % 60)).padStart(2, '0');
    $('#win-stats').innerHTML = [
      ['Zombis abatidos', st.kills], ['Disparos a la cabeza', st.heads], ['Miembros arrancados', st.limbs],
      ['Precisión', `${acc} %`], ['Tiempo', `${mm}:${ss}`], ['Recompensa del nivel', `${reward} $`], ['Total ganado', `${earned} $`],
    ].map(([k, v]) => `<li><span>${k}</span><b>${v}</b></li>`).join('');
    $('[data-action="next"]').hidden = levelIndex + 1 >= LEVELS.length;
    show('win');
  }, 1500);
}

// ------------------------------------------------------------------ HUD
function hud(dt, active) {
  const g = G;
  const p = g.player;
  const c = hud.cache;
  const set = (key, val, fn) => { if (c[key] !== val) { c[key] = val; fn(val); } };
  set('hp', Math.ceil(Math.max(0, p.hp)), (v) => { $('#num-hp').textContent = v; $('#bar-hp').style.width = `${v}%`; $('#damage').classList.toggle('low', v > 0 && v < 30); });
  set('armor', Math.ceil(p.armor), (v) => { $('#num-armor').textContent = v; $('#bar-armor').style.width = `${v}%`; $('#armor-row').style.opacity = v > 0 ? 1 : 0.35; });
  set('meds', save.medkits, (v) => { $('#num-meds').textContent = v; });
  set('money', save.money + g.stats.earned, (v) => { $('#money').textContent = v; });
  set('kills', g.stats.kills, (v) => { $('#kills').textContent = v; });
  const w = weapon();
  const st = g.ammo[p.weaponId];
  set('wid', p.weaponId, (id) => { $('#w-name').textContent = WEAPONS[id].name; $('#w-icon').src = iconOf(id); });
  const magTxt = w.mag ? `${st.mag}` : '∞';
  set('mag', magTxt, (v) => { $('#ammo-mag').textContent = v; });
  set('low', w.mag ? st.mag <= Math.ceil(w.mag * 0.25) : false, (v) => { $('#ammo-mag').classList.toggle('low', v); });
  set('res', w.mag ? `/ ${st.reserve}` : '', (v) => { $('#ammo-res').textContent = v; });
  const rl = g.reload ? Math.min(1, g.reload.t / g.reload.dur) : -1;
  set('rl', rl < 0 ? -1 : Math.round(rl * 20), (v) => { $('#reload-bar').classList.toggle('on', v >= 0); $('#reload-bar div').style.width = `${Math.max(0, v) * 5}%`; });
  // crosshair / reticle
  if (g.mode === '3d') {
    const spread = w.melee ? 0.02 : currentSpread(w);
    const gap = Math.round(4 + spread * (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    set('gap', gap, (v) => { $('#crosshair').style.setProperty('--g', `${v}px`); });
    set('enemy', !!g.aimHit, (v) => { $('#crosshair').classList.toggle('enemy', v); });
    const scoped = !!(w.zoom && tp.aim > 0.85 && input.aiming);
    set('scope', scoped, (v) => { $('#scope').classList.toggle('on', v); $('#crosshair').style.visibility = v ? 'hidden' : ''; });
  } else {
    set('scope', false, () => { $('#scope').classList.remove('on'); $('#crosshair').style.visibility = ''; });
    const sp = p.aimPoint.clone().project(camera);
    const r = $('#reticle');
    r.style.left = `${(sp.x * 0.5 + 0.5) * innerWidth}px`;
    r.style.top = `${(-sp.y * 0.5 + 0.5) * innerHeight}px`;
  }
  // interaction prompt
  let prompt = '';
  if (p.alive && !g.won) {
    const d = g.world.doorNear(p.pos, 1.7);
    if (d && !d.broken) prompt = `${input.touch ? '' : '<kbd>E</kbd>'}${d.target > 0.5 ? 'Cerrar puerta' : 'Abrir puerta'}`;
    else if (d && d.broken) prompt = 'Puerta destrozada';
  }
  set('prompt', prompt, (v) => { $('#prompt').hidden = !v || input.touch; $('#prompt').innerHTML = v; $('#tb-use').classList.toggle('ready', !!v); });
  set('lock', g.mode === '3d' && !input.touch && !input.locked && !input.lockFailed && active && p.alive, (v) => { $('#lockhint').hidden = !v; });
  void dt;
}
hud.cache = {};

function updateSlotsHud() {
  const g = G;
  const labels = ['1', '2', '3', '4'];
  $('#slots').innerHTML = g.slots.map((id, i) => (id ? `<div class="${i === g.slot ? 'on' : ''}" data-si="${i}">${labels[i]} ${WEAPONS[id].name.split(' ')[0]}</div>` : '')).join('');
}

// ------------------------------------------------------------------ menus
function objLabel(def) {
  const o = def.objective;
  return { escape: 'Escapa', keycard: 'Tarjeta de seguridad', survive: `Resiste ${o.waves} oleadas`, clear: 'Limpia la zona', boss: 'Jefe final' }[o.type];
}

function renderLevels() {
  $('#level-list').innerHTML = LEVELS.map((d, i) => {
    const locked = i >= save.unlocked;
    const best = save.best[d.id];
    return `<div class="card ${locked ? 'locked' : ''}">
      <div class="meta">Nivel ${i + 1} · ${objLabel(d)}</div>
      <h3>${d.name}</h3>
      <div class="meta">${d.sub}</div>
      <p>${locked ? 'Supera el nivel anterior para desbloquearlo.' : d.brief}</p>
      <div class="row"><span class="price">${d.reward} $</span>${best ? `<span class="meta">Récord: ${best.kills} bajas</span>` : ''}
      <button class="btn small" data-level="${i}" ${locked ? 'disabled' : ''}>${locked ? 'BLOQUEADO' : 'JUGAR'}</button></div>
    </div>`;
  }).join('');
}

function renderBrief(i) {
  const d = LEVELS[i];
  levelIndex = i;
  $('#brief-sub').textContent = `NIVEL ${i + 1} · ${d.sub}`;
  $('#brief-name').textContent = d.name;
  $('#brief-text').textContent = d.brief;
  $('#brief-obj').textContent = `Objetivo: ${objectiveText(d)}`;
  chips('#brief-cam', [['3d', '3ª persona'], ['2d', '2D lateral']], save.settings.camera, (v) => { save.settings.camera = v; persist(); renderBrief(i); });
}

function chips(sel, options, current, onPick) {
  const el = $(sel);
  el.innerHTML = options.map(([v, label]) => `<button class="chip ${String(v) === String(current) ? 'on' : ''}" data-v="${v}">${label}</button>`).join('');
  el.onclick = (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    audio.play('ui');
    const opt = options.find(([v]) => String(v) === b.dataset.v);
    onPick(opt[0]);
  };
}

function statBars(w) {
  const dmg = Math.min(1, (w.dmg * (w.pellets ?? 1)) / 260);
  const rate = Math.min(1, (w.rpm ?? 60) / 900);
  const mag = w.mag ? Math.min(1, w.mag / 100) : 1;
  const gore = Math.min(1, w.gore.power / 6);
  const bar = (k, v, cls = '') => `<span>${k}</span><div class="${cls}"><i style="width:${Math.round(v * 100)}%"></i></div>`;
  return `<div class="bars">${bar('Daño', dmg)}${bar('Cadencia', rate)}${bar(w.fuel ? 'Combustible' : 'Cargador', mag)}${bar('Destrozo', gore, 'gore')}</div>`;
}

const ammoPack = (w) => (w.mag ? Math.max(w.mag * 2, 12) : 0);
const ammoPrice = (w) => (w.mag ? Math.max(40, Math.round((w.price * 0.05 + w.mag * 2) / 10) * 10) : 0);

function renderShop() {
  $$('.money-val').forEach((e) => { e.textContent = save.money; });
  const lo = save.loadout;
  const slot = (label, id, key) => `<div class="slot" data-slot="${key}">${label}<b>${id ? WEAPONS[id].name : '—'}</b></div>`;
  const med = $('[data-action="buy-med"]');
  med.textContent = `Botiquín · 150 $ (${save.medkits}/3)`;
  med.disabled = save.money < 150 || save.medkits >= 3;
  const arm = $('[data-action="buy-armor"]');
  arm.textContent = save.armor >= 100 ? 'Chaleco · equipado' : `Chaleco · 250 $${save.armor > 0 ? ` (${Math.round(save.armor)}%)` : ''}`;
  arm.disabled = save.money < 250 || save.armor >= 100;
  $('#loadout').innerHTML = slot('1 · Secundaria', lo.side, 'side') + slot('2 · Principal', lo.main1, 'main1') + slot('3 · Principal', lo.main2, 'main2') + slot('4 · Cuerpo a cuerpo', lo.melee, 'melee');
  $('#shop-list').innerHTML = ORDER.map((id) => {
    const w = WEAPONS[id];
    const owned = save.owned.includes(id);
    const equipped = Object.values(lo).includes(id);
    let buttons = '';
    if (!owned) buttons = `<button class="btn small" data-buy="${id}" ${save.money < w.price ? 'disabled' : ''}>COMPRAR</button>`;
    else {
      if (w.slot === 'main') buttons += `<button class="btn small" data-equip="${id}" data-to="main1">RANURA 2</button><button class="btn small" data-equip="${id}" data-to="main2">RANURA 3</button>`;
      else if (!equipped) buttons += `<button class="btn small" data-equip="${id}" data-to="${w.slot === 'side' ? 'side' : 'melee'}">EQUIPAR</button>`;
      if (w.mag) buttons += `<button class="btn small" data-ammo="${id}" ${save.money < ammoPrice(w) ? 'disabled' : ''}>+${ammoPack(w)} · ${ammoPrice(w)} $</button>`;
    }
    const reserve = owned && w.mag ? `<span class="meta">Reserva: ${save.reserve[id] ?? 0}</span>` : '';
    return `<div class="card">
      <img src="${iconOf(id)}" alt="" />
      <div class="meta">${CAT_LABEL[w.cat]}${equipped ? ' · EQUIPADA' : ''}</div>
      <h3>${w.name}</h3>
      <p>${w.desc}</p>
      ${statBars(w)}
      <div class="row"><span class="price ${owned ? 'owned' : ''}">${owned ? 'En propiedad' : `${w.price} $`}</span>${reserve}${buttons}</div>
    </div>`;
  }).join('');
}

$('#shop').addEventListener('click', (e) => {
  const b = e.target.closest('button, .slot');
  if (!b) return;
  if (b.dataset.buy) {
    const w = WEAPONS[b.dataset.buy];
    if (save.money < w.price) return;
    save.money -= w.price;
    save.owned.push(b.dataset.buy);
    if (w.mag) save.reserve[b.dataset.buy] = w.mag * 4;
    const lo = save.loadout;
    if (w.slot === 'main' && !lo.main1) lo.main1 = b.dataset.buy;
    else if (w.slot === 'main' && !lo.main2) lo.main2 = b.dataset.buy;
    else if (w.slot === 'melee' && !lo.melee) lo.melee = b.dataset.buy;
    audio.play('cash');
  } else if (b.dataset.equip) {
    const lo = save.loadout;
    const id = b.dataset.equip;
    const to = b.dataset.to;
    for (const k of Object.keys(lo)) if (lo[k] === id && k !== to) lo[k] = null;
    lo[to] = id;
    if (!lo.side) lo.side = 'p9';
    audio.play('ui');
  } else if (b.dataset.ammo) {
    const w = WEAPONS[b.dataset.ammo];
    if (save.money < ammoPrice(w)) return;
    save.money -= ammoPrice(w);
    save.reserve[b.dataset.ammo] = (save.reserve[b.dataset.ammo] ?? 0) + ammoPack(w);
    audio.play('pickup');
  } else if (b.dataset.slot && b.dataset.slot !== 'side') {
    save.loadout[b.dataset.slot] = null;
    audio.play('ui');
  } else return;
  persist();
  renderShop();
});

function renderCharacter() {
  chips('#ch-kind', [['m', 'Hombre'], ['f', 'Mujer']], save.settings.kind, (v) => { save.settings.kind = v; persist(); renderCharacter(); });
  chips('#ch-outfit', Object.entries(OUTFITS).map(([k, o]) => [k, o.label]), save.settings.outfit, (v) => { save.settings.outfit = v; persist(); renderCharacter(); });
}

function renderSettings() {
  const s = save.settings;
  chips('#set-cam', [['3d', '3ª persona'], ['2d', '2D lateral']], s.camera, (v) => {
    s.camera = v;
    persist();
    if (G && !G.menu) setMode(v, true);
    renderSettings();
  });
  chips('#set-quality', Object.entries(QUALITY).map(([k, q]) => [k, q.label]), s.quality, (v) => { s.quality = v; persist(); applyQuality(); renderSettings(); });
  chips('#set-gore', Object.entries(GORE).map(([k, l]) => [k, l]), s.gore, (v) => { s.gore = Number(v); persist(); if (G?.fx) G.fx.gore = s.gore; renderSettings(); });
  $('#set-sens').value = s.sens;
  $('#set-vol').value = s.volume;
}
$('#set-sens').addEventListener('input', (e) => { save.settings.sens = Number(e.target.value); input.sensitivity = save.settings.sens; persist(); });
$('#set-vol').addEventListener('input', (e) => { save.settings.volume = Number(e.target.value); audio.setVolume(save.settings.volume); persist(); });

function toTitle() {
  if (!G || !G.menu) buildMenu();
  show('title');
}

document.addEventListener('click', (e) => {
  const lv = e.target.closest('[data-level]');
  if (lv && !lv.disabled) { audio.unlock(); renderBrief(Number(lv.dataset.level)); show('brief'); return; }
  const b = e.target.closest('[data-action]');
  if (!b) return;
  audio.unlock();
  audio.play('ui');
  const a = b.dataset.action;
  switch (a) {
    case 'levels': renderLevels(); show('levels'); break;
    case 'shop': returnTo = 'title'; renderShop(); show('shop'); break;
    case 'shop-from-brief': returnTo = 'brief'; renderShop(); show('shop'); break;
    case 'shop-from-end': returnTo = ui; renderShop(); show('shop'); break;
    case 'back-shop': if (returnTo === 'brief') renderBrief(levelIndex); show(returnTo); break;
    case 'buy-med':
      if (save.money >= 150 && save.medkits < 3) { save.money -= 150; save.medkits++; audio.play('cash'); persist(); }
      renderShop();
      break;
    case 'buy-armor':
      if (save.money >= 250 && save.armor < 100) { save.money -= 250; save.armor = 100; audio.play('cash'); persist(); }
      renderShop();
      break;
    case 'character': renderCharacter(); show('character'); break;
    case 'settings': returnTo = ui; renderSettings(); show('settings'); break;
    case 'back-settings': show(returnTo === 'pause' ? 'pause' : 'title'); break;
    case 'back': show('title'); break;
    case 'go':
      startLevel(levelIndex).then(() => { if (!input.touch && G.mode === '3d') input.requestLock(); });
      break;
    case 'resume': resume(); break;
    case 'toggle-cam': setMode(G.mode === '3d' ? '2d' : '3d', true); resume(); break;
    case 'retry': if (G && !G.menu && ui === 'pause') finishLevel(false); renderBrief(levelIndex); startLevel(levelIndex); break;
    case 'next': renderBrief(Math.min(LEVELS.length - 1, levelIndex + 1)); show('brief'); teardown(); buildMenu(); break;
    case 'quit': if (G && !G.menu && ui === 'pause') finishLevel(false); audio.resume(); toTitle(); break;
    default: break;
  }
});

$('#btn-cam').addEventListener('click', (e) => {
  e.stopPropagation();
  if (G && !G.menu && ui === 'play') setMode(G.mode === '3d' ? '2d' : '3d');
});
$('#btn-pause').addEventListener('click', (e) => { e.stopPropagation(); pause(); });
$('#slots').addEventListener('pointerdown', (e) => {
  const d = e.target.closest('[data-si]');
  if (!d || !G || G.menu || ui !== 'play') return;
  e.stopPropagation();
  switchTo(Number(d.dataset.si));
});

if (native) {
  StatusBar.hide().catch(() => {});
  App.addListener('backButton', () => {
    if (ui === 'play') pause();
    else if (ui === 'pause') resume();
    else if (ui !== 'title' && ui !== 'loading') toTitle();
  });
}

// ------------------------------------------------------------------ loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
  last = now;
  if (!G) return;
  if (G.menu) updateMenu(dt);
  else if (['play', 'dead', 'win'].includes(ui)) update(dt, ui === 'play');
  if (window.__game?.debugCam) window.__game.debugCam(camera);
  renderer.render(scene, camera);
}

async function boot() {
  resize();
  applyQuality();
  try {
    await loadAssets();
  } catch (err) {
    $('#load-text').textContent = `Error al cargar: ${err.message ?? err}`;
    throw err;
  }
  buildMenu();
  try { await renderer.compileAsync(scene, camera); } catch { /* compiled lazily */ }
  show('title');
  requestAnimationFrame(frame);
}
boot();

// debug handle for automated tests
window.__game = { get G() { return G; }, startLevel, setMode: (m) => setMode(m), save: () => save, input, tp, side, camera, scene, THREE };
