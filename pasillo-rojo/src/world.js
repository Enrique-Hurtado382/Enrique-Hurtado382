// Builds a level from its layout: corridor, rooms, doors, lights, props,
// pickups and the exit. Also owns collision (axis-aligned boxes), bullet
// raycasts, the pool of real lights that follows the player, and the
// "dollhouse" cut-away used by the 2D side camera.
import * as THREE from 'three';
import { worldMaterial, signTexture } from './textures.js';
import { bake, buildProp, furnishRoom, mats } from './props.js';

const T = 0.2; // wall thickness
const DOOR_H = 2.15;
const _v = new THREE.Vector3();

function rand(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Additive cone of light under a fixture (fake volumetric light). */
function lightConeMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uLevel: { value: 1 } },
    vertexShader: /* glsl */`
      varying float vH; varying vec3 vN; varying vec3 vView;
      void main() {
        vH = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uLevel;
      varying float vH; varying vec3 vN; varying vec3 vView;
      void main() {
        float edge = pow(abs(dot(vN, vView)), 1.6);
        float a = vH * vH * edge * 0.075 * uLevel;
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export class World {
  constructor(scene, layout, bank, { lights = 6 } = {}) {
    this.scene = scene;
    this.layout = layout;
    this.bank = bank;
    this.theme = layout.theme;
    this.W = layout.W;
    this.H = layout.H;
    this.L = layout.L;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.boxes = [];
    this.occluders = [];
    this.fixtures = [];
    this.doors = [];
    this.pickups = [];
    this.vents = [];
    this.spaces = [];
    this.time = 0;
    this.mode2D = false;
    this.cutZ = 99;
    this.laneZ = 0;
    this.rng = rand(layout.def.seed * 7 + 3);
    this.mats = this.makeMaterials();
    this.build();
    // pool of real point lights assigned to the nearest fixtures each frame
    this.pool = [];
    for (let i = 0; i < lights; i++) {
      const l = new THREE.PointLight('#ffffff', 0, 9, 2);
      l.castShadow = false;
      this.group.add(l);
      this.pool.push(l);
    }
    const t = this.theme;
    this.ambient = new THREE.HemisphereLight(t.ambient, '#000000', t.ambientI);
    this.group.add(this.ambient);
    scene.fog = new THREE.FogExp2(t.fog, t.fogDensity);
    scene.background = new THREE.Color(t.fog);
  }

  makeMaterials() {
    const t = this.theme;
    const b = this.bank;
    const m = (spec, extra = {}) => spec && worldMaterial(b, spec.tex, { color: spec.color, grime: spec.grime ?? 0.5, ...extra });
    return {
      floor: m(t.floor, { grime: 0.7 }),
      wall: m(t.wall),
      wainscot: m(t.wainscot),
      ceiling: m(t.ceiling, { grime: 0.3 }),
      roomFloor: m(t.roomFloor, { grime: 0.75 }),
      roomWall: m(t.roomWall),
      base: new THREE.MeshStandardMaterial({ color: '#1b1b1a', roughness: 0.6 }),
      frame: new THREE.MeshStandardMaterial({ color: t.door.frame, roughness: 0.55, metalness: 0.2 }),
      black: new THREE.MeshBasicMaterial({ color: '#000000' }),
    };
  }

  // ---------------------------------------------------------------- helpers
  addBox(x0, x1, y0, y1, z0, z1, material, opts = {}) {
    const w = x1 - x0;
    const h = y1 - y0;
    const d = z1 - z0;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    mesh.receiveShadow = true;
    mesh.castShadow = opts.cast ?? false;
    (opts.parent ?? this.group).add(mesh);
    if (opts.solid !== false) this.boxes.push({ x0, x1, y0, y1, z0, z1, kind: opts.kind ?? 'wall', solid: true, mesh });
    if (opts.occluder !== false) this.occluders.push({ obj: mesh, zMin: z0, zMax: z1, h: y1 - y0, prop: false });
    return mesh;
  }

  /** Wall along X at z ∈ [z0, z1] with openings [[a, b], ...]. */
  wallAlongX(x0, x1, z0, z1, openings, mat, faceMat, opts = {}) {
    const H = this.H;
    const spans = [];
    let cur = x0;
    for (const [a, b] of [...openings].sort((p, q) => p[0] - q[0])) {
      if (a > cur) spans.push([cur, a]);
      cur = Math.max(cur, b);
    }
    if (cur < x1) spans.push([cur, x1]);
    const mats = faceMat ?? mat;
    for (const [a, b] of spans) this.addBox(a, b, 0, H, z0, z1, mats, opts);
    for (const [a, b] of openings) this.addBox(a, b, DOOR_H, H, z0, z1, mats, opts);
    return spans;
  }

  // ---------------------------------------------------------------- build
  build() {
    const { W, H, L, theme } = this;
    const lay = this.layout;
    const r = this.rng;
    const mt = this.mats;
    // corridor space
    this.spaces.push({ id: -1, kind: 'corridor', x0: 0, x1: L, z0: -W / 2, z1: W / 2 });

    // floor + ceiling + end walls
    this.addBox(-T, L + T, -0.3, 0, -W / 2 - T, W / 2 + T, mt.floor, { kind: 'floor', occluder: false });
    this.addBox(-T, L + T, H, H + 0.3, -W / 2 - T, W / 2 + T, mt.ceiling, { kind: 'ceiling', occluder: false });
    this.addBox(-T - 0.3, 0, 0, H, -W / 2 - T, W / 2 + T, mt.wall, { kind: 'wall', occluder: false });
    this.addBox(L, L + T + 0.3, 0, H, -W / 2 - T, W / 2 + T, mt.wall, { kind: 'wall', occluder: false });
    // black section slabs framing the 2D view
    const slab = (y0, y1) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(L + 40, y1 - y0, 0.05), mt.black);
      m.position.set(L / 2, (y0 + y1) / 2, W / 2 + T + 0.02);
      m.visible = false;
      this.group.add(m);
      return m;
    };
    this.slabs = [slab(-6, 0), slab(H, H + 6)];

    // rooms and corridor walls with openings
    const openings = { '-1': [], 1: [] };
    for (const rm of lay.rooms) openings[rm.side].push([rm.doorX - rm.doorW / 2, rm.doorX + rm.doorW / 2]);
    for (const side of [-1, 1]) {
      const z0 = side < 0 ? -W / 2 - T : W / 2;
      const z1 = side < 0 ? -W / 2 : W / 2 + T;
      // box faces: +x, -x, +y, -y, +z, -z
      const corridorFace = side < 0 ? 4 : 5;
      const faces = [mt.wall, mt.wall, mt.wall, mt.wall, mt.roomWall, mt.roomWall];
      faces[corridorFace] = mt.wall;
      faces[side < 0 ? 5 : 4] = mt.roomWall;
      const spans = this.wallAlongX(0, L, z0, z1, openings[side], mt.wall, faces);
      // wainscot, baseboard
      const zf = side < 0 ? -W / 2 : W / 2;
      const wd = theme.wainscot?.depth ?? 0.02;
      for (const [a, b] of spans) {
        if (mt.wainscot) {
          const h = theme.wainscot.h;
          const za = side < 0 ? zf : zf - wd;
          const zb = side < 0 ? zf + wd : zf;
          this.addBox(a, b, 0, h, za, zb, mt.wainscot, { kind: 'wall', solid: wd > 0.1 });
          this.addBox(a, b, h, h + 0.04, side < 0 ? zf : zf - wd - 0.02, side < 0 ? zf + wd + 0.02 : zf, mt.base, { solid: false });
        }
        this.addBox(a, b, 0, 0.1, side < 0 ? zf : zf - wd - 0.015, side < 0 ? zf + wd + 0.015 : zf, mt.base, { solid: false });
      }
    }

    for (const rm of lay.rooms) this.buildRoom(rm);
    this.buildLights();
    this.buildProps();
    this.buildExit();
    this.buildVents();
    this.buildSigns();
    this.buildPickups();
    if (['tunnel', 'lab', 'bunker'].includes(lay.def.theme)) this.buildPipes();
  }

  buildRoom(rm) {
    const { W, H } = this;
    const mt = this.mats;
    const s = rm.side;
    const zNear = s < 0 ? -W / 2 - T : W / 2 + T; // room side of the corridor wall
    const zFar = zNear + s * rm.d;
    const z0 = Math.min(zNear, zFar);
    const z1 = Math.max(zNear, zFar);
    rm.z0 = z0;
    rm.z1 = z1;
    const space = { id: rm.id, kind: 'room', x0: rm.x0, x1: rm.x1, z0, z1, room: rm };
    this.spaces.push(space);
    this.addBox(rm.x0 - T, rm.x1 + T, -0.3, 0, z0 - T, z1 + T, mt.roomFloor, { kind: 'floor' });
    this.addBox(rm.x0 - T, rm.x1 + T, H, H + 0.3, z0 - T, z1 + T, mt.ceiling, { kind: 'ceiling' });
    // back wall + side walls
    this.addBox(rm.x0 - T, rm.x1 + T, 0, H, s < 0 ? z0 - T : z1, s < 0 ? z0 : z1 + T, mt.roomWall);
    this.addBox(rm.x0 - T, rm.x0, 0, H, z0, z1, mt.roomWall);
    this.addBox(rm.x1, rm.x1 + T, 0, H, z0, z1, mt.roomWall);
    // threshold floor inside the wall thickness
    this.addBox(rm.doorX - rm.doorW / 2, rm.doorX + rm.doorW / 2, -0.3, 0.005, s < 0 ? -W / 2 - T : W / 2, s < 0 ? -W / 2 : W / 2 + T, mt.floor, { kind: 'floor', occluder: false });

    // furniture (room local frame: x along corridor, z inward from door wall)
    const items = furnishRoom(rm.kind, rm.x1 - rm.x0, rm.d, this.rng);
    const cx = (rm.x0 + rm.x1) / 2;
    for (const it of items) {
      const obj = bake(it.obj);
      // local z inward → world
      const wz = zNear + s * it.z;
      obj.position.set(cx + it.x, 0, wz);
      obj.rotation.y = (s > 0 ? Math.PI : 0) + it.rot;
      this.group.add(obj);
      const size = it.size;
      if (size) {
        const ext = this.extent(size, obj.rotation.y);
        this.boxes.push({ x0: obj.position.x - ext[0], x1: obj.position.x + ext[0], y0: 0, y1: size[1], z0: wz - ext[1], z1: wz + ext[1], kind: 'prop', solid: true });
      }
      this.occluders.push({ obj, zMin: z0, zMax: z1, h: size ? size[1] : 0.2, prop: false });
    }

    // door
    this.buildDoor(rm, zNear);

    // ceiling light of the room
    const lp = new THREE.Vector3(cx, H - 0.05, (z0 + z1) / 2);
    this.addFixture(lp, { broken: rm.light === 'off', flicker: rm.light === 'flicker', room: rm.id, kind: this.theme.light.kind === 'sconce' ? 'cage' : this.theme.light.kind, zMin: z0 });

    // number plate beside the door (corridor side)
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), new THREE.MeshStandardMaterial({ map: signTexture(rm.label, { w: 256, h: 128, bg: '#e8e4d8', fg: '#1a1a1a', font: 'bold 64px Arial' }), roughness: 0.5 }));
    const pz = s < 0 ? -W / 2 + 0.012 : W / 2 - 0.012;
    plate.position.set(rm.doorX + rm.doorW / 2 + 0.3, 1.6, pz);
    plate.rotation.y = s < 0 ? 0 : Math.PI;
    this.group.add(plate);
    this.occluders.push({ obj: plate, zMin: pz, zMax: pz, h: 0.2, prop: s > 0 });
  }

  extent(size, rot) {
    const c = Math.abs(Math.cos(rot));
    const sn = Math.abs(Math.sin(rot));
    return [(size[0] * c + size[2] * sn) / 2, (size[0] * sn + size[2] * c) / 2];
  }

  buildDoor(rm, zNear) {
    const { W } = this;
    const st = this.theme.door;
    const s = rm.side;
    const w = rm.doorW;
    const zWall = s < 0 ? -W / 2 : W / 2; // corridor face
    const zMid = s < 0 ? -W / 2 - T / 2 : W / 2 + T / 2;
    const leafMat = new THREE.MeshStandardMaterial({ color: st.color, roughness: st.style === 'wood' ? 0.6 : 0.45, metalness: st.style === 'wood' ? 0 : 0.55 });
    const leaf = new THREE.Group();
    const pivot = new THREE.Group();
    const hingeLeft = this.rng() < 0.5;
    const thick = 0.045;
    if (st.style === 'bars') {
      const bar = mats.darkSteel();
      for (let i = 0; i <= 8; i++) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, DOOR_H - 0.05, 6), bar);
        b.position.set(-w / 2 + 0.05 + (i / 8) * (w - 0.1), DOOR_H / 2, 0);
        leaf.add(b);
      }
      for (const y of [0.08, 1.05, DOOR_H - 0.06]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.04), bar);
        b.position.set(0, y, 0);
        leaf.add(b);
      }
      pivot.position.set(rm.doorX, 0, zMid);
      pivot.add(leaf);
    } else {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(w - 0.02, DOOR_H - 0.03, thick), leafMat);
      panel.position.set(w / 2, DOOR_H / 2, 0);
      leaf.add(panel);
      const faceZ = thick / 2 + 0.003;
      for (const sideZ of [1, -1]) {
        if (st.style === 'hospital' || st.style === 'lab' || st.style === 'school') {
          const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.6), mats.glass());
          glass.position.set(w / 2, 1.45, faceZ * sideZ);
          if (sideZ < 0) glass.rotation.y = Math.PI;
          leaf.add(glass);
          const back = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.6), new THREE.MeshStandardMaterial({ color: '#050607', roughness: 0.1, metalness: 0.5 }));
          back.position.set(w / 2, 1.45, (faceZ - 0.002) * sideZ);
          if (sideZ < 0) back.rotation.y = Math.PI;
          leaf.add(back);
        }
        if (st.style === 'hospital' || st.style === 'metal') {
          const kick = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.1, 0.28), mats.steel());
          kick.position.set(w / 2, 0.18, faceZ * sideZ);
          if (sideZ < 0) kick.rotation.y = Math.PI;
          leaf.add(kick);
        }
        if (st.style === 'lab') {
          const stripe = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.08, 0.16), mats.yellow());
          stripe.position.set(w / 2, 0.95, faceZ * sideZ);
          if (sideZ < 0) stripe.rotation.y = Math.PI;
          leaf.add(stripe);
        }
        if (st.style === 'wood') {
          for (const y of [0.6, 1.5]) {
            const p = new THREE.Mesh(new THREE.BoxGeometry(w - 0.3, 0.6, 0.01), leafMat);
            p.position.set(w / 2, y, (faceZ + 0.002) * sideZ);
            leaf.add(p);
          }
        }
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.05), mats.steel());
        handle.position.set(hingeLeft ? w - 0.12 : 0.12, 1.02, (faceZ + 0.025) * sideZ);
        leaf.add(handle);
      }
      leaf.position.x = hingeLeft ? 0 : -w;
      if (!hingeLeft) { leaf.scale.x = 1; }
      pivot.position.set(rm.doorX + (hingeLeft ? -w / 2 : w / 2), 0, zMid);
      pivot.add(leaf);
    }
    pivot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(pivot);
    // frame casing on the corridor side
    const cas = this.mats.frame;
    const cz = s < 0 ? zWall + 0.02 : zWall - 0.02;
    const casing = new THREE.Group();
    for (const dx of [-w / 2 - 0.04, w / 2 + 0.04]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, DOOR_H + 0.06, 0.04), cas);
      m.position.set(rm.doorX + dx, DOOR_H / 2, cz);
      casing.add(m);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.08, 0.04), cas);
    top.position.set(rm.doorX, DOOR_H + 0.04, cz);
    casing.add(top);
    this.group.add(casing);
    this.occluders.push({ obj: casing, zMin: Math.min(cz, zWall), zMax: cz, h: 2.2, prop: false });

    const box = { x0: rm.doorX - w / 2, x1: rm.doorX + w / 2, y0: 0, y1: DOOR_H, z0: zMid - 0.06, z1: zMid + 0.06, kind: 'door', solid: true, bulletsPass: st.style === 'bars' };
    this.boxes.push(box);
    const door = {
      id: this.doors.length, room: rm, side: s, x: rm.doorX, w, pivot, leaf, box, style: st.style,
      open: rm.open ? 1 : 0, target: rm.open ? 1 : 0, hingeLeft, hp: st.style === 'bars' ? 260 : 160, broken: false, shake: 0,
      zWall, zMid,
      // points just outside / inside the doorway, used by the zombies to path through
      outside: new THREE.Vector3(rm.doorX, 0, zWall - s * 0.7),
      inside: new THREE.Vector3(rm.doorX, 0, zNear + s * 0.7),
    };
    rm.door = door;
    this.doors.push(door);
    this.occluders.push({ obj: pivot, zMin: zMid - 0.1, zMax: zMid + w, h: 2.1, prop: false, door });
    this.applyDoor(door);
  }

  applyDoor(door) {
    const s = door.side;
    if (door.style === 'bars') {
      door.leaf.position.x = -door.open * (door.w - 0.1) * (door.hingeLeft ? 1 : -1);
    } else {
      // swing into the room
      const dir = (door.hingeLeft ? 1 : -1) * (s < 0 ? 1 : -1);
      door.pivot.rotation.y = door.open * dir * 1.75 + (door.shake > 0 ? Math.sin(this.time * 60) * door.shake * 0.04 : 0);
      if (door.broken) door.pivot.rotation.z = 0.08 * (door.hingeLeft ? 1 : -1);
    }
    door.box.solid = door.open < 0.35;
  }

  /** Damage from zombies hitting a closed door. Returns true when it breaks. */
  hitDoor(door, dmg) {
    if (door.open > 0.5) return false;
    door.hp -= dmg;
    door.shake = 1;
    if (door.hp <= 0) {
      door.broken = true;
      door.target = 1;
      door.locked = false;
      return true;
    }
    return false;
  }

  toggleDoor(door) {
    if (door.locked) return false;
    door.target = door.target > 0.5 ? 0 : 1;
    return true;
  }

  // ---------------------------------------------------------------- lights
  addFixture(pos, { broken = false, flicker = false, emergency = false, room = null, kind = 'panel', zMin = null }) {
    const lt = this.theme.light;
    const color = new THREE.Color(emergency ? '#ff2a1a' : lt.color);
    const group = new THREE.Group();
    group.position.copy(pos);
    const emissive = new THREE.MeshStandardMaterial({ color: '#cfcfcf', emissive: color, emissiveIntensity: 0, roughness: 0.4 });
    let lightOffset = -0.25;
    if (kind === 'panel') {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.6), mats.white());
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.5), emissive);
      glow.rotation.x = Math.PI / 2;
      glow.position.y = -0.027;
      group.add(housing, glow);
    } else if (kind === 'tube') {
      group.position.y -= 0.35;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.07, 0.22), mats.darkSteel());
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.25, 8), emissive);
      tube.rotation.z = Math.PI / 2;
      tube.position.y = -0.05;
      group.add(housing, tube);
      for (const x of [-0.5, 0.5]) {
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.35, 4), mats.black());
        wire.position.set(x, 0.2, 0);
        group.add(wire);
      }
      lightOffset = -0.15;
    } else if (kind === 'sconce') {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.04), mats.darkWood());
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.2, 10, 1, true), emissive);
      shade.position.set(0, 0.06, pos.z > 0 ? -0.12 : 0.12);
      group.add(plate, shade);
      lightOffset = 0;
    } else {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), emissive);
      bulb.position.y = -0.12;
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 6, 1, true), new THREE.MeshStandardMaterial({ color: '#222', wireframe: true }));
      cage.position.y = -0.12;
      group.add(bulb, cage);
      lightOffset = -0.2;
    }
    this.group.add(group);
    let cone = null;
    if (kind !== 'sconce' && !broken) {
      const h = this.H - 0.3;
      const geo = new THREE.CylinderGeometry(kind === 'panel' ? 0.45 : 0.25, 1.5, h, 16, 1, true);
      geo.translate(0, -h / 2, 0);
      cone = new THREE.Mesh(geo, lightConeMaterial(color));
      cone.position.copy(pos);
      cone.renderOrder = 5;
      this.group.add(cone);
    }
    const f = {
      pos: pos.clone().add(new THREE.Vector3(0, lightOffset, 0)), color, base: emergency ? 3.5 : lt.intensity * (room !== null ? 0.8 : 1),
      broken: broken && !emergency, flicker, emergency, emissive, cone, room, group, level: 0, seed: this.rng() * 100, distance: emergency ? 7 : 9,
    };
    if (kind === 'sconce') f.base *= 1.1;
    this.fixtures.push(f);
    this.occluders.push({ obj: group, zMin: zMin ?? pos.z - 0.6, zMax: pos.z + 0.6, h: 0.1, prop: kind === 'sconce' && pos.z > 0 });
    if (cone) this.occluders.push({ obj: cone, zMin: zMin ?? pos.z - 1.5, zMax: pos.z + 1.5, h: 2, prop: false });
    return f;
  }

  buildLights() {
    for (const l of this.layout.lights) {
      const kind = this.theme.light.kind;
      const y = kind === 'sconce' ? 2.05 : this.H - 0.02;
      this.addFixture(new THREE.Vector3(l.x, y, l.z), { broken: l.broken, flicker: l.flicker, emergency: l.emergency, kind });
    }
  }

  fixtureLevel(f, t) {
    if (f.broken) return 0;
    if (f.emergency) return 0.55 + 0.45 * Math.sin(t * 3.2 + f.seed);
    if (!f.flicker) return 1;
    // bursts of fast flicker with dark gaps, like a dying starter
    const slow = Math.sin(t * 0.7 + f.seed) * 0.5 + 0.5;
    if (slow > 0.72) {
      const n = Math.sin(t * 47 + f.seed * 3) * Math.sin(t * 31.7 + f.seed);
      return n > 0.1 ? 1 : 0.05;
    }
    if (slow < 0.12) return 0.02;
    return Math.sin(t * 120 + f.seed) > -0.92 ? 1 : 0.3;
  }

  // ---------------------------------------------------------------- props
  placeProp(type, x, z, rot, seed, side) {
    const res = buildProp(type, seed);
    const obj = bake(res.obj);
    obj.position.set(x, 0, z);
    obj.rotation.y = rot;
    this.group.add(obj);
    if (res.size) {
      const ext = this.extent(res.size, rot);
      this.boxes.push({ x0: x - ext[0], x1: x + ext[0], y0: 0, y1: res.size[1], z0: z - ext[1], z1: z + ext[1], kind: 'prop', solid: true });
      this.occluders.push({ obj, zMin: z - ext[1], zMax: z + ext[1], h: res.size[1], prop: true });
    } else {
      this.occluders.push({ obj, zMin: z - 0.5, zMax: z + 0.5, h: 0.2, prop: true });
    }
    if (res.pool) this.bloodSpots = [...(this.bloodSpots ?? []), new THREE.Vector3(x, 0, z)];
    void side;
    return obj;
  }

  buildProps() {
    const { W } = this;
    const wd = this.theme.wainscot?.depth ?? 0.02;
    for (const p of this.layout.props) {
      const probe = buildProp(p.type, p.seed);
      const d = probe.size ? probe.size[2] : 0.6;
      const z = p.side * (W / 2 - wd - d / 2 - 0.06);
      const rot = (p.side > 0 ? Math.PI : 0) + p.rot;
      this.placeProp(p.type, p.x, z, rot, p.seed, p.side);
    }
  }

  buildPipes() {
    const { L, H, W } = this;
    const m = mats.rust();
    for (const [z, r] of [[-W / 2 + 0.25, 0.12], [-W / 2 + 0.55, 0.07], [W / 2 - 0.3, 0.09]]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 10), m);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(L / 2, H - 0.25 - r, z);
      this.group.add(pipe);
      this.occluders.push({ obj: pipe, zMin: z - r, zMax: z + r, h: 0.2, prop: z > 0 });
    }
  }

  buildExit() {
    const { L, W, H } = this;
    const g = new THREE.Group();
    const leafMat = new THREE.MeshStandardMaterial({ color: '#5a6066', roughness: 0.4, metalness: 0.7 });
    const leaves = [];
    for (const s of [-1, 1]) {
      const p = new THREE.Group();
      p.position.set(L - 0.02, 0, s * 0.8);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.06, DOOR_H + 0.1, 0.78), leafMat);
      leaf.position.set(0, (DOOR_H + 0.1) / 2, -s * 0.39);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.6), mats.steel());
      bar.position.set(-0.06, 1.0, -s * 0.39);
      p.add(leaf, bar);
      g.add(p);
      leaves.push(p);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.3), new THREE.MeshStandardMaterial({
      map: signTexture('SALIDA', { w: 256, h: 96, bg: '#0b6a2f', fg: '#eaffea', font: 'bold 60px Arial' }),
      emissive: '#ffffff', emissiveIntensity: 0.9, roughness: 0.4,
    }));
    sign.material.emissiveMap = sign.material.map;
    sign.position.set(L - 0.03, DOOR_H + 0.35, 0);
    sign.rotation.y = -Math.PI / 2;
    g.add(sign);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff2020', emissiveIntensity: 2 }));
    lamp.position.set(L - 0.05, DOOR_H + 0.12, 1.1);
    g.add(lamp);
    this.group.add(g);
    this.exit = { pos: new THREE.Vector3(L - 0.6, 0, 0), leaves, lamp, open: 0, unlocked: false, sign };
    const glow = new THREE.PointLight('#30ff70', 1.5, 4, 2);
    glow.position.set(L - 0.4, DOOR_H + 0.3, 0);
    this.group.add(glow);
    // entrance door behind the player (decor)
    const ent = new THREE.Mesh(new THREE.BoxGeometry(0.06, DOOR_H + 0.1, 1.6), leafMat);
    ent.position.set(0.03, (DOOR_H + 0.1) / 2, 0);
    this.group.add(ent);
    void H; void W;
  }

  setExitUnlocked(on) {
    this.exit.unlocked = on;
    this.exit.lamp.material.emissive.set(on ? '#20ff40' : '#ff2020');
  }

  buildVents() {
    const { H } = this;
    for (const v of this.layout.vents) {
      const g = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.03, 0.6), mats.darkSteel());
      g.add(frame);
      for (let i = 0; i < 6; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.02, 0.03), mats.black());
        slat.position.set(0, -0.01, -0.24 + i * 0.096);
        slat.rotation.x = 0.6;
        g.add(slat);
      }
      g.position.set(v.x, H - 0.01, v.z);
      this.group.add(g);
      this.vents.push({ pos: new THREE.Vector3(v.x, H, v.z), obj: g, used: 0 });
      this.occluders.push({ obj: g, zMin: v.z - 0.3, zMax: v.z + 0.3, h: 0.1, prop: false });
    }
  }

  buildSigns() {
    const { L, W } = this;
    const list = this.theme.signs;
    let i = 0;
    for (let x = 9; x < L - 6; x += 13 + this.rng() * 8) {
      const side = this.rng() < 0.7 ? -1 : 1;
      const z = side * (W / 2 - 0.012);
      if (this.layout.rooms.some((rm) => rm.side === side && Math.abs(rm.doorX - x) < 1.4)) continue;
      const text = list[i++ % list.length];
      const red = /PELIGRO|RIESGO|RESTRINGID|NO PASAR|PROHIBIDO/.test(text);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.32), new THREE.MeshStandardMaterial({
        map: signTexture(text, { w: 768, h: 160, bg: red ? '#8a1a14' : '#1d3d5c', fg: '#f2efe6', font: 'bold 70px Arial' }), roughness: 0.6,
      }));
      m.position.set(x, 2.15, z);
      m.rotation.y = side < 0 ? 0 : Math.PI;
      this.group.add(m);
      this.occluders.push({ obj: m, zMin: z, zMax: z, h: 0.3, prop: side > 0 });
    }
  }

  // ---------------------------------------------------------------- pickups
  buildPickups() {
    for (const p of this.layout.loot) this.addPickup(p.kind, new THREE.Vector3(p.x, 0, p.z), p.room ?? null);
  }

  addPickup(kind, pos, room = null, amount = null) {
    const g = new THREE.Group();
    let glowColor = '#ffd27a';
    if (kind === 'ammo') {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.22), new THREE.MeshStandardMaterial({ color: '#3d4a2a', roughness: 0.6, metalness: 0.3 }));
      b.position.y = 0.1;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.03, 0.23), mats.darkSteel());
      lid.position.y = 0.21;
      const label = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.08), new THREE.MeshStandardMaterial({ map: signTexture('MUNICIÓN', { w: 256, h: 96, bg: '#c9a640', fg: '#111', font: 'bold 44px Arial' }) }));
      label.position.set(0, 0.11, 0.111);
      g.add(b, lid, label);
    } else if (kind === 'medkit') {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.24), new THREE.MeshStandardMaterial({ color: '#e8e8e2', roughness: 0.5 }));
      b.position.y = 0.06;
      const cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.005, 0.04), new THREE.MeshStandardMaterial({ color: '#c01818', emissive: '#600', roughness: 0.5 }));
      cross1.position.y = 0.123;
      const cross2 = cross1.clone();
      cross2.rotation.y = Math.PI / 2;
      g.add(b, cross1, cross2);
      glowColor = '#ff8080';
    } else if (kind === 'armor') {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.32), new THREE.MeshStandardMaterial({ color: '#222a22', roughness: 0.85 }));
      v.position.y = 0.04;
      g.add(v);
      glowColor = '#80b0ff';
    } else if (kind === 'cash') {
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.07), new THREE.MeshStandardMaterial({ color: '#5f7a4a', roughness: 0.9 }));
        c.position.set((i % 2) * 0.05, 0.013 + i * 0.026, (i % 3) * 0.02);
        c.rotation.y = i * 0.4;
        g.add(c);
      }
      glowColor = '#a8ff80';
    } else if (kind === 'keycard') {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.004, 0.055), new THREE.MeshStandardMaterial({ color: '#e8e8e8', emissive: '#2266ff', emissiveIntensity: 0.6 }));
      c.position.y = 0.75;
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.73, 10), mats.darkWood());
      stand.position.y = 0.365;
      g.add(c, stand);
      glowColor = '#4080ff';
    } else if (kind === 'weapon') {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.4), new THREE.MeshStandardMaterial({ color: '#3c4a30', roughness: 0.7 }));
      crate.position.y = 0.15;
      g.add(crate);
      glowColor = '#ffd27a';
    }
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.32, 24), new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.01;
    g.add(halo);
    g.position.copy(pos);
    g.traverse((o) => { if (o.isMesh && o !== halo) o.castShadow = true; });
    this.group.add(g);
    const p = { kind, pos: pos.clone(), obj: g, halo, room, taken: false, amount };
    this.pickups.push(p);
    this.occluders.push({ obj: g, zMin: pos.z - 0.2, zMax: pos.z + 0.2, h: 0.3, prop: false, pickup: p });
    return p;
  }

  removePickup(p) {
    p.taken = true;
    this.group.remove(p.obj);
  }

  // ---------------------------------------------------------------- queries
  spaceAt(x, z) {
    const { W } = this;
    if (z >= -W / 2 - 0.1 && z <= W / 2 + 0.1) return this.spaces[0];
    for (let i = 1; i < this.spaces.length; i++) {
      const s = this.spaces[i];
      if (x >= s.x0 - 0.05 && x <= s.x1 + 0.05) {
        if (s.room.side < 0 && z <= -W / 2 && z >= s.z0 - 0.1) return s;
        if (s.room.side > 0 && z >= W / 2 && z <= s.z1 + 0.1) return s;
      }
    }
    return this.spaces[0];
  }

  /** Lane (z) a character walks on in 2D, and the near cut plane of its space. */
  laneOf(space) {
    if (space.kind === 'corridor') return { lane: 0, cut: this.W / 2 };
    const s = space.room.side;
    // far-side rooms are seen through the cut corridor; near-side rooms
    // through their own back wall, which is cut away
    return { lane: (space.z0 + space.z1) / 2, cut: s < 0 ? -this.W / 2 - T : space.z1 };
  }

  /** Ray vs boxes. Returns { t, point, normal, box } or null. */
  raycast(origin, dir, maxDist, { bullets = false } = {}) {
    let best = maxDist;
    let hit = null;
    let nAxis = 0;
    let nSign = 0;
    const ox = origin.x; const oy = origin.y; const oz = origin.z;
    const ix = 1 / (dir.x || 1e-9); const iy = 1 / (dir.y || 1e-9); const iz = 1 / (dir.z || 1e-9);
    for (const b of this.boxes) {
      if (!b.solid) continue;
      if (bullets && b.bulletsPass) continue;
      let t1 = (b.x0 - ox) * ix; let t2 = (b.x1 - ox) * ix;
      let tmin = Math.min(t1, t2); let tmax = Math.max(t1, t2);
      let axis = 0; let sign = t1 < t2 ? -1 : 1;
      t1 = (b.y0 - oy) * iy; t2 = (b.y1 - oy) * iy;
      let a = Math.min(t1, t2);
      if (a > tmin) { tmin = a; axis = 1; sign = t1 < t2 ? -1 : 1; }
      tmax = Math.min(tmax, Math.max(t1, t2));
      t1 = (b.z0 - oz) * iz; t2 = (b.z1 - oz) * iz;
      a = Math.min(t1, t2);
      if (a > tmin) { tmin = a; axis = 2; sign = t1 < t2 ? -1 : 1; }
      tmax = Math.min(tmax, Math.max(t1, t2));
      if (tmax < Math.max(tmin, 0) || tmin > best) continue;
      if (tmin < 0) continue; // inside the box
      best = tmin;
      hit = b;
      nAxis = axis;
      nSign = sign;
    }
    if (!hit) return null;
    const normal = new THREE.Vector3();
    normal.setComponent(nAxis, nSign);
    return { t: best, point: origin.clone().addScaledVector(dir, best), normal, box: hit };
  }

  /** Line of sight between two points (doors and walls block, cell bars do not). */
  clear(a, b) {
    _v.subVectors(b, a);
    const d = _v.length();
    if (d < 1e-4) return true;
    _v.divideScalar(d);
    return !this.raycast(a, _v, d - 0.05, { bullets: true });
  }

  /** Pushes a circle (xz) out of solid boxes. */
  collide(pos, radius, { ignoreDoors = false } = {}) {
    for (const b of this.boxes) {
      if (!b.solid || b.y0 > 1.0 || b.y1 < 0.25) continue;
      if (ignoreDoors && b.kind === 'door') continue;
      const cx = Math.max(b.x0, Math.min(pos.x, b.x1));
      const cz = Math.max(b.z0, Math.min(pos.z, b.z1));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x += (dx / d) * (radius - d);
        pos.z += (dz / d) * (radius - d);
      } else {
        // centre inside the box: push out along the shallowest axis
        const ex = [pos.x - b.x0, b.x1 - pos.x, pos.z - b.z0, b.z1 - pos.z];
        const m = Math.min(...ex);
        if (m === ex[0]) pos.x = b.x0 - radius; else if (m === ex[1]) pos.x = b.x1 + radius;
        else if (m === ex[2]) pos.z = b.z0 - radius; else pos.z = b.z1 + radius;
      }
    }
  }

  /** The door whose doorway is near a position, if any. */
  doorNear(pos, maxDist = 1.4) {
    let best = null;
    let bd = maxDist;
    for (const d of this.doors) {
      const dx = pos.x - d.x;
      const dz = pos.z - d.zMid;
      const dist = Math.hypot(dx, dz);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  // ---------------------------------------------------------------- per frame
  setMode2D(on) {
    this.mode2D = on;
    for (const s of this.slabs) s.visible = on;
    if (!on) for (const o of this.occluders) o.obj.visible = !(o.pickup?.taken);
  }

  update(dt, focus, { laneZ = 0, cutZ = 99 } = {}) {
    this.time += dt;
    const t = this.time;
    // doors
    for (const d of this.doors) {
      if (Math.abs(d.open - d.target) > 0.001 || d.shake > 0) {
        const speed = d.broken ? 6 : 2.2;
        d.open += Math.sign(d.target - d.open) * Math.min(Math.abs(d.target - d.open), dt * speed);
        d.shake = Math.max(0, d.shake - dt * 3);
        this.applyDoor(d);
      }
    }
    // exit doors
    const ex = this.exit;
    if (ex.opening) {
      ex.open = Math.min(1, ex.open + dt * 0.8);
      ex.leaves[0].rotation.y = -ex.open * 1.4;
      ex.leaves[1].rotation.y = ex.open * 1.4;
    }
    // fixtures and the light pool
    for (const f of this.fixtures) {
      const lvl = this.fixtureLevel(f, t);
      f.level = lvl;
      f.emissive.emissiveIntensity = lvl * (f.emergency ? 2.5 : 2.2);
      if (f.cone) f.cone.material.uniforms.uLevel.value = lvl;
      f.score = f.pos.distanceToSquared(focus) / (0.2 + lvl);
    }
    const lit = this.fixtures.filter((f) => f.level > 0.02).sort((a, b) => a.score - b.score);
    this.pool.forEach((light, i) => {
      const f = lit[i];
      if (!f) { light.intensity = 0; return; }
      light.position.copy(f.pos);
      light.color.copy(f.color);
      light.distance = f.distance;
      light.intensity = f.base * f.level;
    });
    // pickups glow
    for (const p of this.pickups) if (!p.taken) p.halo.material.opacity = 0.2 + 0.2 * Math.sin(t * 3 + p.pos.x);
    // dollhouse cut-away for the 2D camera
    if (this.mode2D) {
      this.cutZ = cutZ;
      this.laneZ = laneZ;
      for (const o of this.occluders) {
        if (o.pickup?.taken) { o.obj.visible = false; continue; }
        let hide = o.zMin >= cutZ - 0.05;
        if (!hide && o.prop && o.h > 0.8 && (o.zMin + o.zMax) / 2 > laneZ + 0.45) hide = true;
        o.obj.visible = !hide;
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !Array.isArray(o.material) && o.material.map?.isCanvasTexture) o.material.map.dispose();
    });
  }
}

export { T as WALL_T, DOOR_H };
