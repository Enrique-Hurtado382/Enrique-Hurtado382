// Coche visual: monta carrocería, detalles, interior y ruedas; deforma la
// malla siguiendo los nodos de choque; controla luces, puertas/capó sueltos,
// cristales rotos y piezas que se desprenden.
import * as THREE from 'three';
import { BODIES } from '../vehicles/bodies.js';
import { shapeFor } from '../vehicles/collision.js';
import { buildBody, innerShell } from './carbody.js';
import { paintMaterial } from './paint.js';
import { makeMaterials, Detailer, eleanorDetails, huracanDetails, teslaDetails, interior } from './cardetails.js';
import { buildWheel } from './wheel.js';
import { noise3 } from '../physics/util.js';

const K = 4; // nodos por vértice
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

const PART_INFO = {
  hood: { mass: 16, hinge: 'rearX', max: 1.25, detach: 0.8, loose: 0.16 },
  trunk: { mass: 14, hinge: 'frontX', max: 1.2, detach: 0.75, loose: 0.16 },
  doorL: { mass: 26, hinge: 'frontY', max: 1.15, detach: 0.38, loose: 0.12 },
  doorR: { mass: 26, hinge: 'frontY', max: 1.15, detach: 0.38, loose: 0.12 },
  door2L: { mass: 24, hinge: 'frontY', max: 1.1, detach: 0.38, loose: 0.12 },
  door2R: { mass: 24, hinge: 'frontY', max: 1.1, detach: 0.38, loose: 0.12 },
  bumperF: { mass: 9, hinge: 'sag', max: 0.35, detach: 0.55, loose: 0.22 },
  bumperR: { mass: 8, hinge: 'sag', max: 0.35, detach: 0.55, loose: 0.22 },
  mirrorL: { mass: 1.2, detach: 0.04 },
  mirrorR: { mass: 1.2, detach: 0.04 },
  wing: { mass: 6, detach: 0.14 },
  fenderFL: { mass: 6, detach: 0.75 },
  fenderFR: { mass: 6, detach: 0.75 },
};

export class CarVisual {
  constructor(spec, vehicle, collider, opts = {}) {
    this.spec = spec;
    this.vehicle = vehicle;
    this.collider = collider;
    this.shape = shapeFor(spec);
    this.def = BODIES[spec.id];
    this.com = new THREE.Vector3(0, spec.comHeight, spec.comZ);
    this.root = new THREE.Group();
    this.root.name = spec.id;
    this.design = new THREE.Group();
    this.design.position.copy(this.com).multiplyScalar(-1);
    this.root.add(this.design);
    this.parts = new Map();
    this.lights = [];
    this.glass = [];
    this.skins = [];
    this.events = [];
    this.paint = paintMaterial({ color: opts.color || spec.paint.color, metal: spec.paint.metal, rough: spec.paint.rough, stripes: spec.paint.stripes });
    this.m = makeMaterials(spec, this.paint);
    this.blink = 0;
    this.lastVersion = -1;
    this.dirt = 0;
    this.wet = 0;
    this.build(opts);
  }

  part(name) {
    let p = this.parts.get(name);
    if (!p) {
      const group = new THREE.Group();
      group.name = name;
      this.design.add(group);
      p = { name, group, meshes: [], state: 'on', angle: 0, angVel: 0, info: PART_INFO[name] || null, nodes: null };
      this.parts.set(name, p);
    }
    return p;
  }

  add(name, obj) {
    const p = this.part(name);
    p.group.add(obj);
    obj.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.material !== this.m.glass && o.material !== this.m.lens;
        o.receiveShadow = true;
        p.meshes.push(o);
      }
    });
  }

  build(opts) {
    const { spec, shape, def, m } = this;
    // ---- carrocería ----
    const body = buildBody(shape, def);
    for (const { part, mat, geo } of body.meshes) {
      let material;
      if (mat.startsWith('glass')) {
        const gi = +mat.split(':')[1];
        const kind = def.glass[gi].kind;
        material = kind === 'roof' ? m.darkGlass : m.glass;
        const mesh = new THREE.Mesh(geo, material);
        mesh.renderOrder = 2;
        this.add(part, mesh);
        this.glass.push({ mesh, part, kind, broken: false, nodes: null, center: null });
        continue;
      }
      material = mat === 'paint' ? this.paint : mat === 'trim' ? m.trim : mat === 'under' ? m.under : mat === 'lower' ? m.black : this.paint;
      const mesh = new THREE.Mesh(geo, material);
      this.add(part, mesh);
      if (mat === 'paint' || mat === 'trim') {
        const inner = new THREE.Mesh(innerShell(geo), m.inner);
        inner.castShadow = false;
        this.add(part, inner);
      }
    }
    // pasos de rueda (forro interior)
    for (const a of shape.arches) {
      for (const side of [1, -1]) {
        const g = new THREE.CylinderGeometry(a.r - 0.012, a.r - 0.012, shape.halfW(a.z) - a.inner + 0.02, 24, 1, true, -0.06 * Math.PI, 1.12 * Math.PI);
        const liner = new THREE.Mesh(g, m.inner);
        liner.rotation.z = Math.PI / 2;
        liner.position.set(((shape.halfW(a.z) + a.inner) / 2 - 0.01) * side, a.y, a.z);
        this.add('body', liner);
      }
    }
    // bajos
    const floorG = new THREE.BoxGeometry(shape.halfW(0) * 1.5, 0.04, (shape.zF - shape.zR) * 0.7);
    const floor = new THREE.Mesh(floorG, m.under);
    floor.position.set(0, shape.floor(0) + 0.03, (shape.zF + shape.zR) / 2);
    this.add('body', floor);

    // ---- detalles e interior ----
    const det = new Detailer(spec, shape, m, (p, o) => this.add(p, o), (u) => this.lights.push(u));
    if (spec.id === 'eleanor') eleanorDetails(det);
    else if (spec.id === 'huracan') huracanDetails(det);
    else teslaDetails(det);
    const inside = interior(det, spec);
    this.steeringWheel = inside.wheel;
    this.instruments = inside.instruments;
    this.det = det;

    // ---- ruedas ----
    this.wheelVis = this.vehicle.wheels.map((w) => {
      const vis = buildWheel(spec, w.front, w.side);
      this.design.add(vis);
      return vis;
    });

    // ---- bisagras ----
    this.setupHinges();
    // ---- deformación (asociación vértice → nodos) ----
    this.setupSkinning();
    this.setupPartNodes();
    // ---- luces reales para el coche del jugador ----
    if (opts.realLights) this.setupRealLights();
    this.updateLights({ head: 0 }, 0);
  }

  setupHinges() {
    const { shape, def } = this;
    const ruleOf = (name) => def.parts.find((r) => name.startsWith(r.part) && (name.length === r.part.length || name.length === r.part.length + 1));
    for (const p of this.parts.values()) {
      const info = p.info;
      if (!info || !info.hinge) continue;
      const r = ruleOf(p.name);
      if (!r) continue;
      const side = p.name.endsWith('L') ? 1 : p.name.endsWith('R') ? -1 : 0;
      let pivot, axis;
      if (info.hinge === 'rearX') {
        const z = Math.max(r.z0, shape.zR);
        pivot = new THREE.Vector3(0, shape.top(z) - 0.01, z);
        axis = new THREE.Vector3(1, 0, 0); // ángulo negativo levanta el frente
        p.sign = -1;
      } else if (info.hinge === 'frontX') {
        const z = Math.min(r.z1, shape.zF);
        pivot = new THREE.Vector3(0, shape.top(z) - 0.01, z);
        axis = new THREE.Vector3(1, 0, 0);
        p.sign = 1;
      } else if (info.hinge === 'frontY') {
        const z = r.z1 - 0.02;
        pivot = new THREE.Vector3(shape.beltW(z) * side, shape.belt(z) - 0.2, z);
        axis = new THREE.Vector3(0, 1, 0);
        p.sign = side; // la puerta se abre hacia fuera
      } else if (info.hinge === 'sag') {
        const front = p.name === 'bumperF';
        const z = front ? shape.zF : shape.zR;
        pivot = new THREE.Vector3(0, shape.belt(z), z);
        axis = new THREE.Vector3(1, 0, 0);
        p.sign = front ? 1 : -1;
      }
      // re-centra el grupo en la bisagra
      p.group.position.copy(pivot);
      for (const c of p.group.children) c.position.sub(pivot);
      p.pivot = pivot;
      p.axis = axis;
      p.side = side;
    }
  }

  setupSkinning() {
    const c = this.collider;
    const n = c.n;
    const nodes = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      nodes[i * 3] = c.rest[i * 3] + this.com.x;
      nodes[i * 3 + 1] = c.rest[i * 3 + 1] + this.com.y;
      nodes[i * 3 + 2] = c.rest[i * 3 + 2] + this.com.z;
    }
    this.nodesDesign = nodes;
    const sigma2 = 0.32 * 0.32;
    const best = new Float32Array(K), bi = new Int32Array(K);
    const v = new THREE.Vector3();
    for (const p of this.parts.values()) {
      for (const mesh of p.meshes) {
        const geo = mesh.geometry;
        if (!geo.attributes.position) continue;
        // posición en espacio de diseño (los hijos pueden tener transformación)
        mesh.updateMatrix();
        const mat = new THREE.Matrix4();
        let o = mesh;
        const chain = [];
        while (o && o !== this.design) {
          chain.push(o);
          o = o.parent;
        }
        for (let i = chain.length - 1; i >= 0; i--) {
          chain[i].updateMatrix();
          mat.multiply(chain[i].matrix);
        }
        const inv = mat.clone().invert();
        const pos = geo.attributes.position;
        const cnt = pos.count;
        const rest = new Float32Array(pos.array);
        const restDesign = new Float32Array(cnt * 3);
        const idx = new Uint16Array(cnt * K);
        const wts = new Float32Array(cnt * K);
        for (let vi = 0; vi < cnt; vi++) {
          v.fromBufferAttribute(pos, vi).applyMatrix4(mat);
          restDesign[vi * 3] = v.x; restDesign[vi * 3 + 1] = v.y; restDesign[vi * 3 + 2] = v.z;
          best.fill(1e9);
          bi.fill(0);
          for (let ni = 0; ni < n; ni++) {
            const dx = nodes[ni * 3] - v.x, dy = nodes[ni * 3 + 1] - v.y, dz = nodes[ni * 3 + 2] - v.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < best[K - 1]) {
              let k = K - 1;
              while (k > 0 && best[k - 1] > d2) {
                best[k] = best[k - 1];
                bi[k] = bi[k - 1];
                k--;
              }
              best[k] = d2;
              bi[k] = ni;
            }
          }
          let sum = 0;
          for (let k = 0; k < K; k++) {
            const w = Math.exp(-best[k] / sigma2) + 1e-6;
            wts[vi * K + k] = w;
            sum += w;
          }
          for (let k = 0; k < K; k++) {
            wts[vi * K + k] /= sum;
            idx[vi * K + k] = bi[k];
          }
        }
        const isPaint = mesh.material === this.paint;
        if (isPaint) {
          geo.setAttribute('aRest', new THREE.BufferAttribute(restDesign, 3));
          geo.setAttribute('aDmg', new THREE.BufferAttribute(new Float32Array(cnt), 1));
        }
        const restN = geo.attributes.normal ? new Float32Array(geo.attributes.normal.array) : null;
        const nodeSet = new Set(idx);
        this.skins.push({ mesh, geo, rest, restDesign, restN, idx, wts, inv, nodes: [...nodeSet], isPaint, part: p.name, dirty: false });
      }
    }
    this.lastDisp = new Float32Array(n * 3);
  }

  // Nodos cercanos a cada pieza, cristal y luz (para decidir roturas)
  setupPartNodes() {
    const nodes = this.nodesDesign;
    const near = (pts, r) => {
      const set = new Set();
      const r2 = r * r;
      for (let i = 0; i < nodes.length / 3; i++) {
        for (let k = 0; k < pts.length; k += 3) {
          const dx = nodes[i * 3] - pts[k], dy = nodes[i * 3 + 1] - pts[k + 1], dz = nodes[i * 3 + 2] - pts[k + 2];
          if (dx * dx + dy * dy + dz * dz < r2) {
            set.add(i);
            break;
          }
        }
      }
      return [...set];
    };
    for (const p of this.parts.values()) {
      const pts = [];
      for (const s of this.skins) if (s.part === p.name) for (let i = 0; i < s.restDesign.length; i += 3 * 7) pts.push(s.restDesign[i], s.restDesign[i + 1], s.restDesign[i + 2]);
      p.nodes = near(pts, 0.28);
      const box = new THREE.Box3();
      for (let i = 0; i < pts.length; i += 3) box.expandByPoint(tmpV.set(pts[i], pts[i + 1], pts[i + 2]));
      p.box = box;
    }
    for (const g of this.glass) {
      const s = this.skins.find((k) => k.mesh === g.mesh);
      const pts = [];
      for (let i = 0; i < s.restDesign.length; i += 3 * 5) pts.push(s.restDesign[i], s.restDesign[i + 1], s.restDesign[i + 2]);
      g.nodes = near(pts, 0.3);
      const box = new THREE.Box3();
      for (let i = 0; i < pts.length; i += 3) box.expandByPoint(tmpV.set(pts[i], pts[i + 1], pts[i + 2]));
      g.center = box.getCenter(new THREE.Vector3());
      g.size = box.getSize(new THREE.Vector3());
    }
    for (const l of this.lights) l.nodes = near([l.pos.x, l.pos.y, l.pos.z], 0.35);
    // nodos alrededor de cada rueda (su deformación desalinea la rueda)
    this.wheelNodes = this.vehicle.wheels.map((w) => {
      const x = w.mount[0] + this.com.x, y = w.mount[1] + this.com.y - 0.15, z = w.mount[2] + this.com.z;
      return near([x, y, z], 0.42);
    });
    // nodos del vano motor
    const eb = this.spec.engineBay;
    this.engineNodes = near([0, eb.y, eb.z, 0.4, eb.y, eb.z, -0.4, eb.y, eb.z], 0.5);
  }

  setupRealLights() {
    this.spots = [];
    for (const side of [1, -1]) {
      const unit = this.lights.find((l) => l.type === 'head' && l.side === side);
      if (!unit) continue;
      const s = new THREE.SpotLight(0xfff1dd, 0, 60, 0.42, 0.55, 1.4);
      s.position.copy(unit.pos).add(new THREE.Vector3(0, 0, 0.05));
      s.target.position.copy(unit.pos).add(new THREE.Vector3(0.6 * side, -0.9, 12));
      s.castShadow = false;
      this.design.add(s, s.target);
      this.spots.push({ light: s, unit, side });
    }
    const tail = new THREE.PointLight(0xff1a0a, 0, 6, 2);
    tail.position.set(0, 0.8, this.shape.zR - 0.3);
    this.design.add(tail);
    this.tailLight = tail;
    const rev = new THREE.PointLight(0xffffff, 0, 8, 2);
    rev.position.set(0, 0.5, this.shape.zR - 0.4);
    this.design.add(rev);
    this.revLight = rev;
  }

  setColor(hex) {
    this.paint.color.set(hex);
  }

  // ---------------- actualización por cuadro ----------------
  update(dt, st) {
    const v = this.vehicle;
    const b = v.body;
    this.root.position.set(b.pos[0], b.pos[1], b.pos[2]);
    this.root.quaternion.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]);
    // ruedas
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i];
      const vis = this.wheelVis[i];
      if (w.broken) {
        vis.visible = false;
        continue;
      }
      vis.visible = true;
      vis.position.set(w.mount[0] + w.offset[0] + this.com.x, w.mount[1] + w.offset[1] - w.L + this.com.y, w.mount[2] + w.offset[2] + this.com.z);
      vis.rotation.set(0, w.steer, w.camber * w.side, 'YZX');
      vis.userData.spin.rotation.x = w.angle;
      const sq = w.flat ? 0.88 : 1;
      vis.userData.tire.scale.set(1, sq, sq);
    }
    // volante
    if (this.steeringWheel) this.steeringWheel.rotation.z = -v.steerState * (this.spec.id === 'tesla' ? 1.2 : 2.4);
    this.updateInstruments(dt);
    this.updateDeformation();
    this.updateParts(dt);
    this.updateLights(st, dt);
    // suciedad
    const u = this.paint.userData.uniforms;
    u.uDirt.value = this.dirt;
    u.uWet.value = this.wet;
  }

  updateInstruments(dt) {
    const v = this.vehicle;
    const ins = this.instruments;
    if (!ins) return;
    if (ins.rpmNeedle) {
      const rpm = v.engine.rpm;
      ins.rpmNeedle.parent.rotation.z = -(Math.PI * 0.75 + (rpm / 8000) * Math.PI * 1.5) + Math.PI;
      const kmh = Math.abs(v.speedFwd) * 3.6;
      ins.speedNeedle.parent.rotation.z = -(Math.PI * 0.75 + (kmh / 280) * Math.PI * 1.5) + Math.PI;
    }
    if (ins.screen) {
      this.screenT = (this.screenT || 0) + dt;
      if (this.screenT < 0.12) return;
      this.screenT = 0;
      const { ctx, canvas, texture } = ins.screen;
      const W = canvas.width, H = canvas.height;
      const kmh = Math.round(Math.abs(v.speedFwd) * 3.6);
      const gear = v.gearbox.gear;
      const g = gear < 0 ? 'R' : gear === 0 ? 'N' : this.spec.powertrain.electric ? 'D' : String(gear);
      if (this.spec.id === 'tesla') {
        ctx.fillStyle = '#e8eaec';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#c9ced3';
        for (let i = 0; i < 6; i++) ctx.fillRect(W * 0.45, 30 + i * 45, W * 0.5, 2);
        ctx.fillStyle = '#3a7bd5';
        ctx.fillRect(W * 0.55, H * 0.3, 8, H * 0.5);
        ctx.fillStyle = '#111';
        ctx.font = 'bold 72px sans-serif';
        ctx.fillText(String(kmh), 30, 110);
        ctx.font = '22px sans-serif';
        ctx.fillText('km/h', 34, 140);
        ctx.font = 'bold 30px sans-serif';
        ctx.fillText(g, 34, 200);
        const pw = Math.round(v.engine.load * 100);
        ctx.fillStyle = '#7a7f86';
        ctx.fillRect(30, 230, 160, 10);
        ctx.fillStyle = v.engine.torqueOut < 0 ? '#2db34a' : '#3a7bd5';
        ctx.fillRect(30, 230, 1.6 * pw, 10);
      } else {
        ctx.fillStyle = '#050505';
        ctx.fillRect(0, 0, W, H);
        const rpm = v.engine.rpm;
        const frac = Math.min(1, rpm / 9000);
        for (let i = 0; i < 30; i++) {
          const on = i / 30 < frac;
          ctx.fillStyle = on ? (i > 25 ? '#ff2a1a' : i > 20 ? '#ffb000' : '#e8e8e8') : '#222';
          ctx.fillRect(16 + i * 11.6, 18, 9, 22);
        }
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 64px sans-serif';
        ctx.fillText(g, W / 2 - 18, 120);
        ctx.font = 'bold 34px sans-serif';
        ctx.fillText(String(kmh), 24, 120);
        ctx.font = '16px sans-serif';
        ctx.fillText('KM/H', 26, 145);
        ctx.fillStyle = '#d99a00';
        ctx.fillText('STRADA', W - 90, 145);
      }
      texture.needsUpdate = true;
    }
  }

  updateDeformation() {
    const c = this.collider;
    if (c.version === this.lastVersion) return;
    this.lastVersion = c.version;
    const disp = c.disp;
    const last = this.lastDisp;
    const changed = new Uint8Array(c.n);
    let any = false;
    for (let i = 0; i < c.n; i++) {
      const o = i * 3;
      if (Math.abs(disp[o] - last[o]) + Math.abs(disp[o + 1] - last[o + 1]) + Math.abs(disp[o + 2] - last[o + 2]) > 2e-4) {
        changed[i] = 1;
        any = true;
        last[o] = disp[o]; last[o + 1] = disp[o + 1]; last[o + 2] = disp[o + 2];
      }
    }
    if (!any) return;
    for (const s of this.skins) {
      if (s.detached) continue;
      let hit = false;
      for (const ni of s.nodes)
        if (changed[ni]) {
          hit = true;
          break;
        }
      if (!hit) continue;
      const pos = s.geo.attributes.position.array;
      const dmg = s.isPaint ? s.geo.attributes.aDmg.array : null;
      const { rest, restN, idx, wts, inv } = s;
      const e = inv.elements;
      const cnt = rest.length / 3;
      for (let vi = 0; vi < cnt; vi++) {
        let dx = 0, dy = 0, dz = 0;
        for (let k = 0; k < K; k++) {
          const w = wts[vi * K + k];
          const o = idx[vi * K + k] * 3;
          dx += disp[o] * w; dy += disp[o + 1] * w; dz += disp[o + 2] * w;
        }
        // desplazamiento en espacio de diseño → local de la malla (sólo rotación/escala)
        const lx = e[0] * dx + e[4] * dy + e[8] * dz;
        const ly = e[1] * dx + e[5] * dy + e[9] * dz;
        const lz = e[2] * dx + e[6] * dy + e[10] * dz;
        const mag = Math.sqrt(dx * dx + dy * dy + dz * dz);
        let wr = 0;
        if (mag > 0.004 && restN) {
          const rd = s.restDesign;
          wr = noise3(rd[vi * 3] * 13, rd[vi * 3 + 1] * 13, rd[vi * 3 + 2] * 13) * mag * 0.22 + noise3(rd[vi * 3] * 37, rd[vi * 3 + 1] * 37, rd[vi * 3 + 2] * 37) * mag * 0.07;
        }
        const o3 = vi * 3;
        pos[o3] = rest[o3] + lx + (restN ? restN[o3] * wr : 0);
        pos[o3 + 1] = rest[o3 + 1] + ly + (restN ? restN[o3 + 1] * wr : 0);
        pos[o3 + 2] = rest[o3 + 2] + lz + (restN ? restN[o3 + 2] * wr : 0);
        if (dmg) dmg[vi] = Math.min(1, Math.max(0, (mag - 0.015) * 7));
      }
      s.geo.attributes.position.needsUpdate = true;
      if (dmg) s.geo.attributes.aDmg.needsUpdate = true;
      s.dirty = true;
    }
    // normales: costosas, se recalculan sólo en las mallas tocadas
    for (const s of this.skins) {
      if (s.dirty && s.geo.index) {
        s.geo.computeVertexNormals();
        s.geo.computeBoundingSphere();
      }
      s.dirty = false;
    }
    this.checkBreakage();
  }

  nodeCrush(list) {
    const c = this.collider;
    let max = 0;
    for (const i of list) max = Math.max(max, Math.hypot(c.disp[i * 3], c.disp[i * 3 + 1], c.disp[i * 3 + 2]));
    return max;
  }

  checkBreakage() {
    // cristales
    for (const g of this.glass) {
      if (g.broken || g.mesh.parent === null) continue;
      const crush = this.nodeCrush(g.nodes);
      const lim = g.kind === 'side' ? 0.05 : 0.08;
      if (crush > lim) this.breakGlass(g);
    }
    // luces
    for (const l of this.lights) {
      if (l.broken) continue;
      if (this.nodeCrush(l.nodes) > 0.035) {
        l.broken = true;
        l.mat.emissiveIntensity = 0;
        l.offMat.color.multiplyScalar(0.25);
        l.group.children.forEach((c) => {
          if (c.material === this.m.lens) c.visible = false;
        });
        this.events.push({ type: 'light', pos: this.toWorld(l.pos) });
      }
    }
    // piezas: sueltas o desprendidas
    for (const p of this.parts.values()) {
      if (!p.info || p.state === 'off') continue;
      const crush = this.nodeCrush(p.nodes);
      if (p.info.hinge && p.state === 'on' && crush > p.info.loose) {
        p.state = 'loose';
        p.angVel = (p.info.hinge === 'sag' ? 1.5 : 2.5) * (Math.random() * 0.5 + 0.5);
        this.events.push({ type: 'loose', part: p.name });
      }
      if (crush > p.info.detach) this.detach(p);
    }
    // motor
    const eng = this.nodeCrush(this.engineNodes);
    const v = this.vehicle;
    const prev = v.engine.damage;
    const dmgE = Math.min(1, Math.max(0, (eng - 0.12) / 0.4));
    for (const u of v.units) u.engine.damage = Math.max(u.engine.damage, dmgE);
    if (dmgE > 0.95 && !v.engine.electric) v.engine.stop();
    if (dmgE > prev + 0.05) this.events.push({ type: 'engineDamage', level: dmgE });
    // desalineación de ruedas por deformación cercana
    for (const w of v.wheels) {
      if (w.broken) continue;
      const near = this.wheelNodes?.[w.index];
      if (!near) continue;
      const c = this.collider;
      let dx = 0, dy = 0, dz = 0;
      for (const i of near) {
        dx += c.disp[i * 3] / near.length;
        dy += c.disp[i * 3 + 1] / near.length;
        dz += c.disp[i * 3 + 2] / near.length;
      }
      const m = Math.hypot(dx, dy, dz);
      if (m > 0.04) {
        w.toe = Math.max(-0.2, Math.min(0.2, (dz * 1.1 + dx * 0.6) * w.side * (w.front ? 1 : 0.6)));
        w.camber = Math.max(-0.25, Math.min(0.25, dx * 1.4 * w.side));
        w.offset[0] = Math.max(Math.abs(w.offset[0]), Math.abs(dx * 0.5)) * Math.sign(dx || 1);
        w.offset[2] = dz * 0.5;
      }
      if (m > 0.32 && !w.broken) {
        w.broken = true;
        w.brokenEvent = true;
      }
    }
  }

  breakGlass(g) {
    g.broken = true;
    g.mesh.visible = false;
    this.events.push({ type: 'glass', pos: this.toWorld(g.center), size: g.size.clone(), kind: g.kind });
    // con el cristal roto entra el agua más rápido
    this.vehicle.windowsBroken = (this.vehicle.windowsBroken || 0) + 1;
  }

  toWorld(pDesign) {
    return pDesign.clone().sub(this.com).applyQuaternion(this.root.quaternion).add(this.root.position);
  }

  // dinámica de puertas/capó sueltos (bisagra de 1 grado de libertad)
  updateParts(dt) {
    const v = this.vehicle;
    const b = v.body;
    const acc = b.acc;
    const local = [0, 0, 0];
    b.dirToLocal(acc[0], acc[1] + 9.81, acc[2], local); // aceleración sentida (incluye gravedad)
    const speed = v.speedFwd;
    for (const p of this.parts.values()) {
      if (p.state !== 'loose' || !p.axis) continue;
      const info = p.info;
      // brazo: centro de la pieza respecto a la bisagra (espacio de diseño)
      const c = p.box.getCenter(tmpV).sub(p.pivot);
      let torque = 0;
      if (info.hinge === 'frontY') {
        // aceleración lateral abre/cierra, el viento la cierra
        torque = -local[0] * c.z * p.side * 0.8 - local[2] * 0.05 - Math.sign(p.angle) * speed * Math.abs(speed) * 0.02;
      } else if (info.hinge === 'rearX') {
        // el capó suelto se levanta con el viento y cae con la gravedad
        torque = (-local[1] * c.z * 0.6 + speed * Math.abs(speed) * 0.0045 * (speed > 0 ? 1 : 0)) * 1;
      } else if (info.hinge === 'frontX') {
        torque = local[1] * c.z * 0.6 * -1 - local[2] * 0.2;
      } else {
        torque = local[1] * 0.4 + Math.abs(speed) * 0.01;
      }
      p.angVel += (torque * 1.8 - p.angVel * 1.6) * dt;
      p.angle += p.angVel * dt;
      if (p.angle < 0) {
        p.angle = 0;
        p.angVel = -p.angVel * 0.25;
      }
      if (p.angle > info.max) {
        p.angle = info.max;
        if (p.angVel > 4 && Math.abs(speed) > 22) this.detach(p);
        p.angVel = -p.angVel * 0.3;
      }
      p.group.quaternion.setFromAxisAngle(p.axis, p.angle * p.sign);
    }
  }

  // separa una pieza: el juego la convierte en escombro físico
  detach(p) {
    if (p.state === 'off') return;
    p.state = 'off';
    for (const s of this.skins) if (s.part === p.name) s.detached = true;
    for (const g of this.glass) if (g.part === p.name && !g.broken) this.breakGlass(g);
    for (const l of this.lights) if (l.part === p.name) l.broken = true;
    this.root.updateMatrixWorld(true);
    const world = new THREE.Matrix4().copy(p.group.matrixWorld);
    const center = p.box.getCenter(new THREE.Vector3());
    const size = p.box.getSize(new THREE.Vector3());
    // el centro de la pieza (en su propio grupo)
    const local = center.clone().sub(p.pivot || new THREE.Vector3());
    this.events.push({ type: 'detach', part: p.name, group: p.group, world, center: local, size, mass: p.info?.mass || 5 });
  }

  updateLights(st, dt) {
    this.blink = (this.blink + dt) % 0.72;
    const on = this.blink < 0.36;
    const v = this.vehicle;
    const running = v.engine.running || (v.engine.electric && v.ignition);
    for (const l of this.lights) {
      let I = 0;
      if (!l.broken) {
        switch (l.type) {
          case 'head':
            I = st.head === 2 ? 9 : st.head === 1 ? 5 : running && this.spec.id !== 'eleanor' ? 1.2 : 0;
            break;
          case 'fog':
            I = st.fog ? 6 : 0;
            break;
          case 'tail':
            I = (st.brake ? 7 : st.head ? 1.6 : 0) + ((l.side > 0 ? st.indL : st.indR) && this.spec.id === 'eleanor' && on ? 6 : 0);
            break;
          case 'ind':
            I = (l.side > 0 ? st.indL : st.indR) && on ? 7 : 0;
            break;
          case 'rev':
            I = st.reverse ? 5 : 0;
            break;
        }
      }
      l.mat.emissiveIntensity = I;
    }
    if (this.spots) {
      for (const s of this.spots) {
        const ok = !s.unit.broken && st.head > 0;
        s.light.intensity = ok ? (st.head === 2 ? 160 : 70) : 0;
        s.light.distance = st.head === 2 ? 120 : 55;
        s.light.angle = st.head === 2 ? 0.32 : 0.45;
        s.light.target.position.y = s.unit.pos.y + (st.head === 2 ? -0.2 : -0.9);
      }
      const tailOk = this.lights.some((l) => l.type === 'tail' && !l.broken);
      this.tailLight.intensity = tailOk ? (st.brake ? 3 : st.head ? 0.6 : 0) : 0;
      this.revLight.intensity = st.reverse && this.lights.some((l) => l.type === 'rev' && !l.broken) ? 4 : 0;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      if (o.isMesh) o.geometry.dispose();
    });
  }
}
