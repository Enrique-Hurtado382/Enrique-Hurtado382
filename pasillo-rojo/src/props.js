// Furniture and clutter built from primitives, baked into one mesh per
// material. Every builder returns { obj, size: [w, h, d] } where size is the
// collision box (centred on x/z, from the floor), or null size for clutter.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { signTexture } from './textures.js';

const M = {};
function mat(key, params) {
  if (!M[key]) M[key] = new THREE.MeshStandardMaterial(params);
  return M[key];
}
export const mats = {
  steel: () => mat('steel', { color: '#9ca3a8', roughness: 0.35, metalness: 0.85 }),
  darkSteel: () => mat('darkSteel', { color: '#3a3e42', roughness: 0.5, metalness: 0.7 }),
  rust: () => mat('rustP', { color: '#5b3a26', roughness: 0.85, metalness: 0.4 }),
  white: () => mat('whiteP', { color: '#d8dcd6', roughness: 0.6 }),
  sheet: () => mat('sheet', { color: '#c9d3d6', roughness: 0.9 }),
  bloodSheet: () => mat('bloodSheet', { color: '#6e1212', roughness: 0.45 }),
  mattress: () => mat('mattress', { color: '#5d7c8c', roughness: 0.8 }),
  black: () => mat('blackP', { color: '#141414', roughness: 0.7 }),
  rubber: () => mat('rubber', { color: '#111111', roughness: 0.95 }),
  plastic: (c) => mat(`plastic${c}`, { color: c, roughness: 0.55 }),
  wood: () => mat('woodP', { color: '#6a4a2e', roughness: 0.7 }),
  darkWood: () => mat('darkWoodP', { color: '#3a2618', roughness: 0.65 }),
  fabric: (c) => mat(`fabric${c}`, { color: c, roughness: 0.95 }),
  glass: () => mat('glassP', { color: '#9fb8c0', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false }),
  liquid: () => mat('liquid', { color: '#2b6b2a', emissive: '#3dff6a', emissiveIntensity: 0.6, roughness: 0.2, transparent: true, opacity: 0.75 }),
  bag: () => mat('bodyBag', { color: '#121418', roughness: 0.35, metalness: 0.1 }),
  yellow: () => mat('hazard', { color: '#b8901a', roughness: 0.6, metalness: 0.2 }),
  paper: () => mat('paper', { color: '#d9d4c4', roughness: 0.95, side: THREE.DoubleSide }),
  lamp: () => mat('lampGlow', { color: '#ffd9a0', emissive: '#ffb860', emissiveIntensity: 1.6, roughness: 0.6 }),
  screen: () => mat('screen', { color: '#0b1a12', emissive: '#2e7a4f', emissiveIntensity: 0.7, roughness: 0.3 }),
};

const box = (w, h, d, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  return mesh;
};
const cyl = (rt, rb, h, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 12) => {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  return mesh;
};
const tube = (ax, ay, az, bx, by, bz, r, m) => {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
};

/** Merges all meshes of a group into one mesh per material (fewer draw calls). */
export function bake(group, { cast = true, receive = true } = {}) {
  group.updateMatrixWorld(true);
  const byMat = new Map();
  const keep = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.keep) { keep.push(o); return; }
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g);
  });
  const out = new THREE.Group();
  for (const [m, list] of byMat) {
    const mesh = new THREE.Mesh(mergeGeometries(list), m);
    mesh.castShadow = cast && !m.transparent;
    mesh.receiveShadow = receive;
    out.add(mesh);
  }
  for (const k of keep) {
    k.updateMatrixWorld(true);
    k.matrix.copy(k.matrixWorld);
    k.matrix.decompose(k.position, k.quaternion, k.scale);
    out.add(k);
  }
  return out;
}

// ------------------------------------------------------------------ corridor props
const B = {
  gurney(r) {
    const g = new THREE.Group();
    const s = mats.steel();
    for (const x of [-0.9, 0.9]) for (const z of [-0.3, 0.3]) {
      g.add(tube(x, 0.1, z, x, 0.62, z, 0.018, s));
      g.add(cyl(0.05, 0.05, 0.03, mats.rubber(), x, 0.06, z, Math.PI / 2));
    }
    g.add(box(1.9, 0.04, 0.66, s, 0, 0.62, 0));
    g.add(box(1.85, 0.12, 0.62, mats.mattress(), 0, 0.7, 0));
    g.add(box(1.4, 0.03, 0.66, r < 0.5 ? mats.bloodSheet() : mats.sheet(), 0.2, 0.775, 0, 0, 0, 0.02));
    g.add(box(0.35, 0.1, 0.45, mats.white(), -0.72, 0.8, 0));
    g.add(tube(-0.95, 0.62, -0.33, -0.95, 1.0, -0.33, 0.015, s));
    g.add(tube(-0.95, 0.62, 0.33, -0.95, 1.0, 0.33, 0.015, s));
    g.add(tube(-0.95, 1.0, -0.33, -0.95, 1.0, 0.33, 0.015, s));
    return { obj: g, size: [1.95, 0.9, 0.7] };
  },
  wheelchair() {
    const g = new THREE.Group();
    const s = mats.steel();
    for (const z of [-0.3, 0.3]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.02, 6, 20), mats.rubber());
      wheel.position.set(-0.05, 0.3, z);
      g.add(wheel);
      g.add(cyl(0.06, 0.06, 0.03, mats.rubber(), 0.3, 0.06, z, Math.PI / 2));
      g.add(tube(0.3, 0.1, z, 0.3, 0.5, z, 0.014, s));
      g.add(tube(-0.15, 0.5, z, 0.35, 0.5, z, 0.014, s));
      g.add(tube(-0.18, 0.5, z, -0.22, 0.95, z, 0.014, s));
    }
    g.add(box(0.45, 0.04, 0.55, mats.fabric('#1d2126'), 0.08, 0.5, 0));
    g.add(box(0.03, 0.4, 0.55, mats.fabric('#1d2126'), -0.2, 0.72, 0, 0, 0, 0.1));
    return { obj: g, size: [0.7, 0.9, 0.66] };
  },
  ivstand() {
    const g = new THREE.Group();
    const s = mats.steel();
    g.add(tube(0, 0.08, 0, 0, 1.9, 0, 0.012, s));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.add(tube(0, 0.08, 0, Math.cos(a) * 0.28, 0.04, Math.sin(a) * 0.28, 0.01, s));
    }
    g.add(tube(-0.12, 1.85, 0, 0.12, 1.85, 0, 0.008, s));
    const bag = box(0.12, 0.2, 0.04, mat('ivbag', { color: '#cfe3e0', roughness: 0.2, transparent: true, opacity: 0.6 }), 0.1, 1.68, 0);
    g.add(bag);
    return { obj: g, size: [0.35, 1.9, 0.35] };
  },
  medcart(r) {
    const g = new THREE.Group();
    const c = mats.plastic(r < 0.5 ? '#a12a2a' : '#2a5ea1');
    g.add(box(0.7, 0.85, 0.48, c, 0, 0.5, 0));
    for (let i = 0; i < 4; i++) g.add(box(0.66, 0.012, 0.01, mats.darkSteel(), 0, 0.25 + i * 0.18, 0.245));
    g.add(box(0.74, 0.04, 0.52, mats.white(), 0, 0.94, 0));
    for (const x of [-0.3, 0.3]) for (const z of [-0.2, 0.2]) g.add(cyl(0.04, 0.04, 0.03, mats.rubber(), x, 0.05, z, Math.PI / 2));
    return { obj: g, size: [0.74, 1.0, 0.52] };
  },
  chairs(r) {
    const g = new THREE.Group();
    const c = mats.plastic(['#3d5a73', '#6b6b6b', '#7a4a2a'][Math.floor(r * 3)]);
    g.add(box(1.6, 0.05, 0.06, mats.darkSteel(), 0, 0.42, -0.05));
    for (let i = -1; i <= 1; i++) {
      g.add(box(0.46, 0.04, 0.44, c, i * 0.52, 0.46, 0));
      g.add(box(0.46, 0.42, 0.04, c, i * 0.52, 0.7, -0.22, -0.12));
    }
    for (const x of [-0.7, 0.7]) g.add(tube(x, 0, -0.05, x, 0.42, -0.05, 0.02, mats.darkSteel()));
    return { obj: g, size: [1.6, 0.9, 0.5] };
  },
  bin(r) {
    const g = new THREE.Group();
    const c = mats.plastic(r < 0.5 ? '#2c4a2c' : '#4a4a4a');
    g.add(cyl(0.22, 0.19, 0.62, c, 0, 0.31, 0, 0, 0, 0, 14));
    g.add(cyl(0.235, 0.235, 0.04, mats.black(), 0, 0.63, 0, 0, 0, 0, 14));
    return { obj: g, size: [0.45, 0.65, 0.45] };
  },
  bodybag(r) {
    const g = new THREE.Group();
    const geo = new THREE.CapsuleGeometry(0.24, 1.3, 6, 12);
    geo.scale(1, 1, 0.55);
    const m = new THREE.Mesh(geo, mats.bag());
    m.rotation.z = Math.PI / 2;
    m.rotation.y = (r - 0.5) * 0.6;
    m.position.y = 0.14;
    g.add(m);
    g.add(box(1.2, 0.01, 0.02, mats.steel(), 0, 0.27, 0.1, 0, m.rotation.y));
    return { obj: g, size: null, pool: true };
  },
  bench() {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) g.add(box(1.8, 0.03, 0.09, mats.wood(), 0, 0.45, -0.16 + i * 0.11));
    for (let i = 0; i < 3; i++) g.add(box(1.8, 0.09, 0.03, mats.wood(), 0, 0.62 + i * 0.12, -0.24, -0.15));
    for (const x of [-0.75, 0.75]) {
      g.add(box(0.05, 0.45, 0.4, mats.darkSteel(), x, 0.22, 0));
      g.add(box(0.05, 0.4, 0.05, mats.darkSteel(), x, 0.65, -0.23, -0.15));
    }
    return { obj: g, size: [1.8, 0.9, 0.5] };
  },
  vending(r) {
    const g = new THREE.Group();
    const body = mats.plastic(r < 0.5 ? '#8a1c1c' : '#1c3f8a');
    g.add(box(0.9, 1.85, 0.75, body, 0, 0.925, 0));
    const tex = signTexture(['REFRESCOS', '1,50 €'], { w: 256, h: 512, bg: '#1a1a1a', fg: '#e8e0c8', font: 'bold 34px Arial' });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.2), new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: r < 0.3 ? 0 : 0.55, roughness: 0.2 }));
    panel.position.set(-0.08, 1.1, 0.38);
    panel.userData.keep = true;
    g.add(panel);
    g.add(box(0.6, 0.18, 0.05, mats.black(), -0.08, 0.3, 0.37));
    return { obj: g, size: [0.9, 1.85, 0.75] };
  },
  pillar() {
    const g = new THREE.Group();
    g.add(box(0.55, 3.4, 0.55, mat('pillar', { color: '#b9b3a3', roughness: 0.6 }), 0, 1.7, 0));
    g.add(box(0.58, 0.9, 0.58, mat('pillarLow', { color: '#5f7b8f', roughness: 0.4 }), 0, 0.45, 0));
    return { obj: g, size: [0.58, 3.4, 0.58] };
  },
  debris(r) {
    const g = new THREE.Group();
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.29), mats.paper());
      p.rotation.set(-Math.PI / 2, 0, r * 10 + i);
      p.position.set((Math.sin(i * 7.3 + r) * 0.9), 0.006 + i * 0.0008, Math.cos(i * 3.1 + r) * 0.5);
      g.add(p);
    }
    for (let i = 0; i < 3; i++) g.add(box(0.6, 0.015, 0.6, mat('ceilPiece', { color: '#a9a79d', roughness: 0.95 }), Math.sin(i * 2 + r) * 0.6, 0.01, Math.cos(i * 5) * 0.3, 0.05, i, 0.08));
    return { obj: g, size: null };
  },
  plant() {
    const g = new THREE.Group();
    g.add(cyl(0.2, 0.16, 0.4, mats.plastic('#3b3b3b'), 0, 0.2, 0));
    const leaf = mat('deadLeaf', { color: '#4a4a26', roughness: 0.9, side: THREE.DoubleSide });
    for (let i = 0; i < 9; i++) {
      const l = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.7, 4), leaf);
      l.position.set(Math.cos(i) * 0.08, 0.7, Math.sin(i) * 0.08);
      l.rotation.set(Math.sin(i * 2) * 0.6, 0, Math.cos(i * 2) * 0.6 + (i > 6 ? 1.4 : 0));
      g.add(l);
    }
    return { obj: g, size: [0.4, 1.1, 0.4] };
  },
  cabinet() {
    const g = new THREE.Group();
    g.add(box(0.48, 1.32, 0.6, mat('cab', { color: '#7b8084', roughness: 0.45, metalness: 0.6 }), 0, 0.66, 0));
    for (let i = 0; i < 4; i++) {
      g.add(box(0.44, 0.005, 0.01, mats.black(), 0, 0.33 * i + 0.02, 0.3));
      g.add(box(0.12, 0.02, 0.02, mats.steel(), 0, 0.33 * i + 0.2, 0.31));
    }
    return { obj: g, size: [0.5, 1.32, 0.62] };
  },
  watercooler() {
    const g = new THREE.Group();
    g.add(box(0.32, 0.95, 0.32, mats.white(), 0, 0.475, 0));
    g.add(cyl(0.14, 0.14, 0.42, mat('bottle', { color: '#8fc0d8', roughness: 0.05, transparent: true, opacity: 0.5 }), 0, 1.16, 0));
    return { obj: g, size: [0.35, 1.3, 0.35] };
  },
  copier() {
    const g = new THREE.Group();
    g.add(box(0.85, 0.95, 0.62, mat('copier', { color: '#c9c7c0', roughness: 0.5 }), 0, 0.475, 0));
    g.add(box(0.7, 0.1, 0.5, mat('copierTop', { color: '#53565a', roughness: 0.4 }), 0, 1.0, 0));
    return { obj: g, size: [0.85, 1.05, 0.62] };
  },
  trophy() {
    const g = new THREE.Group();
    g.add(box(1.4, 1.8, 0.4, mats.darkWood(), 0, 0.9, -0.02));
    const gl = box(1.3, 1.1, 0.02, mats.glass(), 0, 1.15, 0.19);
    g.add(gl);
    const gold = mat('gold', { color: '#b8902e', roughness: 0.3, metalness: 1 });
    for (let i = 0; i < 4; i++) g.add(cyl(0.05, 0.03, 0.22, gold, -0.45 + i * 0.3, 1.05 + (i % 2) * 0.4, 0.05));
    return { obj: g, size: [1.4, 1.8, 0.42] };
  },
  sideTable(r) {
    const g = new THREE.Group();
    g.add(box(0.5, 0.05, 0.4, mats.darkWood(), 0, 0.7, 0));
    for (const x of [-0.2, 0.2]) for (const z of [-0.15, 0.15]) g.add(box(0.04, 0.7, 0.04, mats.darkWood(), x, 0.35, z));
    g.add(cyl(0.05, 0.08, 0.3, mats.darkSteel(), 0, 0.87, 0));
    const shade = cyl(0.1, 0.17, 0.2, r < 0.4 ? mats.fabric('#3a2a1e') : mats.lamp(), 0, 1.1, 0);
    g.add(shade);
    return { obj: g, size: [0.5, 0.8, 0.4] };
  },
  luggage(r) {
    const g = new THREE.Group();
    g.add(box(0.45, 0.65, 0.25, mats.plastic(r < 0.5 ? '#22313f' : '#4a2a20'), 0, 0.36, 0, 0, 0, r < 0.3 ? Math.PI / 2 - 0.05 : 0));
    g.add(box(0.2, 0.03, 0.03, mats.black(), 0, 0.71, 0));
    return { obj: g, size: [0.5, 0.7, 0.3] };
  },
  serviceCart() {
    const g = new THREE.Group();
    for (const y of [0.2, 0.55, 0.9]) g.add(box(1.0, 0.03, 0.5, mats.steel(), 0, y, 0));
    for (const x of [-0.48, 0.48]) for (const z of [-0.23, 0.23]) g.add(tube(x, 0.05, z, x, 0.92, z, 0.012, mats.steel()));
    g.add(box(0.3, 0.2, 0.3, mats.white(), -0.25, 1.02, 0));
    g.add(box(0.6, 0.25, 0.4, mats.fabric('#ddd8cc'), 0.1, 0.33, 0));
    return { obj: g, size: [1.0, 1.0, 0.52] };
  },
  barricade(r) {
    const g = new THREE.Group();
    g.add(box(1.5, 0.05, 0.75, mats.wood(), 0, 0.45, 0, Math.PI / 2 - 0.2));
    for (let i = 0; i < 3; i++) g.add(box(1.7, 0.12, 0.03, mats.darkWood(), 0, 0.25 + i * 0.3, 0.18, 0, 0, (r - 0.5) * 0.3 + i * 0.1));
    g.add(box(0.5, 0.5, 0.5, mat('sandbag', { color: '#6b604a', roughness: 1 }), 0.5, 0.25, -0.1));
    return { obj: g, size: [1.6, 0.95, 0.75] };
  },
  labBench() {
    const g = new THREE.Group();
    g.add(box(1.8, 0.05, 0.7, mats.black(), 0, 0.92, 0));
    g.add(box(1.76, 0.88, 0.62, mats.white(), 0, 0.44, -0.02));
    for (let i = 0; i < 4; i++) g.add(cyl(0.04, 0.04, 0.16, mats.glass(), -0.6 + i * 0.35, 1.02, 0.05));
    g.add(box(0.4, 0.3, 0.05, mats.screen(), 0.55, 1.12, -0.2));
    return { obj: g, size: [1.8, 0.95, 0.7] };
  },
  tank(r) {
    const g = new THREE.Group();
    g.add(cyl(0.5, 0.55, 0.3, mats.darkSteel(), 0, 0.15, 0));
    g.add(cyl(0.5, 0.5, 0.2, mats.darkSteel(), 0, 2.1, 0));
    g.add(cyl(0.44, 0.44, 1.65 * (0.4 + r * 0.6), mats.liquid(), 0, 0.3 + 0.82 * (0.4 + r * 0.6), 0));
    g.add(cyl(0.46, 0.46, 1.7, mats.glass(), 0, 1.15, 0));
    return { obj: g, size: [1.0, 2.2, 1.0] };
  },
  barrel(r) {
    const g = new THREE.Group();
    g.add(cyl(0.3, 0.3, 0.9, r < 0.5 ? mats.yellow() : mats.rust(), 0, 0.45, 0, 0, 0, 0, 16));
    for (const y of [0.2, 0.7]) g.add(cyl(0.31, 0.31, 0.04, mats.darkSteel(), 0, y, 0, 0, 0, 0, 16));
    return { obj: g, size: [0.62, 0.9, 0.62] };
  },
  cart() {
    const g = new THREE.Group();
    g.add(box(0.9, 0.03, 0.5, mats.steel(), 0, 0.85, 0));
    g.add(box(0.9, 0.03, 0.5, mats.steel(), 0, 0.3, 0));
    for (const x of [-0.42, 0.42]) for (const z of [-0.22, 0.22]) g.add(tube(x, 0.05, z, x, 0.86, z, 0.012, mats.steel()));
    g.add(box(0.3, 0.25, 0.3, mats.plastic('#b0b6b8'), 0.2, 1.0, 0));
    return { obj: g, size: [0.9, 1.0, 0.5] };
  },
  crate(r) {
    const g = new THREE.Group();
    const s = 0.75 + r * 0.25;
    g.add(box(s, s, s, mats.wood(), 0, s / 2, 0, 0, r * 0.4));
    if (r > 0.6) g.add(box(s * 0.8, s * 0.8, s * 0.8, mats.wood(), 0.05, s + s * 0.4, 0, 0, -r));
    return { obj: g, size: [s * 1.1, r > 0.6 ? s * 1.8 : s, s * 1.1] };
  },
  pipes() {
    return { obj: new THREE.Group(), size: null };
  },
};

export function buildProp(type, seed = 0.5) {
  const b = B[type] ?? B.crate;
  return b(seed);
}

// ------------------------------------------------------------------ room furniture
/**
 * Fills a room (local frame: x along the corridor, z from the door wall (0)
 * inward to `d`, positive). Returns [{ obj, size, x, z, rot }].
 */
export function furnishRoom(kind, w, d, r) {
  const out = [];
  const put = (res, x, z, rot = 0) => { if (res) out.push({ ...res, x, z, rot }); };
  const back = d - 0.45;
  switch (kind) {
    case 'ward': {
      const beds = w > 4.8 ? 2 : 1;
      for (let i = 0; i < beds; i++) {
        const bx = -w / 2 + 1.2 + i * 2.2;
        put(hospitalBed(r() < 0.6), bx, back - 0.6, Math.PI / 2);
        put(B.ivstand(), bx + 0.7, back - 0.3);
      }
      put(B.cabinet(), w / 2 - 0.4, back - 0.1);
      break;
    }
    case 'office':
    case 'guard':
      put(desk(kind === 'guard'), -w / 4, back - 0.5);
      put(B.cabinet(), w / 2 - 0.4, back - 0.1);
      if (r() < 0.6) put(B.plant(), -w / 2 + 0.4, back);
      put(chair(), -w / 4, back - 1.2, r() * 2);
      break;
    case 'meeting':
      put(table(Math.min(w - 1.6, 3), 1.1), 0, d / 2 + 0.3);
      for (let i = 0; i < 4; i++) put(chair(), -1 + i * 0.7, d / 2 + 1.1, r() * 0.8);
      break;
    case 'storage':
    case 'armory':
      put(shelf(), -w / 2 + 1.0, back - 0.05);
      put(shelf(), w / 2 - 1.0, back - 0.05);
      put(B.crate(r()), 0.2, d / 2 + 0.4);
      break;
    case 'bath':
    case 'toilets':
      for (let i = 0; i < Math.floor(w / 1.2); i++) put(stall(), -w / 2 + 0.6 + i * 1.2, back - 0.35);
      break;
    case 'maintenance':
    case 'pump':
      put(machine(), -w / 4, back - 0.4);
      put(B.barrel(r()), w / 2 - 0.5, back - 0.2);
      put(B.barrel(r()), w / 2 - 1.1, back - 0.3);
      break;
    case 'classroom':
      for (let row = 0; row < 2; row++) for (let i = 0; i < Math.floor((w - 1) / 1.1); i++) put(schoolDesk(), -w / 2 + 0.9 + i * 1.1, 1.4 + row * 1.0);
      put(blackboard(Math.min(w - 1, 3)), 0, back + 0.38);
      break;
    case 'lab':
    case 'containment':
      put(B.labBench(), -w / 2 + 1.2, back - 0.3);
      put(B.tank(r()), w / 2 - 0.7, back - 0.5);
      if (kind === 'containment') put(B.tank(r()), w / 2 - 1.9, back - 0.5);
      break;
    case 'hotelroom':
      put(hotelBed(), -w / 2 + 1.3, back - 0.95, 0);
      put(B.sideTable(r()), -w / 2 + 2.6, back - 0.1);
      put(wardrobe(), w / 2 - 0.5, back - 0.2);
      if (r() < 0.5) put(B.luggage(r()), 0.5, 1.2, r());
      break;
    case 'cell':
      put(bunk(), -w / 2 + 1.1, back - 0.35);
      put(toilet(), w / 2 - 0.5, back - 0.2);
      break;
    default:
      put(B.crate(r()), 0, d / 2);
  }
  return out;
}

function hospitalBed(bloody) {
  const g = new THREE.Group();
  const s = mats.steel();
  g.add(box(2.0, 0.1, 0.95, s, 0, 0.5, 0));
  g.add(box(1.95, 0.16, 0.9, mats.mattress(), 0, 0.62, 0));
  g.add(box(1.5, 0.04, 0.95, bloody ? mats.bloodSheet() : mats.sheet(), 0.2, 0.72, 0));
  g.add(box(0.05, 0.6, 0.95, mats.white(), -1.0, 0.75, 0));
  g.add(box(0.05, 0.4, 0.95, mats.white(), 1.0, 0.65, 0));
  for (const x of [-0.9, 0.9]) for (const z of [-0.4, 0.4]) g.add(tube(x, 0.05, z, x, 0.5, z, 0.02, s));
  return { obj: g, size: [2.05, 1.05, 1.0] };
}
function hotelBed() {
  const g = new THREE.Group();
  g.add(box(1.6, 0.35, 2.0, mats.darkWood(), 0, 0.18, 0));
  g.add(box(1.55, 0.25, 1.95, mats.fabric('#d8d0c0'), 0, 0.47, 0));
  g.add(box(1.6, 0.06, 1.3, mats.fabric('#6e1b20'), 0, 0.6, 0.3));
  g.add(box(1.7, 1.0, 0.08, mats.darkWood(), 0, 0.6, -1.0));
  return { obj: g, size: [1.7, 1.0, 2.05] };
}
function desk(monitors) {
  const g = new THREE.Group();
  g.add(box(1.5, 0.04, 0.75, mats.wood(), 0, 0.74, 0));
  g.add(box(0.45, 0.72, 0.7, mats.darkSteel(), 0.5, 0.36, 0));
  g.add(box(0.04, 0.72, 0.7, mats.darkSteel(), -0.72, 0.36, 0));
  g.add(box(0.5, 0.32, 0.04, monitors ? mats.screen() : mats.black(), -0.2, 0.98, -0.2));
  g.add(box(0.06, 0.12, 0.06, mats.black(), -0.2, 0.8, -0.2));
  for (let i = 0; i < 5; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.29), mats.paper());
    p.rotation.set(-Math.PI / 2, 0, i);
    p.position.set(0.2 + i * 0.03, 0.762 + i * 0.001, 0.1);
    g.add(p);
  }
  return { obj: g, size: [1.5, 0.8, 0.78] };
}
function chair() {
  const g = new THREE.Group();
  g.add(box(0.48, 0.07, 0.48, mats.fabric('#202428'), 0, 0.48, 0));
  g.add(box(0.46, 0.5, 0.06, mats.fabric('#202428'), 0, 0.8, -0.22));
  g.add(cyl(0.03, 0.03, 0.4, mats.darkSteel(), 0, 0.26, 0));
  g.add(cyl(0.28, 0.28, 0.03, mats.darkSteel(), 0, 0.06, 0, 0, 0, 0, 5));
  return { obj: g, size: [0.5, 1.0, 0.5] };
}
function table(w, d) {
  const g = new THREE.Group();
  g.add(box(w, 0.05, d, mats.wood(), 0, 0.74, 0));
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) g.add(box(0.06, 0.72, d - 0.2, mats.darkSteel(), x, 0.36, 0));
  return { obj: g, size: [w, 0.78, d] };
}
function shelf() {
  const g = new THREE.Group();
  const s = mats.darkSteel();
  for (const x of [-0.75, 0.75]) for (const z of [-0.2, 0.2]) g.add(box(0.04, 2.0, 0.04, s, x, 1.0, z));
  for (let i = 0; i < 4; i++) {
    g.add(box(1.55, 0.03, 0.44, s, 0, 0.2 + i * 0.55, 0));
    for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) g.add(box(0.38, 0.28, 0.32, mat('cardboard', { color: '#8a6a44', roughness: 0.95 }), -0.5 + j * 0.5, 0.36 + i * 0.55, 0));
  }
  return { obj: g, size: [1.6, 2.0, 0.48] };
}
function stall() {
  const g = new THREE.Group();
  g.add(box(0.04, 1.8, 0.9, mat('stall', { color: '#6b7f7c', roughness: 0.5 }), -0.58, 1.0, 0));
  g.add(toilet().obj);
  return { obj: g, size: [1.2, 1.9, 0.9] };
}
function toilet() {
  const g = new THREE.Group();
  const p = mat('porcelain', { color: '#d9dcd8', roughness: 0.2 });
  g.add(cyl(0.18, 0.14, 0.4, p, 0, 0.2, 0.05));
  g.add(box(0.36, 0.35, 0.16, p, 0, 0.55, -0.18));
  return { obj: g, size: [0.45, 0.6, 0.6] };
}
function machine() {
  const g = new THREE.Group();
  g.add(box(1.2, 1.4, 0.8, mat('machine', { color: '#3d5345', roughness: 0.6, metalness: 0.3 }), 0, 0.7, 0));
  g.add(cyl(0.12, 0.12, 2.2, mats.rust(), 0.4, 1.8, 0, Math.PI / 2, 0, Math.PI / 2));
  g.add(box(0.3, 0.2, 0.04, mats.screen(), -0.3, 1.1, 0.41));
  return { obj: g, size: [1.2, 1.4, 0.8] };
}
function schoolDesk() {
  const g = new THREE.Group();
  g.add(box(0.7, 0.03, 0.5, mats.wood(), 0, 0.72, 0));
  for (const x of [-0.3, 0.3]) for (const z of [-0.2, 0.2]) g.add(tube(x, 0, z, x, 0.71, z, 0.015, mats.darkSteel()));
  g.add(box(0.4, 0.03, 0.4, mats.wood(), 0, 0.45, 0.45));
  g.add(box(0.4, 0.35, 0.03, mats.wood(), 0, 0.68, 0.65));
  return { obj: g, size: [0.7, 0.8, 0.5] };
}
function blackboard(w) {
  const g = new THREE.Group();
  g.add(box(w, 1.1, 0.04, mat('board', { color: '#1f3a2c', roughness: 0.9 }), 0, 1.55, 0));
  g.add(box(w + 0.1, 0.06, 0.1, mats.wood(), 0, 0.98, 0.04));
  return { obj: g, size: null };
}
function wardrobe() {
  const g = new THREE.Group();
  g.add(box(0.9, 2.0, 0.6, mats.darkWood(), 0, 1.0, 0));
  g.add(box(0.005, 1.9, 0.01, mats.black(), 0, 1.0, 0.3));
  return { obj: g, size: [0.9, 2.0, 0.6] };
}
function bunk() {
  const g = new THREE.Group();
  const s = mats.darkSteel();
  for (const y of [0.45, 1.45]) {
    g.add(box(1.95, 0.06, 0.8, s, 0, y, 0));
    g.add(box(1.85, 0.12, 0.75, mats.fabric('#5a5a4a'), 0, y + 0.09, 0));
  }
  for (const x of [-0.95, 0.95]) for (const z of [-0.38, 0.38]) g.add(box(0.05, 1.8, 0.05, s, x, 0.9, z));
  return { obj: g, size: [2.0, 1.8, 0.85] };
}
