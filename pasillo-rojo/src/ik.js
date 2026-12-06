// Bone helpers: world-space rotations and an analytic two-bone IK solver
// (shoulder, elbow, wrist) with a pole hint and elbow hinge alignment.
import * as THREE from 'three';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _bq = new THREE.Quaternion();
const _m = new THREE.Matrix4();
export const UP = new THREE.Vector3(0, 1, 0);

export function rotateBoneWorld(bone, axis, angle) {
  bone.parent.getWorldQuaternion(_pq);
  _q.setFromAxisAngle(axis, angle);
  const inv = _pq.clone().invert();
  bone.quaternion.premultiply(inv.multiply(_q).multiply(_pq));
}

export function setWorldQuat(bone, q) {
  bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(q));
}

/** Rotates `bone` (world) so that direction `from` becomes `to`. */
export function aimBone(bone, from, to) {
  _q.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(_bq);
  bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(_q).multiply(_bq));
  bone.updateMatrixWorld(true);
}

const HINGE = new THREE.Vector3(1, 0, 0);
/** Analytic two-bone IK with a pole and elbow hinge alignment. */
export function solveArm(upper, lower, hand, target, pole) {
  upper.getWorldPosition(_a);
  lower.getWorldPosition(_b);
  hand.getWorldPosition(_c);
  const la = _a.distanceTo(_b);
  const lb = _b.distanceTo(_c);
  const dir = _d.subVectors(target, _a);
  const d = THREE.MathUtils.clamp(dir.length(), Math.abs(la - lb) + 0.01, la + lb - 0.002);
  dir.normalize();
  const cosA = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const pdir = _e.subVectors(pole, _a);
  pdir.addScaledVector(dir, -pdir.dot(dir)).normalize();
  const elbow = new THREE.Vector3().copy(_a).addScaledVector(dir, la * cosA).addScaledVector(pdir, la * sinA);
  const tgt = new THREE.Vector3().copy(_a).addScaledVector(dir, d);
  aimBone(upper, _b.clone().sub(_a), elbow.clone().sub(_a));
  // roll the upper arm so the elbow hinge is perpendicular to the arm plane
  const axis = elbow.clone().sub(_a).normalize();
  const n = elbow.clone().sub(_a).cross(tgt.clone().sub(elbow)).normalize();
  lower.getWorldQuaternion(_bq);
  const h = HINGE.clone().applyQuaternion(_bq);
  h.addScaledVector(axis, -h.dot(axis)).normalize();
  n.addScaledVector(axis, -n.dot(axis)).normalize();
  const ang = Math.atan2(axis.dot(h.clone().cross(n)), h.dot(n));
  if (Number.isFinite(ang)) {
    rotateBoneWorld(upper, axis, ang);
    upper.updateMatrixWorld(true);
  }
  lower.getWorldPosition(_b);
  hand.getWorldPosition(_c);
  aimBone(lower, _c.clone().sub(_b), tgt.clone().sub(_b));
}


/**
 * AnimationMixer only writes a bone when the clip's value changed since the
 * last frame, so procedural rotations on top of a still pose would pile up.
 * Save the clean animated pose after mixer.update() and restore it before the
 * next update.
 */
export class PoseCache {
  constructor(root) {
    this.bones = [];
    root.traverse((o) => { if (o.isBone) this.bones.push(o); });
    this.q = this.bones.map((b) => b.quaternion.clone());
  }

  restore() {
    for (let i = 0; i < this.bones.length; i++) this.bones[i].quaternion.copy(this.q[i]);
  }

  save() {
    for (let i = 0; i < this.bones.length; i++) this.q[i].copy(this.bones[i].quaternion);
  }
}
