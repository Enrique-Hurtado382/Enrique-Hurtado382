// Cámaras: persecución, órbita libre, capó, conductor, parachoques, rueda,
// lateral, TV (puntos fijos que siguen al coche) y cámara libre.
import * as THREE from 'three';

export const CAMERAS = [
  { id: 'chase', label: 'Persecución' },
  { id: 'chaseFar', label: 'Persecución lejana' },
  { id: 'orbit', label: 'Órbita (arrastra)' },
  { id: 'driver', label: 'Conductor' },
  { id: 'hood', label: 'Capó' },
  { id: 'bumper', label: 'Parachoques' },
  { id: 'wheel', label: 'Rueda (suspensión)' },
  { id: 'side', label: 'Lateral' },
  { id: 'tv', label: 'TV' },
  { id: 'free', label: 'Libre' },
];

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();

export class CameraRig {
  constructor(camera, terrain) {
    this.camera = camera;
    this.terrain = terrain;
    this.mode = 'chase';
    this.pos = new THREE.Vector3(0, 3, -8);
    this.look = new THREE.Vector3();
    this.orbit = { yaw: 0, pitch: 0.25, dist: 7 };
    this.lookAround = { yaw: 0, pitch: 0 };
    this.free = { pos: new THREE.Vector3(0, 5, -10), yaw: 0, pitch: -0.2 };
    this.tvPoint = new THREE.Vector3();
    this.shake = 0;
    this.headLag = new THREE.Vector3();
    this.fovBase = 62;
    this.velDir = new THREE.Vector3(0, 0, 1);
  }

  set(mode, car) {
    this.mode = mode;
    if (mode === 'free' && car) {
      this.free.pos.copy(this.camera.position);
      const d = new THREE.Vector3();
      this.camera.getWorldDirection(d);
      this.free.yaw = Math.atan2(d.x, d.z);
      this.free.pitch = Math.asin(d.y);
    }
    this.lookAround.yaw = this.lookAround.pitch = 0;
    this.snap = true;
  }

  // dx, dy en píxeles (ratón/táctil)
  drag(dx, dy) {
    if (this.mode === 'orbit' || this.mode === 'chase' || this.mode === 'chaseFar') {
      if (this.mode !== 'orbit') {
        this.mode = 'orbit';
        this.orbit.yaw = this.lastYaw || 0;
      }
      this.orbit.yaw -= dx * 0.006;
      this.orbit.pitch = THREE.MathUtils.clamp(this.orbit.pitch + dy * 0.005, -0.15, 1.4);
    } else if (this.mode === 'free') {
      this.free.yaw -= dx * 0.004;
      this.free.pitch = THREE.MathUtils.clamp(this.free.pitch - dy * 0.004, -1.5, 1.5);
    } else if (this.mode === 'driver' || this.mode === 'hood') {
      this.lookAround.yaw = THREE.MathUtils.clamp(this.lookAround.yaw - dx * 0.005, -2.4, 2.4);
      this.lookAround.pitch = THREE.MathUtils.clamp(this.lookAround.pitch - dy * 0.004, -0.8, 0.8);
      this.lookTimer = 2;
    }
  }

  zoom(delta) {
    if (this.mode === 'orbit') this.orbit.dist = THREE.MathUtils.clamp(this.orbit.dist * (1 + delta * 0.001), 2.5, 40);
    else if (this.mode === 'free') this.freeSpeed = THREE.MathUtils.clamp((this.freeSpeed || 15) * (1 - delta * 0.001), 2, 120);
  }

  update(dt, rdt, car, input) {
    const cam = this.camera;
    const vis = car.visual;
    const v = car.vehicle;
    const b = v.body;
    const root = vis.root;
    const com = vis.com;
    const shape = vis.shape;
    const fwd = v1.set(b.R[2], b.R[5], b.R[8]);
    const up = new THREE.Vector3(b.R[1], b.R[4], b.R[7]);
    const speed = b.speed();
    if (speed > 1.5) this.velDir.lerp(v2.set(b.vel[0], 0, b.vel[2]).normalize(), Math.min(1, rdt * 3));
    const carPos = root.position;
    let fov = this.fovBase;
    const toWorld = (x, y, z) => new THREE.Vector3(x - com.x, y - com.y, z - com.z).applyQuaternion(root.quaternion).add(carPos);
    if (this.lookTimer > 0) this.lookTimer -= rdt;
    else {
      this.lookAround.yaw *= Math.max(0, 1 - rdt * 3);
      this.lookAround.pitch *= Math.max(0, 1 - rdt * 3);
    }
    const L = shape.zF - shape.zR;
    switch (this.mode) {
      case 'chase':
      case 'chaseFar': {
        const far = this.mode === 'chaseFar';
        // detrás del coche según su dirección horizontal (y de la velocidad si va rápido)
        const heading = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
        if (speed > 4 && heading.dot(this.velDir) > -0.2) heading.lerp(this.velDir, 0.35).normalize();
        const dist = (far ? 9.5 : 5.4) + L * 0.25 + Math.min(speed * 0.03, 1.5);
        const height = far ? 3.2 : 1.75;
        const target = carPos.clone().addScaledVector(heading, -dist);
        target.y += height;
        const k = this.snap ? 1 : 1 - Math.exp(-rdt * (far ? 4 : 6));
        this.pos.lerp(target, k);
        const g = this.terrain.heightAt(this.pos.x, this.pos.z) + 0.4;
        if (this.pos.y < g) this.pos.y = g;
        this.look.lerp(carPos.clone().add(new THREE.Vector3(0, 0.6, 0)).addScaledVector(heading, 2), this.snap ? 1 : 1 - Math.exp(-rdt * 10));
        cam.position.copy(this.pos);
        cam.up.set(0, 1, 0);
        cam.lookAt(this.look);
        fov += Math.min(speed * 0.18, 14);
        this.lastYaw = Math.atan2(heading.x, heading.z);
        break;
      }
      case 'orbit': {
        const o = this.orbit;
        const target = carPos.clone().add(new THREE.Vector3(0, 0.5, 0));
        const p = new THREE.Vector3(Math.sin(o.yaw + Math.PI) * Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw + Math.PI) * Math.cos(o.pitch)).multiplyScalar(o.dist).add(target);
        const g = this.terrain.heightAt(p.x, p.z) + 0.3;
        if (p.y < g) p.y = g;
        cam.position.copy(p);
        cam.up.set(0, 1, 0);
        cam.lookAt(target);
        break;
      }
      case 'driver':
      case 'hood':
      case 'bumper': {
        const d = this.spec(car);
        let p;
        if (this.mode === 'driver') p = new THREE.Vector3(d.driver.x, d.driver.y, d.driver.z);
        else if (this.mode === 'hood') p = new THREE.Vector3(0, shape.top(shape.zF * 0.45) + 0.18, shape.zF * 0.45);
        else p = new THREE.Vector3(0, shape.dims(shape.zF).sill + 0.12, shape.zF + 0.05);
        // la cabeza se balancea con las fuerzas G
        if (this.mode === 'driver') {
          const acc = b.acc;
          const local = [0, 0, 0];
          b.dirToLocal(acc[0], acc[1], acc[2], local);
          const target = new THREE.Vector3(-local[0] * 0.006, -local[1] * 0.003, -local[2] * 0.005).clampLength(0, 0.12);
          this.headLag.lerp(target, Math.min(1, rdt * 8));
          p.add(this.headLag);
        }
        const wp = toWorld(p.x, p.y, p.z);
        cam.position.copy(wp);
        q1.copy(root.quaternion);
        const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.lookAround.pitch, Math.PI + this.lookAround.yaw, 0, 'YXZ'));
        cam.quaternion.copy(q1).multiply(look);
        fov = this.mode === 'driver' ? 70 : 72;
        cam.near = 0.02;
        break;
      }
      case 'wheel': {
        const w = v.wheels[0];
        const p = toWorld(w.mount[0] + com.x + 1.6, w.mount[1] + com.y - 0.05, w.mount[2] + com.z - 1.2);
        cam.position.copy(p);
        cam.up.copy(up);
        cam.lookAt(toWorld(w.mount[0] + com.x, w.mount[1] + com.y - w.L, w.mount[2] + com.z));
        fov = 55;
        break;
      }
      case 'side': {
        const p = toWorld(4.2, 0.9, 0.1);
        this.pos.lerp(p, this.snap ? 1 : 1 - Math.exp(-rdt * 8));
        cam.position.copy(this.pos);
        cam.up.set(0, 1, 0);
        cam.lookAt(carPos);
        break;
      }
      case 'tv': {
        if (this.snap || this.tvPoint.distanceTo(carPos) > 70) {
          const ahead = carPos.clone().addScaledVector(new THREE.Vector3(b.vel[0], 0, b.vel[2]), 2.2);
          const side = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize().multiplyScalar(12 + Math.random() * 10);
          this.tvPoint.copy(ahead).add(side);
          this.tvPoint.y = this.terrain.heightAt(this.tvPoint.x, this.tvPoint.z) + 1.4 + Math.random() * 2.5;
        }
        cam.position.copy(this.tvPoint);
        cam.up.set(0, 1, 0);
        cam.lookAt(carPos);
        fov = THREE.MathUtils.clamp(2400 / Math.max(10, this.tvPoint.distanceTo(carPos)) , 12, 60);
        break;
      }
      case 'free': {
        const f = this.free;
        const sp = (this.freeSpeed || 15) * (input.fast ? 3 : 1);
        const dir = new THREE.Vector3(Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), Math.cos(f.yaw) * Math.cos(f.pitch));
        const right = new THREE.Vector3(-Math.cos(f.yaw), 0, Math.sin(f.yaw));
        f.pos.addScaledVector(dir, (input.throttle - input.brake) * sp * rdt);
        f.pos.addScaledVector(right, input.steer * -sp * rdt);
        f.pos.y += (input.up - input.down) * sp * rdt;
        const g = this.terrain.heightAt(f.pos.x, f.pos.z) + 0.3;
        if (f.pos.y < g) f.pos.y = g;
        cam.position.copy(f.pos);
        cam.up.set(0, 1, 0);
        cam.lookAt(f.pos.clone().add(dir));
        break;
      }
    }
    if (this.mode !== 'driver' && this.mode !== 'hood' && this.mode !== 'bumper') cam.near = 0.05;
    // vibración por impactos
    if (this.shake > 0) {
      const s = this.shake * 0.03;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      this.shake = Math.max(0, this.shake - rdt * 3);
    }
    cam.fov += (fov - cam.fov) * Math.min(1, rdt * 4);
    cam.updateProjectionMatrix();
    this.snap = false;
  }

  spec(car) {
    return car.vehicle.spec;
  }
}
