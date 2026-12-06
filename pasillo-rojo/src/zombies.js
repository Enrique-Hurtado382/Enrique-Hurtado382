// Zombies: types, looks, senses and pathing (corridor ⇄ rooms through doors),
// natural motion layered on the animation clips (shamble, limp, lolling head,
// spasms, reaching arms, hit reactions), and damage by body part with wounds,
// amputations, knock-downs and crawling.
import * as THREE from 'three';
import { LIMB, LIMB_BONES, worldToBind, bindToWorld, MAXW } from './bodies.js';
import { rotateBoneWorld, solveArm, UP, PoseCache } from './ik.js';

const SKINS = ['#b9c2ad', '#a9b4a6', '#c4bfae', '#9fae9c', '#b4b0a4', '#a3a8ac'];
const CLOTH_A = ['#6b6e5a', '#6a2e2e', '#33465e', '#8a7a50', '#2f2f33', '#6a5040', '#4a5a3a', '#5a2a40', '#3d2f4a', '#2e5a5a'];
const CLOTH_B = ['#2c3a52', '#3a3530', '#2b2b2b', '#4a4436', '#3d4a5a', '#24262a'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.random() * (b - a);

export const TYPES = {
  walker: { name: 'Errante', hp: 110, speed: [0.5, 0.85], body: 'mf', outfit: 'civilian', dmg: 14, reward: 25, arms: 'mix' },
  patient: { name: 'Paciente', hp: 100, speed: [0.45, 0.8], body: 'mf', outfit: 'gown', clothA: ['#8fb2b0', '#a7c0c4', '#c9d2c8'], skin: ['#c8ccc0', '#bfc6c2'], dmg: 13, reward: 25, arms: 'mix' },
  runner: { name: 'Rabioso', hp: 85, speed: [3.4, 4.3], run: true, body: 'mf', outfit: 'civilian', eyes: '#ff3020', eyeGlow: 1.2, decay: 0.95, dmg: 10, reward: 40, arms: 'reach' },
  crawler: { name: 'Rastrero', hp: 70, speed: [0.6, 0.85], body: 'mf', outfit: 'civilian', crawl: true, decay: 0.9, dmg: 12, reward: 30 },
  bloater: { name: 'Hinchado', hp: 280, speed: [0.4, 0.55], body: 'm', outfit: 'bloat', fat: 1, skin: ['#b6b98a'], decay: 1, dmg: 20, reward: 70, explode: true, arms: 'limp', scale: [1.02, 1.08] },
  screamer: { name: 'Chillona', hp: 90, speed: [1.1, 1.4], body: 'f', hair: true, outfit: 'dress', clothA: ['#cfcabd', '#b8b4ae'], skin: ['#c8cbc4'], eyes: '#e8f0ff', eyeGlow: 1.0, dmg: 11, reward: 60, scream: true, arms: 'limp' },
  riot: { name: 'Antidisturbios', hp: 170, speed: [0.55, 0.85], body: 'm', outfit: 'riot', clothA: ['#1c2433'], dmg: 16, reward: 60, helmet: 'riot', vest: true, arms: 'mix' },
  prisoner: { name: 'Recluso', hp: 115, speed: [0.6, 1.0], body: 'm', outfit: 'prisoner', clothA: ['#c4561a', '#b85a20'], dmg: 15, reward: 30, arms: 'mix' },
  hazmat: { name: 'Contaminado', hp: 130, speed: [0.55, 0.9], body: 'mf', outfit: 'hazmat', clothA: ['#b8a020', '#c9b23a'], dmg: 14, reward: 45, mask: true, arms: 'reach' },
  burnt: { name: 'Calcinado', hp: 100, speed: [1.4, 1.9], body: 'm', outfit: 'burnt', eyes: '#ffb040', eyeGlow: 1.5, decay: 1, dmg: 15, reward: 45, arms: 'reach' },
  soldier: { name: 'Soldado', hp: 190, speed: [0.7, 1.1], body: 'm', outfit: 'soldier', clothA: ['#4a5234'], clothB: ['#2f3324'], dmg: 18, reward: 70, helmet: 'army', vest: true, arms: 'mix' },
  brute: { name: 'El Coloso', hp: 2600, speed: [1.0, 1.1], body: 'm', outfit: 'brute', clothB: ['#2a2622'], skin: ['#9c9a8e'], dmg: 45, reward: 1500, scale: [1.42, 1.42], brute: true, decay: 0.8, arms: 'limp' },
};

// hit capsules in bind space: [boneStart, boneEnd | offset, radius, part, limb, level]
function capsuleDefs(lm, fat) {
  const P = lm.pos;
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const t = fat ? 1.55 : 1;
  const list = [
    { bone: 'Head', a: lm.headCenter.clone().add(v(0, -0.02, 0)), b: lm.headCenter.clone().add(v(0, 0.03, 0)), r: lm.headY > 1.58 ? 0.105 : 0.098, part: 'head', limb: LIMB.head, level: 1 },
    { bone: 'neck_01', a: P.neck_01.clone(), b: P.Head.clone(), r: 0.06, part: 'neck', limb: LIMB.head, level: 1 },
    { bone: 'spine_03', a: P.spine_02.clone().add(v(0, 0.02, 0.0)), b: P.neck_01.clone().add(v(0, -0.06, 0.02)), r: 0.155 * Math.min(t, 1.25), part: 'torso' },
    { bone: 'spine_01', a: P.pelvis.clone().add(v(0, -0.02, 0.01)), b: P.spine_02.clone(), r: 0.15 * t, part: 'torso' },
  ];
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const arm = s === 'l' ? LIMB.armL : LIMB.armR;
    const leg = s === 'l' ? LIMB.legL : LIMB.legR;
    list.push(
      { bone: `upperarm_${s}`, a: P[`upperarm_${s}`].clone(), b: P[`lowerarm_${s}`].clone(), r: 0.055 * (fat ? 1.3 : 1), part: 'arm', limb: arm, level: 2 },
      { bone: `lowerarm_${s}`, a: P[`lowerarm_${s}`].clone(), b: P[`hand_${s}`].clone().add(v(sx * 0.15, 0, 0)), r: 0.045, part: 'arm', limb: arm, level: 1 },
      { bone: `thigh_${s}`, a: P[`thigh_${s}`].clone(), b: P[`calf_${s}`].clone(), r: 0.085 * (fat ? 1.3 : 1), part: 'leg', limb: leg, level: 2 },
      { bone: `calf_${s}`, a: P[`calf_${s}`].clone(), b: P[`foot_${s}`].clone().add(v(0, -0.03, 0.06)), r: 0.06, part: 'leg', limb: leg, level: 1 },
    );
  }
  return list;
}

/** Ray vs capsule: returns [tEnter, tExit] or null. */
function rayCapsule(ro, rd, a, b, r) {
  const bax = b.x - a.x; const bay = b.y - a.y; const baz = b.z - a.z;
  const oax = ro.x - a.x; const oay = ro.y - a.y; const oaz = ro.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz;
  const bard = bax * rd.x + bay * rd.y + baz * rd.z;
  const baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = rd.x * oax + rd.y * oay + rd.z * oaz;
  const oaoa = oax * oax + oay * oay + oaz * oaz;
  const A = baba - bard * bard;
  const B = baba * rdoa - baoa * bard;
  const C = baba * oaoa - baoa * baoa - r * r * baba;
  let h = B * B - A * C;
  let tIn = null;
  let tOut = null;
  if (h >= 0 && Math.abs(A) > 1e-9) {
    const sq = Math.sqrt(h);
    const t1 = (-B - sq) / A;
    const t2 = (-B + sq) / A;
    const y1 = baoa + t1 * bard;
    const y2 = baoa + t2 * bard;
    if (y1 > 0 && y1 < baba) tIn = t1;
    if (y2 > 0 && y2 < baba) tOut = t2;
  }
  // end caps (spheres)
  for (const c of [a, b]) {
    const ocx = ro.x - c.x; const ocy = ro.y - c.y; const ocz = ro.z - c.z;
    const bb = rd.x * ocx + rd.y * ocy + rd.z * ocz;
    const cc = ocx * ocx + ocy * ocy + ocz * ocz - r * r;
    h = bb * bb - cc;
    if (h < 0) continue;
    const sq = Math.sqrt(h);
    const t1 = -bb - sq;
    const t2 = -bb + sq;
    if (tIn === null || t1 < tIn) tIn = t1;
    if (tOut === null || t2 > tOut) tOut = t2;
  }
  if (tIn === null || tOut === null || tOut < 0) return null;
  return [tIn, tOut];
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

export class Zombies {
  constructor(scene, kit, clips, world, hooks) {
    this.scene = scene;
    this.kit = kit;
    this.clips = Object.fromEntries(clips.map((c) => [c.name, c]));
    this.world = world;
    this.hooks = hooks;
    this.list = [];
    this.time = 0;
    this.mode2D = false;
    this.caps = { m: capsuleDefs(kit.lm.m, false), f: capsuleDefs(kit.lm.f, false), mFat: capsuleDefs(kit.lm.m, true) };
    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.4, depthWrite: false }),
    );
    this.shot = null;
    // finger pose of a clenched fist, to bend zombie hands into claws
    this.fist = [];
    const fistClip = this.clips.Punch_Cross ?? this.clips.Punch_Jab;
    for (const tr of fistClip?.tracks ?? []) {
      const m = tr.name.match(/^((index|middle|ring|pinky|thumb)_0[1-3]_[lr])\.quaternion$/);
      if (!m) continue;
      const i = Math.floor(tr.times.length * 0.45);
      this.fist.push({ bone: m[1], q: new THREE.Quaternion().fromArray(tr.values, i * 4), thumb: m[2] === 'thumb' });
    }
  }

  // ---------------------------------------------------------------- creation
  create(typeName, pos, opts = {}) {
    const type = TYPES[typeName] ?? TYPES.walker;
    const female = type.body === 'f' || (type.body === 'mf' && Math.random() < 0.42);
    const kind = female ? 'f' : 'm';
    const look = {
      outfit: type.outfit,
      skin: pick(type.skin ?? SKINS),
      clothA: pick(type.clothA ?? CLOTH_A),
      clothB: pick(type.clothB ?? CLOTH_B),
      decay: type.decay ?? rnd(0.45, 0.85),
      fat: type.fat ?? 0,
      eyes: type.eyes,
      eyeGlow: type.eyeGlow,
      hair: female && (type.hair || Math.random() < 0.75),
      hairColor: pick(['#1d1814', '#3a2a1e', '#5a4a3a', '#6e6a60', '#2a2a2a']),
      thin: type.brute || type.fat || type.vest ? 0 : rnd(0.006, 0.014),
      boots: { civilian: 0.008, riot: 0.014, hazmat: 0.012, office: 0.007, soldier: 0.014, prisoner: 0.008 }[type.outfit] ?? 0,
    };
    look.paintHair = !look.hair && !type.helmet && !type.mask && type.outfit !== 'burnt' && type.outfit !== 'hazmat' && Math.random() < 0.85;
    const body = this.kit.zombie(kind, look);
    const root = new THREE.Group();
    const model = body.model;
    root.add(model);
    const shadow = this.blob.clone();
    shadow.position.y = 0.02;
    root.add(shadow);
    const scale = type.scale ? rnd(...type.scale) : rnd(0.93, 1.07);
    model.scale.setScalar(scale);
    const mixer = new THREE.AnimationMixer(model);
    const pose = new PoseCache(model);
    const act = (name, once = false, ts = 1) => {
      const a = mixer.clipAction(this.clips[name]);
      if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      a.timeScale = ts;
      return a;
    };
    const speed = rnd(...type.speed);
    const z = {
      type, typeName, kind, body, root, model, mixer, pose, bones: body.bones, uniforms: body.uniforms, scale,
      caps: type.fat ? this.caps.mFat : this.caps[kind],
      actions: {
        idle: act('Idle_Loop', false, rnd(0.35, 0.6)),
        walk: act('Walk_Loop', false, speed / 1.45 * rnd(0.85, 1.0)),
        run: act(speed > 3 ? 'Sprint_Loop' : speed > 1.3 ? 'Jog_Fwd_Loop' : 'Walk_Loop', false, speed > 3 ? speed / 5.8 * 1.05 : speed > 1.3 ? speed / 3.4 : speed / 1.45),
        feed: act('Crouch_Idle_Loop', false, 0.7),
        attackA: act('Punch_Jab', true, 0.75),
        attackB: act('Punch_Cross', true, 0.7),
        hit: act('Hit_Chest', true, 1.1),
        hitHead: act('Hit_Head', true, 1.1),
        death: act('Death01', true, rnd(0.8, 1.05)),
      },
      current: null,
      pos: pos.clone().setY(0),
      y: 0,
      vy: 0,
      yaw: opts.yaw ?? Math.random() * Math.PI * 2,
      vel: new THREE.Vector3(),
      speed,
      state: opts.state ?? 'idle',
      hp: type.hp * (opts.boss ? 1 : 1),
      maxHp: type.hp,
      boss: !!opts.boss,
      cut: [0, 0, 0, 0, 0],
      limbDmg: [0, 0, 0, 0, 0],
      crawling: false,
      crawlT: 0,
      fallT: 0,
      stateT: 0,
      attackCd: 0,
      attackHit: false,
      senseT: Math.random() * 0.3,
      voiceT: rnd(1, 6),
      deadT: 0,
      seed: Math.random() * 100,
      limp: Math.random() < 0.45 ? (Math.random() < 0.5 ? 1 : -1) * rnd(0.3, 0.75) : 0,
      arms: type.arms === 'mix' ? pick(['reach', 'reach', 'limp', 'one']) : type.arms ?? 'reach',
      tilt: rnd(-0.35, 0.35),
      claw: rnd(0.25, 0.5),
      lean: rnd(0.12, 0.32),
      twitchT: rnd(1, 5),
      twitch: 0,
      twitchAxis: Math.random() < 0.5 ? 1 : -1,
      springs: { pitch: 0, vp: 0, roll: 0, vr: 0, head: 0, vh: 0 },
      woundN: 0,
      woundNext: 0,
      room: opts.room ?? null,
      lastSeen: null,
      laneJitter: rnd(-0.35, 0.35),
      armor: type.vest ? 1 : 0,
      helmet: null,
      screamed: false,
      jaw: 0,
      charge: null,
      lodSkip: false,
    };
    if (type.helmet) z.helmet = this.addHelmet(z, type.helmet);
    if (type.mask) this.addMask(z);
    if (type.crawl) this.startCrawl(z, true);
    if (opts.state === 'drop') { z.y = this.world.H - 0.2; z.vy = 0; }
    this.play(z, z.state === 'feeding' ? 'feed' : 'idle', 0);
    if (z.state === 'feeding') z.actions.feed.time = Math.random() * 2;
    root.position.copy(z.pos);
    root.rotation.y = z.yaw;
    this.scene.add(root);
    this.list.push(z);
    return z;
  }

  addHelmet(z, kind) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: kind === 'riot' ? '#14171c' : '#3d4530', roughness: 0.45, metalness: 0.3 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat);
    g.add(dome);
    if (kind === 'riot') {
      const visor = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 8, -Math.PI * 0.4, Math.PI * 0.8, Math.PI * 0.35, Math.PI * 0.3), new THREE.MeshStandardMaterial({ color: '#30383c', roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.45 }));
      visor.rotation.y = 0;
      g.add(visor);
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.attachToBone(z, 'Head', g, z.body.lm.headCenter.clone().add(new THREE.Vector3(0, 0.035, -0.005)));
    return g;
  }

  addMask(z) {
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: '#1a1c1a', roughness: 0.6 });
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), m);
    face.rotation.x = Math.PI / 2;
    const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 12), new THREE.MeshStandardMaterial({ color: '#4a4a3a', roughness: 0.5 }));
    filter.rotation.x = Math.PI / 2;
    filter.position.z = 0.07;
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.025, 12), new THREE.MeshStandardMaterial({ color: '#000', roughness: 0.05, metalness: 0.8 }));
    for (const x of [-0.035, 0.035]) { const l = lens.clone(); l.position.set(x, 0.04, 0.06); g.add(l); }
    g.add(face, filter);
    this.attachToBone(z, 'Head', g, z.body.lm.headCenter.clone().add(new THREE.Vector3(0, -0.04, 0.06)));
  }

  /** Attach an object to a bone given its bind-pose position. */
  attachToBone(z, boneName, obj, bindPos) {
    const bone = z.bones[boneName];
    const skinned = z.body.body;
    const idx = skinned.skeleton.bones.indexOf(bone);
    z.model.updateMatrixWorld(true);
    const world = bindToWorld(skinned, idx, bindPos);
    z.model.add(obj);
    obj.position.copy(z.model.worldToLocal(world.clone()));
    obj.updateMatrixWorld(true);
    bone.attach(obj);
  }

  play(z, name, fade = 0.3) {
    const next = z.actions[name];
    if (!next || z.current === next) return;
    next.reset().play();
    if (z.current) next.crossFadeFrom(z.current, fade, false);
    z.current = next;
  }

  remove(z) {
    this.scene.remove(z.root);
    z.mixer.stopAllAction();
    z.root.traverse((o) => { if (o.isMesh && o.material !== this.blob.material) o.material.dispose?.(); });
    this.list.splice(this.list.indexOf(z), 1);
  }

  alive() { return this.list.filter((z) => z.state !== 'dead'); }

  // ---------------------------------------------------------------- spawning helpers
  spawnAt(type, x, z, opts) {
    return this.create(type, new THREE.Vector3(x, 0, z), opts);
  }

  /** Noise (gunshots) alerts zombies; walls halve the radius. */
  noise(pos, radius) {
    for (const z of this.list) {
      if (z.state === 'dead') continue;
      const d = z.pos.distanceTo(pos);
      if (d > radius) continue;
      const sameSpace = this.world.spaceAt(z.pos.x, z.pos.z) === this.world.spaceAt(pos.x, pos.z);
      if (!sameSpace && d > radius * 0.5) continue;
      z.lastSeen = pos.clone();
      if (['idle', 'feeding', 'wander'].includes(z.state)) this.alert(z);
    }
  }

  alert(z) {
    if (z.state === 'dead' || z.state === 'chase') return;
    if (['idle', 'feeding', 'wander'].includes(z.state)) {
      z.state = 'chase';
      if (z.type.scream && !z.screamed) { z.state = 'scream'; z.stateT = 1.6; z.screamed = true; this.hooks.sound?.('scream', z.pos, z); }
      else if (Math.random() < 0.6) this.hooks.sound?.('notice', z.pos, z);
    }
  }

  // ---------------------------------------------------------------- crawling
  startCrawl(z, instant = false) {
    if (z.crawling) return;
    z.crawling = true;
    z.crawlT = instant ? 1 : 0;
    if (!z.cut[LIMB.legL] && !z.cut[LIMB.legR] && z.type.crawl) {
      this.sever(z, LIMB.legL, Math.random() < 0.5 ? 1 : 2, null, true);
      this.sever(z, LIMB.legR, Math.random() < 0.5 ? 1 : 2, null, true);
    }
    z.mixer.stopAllAction();
    z.current = null;
    this.play(z, 'idle', 0);
    z.actions.idle.timeScale = 0.2;
    if (z.state !== 'dead' && !instant) { z.state = 'fall'; z.stateT = 0.7; }
  }

  // ---------------------------------------------------------------- shooting
  /** Nearest capsule hit by a ray. flat: in 2D, ignore depth differences. */
  raycast(ro, rd, maxDist, { flat = false, skip = null } = {}) {
    let best = null;
    const roF = ro.clone();
    for (const z of this.list) {
      if (skip && skip.has(z)) continue;
      // coarse cylinder test
      const dz = flat ? 0 : z.pos.z - ro.z;
      _v.set(z.pos.x - ro.x, 0, dz);
      const along = _v.x * rd.x + _v.z * rd.z;
      if (along < -1 || along > maxDist + 1) continue;
      const lat2 = _v.lengthSq() - along * along / Math.max(1e-6, rd.x * rd.x + rd.z * rd.z);
      if (lat2 > 1.6 * 1.6 * z.scale * z.scale) continue;
      const skinned = z.body.body;
      for (const c of z.caps) {
        if (c.limb !== undefined && z.cut[c.limb] && (c.level <= z.cut[c.limb] || c.limb === LIMB.head)) continue;
        const idx = c.idx ?? (c.idx = skinned.skeleton.bones.findIndex((b) => b.name === c.bone));
        const a = bindToWorld(skinned, idx, c.a, new THREE.Vector3());
        const b = bindToWorld(skinned, idx, c.b, new THREE.Vector3());
        const zOff = flat ? (a.z + b.z) / 2 - ro.z : 0;
        if (flat) { a.z -= zOff; b.z -= zOff; if (Math.abs(zOff) > 1.4) continue; }
        const r = c.r * z.scale * (c.part === 'head' && this.mode2D ? 1.15 : 1);
        const hit = rayCapsule(roF, rd, a, b, r);
        if (!hit) continue;
        const t = Math.max(0, hit[0]);
        if (t > maxDist) continue;
        if (!best || t < best.t) {
          const point = ro.clone().addScaledVector(rd, t);
          const exit = ro.clone().addScaledVector(rd, hit[1]);
          if (flat) { point.z += zOff; exit.z += zOff; }
          best = { z, cap: c, t, tExit: hit[1], point, exit, boneIndex: idx };
        }
      }
    }
    return best;
  }

  beginShot(weapon, from) {
    this.shot = { weapon, from: from.clone(), perZombie: new Map() };
  }

  /**
   * Applies one bullet / pellet hit. Returns info for effects.
   * hit from raycast(); dir = bullet direction; dist = distance travelled.
   */
  applyHit(hit, dir, dist, weapon, powerScale = 1) {
    const { z, cap } = hit;
    const g = weapon.gore;
    let mult = cap.part === 'head' ? 4 : cap.part === 'neck' ? 2.2 : cap.part === 'torso' ? 1 : cap.part === 'arm' ? 0.55 : 0.65;
    const power = g.power * powerScale;
    let deflect = false;
    if (cap.part === 'head' && z.helmet) {
      if (power < 2.2) { mult = 0.3; deflect = true; } else { this.knockHelmet(z, dir); }
    }
    if (cap.part === 'torso' && z.armor && power < 2.6) mult *= 0.45;
    let falloff = 1;
    if (weapon.pellets > 1) falloff = THREE.MathUtils.clamp(1.25 - dist / 14, 0.25, 1.15);
    else if (dist > 30) falloff = 0.85;
    const dmg = weapon.dmg * mult * falloff * (z.boss && cap.part === 'head' ? 0.6 : 1);
    const wasAlive = z.state !== 'dead';
    if (wasAlive) z.hp -= dmg;

    // wounds: entrance, and a bigger exit if the bullet goes through
    const near = THREE.MathUtils.clamp(1.4 - dist / 10, 0.6, 1.4);
    const rScale = weapon.pellets > 1 ? near : 1;
    if (!deflect) {
      const bindIn = worldToBind(z.body.body, hit.boneIndex, hit.point);
      this.addWound(z, bindIn, g.r * rScale * (cap.part === 'arm' || cap.part === 'leg' ? 0.8 : 1), g.d * rScale, g.hole * (rScale > 1.1 ? 1.2 : 0.8));
      const through = weapon.pen > 0 || power >= 3;
      if (through && (cap.part === 'torso' || cap.part === 'head' || power >= 3)) {
        const bindOut = worldToBind(z.body.body, hit.boneIndex, hit.exit);
        this.addWound(z, bindOut, g.r * 1.6 * rScale, g.d * 1.3 * rScale, Math.min(0.7, g.hole * 1.4 + 0.1));
      }
    }

    // reactions
    const sp = z.springs;
    const fwd = _v.set(Math.sin(z.yaw), 0, Math.cos(z.yaw));
    const right = _w.set(-Math.cos(z.yaw), 0, Math.sin(z.yaw));
    const f = dir.dot(fwd);
    const s = dir.dot(right);
    const k = Math.min(2.2, 0.35 + power * 0.25) * (z.type.brute ? 0.25 : 1);
    if (cap.part === 'head' || cap.part === 'neck') sp.vh += -f * k * 9;
    else { sp.vp += -f * k * 6; sp.vr += s * k * 6; }
    if (!z.type.brute) z.vel.addScaledVector(dir.clone().setY(0), weapon.knock * 0.6 * falloff * (z.crawling ? 0.3 : 1));

    // per-shot bookkeeping for amputations
    if (this.shot && cap.limb !== undefined && !deflect) {
      let rec = this.shot.perZombie.get(z);
      if (!rec) { rec = { limb: [0, 0, 0, 0, 0], level: [0, 0, 0, 0, 0], dir: dir.clone(), dmg: 0, head: false }; this.shot.perZombie.set(z, rec); }
      rec.limb[cap.limb] += dmg * power * 0.25 + power * 12;
      rec.level[cap.limb] = Math.max(rec.level[cap.limb], cap.level);
      rec.dmg += dmg;
      rec.part = cap.part;
      if (cap.part === 'head') rec.head = true;
    }
    if (this.shot) {
      let rec = this.shot.perZombie.get(z);
      if (!rec) { rec = { limb: [0, 0, 0, 0, 0], level: [0, 0, 0, 0, 0], dir: dir.clone(), dmg: 0, head: false }; this.shot.perZombie.set(z, rec); }
      rec.hits = (rec.hits ?? 0) + 1;
      rec.wasAlive = rec.wasAlive ?? wasAlive;
      rec.lastPoint = hit.point.clone();
    }
    return { dmg, deflect, part: cap.part, z, killed: wasAlive && z.hp <= 0 };
  }

  /** Resolves amputations, knock-downs and deaths for the whole shot. */
  endShot(weapon) {
    const shot = this.shot;
    this.shot = null;
    if (!shot) return [];
    const events = [];
    const power = weapon.gore.power;
    for (const [z, rec] of shot.perZombie) {
      // amputations
      for (let limb = 0; limb < 5; limb++) {
        const amount = rec.limb[limb];
        if (!amount || z.cut[limb]) continue;
        z.limbDmg[limb] += amount;
        const tough = limb === LIMB.head ? 150 : limb >= LIMB.legL ? 120 : 95;
        const t = tough * (z.type.brute ? 4 : 1);
        const instant = amount >= t && power >= (limb === LIMB.head ? 3 : 2.4);
        const chewed = z.limbDmg[limb] >= t * 2.4 && power >= 0.9;
        if (instant || chewed) {
          const explode = limb === LIMB.head && (power >= 3.8 || amount > t * 1.6) && rec.part === 'head';
          this.sever(z, limb, rec.level[limb] || 1, rec.dir, false, explode);
          events.push({ type: explode ? 'headExplode' : 'sever', z, limb });
          if (limb === LIMB.head && z.state !== 'dead') z.hp = 0;
        }
      }
      // death or reaction
      if (z.state !== 'dead' && z.hp <= 0) {
        this.kill(z, rec);
        events.push({ type: 'kill', z, head: rec.head, rec });
      } else if (z.state !== 'dead') {
        const heavy = rec.dmg > 60 && weapon.knock >= 2.4 && !z.type.brute && !z.crawling;
        if (heavy && Math.random() < 0.75) this.knockDown(z);
        else if (rec.dmg > 25 && !z.crawling && !['down', 'getup', 'attack'].includes(z.state) && !z.type.brute) {
          z.state = 'stagger';
          z.stateT = 0.25 + Math.min(0.5, rec.dmg / 200);
          this.play(z, rec.head ? 'hitHead' : 'hit', 0.06);
        }
        if (['idle', 'feeding', 'wander'].includes(z.state)) { z.lastSeen = shot.from.clone(); this.alert(z); }
        if ((z.cut[LIMB.legL] || z.cut[LIMB.legR]) && !z.crawling) this.startCrawl(z);
      }
    }
    return events;
  }

  addWound(z, bind, r, depth, hole) {
    const u = z.uniforms;
    // grow an existing wound if the new one lands on it
    for (let i = 0; i < z.woundN; i++) {
      const a = u.uWA.value[i];
      const d = Math.hypot(a.x - bind.x, a.y - bind.y, a.z - bind.z);
      if (d < Math.max(a.w, r) * 0.7) {
        const nr = Math.min(0.16, Math.sqrt(a.w * a.w + r * r) * 1.04);
        a.x = (a.x * a.w + bind.x * r) / (a.w + r);
        a.y = (a.y * a.w + bind.y * r) / (a.w + r);
        a.z = (a.z * a.w + bind.z * r) / (a.w + r);
        a.w = nr;
        const b = u.uWB.value[i];
        b.x = Math.min(0.06, b.x + depth * 0.6);
        b.y = Math.min(0.75, Math.max(b.y, hole) + hole * 0.25);
        return;
      }
    }
    const i = z.woundN < MAXW ? z.woundN++ : (z.woundNext = (z.woundNext + 1) % MAXW);
    u.uWA.value[i].set(bind.x, bind.y, bind.z, r);
    u.uWB.value[i].set(depth, hole, u.uTime.value, Math.random() * 50);
    u.uWN.value = z.woundN;
  }

  knockHelmet(z, dir) {
    if (!z.helmet) return;
    const h = z.helmet;
    z.helmet = null;
    h.updateMatrixWorld(true);
    const wp = h.getWorldPosition(new THREE.Vector3());
    const wq = h.getWorldQuaternion(new THREE.Quaternion());
    h.removeFromParent();
    this.hooks.debris?.(h, wp, wq, dir.clone().multiplyScalar(4).add(new THREE.Vector3(0, 2.5, 0)));
  }

  /** Cuts a limb off: hides it on the body and throws the piece. */
  sever(z, limb, level, dir, silent = false, explode = false) {
    if (z.cut[limb] && z.cut[limb] >= level) return;
    const boneName = LIMB_BONES[limb][level] ?? LIMB_BONES[limb][1];
    const bone = z.bones[boneName];
    z.model.updateMatrixWorld(true);
    const center = bone.getWorldPosition(new THREE.Vector3());
    if (limb === LIMB.head) center.y += 0.1 * z.scale;
    else {
      const child = bone.children.find((c) => c.isBone);
      if (child) center.lerp(child.getWorldPosition(new THREE.Vector3()), limb >= LIMB.legL && level === 2 ? 0.6 : 0.5);
    }
    if (!silent && !explode) {
      const gib = this.kit.gib(z, limb, level, center);
      this.hooks.gib?.(gib, center, dir ?? new THREE.Vector3(0, 1, 0), limb);
    }
    if (explode) this.hooks.headExplode?.(center, dir ?? new THREE.Vector3(0, 0, 1), z);
    z.cut[limb] = level;
    const cu = z.uniforms;
    if (limb === LIMB.head) cu.uCutA.value.x = 1;
    if (limb === LIMB.armL) cu.uCutA.value.y = level;
    if (limb === LIMB.armR) cu.uCutA.value.z = level;
    if (limb === LIMB.legL) cu.uCutB.value.x = level;
    if (limb === LIMB.legR) cu.uCutB.value.y = level;
    // stump wound
    const P = z.body.lm.pos;
    const stump = limb === LIMB.head ? P.neck_01.clone().lerp(P.Head, 0.5)
      : limb === LIMB.armL ? (level > 1 ? P.upperarm_l : P.lowerarm_l).clone()
        : limb === LIMB.armR ? (level > 1 ? P.upperarm_r : P.lowerarm_r).clone()
          : limb === LIMB.legL ? (level > 1 ? P.thigh_l.clone().add(new THREE.Vector3(0, -0.08, 0)) : P.calf_l).clone()
            : (level > 1 ? P.thigh_r.clone().add(new THREE.Vector3(0, -0.08, 0)) : P.calf_r).clone();
    this.addWound(z, stump, limb === LIMB.head ? 0.08 : 0.07, 0.01, 0);
    if (z.helmet && limb === LIMB.head) { z.helmet.removeFromParent(); z.helmet = null; }
    z.stumps = [...(z.stumps ?? []), { limb, level, t: 0 }];
    if (!silent) this.hooks.sound?.('sever', center);
  }

  applyCuts(z) {
    for (let limb = 0; limb < 5; limb++) {
      const lv = z.cut[limb];
      if (!lv) continue;
      const bone = z.bones[LIMB_BONES[limb][lv] ?? LIMB_BONES[limb][1]];
      bone.scale.setScalar(0.001);
    }
  }

  knockDown(z) {
    z.state = 'down';
    z.stateT = rnd(1.4, 2.6);
    this.play(z, 'death', 0.08);
    z.actions.death.timeScale = 1.25;
    this.hooks.sound?.('thud', z.pos);
  }

  kill(z, rec = null) {
    z.state = 'dead';
    z.deadT = 0;
    if (z.crawling) {
      z.actions.idle.timeScale = 0;
    } else if (z.current !== z.actions.death) {
      this.play(z, 'death', 0.1);
      z.actions.death.timeScale = rec?.head ? 1.35 : rnd(0.85, 1.1);
    } else {
      z.actions.death.timeScale = Math.abs(z.actions.death.timeScale);
    }
    z.uniforms.uDither.value = 1;
    this.hooks.onKill?.(z, rec);
    if (z.type.explode) this.hooks.explode?.(z);
  }

  // ---------------------------------------------------------------- per frame
  update(dt, player, ctx) {
    this.time += dt;
    const { mode2D, cutZ } = ctx;
    this.mode2D = mode2D;
    const pSpace = this.world.spaceAt(player.pos.x, player.pos.z);
    let corpses = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i];
      z.uniforms.uTime.value = this.time;
      // 2D cut-away: fade anything in front of the cut plane
      const fade = mode2D && z.pos.z > cutZ + 0.1 ? 0.3 : 1;
      z.uniforms.uDither.value += (fade - z.uniforms.uDither.value) * Math.min(1, dt * 8);
      if (z.state === 'dead') {
        corpses++;
        this.updateDead(z, dt, corpses);
        continue;
      }
      this.think(z, dt, player, pSpace, ctx);
    }
  }

  updateDead(z, dt, corpses) {
    z.deadT += dt;
    if (z.deadT < 4 || z.crawling) {
      z.vel.multiplyScalar(Math.exp(-dt * 4));
      z.pos.addScaledVector(z.vel, dt);
      this.world.collide(z.pos, 0.25);
      z.root.position.set(z.pos.x, z.y, z.pos.z);
      this.animate(z, dt);
      this.postPose(z, dt, null);
      z.model.updateMatrixWorld(true);
    }
    for (const s of z.stumps ?? []) s.t += dt;
    if (corpses > 18 && z.deadT > 6) this.remove(z);
  }

  think(z, dt, player, pSpace, ctx) {
    const W = this.world;
    z.stateT -= dt;
    z.attackCd -= dt;
    const toP = _v.copy(player.pos).sub(z.pos).setY(0);
    const dist = toP.length();
    const zSpace = W.spaceAt(z.pos.x, z.pos.z);

    // falling from a vent
    if (z.state === 'drop') {
      z.vy -= 9.8 * dt;
      z.y += z.vy * dt;
      if (z.y <= 0) { z.y = 0; z.state = 'getup'; z.stateT = 0.8; this.play(z, 'feed', 0.05); this.hooks.sound?.('thud', z.pos); }
      this.finishFrame(z, dt, dist);
      return;
    }

    // senses
    z.senseT -= dt;
    if (z.senseT <= 0 && player.alive) {
      z.senseT = 0.25;
      const range = (ctx.flashOn && ctx.flashDir && this.inFlashlight(z, player, ctx) ? 20 : 11) * (z.state === 'feeding' ? 0.5 : 1);
      const facing = Math.sin(z.yaw) * toP.x + Math.cos(z.yaw) * toP.z;
      if (dist < 3.2 || (dist < range && (facing > -0.3 * dist || z.state === 'chase'))) {
        const eye = new THREE.Vector3(z.pos.x, z.crawling ? 0.4 : 1.6, z.pos.z);
        const tgt = new THREE.Vector3(player.pos.x, 1.4, player.pos.z);
        if (W.clear(eye, tgt)) {
          z.lastSeen = player.pos.clone();
          z.seesPlayer = true;
          this.alert(z);
        } else z.seesPlayer = false;
      }
    }

    // voices
    z.voiceT -= dt;
    if (z.voiceT <= 0) {
      z.voiceT = z.state === 'chase' ? rnd(2.5, 6) : rnd(5, 12);
      if (dist < 24) this.hooks.sound?.(z.type.run && z.state === 'chase' ? 'shriek' : 'groan', z.pos, z);
    }

    let goal = null;
    let speed = 0;
    switch (z.state) {
      case 'idle':
      case 'feeding':
        if (!z.crawling) this.play(z, z.state === 'feeding' ? 'feed' : 'idle');
        break;
      case 'wander': {
        if (!z.wanderTo || z.pos.distanceTo(z.wanderTo) < 0.8 || z.stateT < -10) {
          z.wanderTo = new THREE.Vector3(THREE.MathUtils.clamp(z.pos.x + rnd(-5, 5), 1, W.L - 1), 0, z.pos.z + rnd(-1, 1));
          z.stateT = 0;
        }
        goal = z.wanderTo;
        speed = z.speed * (z.type.run ? 0.25 : 0.7);
        if (!z.crawling) this.play(z, 'walk');
        break;
      }
      case 'scream':
        speed = 0;
        z.jaw = 1;
        if (z.stateT <= 0) { z.state = 'chase'; this.hooks.screamCall?.(z); }
        break;
      case 'chase': {
        goal = this.route(z, zSpace, pSpace, player);
        speed = z.crawling ? z.speed : z.speed;
        if (!z.crawling) this.play(z, z.speed > 1.3 ? 'run' : 'walk');
        // brute charge
        if (z.type.brute && !z.charge && z.attackCd <= 0 && dist > 4 && dist < 13 && zSpace === pSpace && z.seesPlayer) {
          z.charge = { wind: 0.8, t: 1.6, dir: toP.clone().normalize() };
          this.hooks.sound?.('roar', z.pos, z);
        }
        const reach = (z.crawling ? 0.95 : z.type.brute ? 1.7 : 1.15) * (z.cut[LIMB.armL] && z.cut[LIMB.armR] ? 0.85 : 1);
        if (player.alive && dist < reach && z.attackCd <= 0 && zSpace === pSpace && !z.charge) {
          z.state = 'attack';
          z.attackHit = false;
          z.stateT = z.crawling ? 0.9 : 1.0;
          z.attackDur = z.stateT;
          if (!z.crawling) this.play(z, Math.random() < 0.5 ? 'attackA' : 'attackB', 0.12);
          this.hooks.sound?.('attack', z.pos, z);
        }
        if (!player.alive && dist < 2) { z.state = 'feeding'; }
        break;
      }
      case 'attack': {
        speed = 0;
        goal = player.pos;
        z.jaw = 1;
        if (!z.attackHit && z.stateT < z.attackDur * 0.5) {
          z.attackHit = true;
          const reach = z.crawling ? 1.2 : z.type.brute ? 2.1 : 1.55;
          if (player.alive && dist < reach) this.hooks.onPlayerHit?.(z.type.dmg * (z.crawling ? 0.7 : 1), z);
        }
        if (z.stateT <= 0) { z.state = 'chase'; z.attackCd = z.type.brute ? 1.2 : 0.7; }
        break;
      }
      case 'bang': {
        speed = 0;
        const door = z.bangDoor;
        if (!door || door.open > 0.5 || door.broken) { z.state = 'chase'; break; }
        goal = new THREE.Vector3(door.x, 0, door.zMid);
        if (z.stateT <= 0) {
          z.stateT = rnd(0.7, 1.1);
          if (!z.crawling) this.play(z, Math.random() < 0.5 ? 'attackA' : 'attackB', 0.1);
          z.jaw = 1;
          const broke = W.hitDoor(door, z.type.brute ? 80 : 12 + Math.random() * 8);
          this.hooks.sound?.(broke ? 'doorBreak' : 'doorBang', new THREE.Vector3(door.x, 1, door.zMid));
          if (broke) z.state = 'chase';
        }
        break;
      }
      case 'stagger':
        speed = 0;
        if (z.stateT <= 0) { z.state = 'chase'; }
        break;
      case 'down':
        speed = 0;
        if (z.stateT <= 0) {
          z.state = 'getup';
          z.stateT = 1.2;
          const a = z.actions.death;
          a.paused = false;
          a.timeScale = -0.9;
          if (a.time <= 0) a.time = a.getClip().duration;
        }
        break;
      case 'getup':
        speed = 0;
        if (z.stateT <= 0) { z.state = 'chase'; z.current = null; this.play(z, 'walk', 0.3); }
        break;
      case 'fall':
        speed = 0;
        if (z.stateT <= 0) z.state = 'chase';
        break;
      default:
        break;
    }
    z.jaw = Math.max(0, z.jaw - dt * 1.5);

    // brute charge overrides steering
    if (z.charge) {
      const c = z.charge;
      if (c.wind > 0) { c.wind -= dt; speed = 0; goal = z.pos.clone().add(c.dir); }
      else {
        c.t -= dt;
        speed = 7;
        goal = z.pos.clone().addScaledVector(c.dir, 3);
        z.jaw = 1;
        if (dist < 1.6 && player.alive && !c.hit) { c.hit = true; this.hooks.onPlayerHit?.(38, z, c.dir.clone().multiplyScalar(9)); }
        const before = z.pos.clone();
        if (c.t <= 0 || (c.moved !== undefined && c.moved < 0.02)) { z.charge = null; z.attackCd = 3; if (c.moved !== undefined && c.moved < 0.02) { z.state = 'stagger'; z.stateT = 1.8; this.hooks.sound?.('thud', z.pos); } }
        c.before = before;
      }
    }

    this.steer(z, dt, goal, speed, zSpace, ctx);
    if (z.charge?.before) z.charge.moved = z.charge.before.distanceTo(z.pos);
    this.finishFrame(z, dt, dist);
  }

  inFlashlight(z, player, ctx) {
    const d = _w.copy(z.pos).sub(player.pos).setY(0);
    const len = d.length();
    if (len < 0.1) return true;
    return d.divideScalar(len).dot(ctx.flashDir) > 0.85;
  }

  /** Next point to walk to, going through doors when in different spaces. */
  route(z, zSpace, pSpace, player) {
    const target = player.alive ? player.pos : (z.lastSeen ?? player.pos);
    if (zSpace === pSpace) return target;
    // leave my room first
    if (zSpace.kind === 'room') {
      const door = zSpace.room.door;
      return this.throughDoor(z, door, door.inside, door.outside);
    }
    // in the corridor, heading into the player's room
    if (pSpace.kind === 'room') {
      const door = pSpace.room.door;
      return this.throughDoor(z, door, door.outside, door.inside);
    }
    return target;
  }

  throughDoor(z, door, near, far) {
    if (door.box.solid) {
      if (z.pos.distanceTo(near) < 0.6) { z.state = 'bang'; z.bangDoor = door; z.stateT = 0.3; }
      return near;
    }
    // once lined up with the doorway, walk straight through
    const lined = Math.abs(z.pos.x - door.x) < door.w * 0.35;
    return lined || z.pos.distanceTo(near) < 0.5 ? far : near;
  }

  steer(z, dt, goal, speed, zSpace, ctx) {
    const W = this.world;
    // knock-back
    if (z.vel.lengthSq() > 1e-4) {
      z.pos.addScaledVector(z.vel, dt);
      z.vel.multiplyScalar(Math.exp(-dt * 6));
    }
    if (goal) {
      const want = _w.copy(goal).sub(z.pos).setY(0);
      if (ctx.mode2D && zSpace.kind === 'corridor' && !z.charge && Math.abs(goal.z - z.pos.z) < 1.5) want.z = (0 + z.laneJitter - z.pos.z) * 1.5;
      if (want.lengthSq() > 1e-4) {
        // keep apart from other zombies
        for (const o of this.list) {
          if (o === z || o.state === 'dead') continue;
          const dx = z.pos.x - o.pos.x;
          const dz = z.pos.z - o.pos.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < 0.5 && d2 > 1e-6) { const d = Math.sqrt(d2); want.x += (dx / d) * 0.5; want.z += (dz / d) * 0.5; }
        }
        const targetYaw = Math.atan2(want.x, want.z);
        const diff = Math.atan2(Math.sin(targetYaw - z.yaw), Math.cos(targetYaw - z.yaw));
        const turn = z.charge && z.charge.wind <= 0 ? 0.5 : z.state === 'chase' ? (z.type.run ? 9 : 4) : 2.5;
        z.yaw += diff * Math.min(1, dt * turn);
      }
      if (speed > 0) {
        let sp = speed;
        // a limp slows the walk in rhythm with the stride
        if (z.limp && !z.crawling && !z.type.run) sp *= 0.75 + 0.25 * Math.sin(this.time * z.speed * 4.3 + z.seed);
        if (z.crawling) sp *= 0.35 + 0.65 * Math.max(0, Math.sin(z.crawlPhase ?? 0));
        z.pos.x += Math.sin(z.yaw) * sp * dt;
        z.pos.z += Math.cos(z.yaw) * sp * dt;
      }
    }
    W.collide(z.pos, z.type.brute ? 0.45 : 0.3);
    z.pos.x = THREE.MathUtils.clamp(z.pos.x, 0.3, W.L - 0.3);
  }

  finishFrame(z, dt, dist) {
    z.root.position.set(z.pos.x, z.y, z.pos.z);
    z.root.rotation.y = z.yaw;
    // animate far zombies at half rate
    z.lodSkip = !z.lodSkip;
    const far = dist > 28;
    if (!far || !z.lodSkip) {
      this.animate(z, far ? dt * 2 : dt);
      this.postPose(z, far ? dt * 2 : dt, dist);
      z.model.updateMatrixWorld(true);
    }
  }

  animate(z, dt) {
    z.pose.restore();
    z.mixer.update(dt);
    z.pose.save();
  }

  /** Procedural layers on top of the clips. */
  postPose(z, dt, dist) {
    const B = z.bones;
    const t = this.time;
    const sp = z.springs;
    // hit springs
    sp.vp += (-sp.pitch * 70 - sp.vp * 9) * dt; sp.pitch += sp.vp * dt;
    sp.vr += (-sp.roll * 70 - sp.vr * 9) * dt; sp.roll += sp.vr * dt;
    sp.vh += (-sp.head * 90 - sp.vh * 10) * dt; sp.head += sp.vh * dt;
    const fwd = new THREE.Vector3(Math.sin(z.yaw), 0, Math.cos(z.yaw));
    const right = new THREE.Vector3(-Math.cos(z.yaw), 0, Math.sin(z.yaw));
    z.model.updateMatrixWorld(true);

    if (z.crawling) {
      this.crawlPose(z, dt, fwd, right);
    } else if (z.state !== 'dead' && z.state !== 'down' && z.state !== 'getup') {
      // shambling posture: hunched, head hanging to one side
      const chase = z.state === 'chase' || z.state === 'attack';
      rotateBoneWorld(B.spine_01, right, -z.lean * 0.5);
      rotateBoneWorld(B.spine_02, right, -z.lean * 0.6 + Math.sin(t * 1.3 + z.seed) * 0.03);
      rotateBoneWorld(B.spine_02, fwd, Math.sin(t * z.speed * 2.2 + z.seed) * 0.06);
      // twitches
      z.twitchT -= dt;
      if (z.twitchT <= 0) { z.twitchT = rnd(1.2, 4.5); z.twitch = 1; z.twitchAxis = Math.random() < 0.5 ? 1 : -1; }
      z.twitch = Math.max(0, z.twitch - dt * 7);
      const tw = Math.sin(z.twitch * Math.PI) * 0.5 * z.twitchAxis;
      rotateBoneWorld(B.neck_01, fwd, z.tilt * 0.6 + tw * 0.5);
      rotateBoneWorld(B.Head, fwd, z.tilt * 0.5 + Math.sin(t * 0.9 + z.seed) * 0.12 + tw);
      rotateBoneWorld(B.Head, right, -0.25 + Math.sin(t * 0.7 + z.seed * 2) * 0.12 + (z.state === 'scream' ? 0.9 : 0));
      // arms
      const reachAmt = z.state === 'attack' ? 1.45 : chase ? 1.25 : 0.9;
      const jitter = Math.sin(t * 13 + z.seed) * (z.type.run ? 0.12 : 0.04);
      const armL = z.arms === 'reach' || (z.arms === 'one' && z.seed % 2 < 1);
      const armR = z.arms === 'reach' || (z.arms === 'one' && z.seed % 2 >= 1);
      if (z.arms !== 'limp' || chase) {
        if (armL || chase) rotateBoneWorld(B.upperarm_l, right, reachAmt * (armL ? 1 : 0.6) + jitter + Math.sin(t * 2 + z.seed) * 0.08);
        if (armR || chase) rotateBoneWorld(B.upperarm_r, right, reachAmt * (armR ? 0.95 : 0.6) - jitter + Math.sin(t * 2.3 + z.seed) * 0.08);
        rotateBoneWorld(B.lowerarm_l, right, 0.25);
        rotateBoneWorld(B.lowerarm_r, right, 0.2);
      } else {
        // dangling arms swing with the body
        rotateBoneWorld(B.upperarm_l, right, Math.sin(t * z.speed * 2.2 + z.seed) * 0.15);
        rotateBoneWorld(B.upperarm_r, right, -Math.sin(t * z.speed * 2.2 + z.seed) * 0.15);
      }
      if (z.state === 'attack') {
        const k = Math.sin(Math.max(0, 1 - z.stateT / (z.attackDur || 1)) * Math.PI);
        rotateBoneWorld(B.spine_03, right, -k * 0.35);
        rotateBoneWorld(B.Head, right, -k * 0.3);
      }
      // limp: one leg barely bends
      if (z.limp && (z.current === z.actions.walk || z.current === z.actions.run)) {
        const side = z.limp > 0 ? 'l' : 'r';
        const k = Math.abs(z.limp);
        B[`thigh_${side}`].quaternion.slerp(new THREE.Quaternion(), k * 0.5);
        B[`calf_${side}`].quaternion.slerp(new THREE.Quaternion(), k * 0.6);
        rotateBoneWorld(B.pelvis, fwd, Math.sin(t * z.speed * 4.3 + z.seed) * 0.06 * k);
      }
    }
    // clawed, half-curled fingers that twitch
    if (z.state !== 'dead' || z.deadT < 0.5) {
      const k = z.claw * (z.state === 'attack' ? 0.6 : 1) + Math.sin(t * 7 + z.seed) * 0.05;
      for (const f of this.fist) B[f.bone]?.quaternion.slerp(f.q, f.thumb ? k * 0.5 : k);
    }
    // hit reactions on top
    rotateBoneWorld(B.spine_02, right, sp.pitch * 0.6);
    rotateBoneWorld(B.spine_03, right, sp.pitch * 0.5);
    rotateBoneWorld(B.spine_03, fwd, sp.roll * 0.6);
    rotateBoneWorld(B.Head, right, sp.head);
    this.applyCuts(z);
    // jaw
    z.uniforms.uJaw.value += ((z.state === 'dead' ? 0.6 : Math.max(z.jaw, 0.25 + 0.15 * Math.sin(t * 2 + z.seed))) - z.uniforms.uJaw.value) * Math.min(1, dt * 10);
    void dist; void UP;
  }

  crawlPose(z, dt, fwd, right) {
    const B = z.bones;
    // lie face down and pull with the arms
    z.crawlT = Math.min(1, z.crawlT + dt * 1.6);
    const k = z.crawlT * z.crawlT * (3 - 2 * z.crawlT);
    z.model.rotation.x = k * Math.PI / 2 * 0.96;
    z.model.position.y = k * 0.17 * z.scale;
    z.model.position.z = -k * 0.95 * z.scale;
    if (z.state === 'dead') return;
    const moving = z.state === 'chase' || z.state === 'wander';
    z.crawlPhase = (z.crawlPhase ?? 0) + dt * (moving ? 4.2 * z.speed : 0.8);
    z.model.updateMatrixWorld(true);
    rotateBoneWorld(B.neck_01, right, 0.5);
    rotateBoneWorld(B.Head, right, 0.55 + Math.sin(z.crawlPhase) * 0.1);
    z.model.updateMatrixWorld(true);
    const ground = 0.02;
    for (const [s, off] of [['l', 0], ['r', Math.PI]]) {
      if (z.cut[s === 'l' ? LIMB.armL : LIMB.armR] > 1) continue;
      const ph = z.crawlPhase + off;
      const shoulder = B[`upperarm_${s}`].getWorldPosition(new THREE.Vector3());
      const side = s === 'l' ? -1 : 1;
      const reach = 0.25 + 0.28 * Math.cos(ph);
      const lift = Math.max(0, Math.sin(ph)) * 0.18;
      const target = shoulder.clone().addScaledVector(fwd, reach).addScaledVector(right, side * 0.2);
      target.y = ground + lift + 0.04;
      const pole = shoulder.clone().addScaledVector(right, side * 0.6).add(new THREE.Vector3(0, 0.4, 0)).addScaledVector(fwd, -0.3);
      solveArm(B[`upperarm_${s}`], B[`lowerarm_${s}`], B[`hand_${s}`], target, pole);
    }
  }
}
