// The player character: body, locomotion blending, aiming (spine twist and
// pitch), two-bone IK that puts both hands on the weapon, and procedural
// weapon handling (recoil, reload with the magazine, pump, bolt, shove).
import * as THREE from 'three';
import { buildWeapon, WEAPONS } from './weapons.js';
import { rotateBoneWorld, setWorldQuat, solveArm, UP, PoseCache } from './ik.js';

const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

export const OUTFITS = {
  superviviente: { label: 'Superviviente', jacket: '#3b4430', pants: '#2b3544', hair: '#2a1a12' },
  policia: { label: 'Policía', jacket: '#1e2a3a', pants: '#1a1d22', hair: '#151010' },
  sanitario: { label: 'Sanitario', jacket: '#4f7a82', pants: '#46686f', hair: '#5a3a22' },
  militar: { label: 'Militar', jacket: '#4a5234', pants: '#3d4430', hair: '#1a1410' },
};

const UPPER = /^(spine_02|spine_03|neck_01|Head|clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|pinky_|ring_|thumb_)/;
function splitClip(clip, upper) {
  const tracks = clip.tracks.filter((t) => UPPER.test(t.name.split('.')[0]) === upper);
  return new THREE.AnimationClip(`${clip.name}${upper ? '#up' : '#low'}`, clip.duration, tracks);
}

const LOCO = [
  { name: 'Idle_Loop', speed: 0 },
  { name: 'Walk_Loop', speed: 1.45 },
  { name: 'Jog_Fwd_Loop', speed: 3.4 },
  { name: 'Sprint_Loop', speed: 5.8 },
];

/** Locomotion by speed (forward or backwards) under an upper-body pose. */
class Animator {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.pose = new PoseCache(root);
    const by = Object.fromEntries(clips.map((c) => [c.name, c]));
    this.loco = LOCO.map((l) => {
      const low = this.mixer.clipAction(splitClip(by[l.name], false));
      low.play();
      low.setEffectiveWeight(l.speed === 0 ? 1 : 0);
      return { ...l, low, w: l.speed === 0 ? 1 : 0 };
    });
    this.aim = this.mixer.clipAction(splitClip(by.Pistol_Aim_Neutral, true));
    this.aim.play();
    this.melee = this.mixer.clipAction(splitClip(by.Sword_Attack, true));
    this.melee.setLoop(THREE.LoopOnce, 1);
    this.melee.clampWhenFinished = true;
    this.death = this.mixer.clipAction(by.Death01);
    this.death.setLoop(THREE.LoopOnce, 1);
    this.death.clampWhenFinished = true;
    this.meleeW = 0;
    this.dead = false;
  }

  swing(timeScale = 1.3) {
    this.melee.reset();
    this.melee.timeScale = timeScale;
    this.melee.play();
    return this.melee.getClip().duration / timeScale;
  }

  die() {
    this.dead = true;
    this.death.reset().play();
    this.death.setEffectiveWeight(1);
  }

  update(dt, speed, dir) {
    let target = [1, 0, 0, 0];
    if (speed > 0.15) {
      if (speed < LOCO[2].speed) {
        const t = THREE.MathUtils.clamp((speed - LOCO[1].speed) / (LOCO[2].speed - LOCO[1].speed), 0, 1);
        target = [0, 1 - t, t, 0];
      } else {
        const t = THREE.MathUtils.clamp((speed - LOCO[2].speed) / (LOCO[3].speed - LOCO[2].speed), 0, 1);
        target = [0, 0, 1 - t, t];
      }
      if (speed < 0.6) target = [1 - speed / 0.6, speed / 0.6, 0, 0];
    }
    const k = 1 - Math.exp(-dt * 10);
    let sum = 0;
    this.loco.forEach((l, i) => { l.w += (target[i] - l.w) * k; sum += l.w; });
    const swinging = this.melee.isRunning();
    this.meleeW += ((swinging ? 1 : 0) - this.meleeW) * (1 - Math.exp(-dt * 18));
    const live = this.dead ? 0 : 1;
    for (const l of this.loco) {
      l.w /= sum;
      if (l.speed > 0) l.low.timeScale = THREE.MathUtils.clamp(speed / l.speed, 0.6, 1.5) * dir;
      l.low.setEffectiveWeight(l.w * live);
    }
    this.aim.setEffectiveWeight((1 - this.meleeW) * live);
    this.melee.setEffectiveWeight(this.meleeW * live);
    this.pose.restore();
    this.mixer.update(dt);
    this.pose.save();
  }
}

/** Rotation mapping hand-local axes (fingers +Y, palm ±X) to directions. */
function handBasis(finger, palm, left) {
  const f = finger.clone().normalize();
  const p = palm.clone().addScaledVector(f, -palm.dot(f)).normalize();
  const x = left ? p : p.clone().negate();
  const z = new THREE.Vector3().crossVectors(x, f);
  _m.makeBasis(x, f, z);
  return new THREE.Quaternion().setFromRotationMatrix(_m);
}

// grip rotations in weapon space (weapon: +Z fwd, +Y up, +X left)
const GRIP_R = handBasis(new THREE.Vector3(0, -0.3, 1), new THREE.Vector3(1, 0, 0), false);
const SUPPORT = {
  pistol: handBasis(new THREE.Vector3(-0.3, -0.35, 1), new THREE.Vector3(-1, 0, 0), true),
  fore: handBasis(new THREE.Vector3(-0.75, 0.15, 0.6), new THREE.Vector3(-0.35, 1, 0), true),
  mag: handBasis(new THREE.Vector3(-0.6, -0.2, 0.6), new THREE.Vector3(-0.3, 0.2, 0.2), true),
  top: handBasis(new THREE.Vector3(-1, 0, 0.3), new THREE.Vector3(0, -1, 0), true),
};
const PALM_R = new THREE.Vector3(-0.022, 0.07, 0);
const PALM_L = new THREE.Vector3(0.022, 0.07, 0);

const ease = (t) => t * t * (3 - 2 * t);
const lerpPath = (pts, times, t, out) => {
  for (let i = 0; i < times.length - 1; i++) {
    if (t <= times[i + 1]) {
      const k = ease((t - times[i]) / (times[i + 1] - times[i]));
      return out.lerpVectors(pts[i], pts[i + 1], k);
    }
  }
  return out.copy(pts[pts.length - 1]);
};

export class Player {
  constructor(kit, clips, { kind = 'm', outfit = 'superviviente' } = {}) {
    this.kind = kind;
    const o = OUTFITS[outfit] ?? OUTFITS.superviviente;
    const b = kit.player(kind, o);
    this.body = b;
    this.root = new THREE.Group();
    this.root.add(b.model);
    this.bones = b.bones;
    this.anim = new Animator(b.model, clips);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI / 2;
    this.aimYaw = Math.PI / 2;
    this.aimPitch = 0;
    this.aimPoint = new THREE.Vector3(5, 1.4, 0);
    this.aimW = 0;
    this.hp = 100;
    this.armor = 0;
    this.alive = true;
    this.speed = 0;
    this.stepT = 0;
    this.models = {};
    this.weapon = null;
    this.wpn = null;
    this.reloadT = -1;
    this.reloadDur = 1;
    this.reloadKind = 'mag';
    this.pumpT = -1;
    this.boltT = -1;
    this.switchT = -1;
    this.shoveT = -1;
    this.recoil = { z: 0, vz: 0, p: 0, vp: 0 };
    this.flinch = { a: 0, v: 0 };
    this.handMag = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.12, 0.05), new THREE.MeshStandardMaterial({ color: '#2a2c2f', roughness: 0.4, metalness: 0.8 }));
    this.handMag.visible = false;
    this.bones.hand_l.add(this.handMag);
    this.handMag.position.set(0.03, 0.08, 0.0);
    this.wPos = new THREE.Vector3();
    this.wQuat = new THREE.Quaternion();
    this.onMagDrop = null;
    this.onStep = null;
  }

  /** Swaps the weapon model in the hands. */
  setWeapon(id) {
    if (this.wpn) this.wpn.group.removeFromParent();
    if (!this.models[id]) this.models[id] = buildWeapon(id);
    this.wpn = this.models[id];
    this.weapon = WEAPONS[id];
    this.weaponId = id;
    this.reloadT = -1;
    this.pumpT = -1;
    this.boltT = -1;
    if (this.wpn.melee && !this.wpn.support) {
      // carried in the right hand, swung by the animation
      this.bones.hand_r.add(this.wpn.group);
      this.wpn.group.quaternion.copy(GRIP_R).invert();
      this.wpn.group.position.copy(PALM_R);
    } else {
      this.root.parent?.add(this.wpn.group);
    }
  }

  startReload(duration, kind = 'mag') {
    this.reloadT = 0;
    this.reloadDur = duration;
    this.reloadKind = kind;
    this.magDropped = false;
  }

  kick(amount) {
    this.recoil.vz -= amount * 6;
    this.recoil.vp += amount * 9;
  }

  hurt(amount) {
    this.flinch.v += amount * 0.06;
  }

  // ---------------------------------------------------------------- movement
  /**
   * input = { x, y (stick), sprint, aiming, mode: '3d'|'2d', camYaw }
   */
  move(dt, input, world) {
    if (!this.alive) { this.vel.multiplyScalar(0.9); return; }
    const w = this.weapon;
    let max = input.sprint && !input.aiming ? 5.4 : input.aiming ? 1.9 : 3.3;
    if (w?.slow) max *= w.slow;
    if (this.reloadT >= 0) max = Math.min(max, 2.2);
    const want = new THREE.Vector3();
    if (input.mode === '2d') {
      want.set(input.x, 0, -input.y);
    } else {
      const s = Math.sin(input.camYaw);
      const c = Math.cos(input.camYaw);
      // forward (sin, cos), right (-cos, sin)
      want.set(s * input.y - c * input.x, 0, c * input.y + s * input.x);
    }
    const len = Math.min(1, want.length());
    if (len > 0.01) want.normalize().multiplyScalar(len * max);
    const accel = len > 0.01 ? 14 : 10;
    this.vel.lerp(want, 1 - Math.exp(-dt * accel));
    this.pos.addScaledVector(this.vel, dt);
    world.collide(this.pos, 0.3);
    if (input.mode === '2d') {
      // drift back to the lane when not walking through a doorway
      const space = world.spaceAt(this.pos.x, this.pos.z);
      const { lane } = world.laneOf(space);
      if (Math.abs(input.y) < 0.2) this.pos.z += (lane - this.pos.z) * (1 - Math.exp(-dt * 4));
      world.collide(this.pos, 0.3);
    }
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, 0.4, world.L - 0.4);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
  }

  // ---------------------------------------------------------------- per frame
  update(dt, ctx) {
    const { aiming, sprint, mode } = ctx;
    // body facing
    const moving = this.speed > 0.4;
    const moveYaw = Math.atan2(this.vel.x, this.vel.z);
    let target = this.yaw;
    let dir = 1;
    if (mode === '2d') {
      target = this.aimPoint.x >= this.pos.x ? Math.PI / 2 : -Math.PI / 2;
      if (sprint && moving && Math.abs(this.vel.x) > 0.5 && !aiming) target = this.vel.x > 0 ? Math.PI / 2 : -Math.PI / 2;
      if (moving && Math.sin(target) * this.vel.x < -0.2) dir = -1;
    } else if (sprint && moving && !aiming) {
      target = moveYaw;
    } else {
      // face the aim; legs turn towards the movement within limits
      let rel = Math.atan2(Math.sin(moveYaw - this.aimYaw), Math.cos(moveYaw - this.aimYaw));
      target = this.aimYaw;
      if (moving) {
        if (Math.abs(rel) > Math.PI * 0.6) { dir = -1; rel = Math.atan2(Math.sin(rel - Math.PI), Math.cos(rel - Math.PI)); }
        target = this.aimYaw + THREE.MathUtils.clamp(rel, -1.1, 1.1);
      }
    }
    let diff = Math.atan2(Math.sin(target - this.yaw), Math.cos(target - this.yaw));
    this.yaw += diff * (1 - Math.exp(-dt * (mode === '2d' ? 16 : 10)));
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.anim.update(dt, this.alive ? this.speed : 0, dir);

    // footsteps
    if (this.alive && this.speed > 0.5) {
      this.stepT -= dt * (this.speed / 1.45) * 2.1;
      if (this.stepT <= 0) { this.stepT = 1; this.onStep?.(this.speed); }
    }

    if (!this.alive || !this.wpn) return;
    this.root.updateMatrixWorld(true);
    this.aimW += ((aiming || ctx.firing ? 1 : sprint && moving ? -0.6 : 0.35) - this.aimW) * (1 - Math.exp(-dt * 12));
    this.updateSprings(dt);
    this.timers(dt);
    this.aimBody(ctx);
    if (this.wpn.melee && !this.wpn.support) return;
    this.placeWeapon(ctx);
  }

  updateSprings(dt) {
    const r = this.recoil;
    r.vz += (-r.z * 260 - r.vz * 22) * dt;
    r.z += r.vz * dt;
    r.vp += (-r.p * 220 - r.vp * 20) * dt;
    r.p += r.vp * dt;
    const f = this.flinch;
    f.v += (-f.a * 120 - f.v * 12) * dt;
    f.a += f.v * dt;
  }

  timers(dt) {
    if (this.reloadT >= 0) {
      this.reloadT += dt / this.reloadDur;
      if (this.reloadT >= 1) this.reloadT = -1;
    }
    if (this.pumpT >= 0) { this.pumpT += dt / 0.42; if (this.pumpT >= 1) this.pumpT = -1; }
    if (this.boltT >= 0) { this.boltT += dt / 0.75; if (this.boltT >= 1) this.boltT = -1; }
    if (this.switchT >= 0) { this.switchT += dt / 0.45; if (this.switchT >= 1) this.switchT = -1; }
    if (this.shoveT >= 0) { this.shoveT += dt / 0.38; if (this.shoveT >= 1) this.shoveT = -1; }
  }

  /** Twist and bend the spine and head towards the aim. */
  aimBody(ctx) {
    const B = this.bones;
    const chest = B.spine_03.getWorldPosition(new THREE.Vector3());
    const to = this.aimPoint.clone().sub(chest);
    this.aimYaw = Math.atan2(to.x, to.z);
    this.aimPitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    const long = !!this.wpn.stock;
    const stance = long ? -0.42 : -0.12;
    let twist = Math.atan2(Math.sin(this.aimYaw - this.yaw), Math.cos(this.aimYaw - this.yaw)) + stance * Math.max(0, this.aimW);
    twist = THREE.MathUtils.clamp(twist, -1.4, 1.4);
    const pitch = THREE.MathUtils.clamp(this.aimPitch, -1.1, 1.1) + this.flinch.a;
    rotateBoneWorld(B.spine_01, UP, twist * 0.2);
    rotateBoneWorld(B.spine_02, UP, twist * 0.35);
    rotateBoneWorld(B.spine_03, UP, twist * 0.45);
    const right = new THREE.Vector3(-Math.cos(this.aimYaw), 0, Math.sin(this.aimYaw));
    rotateBoneWorld(B.spine_02, right, pitch * 0.3);
    rotateBoneWorld(B.spine_03, right, pitch * 0.35);
    B.spine_01.updateMatrixWorld(true);
    rotateBoneWorld(B.neck_01, UP, -stance * 0.6 * Math.max(0, this.aimW));
    rotateBoneWorld(B.Head, right, pitch * 0.3);
    B.neck_01.updateMatrixWorld(true);
    void ctx;
  }

  /** Weapon transform from the aim, then both hands onto it with IK. */
  placeWeapon(ctx) {
    const B = this.bones;
    const w = this.wpn;
    const fwd = this.aimPoint.clone();
    const shoulderR = B.upperarm_r.getWorldPosition(new THREE.Vector3());
    const shoulderL = B.upperarm_l.getWorldPosition(new THREE.Vector3());
    const across = shoulderL.clone().sub(shoulderR);
    const mid = shoulderR.clone().add(shoulderL).multiplyScalar(0.5);
    const aimW = THREE.MathUtils.clamp(this.aimW, -0.6, 1);
    const raise = Math.max(0, aimW);
    let anchor;
    if (w.id === 'saw') {
      anchor = B.pelvis.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(0.32));
      anchor.y += 0.08;
      anchor.addScaledVector(across, -0.35);
      fwd.y = anchor.y - 0.25 + (fwd.y - anchor.y) * 0.3;
    } else if (w.stock) {
      anchor = shoulderR.clone().addScaledVector(across, 0.2);
      anchor.y -= 0.03;
    } else {
      anchor = mid.clone();
      anchor.y -= 0.06;
    }
    const dir = fwd.sub(anchor).normalize();
    // low-ready: point the muzzle down and slightly across the body
    const lowDir = dir.clone();
    lowDir.y -= aimW < 0 ? 1.0 : 0.75;
    lowDir.addScaledVector(across.clone().normalize(), aimW < 0 ? 0.6 : 0.15).normalize();
    const d = dir.clone().lerp(lowDir, 1 - raise).normalize();
    const right = new THREE.Vector3().crossVectors(d, UP).normalize();
    const up = new THREE.Vector3().crossVectors(right, d).normalize();
    const left = right.clone().negate();
    _m.makeBasis(left, up, d);
    const q = new THREE.Quaternion().setFromRotationMatrix(_m);
    // recoil: back along the barrel and muzzle up
    const r = this.recoil;
    const kickQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -r.p);
    // reload tilt
    let tilt = 0;
    if (this.reloadT >= 0) tilt = Math.sin(Math.min(1, this.reloadT * 1.2) * Math.PI) * 0.55;
    if (this.switchT >= 0) tilt += Math.sin(this.switchT * Math.PI) * 0.4;
    const tiltQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt * 0.45, 0, tilt));
    q.multiply(kickQ).multiply(tiltQ);
    const pos = new THREE.Vector3();
    if (w.id === 'saw') {
      pos.copy(anchor);
    } else if (w.stock) {
      // stock in the shoulder pocket when aiming, lower and forward at the ready
      pos.copy(anchor).sub(w.stock.clone().applyQuaternion(q));
      pos.addScaledVector(d, 0.04 * (1 - raise));
      pos.y -= 0.06 * (1 - raise);
    } else {
      const ext = 0.22 + 0.2 * raise;
      pos.copy(anchor).addScaledVector(d, ext);
      pos.y -= 0.1 * (1 - raise);
    }
    pos.addScaledVector(d, r.z);
    if (this.shoveT >= 0) pos.addScaledVector(d, Math.sin(this.shoveT * Math.PI) * 0.28);
    if (this.switchT >= 0) pos.y -= Math.sin(this.switchT * Math.PI) * 0.18;
    this.wPos.copy(pos);
    this.wQuat.copy(q);
    w.group.position.copy(pos);
    w.group.quaternion.copy(q);
    w.group.updateMatrixWorld(true);

    // pump / bolt moving parts
    let pumpOff = 0;
    if (this.pumpT >= 0 && w.pumpTravel) pumpOff = -Math.sin(this.pumpT * Math.PI) * w.pumpTravel;
    if (w.named.pump) w.named.pump.position.z = pumpOff;
    if (w.named.bolt) w.named.bolt.position.z = this.boltT >= 0 ? -Math.sin(this.boltT * Math.PI) * 0.08 : 0;
    if (w.named.mag) w.named.mag.visible = !(this.reloadT > 0.22 && this.reloadT < 0.8 && this.reloadKind === 'mag');
    this.handMag.visible = this.reloadT > 0.42 && this.reloadT < 0.8 && this.reloadKind === 'mag';
    if (this.reloadT > 0.22 && !this.magDropped && this.reloadKind === 'mag' && w.magPos) {
      this.magDropped = true;
      this.onMagDrop?.(w.magPos.clone().applyMatrix4(w.group.matrixWorld), q.clone());
    }

    // right hand on the grip (or on the bolt while cycling)
    const qr = q.clone().multiply(GRIP_R);
    let gripW = pos.clone();
    if (this.boltT >= 0 && w.eject) {
      const k = Math.sin(this.boltT * Math.PI);
      const bolt = w.eject.clone().add(new THREE.Vector3(-0.02, -0.01, -0.08 * k)).applyMatrix4(w.group.matrixWorld);
      gripW = gripW.lerp(bolt, Math.min(1, k * 2.5));
    }
    const handR = gripW.clone().sub(PALM_R.clone().applyQuaternion(qr));
    const poleR = shoulderR.clone().add(new THREE.Vector3(0, -1, 0)).addScaledVector(across, -0.8).addScaledVector(d, -0.3);
    solveArm(B.upperarm_r, B.lowerarm_r, B.hand_r, handR, poleR);
    setWorldQuat(B.hand_r, qr);
    B.hand_r.updateMatrixWorld(true);

    // left hand: support point, or the reload path
    if (!w.support) return;
    const ql = q.clone().multiply(SUPPORT[w.supportGrip] ?? SUPPORT.fore);
    const support = w.support.clone();
    if (w.supportGrip === 'fore') support.z += pumpOff;
    let supW = support.applyMatrix4(w.group.matrixWorld);
    if (this.reloadT >= 0 && w.magPos) {
      const magW = w.magPos.clone().applyMatrix4(w.group.matrixWorld);
      const below = magW.clone().add(new THREE.Vector3(0, -0.22, 0));
      const belt = B.pelvis.getWorldPosition(new THREE.Vector3()).addScaledVector(across, 0.5).add(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(0.12));
      belt.y += 0.05;
      const path = new THREE.Vector3();
      if (this.reloadKind === 'shell') {
        lerpPath([supW, belt, magW, supW], [0, 0.4, 0.75, 1], this.reloadT, path);
      } else {
        lerpPath([supW, magW, below, belt, magW, supW], [0, 0.18, 0.35, 0.55, 0.82, 1], this.reloadT, path);
      }
      supW = path;
    }
    const handL = supW.clone().sub(PALM_L.clone().applyQuaternion(ql));
    const poleL = shoulderL.clone().add(new THREE.Vector3(0, -1, 0)).addScaledVector(across, 0.9).addScaledVector(d, -0.2);
    solveArm(B.upperarm_l, B.lowerarm_l, B.hand_l, handL, poleL);
    if (this.reloadT < 0) setWorldQuat(B.hand_l, ql);
    B.hand_l.updateMatrixWorld(true);
    void ctx;
  }

  /** Muzzle position and barrel direction in the world. */
  muzzle(out = new THREE.Vector3()) {
    if (!this.wpn) return out.copy(this.pos).setY(1.4);
    this.wpn.group.updateMatrixWorld(true);
    return out.copy(this.wpn.muzzle).applyMatrix4(this.wpn.group.matrixWorld);
  }

  barrelDir(out = new THREE.Vector3()) {
    return out.set(0, 0, 1).applyQuaternion(this.wpn.group.getWorldQuaternion(_q));
  }

  die() {
    this.alive = false;
    this.anim.die();
    if (this.wpn && !this.wpn.melee) {
      this.wpn.group.removeFromParent();
    }
  }
}
