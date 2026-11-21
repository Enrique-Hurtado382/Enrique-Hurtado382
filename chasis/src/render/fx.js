// Efectos: partículas (polvo, barro, arena, agua, humo, chispas, vidrio)
// y marcas de neumático (derrapes en asfalto, rodadas en suelo blando).
import * as THREE from 'three';

const MAX = 5000;

const VERT = /* glsl */ `
attribute vec3 iPos; attribute vec4 iCol; attribute vec2 iSize;
varying vec4 vCol; varying vec2 vUv;
#include <fog_pars_vertex>
void main(){
  vUv = uv; vCol = iCol;
  vec4 mvPosition = modelViewMatrix * vec4(iPos, 1.0);
  float c = cos(iSize.y), s = sin(iSize.y);
  vec2 p = position.xy * iSize.x;
  mvPosition.xy += vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
varying vec4 vCol; varying vec2 vUv; uniform float uHard;
#include <fog_pars_fragment>
void main(){
  float d = length(vUv - 0.5) * 2.0;
  float a = uHard > 0.5 ? smoothstep(1.0, 0.6, d) : smoothstep(1.0, 0.0, d) * (0.7 + 0.3 * smoothstep(0.0, 0.5, d));
  gl_FragColor = vec4(vCol.rgb, vCol.a * a);
  if (gl_FragColor.a < 0.004) discard;
  #include <fog_fragment>
}`;

class ParticleLayer {
  constructor(scene, blending, hard = 0) {
    const g = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 4);
    this.size = new Float32Array(MAX * 2);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iCol', new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iSize', new THREE.InstancedBufferAttribute(this.size, 2).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHard: { value: hard } }]),
      transparent: true,
      depthWrite: false,
      blending,
      fog: true,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.g = g;
    this.list = [];
  }
}

export class Effects {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.soft = new ParticleLayer(scene, THREE.NormalBlending);
    this.add = new ParticleLayer(scene, THREE.AdditiveBlending, 1);
    this.hard = new ParticleLayer(scene, THREE.NormalBlending, 1);
    this.marks = new SkidMarks(scene);
    this.limit = 1;
  }

  emit(layer, p) {
    const L = this[layer];
    if (L.list.length >= MAX * this.limit) L.list.shift();
    L.list.push(p);
  }

  // tipos de partícula
  dust(x, y, z, vx, vy, vz, color, size = 0.6, life = 2.2) {
    this.emit('soft', { x, y, z, vx, vy, vz, r: color[0], g: color[1], b: color[2], a: 0.5, size, grow: 1.6, life, age: 0, drag: 1.6, grav: -0.15, rot: Math.random() * 6 });
  }
  smoke(x, y, z, vx, vy, vz, shade = 0.85, size = 0.5, life = 2.5, alpha = 0.45) {
    this.emit('soft', { x, y, z, vx, vy, vz, r: shade, g: shade, b: shade, a: alpha, size, grow: 2.4, life, age: 0, drag: 1.2, grav: -0.6, rot: Math.random() * 6 });
  }
  chunk(x, y, z, vx, vy, vz, color, size = 0.06, life = 1.4) {
    this.emit('hard', { x, y, z, vx, vy, vz, r: color[0], g: color[1], b: color[2], a: 1, size, grow: 0, life, age: 0, drag: 0.3, grav: 9.81, rot: 0, bounce: 0.2 });
  }
  droplet(x, y, z, vx, vy, vz, size = 0.08, life = 1.2) {
    this.emit('soft', { x, y, z, vx, vy, vz, r: 0.82, g: 0.9, b: 0.95, a: 0.75, size, grow: 0.6, life, age: 0, drag: 0.4, grav: 9.81, rot: 0 });
  }
  spark(x, y, z, vx, vy, vz) {
    this.emit('add', { x, y, z, vx, vy, vz, r: 1.6, g: 0.8, b: 0.25, a: 1, size: 0.05, grow: -0.02, life: 0.35 + Math.random() * 0.3, age: 0, drag: 0.5, grav: 9.81, rot: 0, bounce: 0.4 });
  }
  shard(x, y, z, vx, vy, vz) {
    this.emit('hard', { x, y, z, vx, vy, vz, r: 0.75, g: 0.86, b: 0.9, a: 0.85, size: 0.03 + Math.random() * 0.03, grow: 0, life: 3 + Math.random() * 2, age: 0, drag: 0.2, grav: 9.81, rot: Math.random() * 6, bounce: 0.15, spin: (Math.random() - 0.5) * 20 });
  }

  update(dt, camera) {
    for (const key of ['soft', 'add', 'hard']) {
      const L = this[key];
      let n = 0;
      const out = [];
      for (const p of L.list) {
        p.age += dt;
        if (p.age >= p.life) continue;
        const d = Math.max(0, 1 - p.drag * dt);
        p.vx *= d; p.vy = p.vy * d - p.grav * dt; p.vz *= d;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.bounce !== undefined) {
          const g = this.terrain.groundHeight(p.x, p.z) + 0.01;
          if (p.y < g) {
            p.y = g;
            p.vy = -p.vy * p.bounce;
            p.vx *= 0.5; p.vz *= 0.5;
          }
        }
        if (p.spin) p.rot += p.spin * dt;
        out.push(p);
        if (n >= MAX) continue;
        const t = p.age / p.life;
        L.pos[n * 3] = p.x; L.pos[n * 3 + 1] = p.y; L.pos[n * 3 + 2] = p.z;
        const fade = key === 'add' ? 1 - t : Math.min(1, p.age * 6) * (1 - t) * (1 - t * 0.3);
        L.col[n * 4] = p.r; L.col[n * 4 + 1] = p.g; L.col[n * 4 + 2] = p.b; L.col[n * 4 + 3] = p.a * fade;
        L.size[n * 2] = Math.max(0.005, p.size * (1 + p.grow * p.age));
        L.size[n * 2 + 1] = p.rot;
        n++;
      }
      L.list = out;
      L.g.instanceCount = n;
      L.g.attributes.iPos.needsUpdate = true;
      L.g.attributes.iCol.needsUpdate = true;
      L.g.attributes.iSize.needsUpdate = true;
    }
  }
}

// Marcas en el suelo: tiras de quads por rueda en un búfer circular
export class SkidMarks {
  constructor(scene) {
    this.max = 6000;
    this.pos = new Float32Array(this.max * 4 * 3);
    this.col = new Float32Array(this.max * 4 * 4);
    const idx = new Uint32Array(this.max * 6);
    for (let i = 0; i < this.max; i++) idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.next = 0;
    this.last = new Map();
    this.dirty = false;
  }

  // añade un tramo desde la última posición de esa rueda
  add(key, x, y, z, nx, ny, nz, dx, dz, width, color, alpha) {
    const prev = this.last.get(key);
    if (!prev || Math.hypot(x - prev.x, z - prev.z) > 2.5) {
      this.last.set(key, { x, y, z, ox: 0, oz: 0 });
      return;
    }
    if (Math.hypot(x - prev.x, z - prev.z) < 0.12) return;
    // perpendicular en el plano
    let px = -dz, pz = dx;
    const l = Math.hypot(px, pz) || 1;
    px = (px / l) * width * 0.5;
    pz = (pz / l) * width * 0.5;
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const P = this.pos, C = this.col;
    const lift = 0.012;
    const set = (k, X, Y, Z, a) => {
      P[(i * 4 + k) * 3] = X; P[(i * 4 + k) * 3 + 1] = Y + lift; P[(i * 4 + k) * 3 + 2] = Z;
      C[(i * 4 + k) * 4] = color[0]; C[(i * 4 + k) * 4 + 1] = color[1]; C[(i * 4 + k) * 4 + 2] = color[2]; C[(i * 4 + k) * 4 + 3] = a;
    };
    set(0, prev.x - (prev.px ?? px), prev.y, prev.z - (prev.pz ?? pz), prev.a ?? alpha);
    set(1, prev.x + (prev.px ?? px), prev.y, prev.z + (prev.pz ?? pz), prev.a ?? alpha);
    set(2, x - px, y, z - pz, alpha);
    set(3, x + px, y, z + pz, alpha);
    this.last.set(key, { x, y, z, px, pz, a: alpha });
    this.dirty = true;
  }

  cut(key) {
    this.last.delete(key);
  }

  update() {
    if (!this.dirty) return;
    this.dirty = false;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }

  clear() {
    this.col.fill(0);
    this.last.clear();
    this.dirty = true;
  }
}
