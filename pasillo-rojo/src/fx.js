// Visual effects: blood droplets that splat on floors and walls, blood mist,
// decals (splatters, drops, smears, bullet holes, growing pools), flying body
// parts and flesh chunks with simple physics, shell casings, muzzle flashes
// that light the corridor, tracers, sparks and floating dust.
import * as THREE from 'three';
import { decalAtlas, softSprite } from './textures.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

/** Camera-facing sprites with per-instance position, size, alpha and colour. */
class Sprites {
  constructor(scene, count, texture, additive) {
    this.count = count;
    const geo = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.size = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.rot = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    for (const a of [this.pos, this.size, this.alpha, this.color, this.rot]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.pos);
    geo.setAttribute('iSize', this.size);
    geo.setAttribute('iAlpha', this.alpha);
    geo.setAttribute('iColor', this.color);
    geo.setAttribute('iRot', this.rot);
    geo.instanceCount = count;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } },
      vertexShader: /* glsl */`
        attribute vec3 iPos; attribute float iSize; attribute float iAlpha; attribute vec3 iColor; attribute float iRot;
        varying vec2 vUv; varying float vA; varying vec3 vC; varying float vDepth;
        void main() {
          vUv = uv; vA = iAlpha; vC = iColor;
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          float c = cos(iRot), s = sin(iRot);
          vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          mv.xy += p * iSize;
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
          if (iAlpha <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D map; uniform vec3 fogColor; uniform float fogDensity;
        varying vec2 vUv; varying float vA; varying vec3 vC; varying float vDepth;
        void main() {
          float a = texture2D(map, vUv).a * vA;
          float f = 1.0 - exp(-fogDensity * fogDensity * vDepth * vDepth);
          gl_FragColor = vec4(mix(vC, ${additive ? 'vec3(0.0)' : 'fogColor'}, f) * ${additive ? 'a' : '1.0'}, ${additive ? '1.0' : 'a'});
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 9 : 8;
    scene.add(this.mesh);
    this.items = Array.from({ length: count }, () => ({ life: 0 }));
    this.next = 0;
  }

  spawn(p) {
    const it = this.items[this.next];
    this.next = (this.next + 1) % this.count;
    Object.assign(it, { life: p.life, max: p.life, pos: p.pos.clone(), vel: p.vel?.clone() ?? new THREE.Vector3(), size: p.size, grow: p.grow ?? 0, alpha: p.alpha ?? 1, color: p.color, rot: Math.random() * 6.28, drag: p.drag ?? 2, gravity: p.gravity ?? 0 });
  }

  update(dt, fog) {
    if (fog) { this.mesh.material.uniforms.fogColor.value.copy(fog.color); this.mesh.material.uniforms.fogDensity.value = fog.density; }
    for (let i = 0; i < this.count; i++) {
      const it = this.items[i];
      if (it.life <= 0) { this.alpha.array[i] = 0; continue; }
      it.life -= dt;
      it.vel.multiplyScalar(Math.exp(-dt * it.drag));
      it.vel.y -= it.gravity * dt;
      it.pos.addScaledVector(it.vel, dt);
      it.size += it.grow * dt;
      const k = Math.max(0, it.life / it.max);
      this.pos.array.set([it.pos.x, it.pos.y, it.pos.z], i * 3);
      this.size.array[i] = it.size;
      this.alpha.array[i] = it.alpha * k;
      this.color.array.set([it.color.r, it.color.g, it.color.b], i * 3);
      this.rot.array[i] = it.rot;
    }
    for (const a of [this.pos, this.size, this.alpha, this.color, this.rot]) a.needsUpdate = true;
  }
}

export class Effects {
  constructor(scene, world, opts = {}) {
    this.scene = scene;
    this.world = world;
    this.gore = opts.gore ?? 1; // 0.5 low, 1 normal, 1.6 high
    this.listener = opts.sound ?? (() => {});
    this.time = 0;

    // ---- decals
    this.decalMax = 420;
    const atlas = decalAtlas();
    const dmat = new THREE.MeshStandardMaterial({
      map: atlas, transparent: true, depthWrite: false, roughness: 0.25, metalness: 0.05,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    dmat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTile;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vMapUv * 0.5 + vec2(mod(aTile, 2.0) * 0.5, 0.5 - floor(aTile / 2.0) * 0.5);');
    };
    const dgeo = new THREE.PlaneGeometry(1, 1);
    this.tiles = new THREE.InstancedBufferAttribute(new Float32Array(this.decalMax), 1);
    dgeo.setAttribute('aTile', this.tiles);
    this.decals = new THREE.InstancedMesh(dgeo, dmat, this.decalMax);
    this.decals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.decals.frustumCulled = false;
    this.decals.receiveShadow = true;
    for (let i = 0; i < this.decalMax; i++) { this.decals.setMatrixAt(i, HIDE); this.decals.setColorAt(i, new THREE.Color('#5a0606')); }
    this.decals.renderOrder = 2;
    scene.add(this.decals);
    this.decalNext = 0;
    this.growing = [];

    // ---- droplets
    this.dropMax = 700;
    const dropGeo = new THREE.IcosahedronGeometry(1, 0);
    this.dropMesh = new THREE.InstancedMesh(dropGeo, new THREE.MeshStandardMaterial({ color: '#4a0303', roughness: 0.2, metalness: 0.1 }), this.dropMax);
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dropMesh.frustumCulled = false;
    for (let i = 0; i < this.dropMax; i++) this.dropMesh.setMatrixAt(i, HIDE);
    scene.add(this.dropMesh);
    this.drops = Array.from({ length: this.dropMax }, () => ({ life: 0 }));
    this.dropNext = 0;

    // ---- flesh chunks (stay on the floor)
    this.chunkMax = 160;
    const cg = new THREE.IcosahedronGeometry(1, 1);
    const p = cg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = 0.7 + Math.sin(p.getX(i) * 13 + p.getY(i) * 7) * 0.3;
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.7, p.getZ(i) * s);
    }
    cg.computeVertexNormals();
    this.chunkMesh = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 }), this.chunkMax);
    this.chunkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chunkMesh.frustumCulled = false;
    this.chunkMesh.castShadow = true;
    for (let i = 0; i < this.chunkMax; i++) { this.chunkMesh.setMatrixAt(i, HIDE); this.chunkMesh.setColorAt(i, new THREE.Color('#6a0d0b')); }
    scene.add(this.chunkMesh);
    this.chunks = Array.from({ length: this.chunkMax }, () => ({ life: 0 }));
    this.chunkNext = 0;

    // ---- shells
    this.shellMax = 70;
    const sg = new THREE.CylinderGeometry(1, 1, 1, 8);
    this.shellMesh = new THREE.InstancedMesh(sg, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3, metalness: 0.9 }), this.shellMax);
    this.shellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shellMesh.frustumCulled = false;
    for (let i = 0; i < this.shellMax; i++) { this.shellMesh.setMatrixAt(i, HIDE); this.shellMesh.setColorAt(i, new THREE.Color('#c9a24a')); }
    scene.add(this.shellMesh);
    this.shells = Array.from({ length: this.shellMax }, () => ({ life: 0 }));
    this.shellNext = 0;

    // ---- sprites
    const soft = softSprite(64);
    this.mist = new Sprites(scene, 160, soft, false);
    this.glow = new Sprites(scene, 120, soft, true);

    // ---- muzzle flash light + star
    this.flashLight = new THREE.PointLight('#ffb35a', 0, 14, 1.6);
    this.flashLight.castShadow = false;
    scene.add(this.flashLight);
    this.flashT = 0;
    this.flashPower = 0;
    const starTex = this.starTexture();
    this.star = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: starTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.star2 = this.star.clone();
    this.star.visible = this.star2.visible = false;
    this.star.renderOrder = this.star2.renderOrder = 10;
    scene.add(this.star, this.star2);

    // ---- tracers
    this.tracers = [];
    const tm = new THREE.MeshBasicMaterial({ color: '#ffe2a0', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 12; i++) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 1), tm.clone());
      t.visible = false;
      scene.add(t);
      this.tracers.push({ mesh: t, life: 0 });
    }

    // ---- rigid pieces (limbs, helmets, magazines)
    this.bodies = [];

    // ---- dust in the light
    const dustN = 260;
    const dg = new THREE.BufferGeometry();
    this.dustPos = new Float32Array(dustN * 3);
    for (let i = 0; i < dustN; i++) this.dustPos.set([Math.random() * 16 - 8, Math.random() * 3, (Math.random() - 0.5) * 3], i * 3);
    dg.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.018, map: soft, color: '#8a8478', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dust.frustumCulled = false;
    scene.add(this.dust);
  }

  starTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 60);
    grad.addColorStop(0, 'rgba(255,250,220,1)');
    grad.addColorStop(0.25, 'rgba(255,190,90,0.8)');
    grad.addColorStop(1, 'rgba(255,120,20,0)');
    g.fillStyle = grad;
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 22 : 60;
      g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    g.fill();
    return new THREE.CanvasTexture(c);
  }

  // ---------------------------------------------------------------- decals
  /** tile: 0 splatter, 1 drops, 2 smear, 3 bullet hole. */
  decal(point, normal, size, tile = 0, color = '#5a0606', grow = 0) {
    const i = this.decalNext;
    this.decalNext = (this.decalNext + 1) % this.decalMax;
    _q.setFromUnitVectors(Z, normal);
    const spin = new THREE.Quaternion().setFromAxisAngle(Z, Math.random() * Math.PI * 2);
    _q.multiply(spin);
    _p.copy(point).addScaledVector(normal, 0.004 + (i % 50) * 0.00004);
    _s.set(size, size, 1);
    _m.compose(_p, _q, _s);
    this.decals.setMatrixAt(i, _m);
    this.decals.setColorAt(i, new THREE.Color(color));
    this.tiles.array[i] = tile;
    this.tiles.needsUpdate = true;
    this.decals.instanceMatrix.needsUpdate = true;
    this.decals.instanceColor.needsUpdate = true;
    this.growing = this.growing.filter((g) => g.i !== i);
    if (grow) this.growing.push({ i, pos: _p.clone(), q: _q.clone(), size, target: grow, t: 0 });
    return i;
  }

  bulletHole(point, normal) {
    this.decal(point, normal, 0.06 + Math.random() * 0.02, 3, '#141210');
    for (let i = 0; i < 5; i++) {
      this.glow.spawn({ pos: point, vel: normal.clone().multiplyScalar(2 + Math.random() * 3).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(3)), size: 0.025, life: 0.12 + Math.random() * 0.1, color: new THREE.Color('#ffb060'), gravity: 6, drag: 1 });
    }
    this.mist.spawn({ pos: point.clone().addScaledVector(normal, 0.05), vel: normal.clone().multiplyScalar(0.6), size: 0.12, grow: 0.8, life: 0.7, alpha: 0.35, color: new THREE.Color('#6d6a62'), drag: 2 });
  }

  // ---------------------------------------------------------------- blood
  drop(pos, vel, size, bounds = null) {
    const d = this.drops[this.dropNext];
    this.dropNext = (this.dropNext + 1) % this.dropMax;
    d.life = 3;
    d.pos = pos.clone();
    d.vel = vel.clone();
    d.size = size;
    d.bounds = bounds ?? this.boundsAt(pos);
    d.i = this.dropNext;
  }

  boundsAt(pos) {
    const s = this.world.spaceAt(pos.x, pos.z);
    return { x0: s.x0, x1: s.x1, z0: s.z0, z1: s.z1, h: this.world.H };
  }

  /** Blood burst at an impact. amount ~ 1 for a pistol, 3+ for a shotgun pellet group. */
  bleed(point, dir, amount = 1, { exit = false } = {}) {
    const g = this.gore;
    const n = Math.round((exit ? 14 : 8) * amount * g);
    const bounds = this.boundsAt(point);
    for (let i = 0; i < n; i++) {
      const spread = exit ? 0.5 : 1.0;
      const v = (exit ? dir.clone() : dir.clone().multiplyScalar(-0.5))
        .add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).multiplyScalar(spread))
        .normalize()
        .multiplyScalar((exit ? 3.5 : 1.8) + Math.random() * (exit ? 5 : 2.5));
      this.drop(point, v, 0.006 + Math.random() * 0.014 * Math.min(2, amount), bounds);
    }
    const mistN = Math.ceil(2 * amount * g);
    for (let i = 0; i < mistN; i++) {
      this.mist.spawn({
        pos: point, vel: (exit ? dir.clone().multiplyScalar(2.2) : dir.clone().multiplyScalar(-0.6)).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5)),
        size: 0.08 + 0.05 * amount, grow: 0.5 + amount * 0.3, life: 0.35 + Math.random() * 0.4, alpha: 0.75, color: new THREE.Color('#3a0303'), drag: 4, gravity: 0.4,
      });
    }
    // big wall splatter behind an exit wound
    if (exit) {
      const hit = this.world.raycast(point, dir, 3.2);
      if (hit) this.decal(hit.point, hit.normal, (0.35 + Math.random() * 0.35) * Math.min(1.6, 0.6 + amount * 0.3) * (1 - hit.t / 5), 0, '#4c0404');
    }
  }

  /** Gore explosion: head popping, bloater bursting. */
  burst(point, dir, power = 1, { bone = 0.3, brain = false } = {}) {
    const g = this.gore;
    this.bleed(point, dir, 2.5 * power, { exit: true });
    this.bleed(point, dir.clone().negate(), 1.5 * power, { exit: true });
    const n = Math.round(14 * power * g);
    for (let i = 0; i < n; i++) {
      const v = dir.clone().multiplyScalar(2 + Math.random() * 3).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(5 * Math.min(1.6, power)));
      const col = Math.random() < bone ? '#d9cfb8' : brain && Math.random() < 0.4 ? '#c98a8a' : Math.random() < 0.5 ? '#5a0a08' : '#8a1a14';
      this.chunk(point, v, 0.012 + Math.random() * 0.03 * Math.min(1.5, power), col);
    }
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const d = new THREE.Vector3(Math.cos(a), 0.2, Math.sin(a)).normalize();
      const hit = this.world.raycast(point, d.add(dir.clone().multiplyScalar(0.5)).normalize(), 3);
      if (hit && Math.random() < 0.7) this.decal(hit.point, hit.normal, 0.4 + Math.random() * 0.5 * power, Math.random() < 0.5 ? 0 : 1, '#4a0404');
    }
    this.decal(new THREE.Vector3(point.x, 0, point.z), new THREE.Vector3(0, 1, 0), 0.6 * power, 0, '#3e0303');
  }

  chunk(pos, vel, size, color) {
    const c = this.chunks[this.chunkNext];
    this.chunkMesh.setColorAt(this.chunkNext, new THREE.Color(color));
    this.chunkMesh.instanceColor.needsUpdate = true;
    c.i = this.chunkNext;
    this.chunkNext = (this.chunkNext + 1) % this.chunkMax;
    Object.assign(c, { life: 40, pos: pos.clone(), vel: vel.clone(), size, rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), spin: Math.random() * 10, rest: false, bounds: this.boundsAt(pos) });
  }

  /** Pool of blood that grows under a body. */
  pool(pos, size = 1) {
    this.decal(new THREE.Vector3(pos.x, 0.001, pos.z), new THREE.Vector3(0, 1, 0), 0.15, Math.random() < 0.5 ? 0 : 2, '#3a0202', size * (0.9 + Math.random() * 0.6));
  }

  // ---------------------------------------------------------------- rigid pieces
  /** Adds a flying piece (limb, helmet, magazine). */
  throwBody(root, vel, { radius = 0.08, spin = 8, bleed = true, life = 60, clink = null } = {}) {
    this.scene.add(root);
    const b = { root, vel: vel.clone(), ang: new THREE.Vector3((Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin), radius, bleed: bleed ? 2.2 : 0, life, rest: false, clink, bounces: 0, bounds: this.boundsAt(root.position) };
    this.bodies.push(b);
    const max = 14;
    const limbs = this.bodies.filter((x) => x.bleed !== 0 || x.isLimb);
    if (this.bodies.length > 40 || limbs.length > max) {
      const old = this.bodies.shift();
      this.scene.remove(old.root);
      old.root.traverse((o) => { if (o.isMesh && o.material?.dispose && old.disposeMat) o.material.dispose(); });
    }
    return b;
  }

  // ---------------------------------------------------------------- guns
  muzzleFlash(pos, dir, power = 1, camera = null) {
    this.flashLight.position.copy(pos).addScaledVector(dir, 0.1);
    this.flashT = 0.06;
    this.flashPower = 26 * power;
    for (const [i, s] of [this.star, this.star2].entries()) {
      s.visible = true;
      s.position.copy(pos).addScaledVector(dir, 0.03 + i * 0.09 * power);
      if (camera) s.quaternion.copy(camera.quaternion);
      s.rotateZ(Math.random() * Math.PI);
      const sc = (i === 0 ? 0.26 : 0.18) * power * (0.8 + Math.random() * 0.4);
      s.scale.set(sc, sc, sc);
    }
    this.mist.spawn({ pos: pos.clone().addScaledVector(dir, 0.08), vel: dir.clone().multiplyScalar(1.5), size: 0.08 * power, grow: 0.6, life: 0.6, alpha: 0.25, color: new THREE.Color('#9a958c'), drag: 3 });
  }

  tracer(from, to) {
    const t = this.tracers.find((x) => x.life <= 0) ?? this.tracers[0];
    const len = from.distanceTo(to);
    t.mesh.position.copy(from).lerp(to, 0.5);
    t.mesh.lookAt(to);
    t.mesh.scale.set(1, 1, len);
    t.mesh.visible = true;
    t.life = 0.05;
  }

  shell(pos, vel, kind = 'pistol') {
    const s = this.shells[this.shellNext];
    const col = kind === 'shotgun' ? '#9a1d16' : '#c9a24a';
    this.shellMesh.setColorAt(this.shellNext, new THREE.Color(col));
    this.shellMesh.instanceColor.needsUpdate = true;
    s.i = this.shellNext;
    this.shellNext = (this.shellNext + 1) % this.shellMax;
    const size = kind === 'shotgun' ? [0.011, 0.065] : kind === 'rifle' ? [0.0055, 0.045] : [0.0048, 0.019];
    Object.assign(s, { life: 14, pos: pos.clone(), vel: vel.clone(), size, rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.PI / 2), spin: 20, bounces: 0, kind });
  }

  // ---------------------------------------------------------------- update
  update(dt, camera, focus) {
    this.time += dt;
    const fog = this.scene.fog;
    // flash
    if (this.flashT > 0) {
      this.flashT -= dt;
      this.flashLight.intensity = this.flashPower * Math.max(0, this.flashT / 0.06);
      if (this.flashT < 0.03) this.star.visible = this.star2.visible = false;
    } else this.flashLight.intensity = 0;
    // tracers
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / 0.05) * 0.8;
      if (t.life <= 0) t.mesh.visible = false;
    }
    this.updateDrops(dt);
    this.updateChunks(dt);
    this.updateShells(dt);
    this.updateBodies(dt);
    // growing pools
    for (const g of this.growing) {
      g.t += dt;
      const k = 1 - Math.exp(-g.t * 0.35);
      const s = g.size + (g.target - g.size) * k;
      _m.compose(g.pos, g.q, _s.set(s, s, 1));
      this.decals.setMatrixAt(g.i, _m);
      this.decals.instanceMatrix.needsUpdate = true;
    }
    this.growing = this.growing.filter((g) => g.t < 14);
    this.mist.update(dt, fog);
    this.glow.update(dt, null);
    // dust follows the focus point
    if (focus) {
      const W = this.world.W;
      for (let i = 0; i < this.dustPos.length; i += 3) {
        this.dustPos[i] += Math.sin(this.time * 0.3 + i) * dt * 0.05;
        this.dustPos[i + 1] += Math.cos(this.time * 0.2 + i * 0.7) * dt * 0.03 - dt * 0.005;
        if (this.dustPos[i] < focus.x - 9) this.dustPos[i] += 18;
        if (this.dustPos[i] > focus.x + 9) this.dustPos[i] -= 18;
        if (this.dustPos[i + 1] < 0) this.dustPos[i + 1] += 3;
        this.dustPos[i + 2] = THREE.MathUtils.clamp(this.dustPos[i + 2], -W / 2 + 0.1, W / 2 - 0.1);
      }
      this.dust.geometry.attributes.position.needsUpdate = true;
    }
    void camera;
  }

  updateDrops(dt) {
    let changed = false;
    for (let i = 0; i < this.dropMax; i++) {
      const d = this.drops[i];
      if (d.life <= 0) continue;
      changed = true;
      d.life -= dt;
      d.vel.y -= 9.8 * dt;
      d.vel.multiplyScalar(Math.exp(-dt * 0.6));
      d.pos.addScaledVector(d.vel, dt);
      const b = d.bounds;
      let hitN = null;
      if (d.pos.y <= 0.002) { d.pos.y = 0.001; hitN = new THREE.Vector3(0, 1, 0); }
      else if (d.pos.y >= b.h) { hitN = new THREE.Vector3(0, -1, 0); d.pos.y = b.h - 0.001; }
      else if (d.pos.z <= b.z0) { hitN = new THREE.Vector3(0, 0, 1); d.pos.z = b.z0; }
      else if (d.pos.z >= b.z1) { hitN = new THREE.Vector3(0, 0, -1); d.pos.z = b.z1; }
      else if (d.pos.x <= b.x0 - 0.2) { hitN = new THREE.Vector3(1, 0, 0); d.pos.x = b.x0 - 0.2; }
      else if (d.pos.x >= b.x1 + 0.2) { hitN = new THREE.Vector3(-1, 0, 0); d.pos.x = b.x1 + 0.2; }
      if (hitN || d.life <= 0) {
        if (hitN && Math.random() < 0.55) {
          const big = d.size > 0.013;
          this.decal(d.pos, hitN, d.size * (big ? 14 : 9) * (0.7 + Math.random() * 0.6), big && hitN.y === 0 ? 2 : big ? 0 : 1, '#560505');
        }
        d.life = 0;
        this.dropMesh.setMatrixAt(i, HIDE);
        continue;
      }
      const sp = d.vel.length();
      _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.vel.clone().divideScalar(sp || 1));
      _s.set(d.size, d.size * (1 + Math.min(4, sp * 0.4)), d.size);
      _m.compose(d.pos, _q, _s);
      this.dropMesh.setMatrixAt(i, _m);
    }
    if (changed) this.dropMesh.instanceMatrix.needsUpdate = true;
  }

  updateChunks(dt) {
    let changed = false;
    for (let i = 0; i < this.chunkMax; i++) {
      const c = this.chunks[i];
      if (c.life <= 0) continue;
      c.life -= dt;
      if (c.life <= 0) { this.chunkMesh.setMatrixAt(i, HIDE); changed = true; continue; }
      if (c.rest) continue;
      changed = true;
      c.vel.y -= 9.8 * dt;
      c.pos.addScaledVector(c.vel, dt);
      c.rot.x += c.spin * dt;
      c.rot.y += c.spin * 0.7 * dt;
      const b = c.bounds;
      if (c.pos.z < b.z0 + c.size || c.pos.z > b.z1 - c.size) { c.vel.z *= -0.4; c.pos.z = THREE.MathUtils.clamp(c.pos.z, b.z0 + c.size, b.z1 - c.size); if (Math.random() < 0.6) this.decal(c.pos, new THREE.Vector3(0, 0, c.pos.z < 0 ? 1 : -1), 0.12, 2, '#4a0404'); }
      if (c.pos.y <= c.size * 0.6) {
        c.pos.y = c.size * 0.6;
        if (Math.abs(c.vel.y) > 1) this.decal(new THREE.Vector3(c.pos.x, 0, c.pos.z), new THREE.Vector3(0, 1, 0), 0.08 + c.size * 3, 1, '#4a0404');
        c.vel.y *= -0.25;
        c.vel.x *= 0.6;
        c.vel.z *= 0.6;
        c.spin *= 0.5;
        if (c.vel.lengthSq() < 0.05) c.rest = true;
      }
      _q.setFromEuler(c.rot);
      _m.compose(c.pos, _q, _s.setScalar(c.size));
      this.chunkMesh.setMatrixAt(i, _m);
    }
    if (changed) this.chunkMesh.instanceMatrix.needsUpdate = true;
  }

  updateShells(dt) {
    let changed = false;
    for (let i = 0; i < this.shellMax; i++) {
      const s = this.shells[i];
      if (s.life <= 0) continue;
      s.life -= dt;
      changed = true;
      if (s.life <= 0) { this.shellMesh.setMatrixAt(i, HIDE); continue; }
      if (!s.rest) {
        s.vel.y -= 9.8 * dt;
        s.pos.addScaledVector(s.vel, dt);
        s.rot.x += s.spin * dt;
        s.rot.y += s.spin * 0.6 * dt;
        if (s.pos.y <= s.size[0]) {
          s.pos.y = s.size[0];
          if (s.bounces++ < 3 && Math.abs(s.vel.y) > 0.4) { this.listener('shell', s.pos, s.kind); }
          s.vel.y *= -0.35;
          s.vel.x *= 0.55;
          s.vel.z *= 0.55;
          s.spin *= 0.5;
          s.rot.x = Math.PI / 2;
          if (s.vel.lengthSq() < 0.02) s.rest = true;
        }
      }
      _q.setFromEuler(s.rot);
      _m.compose(s.pos, _q, _s.set(s.size[0], s.size[1], s.size[0]));
      this.shellMesh.setMatrixAt(i, _m);
    }
    if (changed) this.shellMesh.instanceMatrix.needsUpdate = true;
  }

  updateBodies(dt) {
    for (const b of this.bodies) {
      if (b.rest) continue;
      b.life -= dt;
      b.vel.y -= 9.8 * dt;
      b.root.position.addScaledVector(b.vel, dt);
      const ang = b.ang.length();
      if (ang > 1e-3) {
        _q.setFromAxisAngle(b.ang.clone().divideScalar(ang), ang * dt);
        b.root.quaternion.premultiply(_q);
      }
      const p = b.root.position;
      const bd = b.bounds;
      if (p.z < bd.z0 + b.radius || p.z > bd.z1 - b.radius) {
        b.vel.z *= -0.35;
        p.z = THREE.MathUtils.clamp(p.z, bd.z0 + b.radius, bd.z1 - b.radius);
        if (b.bleed > 0) this.decal(p, new THREE.Vector3(0, 0, p.z < 0 ? 1 : -1), 0.3, 0, '#4a0404');
      }
      if (p.y <= b.radius) {
        p.y = b.radius;
        if (Math.abs(b.vel.y) > 1.2) {
          if (b.bleed > 0) this.decal(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(0, 1, 0), 0.3 + Math.random() * 0.2, 0, '#4a0404');
          this.listener(b.clink ?? 'thud', p.clone());
        }
        b.vel.y *= -0.25;
        b.vel.x *= 0.55;
        b.vel.z *= 0.55;
        b.ang.multiplyScalar(0.45);
        if (b.vel.lengthSq() < 0.03 && b.ang.lengthSq() < 0.2) {
          b.rest = true;
          if (b.bleed > 0) this.pool(p, 0.45);
        }
      }
      // pumping blood from the torn end while flying
      if (b.bleed > 0) {
        b.bleed -= dt;
        if (Math.random() < 0.6 * this.gore) this.drop(p, b.vel.clone().multiplyScalar(0.3).add(new THREE.Vector3((Math.random() - 0.5), Math.random(), (Math.random() - 0.5))), 0.008, b.bounds);
      }
    }
  }

  /** Blood pumping from a stump (called each frame for fresh stumps). */
  spurt(pos, dir, strength) {
    if (Math.random() > strength * this.gore) return;
    const v = dir.clone().multiplyScalar(1.5 + Math.random() * 2.5 * strength).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).multiplyScalar(0.8));
    this.drop(pos, v, 0.006 + Math.random() * 0.01);
  }

  dispose() {
    for (const b of this.bodies) this.scene.remove(b.root);
    this.bodies = [];
    for (const o of [this.decals, this.dropMesh, this.chunkMesh, this.shellMesh, this.mist.mesh, this.glow.mesh, this.flashLight, this.star, this.star2, this.dust, ...this.tracers.map((t) => t.mesh)]) this.scene.remove(o);
  }
}
