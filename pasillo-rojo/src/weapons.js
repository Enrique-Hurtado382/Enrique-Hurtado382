// Weapon stats and 3D models.
//
// Weapon space: +Z forward (barrel), +Y up, +X is the weapon's LEFT.
// The origin is the palm centre of the right hand on the grip.
//
// gore: r = wound radius (m), d = dent depth (m), hole = fraction of the wound
// that is punched through, power = how easily it tears limbs and heads off.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const WEAPONS = {
  p9: {
    name: 'Pistola P9', cat: 'pistol', slot: 'side', price: 0, dmg: 30, rpm: 380, auto: false, mag: 15, reserve: 120, reload: 1.35,
    spread: 0.022, aimSpread: 0.006, recoil: 0.06, pellets: 1, pen: 0, knock: 0.5, noise: 24, flash: 0.7,
    gore: { r: 0.03, d: 0.01, hole: 0, power: 1 }, sound: { body: 150, crack: 3800, tail: 0.5, vol: 0.75 }, shell: 'pistol',
    desc: 'Fiable y precisa. Hace agujeros pequeños.',
  },
  c45: {
    name: 'Compacta .45', cat: 'pistol', slot: 'side', price: 450, dmg: 44, rpm: 320, auto: false, mag: 8, reserve: 96, reload: 1.4,
    spread: 0.024, aimSpread: 0.007, recoil: 0.09, pellets: 1, pen: 0, knock: 0.8, noise: 26, flash: 0.8,
    gore: { r: 0.038, d: 0.014, hole: 0.05, power: 1.4 }, sound: { body: 120, crack: 3200, tail: 0.6, vol: 0.85 }, shell: 'pistol',
    desc: 'Calibre grueso: heridas más feas que la P9.',
  },
  rev: {
    name: 'Revólver .357', cat: 'pistol', slot: 'side', price: 900, dmg: 88, rpm: 160, auto: false, mag: 6, reserve: 60, reload: 2.4,
    spread: 0.018, aimSpread: 0.004, recoil: 0.18, pellets: 1, pen: 1, knock: 1.6, noise: 32, flash: 1.1,
    gore: { r: 0.05, d: 0.02, hole: 0.3, power: 3 }, sound: { body: 95, crack: 2600, tail: 0.9, vol: 1.0 }, shell: null,
    desc: 'Atraviesa al primero y le deja un boquete.',
  },
  hawk: {
    name: 'Halcón .50', cat: 'pistol', slot: 'side', price: 1800, dmg: 125, rpm: 150, auto: false, mag: 7, reserve: 56, reload: 1.9,
    spread: 0.02, aimSpread: 0.005, recoil: 0.26, pellets: 1, pen: 2, knock: 2.4, noise: 36, flash: 1.4,
    gore: { r: 0.065, d: 0.03, hole: 0.42, power: 4.2 }, sound: { body: 80, crack: 2200, tail: 1.1, vol: 1.1 }, shell: 'rifle',
    desc: 'Una pistola que revienta cabezas.',
  },
  sf9: {
    name: 'Subfusil SF-9', cat: 'smg', slot: 'main', price: 1200, dmg: 24, rpm: 900, auto: true, mag: 32, reserve: 288, reload: 1.7,
    spread: 0.045, aimSpread: 0.018, recoil: 0.03, pellets: 1, pen: 0, knock: 0.35, noise: 24, flash: 0.6,
    gore: { r: 0.028, d: 0.009, hole: 0, power: 0.9 }, sound: { body: 160, crack: 4200, tail: 0.4, vol: 0.65 }, shell: 'pistol',
    desc: 'Lluvia de balas pequeñas. Ideal contra grupos.',
  },
  fa556: {
    name: 'Fusil FA-556', cat: 'rifle', slot: 'main', price: 2200, dmg: 38, rpm: 720, auto: true, mag: 30, reserve: 240, reload: 2.0,
    spread: 0.034, aimSpread: 0.006, recoil: 0.05, pellets: 1, pen: 1, knock: 0.7, noise: 30, flash: 0.9,
    gore: { r: 0.038, d: 0.014, hole: 0.15, power: 2 }, sound: { body: 110, crack: 4800, tail: 0.8, vol: 0.95 }, shell: 'rifle',
    desc: 'Fusil de asalto preciso. Atraviesa a dos.',
  },
  fk762: {
    name: 'Fusil FK-762', cat: 'rifle', slot: 'main', price: 2900, dmg: 54, rpm: 600, auto: true, mag: 30, reserve: 210, reload: 2.3,
    spread: 0.04, aimSpread: 0.01, recoil: 0.08, pellets: 1, pen: 2, knock: 1.1, noise: 33, flash: 1.1,
    gore: { r: 0.05, d: 0.022, hole: 0.3, power: 3 }, sound: { body: 90, crack: 3600, tail: 1.0, vol: 1.05 }, shell: 'rifle',
    desc: 'Pega fuerte y arranca trozos. Retroceso alto.',
  },
  e12: {
    name: 'Escopeta E-12', cat: 'shotgun', slot: 'main', price: 1500, dmg: 19, rpm: 75, auto: false, mag: 6, reserve: 48, reload: 0.55, perShell: true, pump: true,
    spread: 0.075, aimSpread: 0.06, recoil: 0.28, pellets: 9, pen: 0, knock: 3.2, noise: 36, flash: 1.5,
    gore: { r: 0.055, d: 0.03, hole: 0.38, power: 3.2 }, sound: { body: 60, crack: 2000, tail: 1.3, vol: 1.2 }, shell: 'shotgun',
    desc: 'De corredera. A bocajarro destroza cuerpos.',
  },
  rec: {
    name: 'Recortada', cat: 'shotgun', slot: 'side', price: 1100, dmg: 21, rpm: 420, auto: false, mag: 2, reserve: 40, reload: 1.9,
    spread: 0.13, aimSpread: 0.11, recoil: 0.38, pellets: 10, pen: 0, knock: 4, noise: 38, flash: 1.9,
    gore: { r: 0.065, d: 0.035, hole: 0.42, power: 3.5 }, sound: { body: 55, crack: 1800, tail: 1.4, vol: 1.25 }, shell: 'shotgun',
    desc: 'Dos cañones, dos disparos. Arranca extremidades.',
  },
  a12: {
    name: 'Escopeta A-12', cat: 'shotgun', slot: 'main', price: 4200, dmg: 17, rpm: 240, auto: true, mag: 10, reserve: 80, reload: 2.6,
    spread: 0.085, aimSpread: 0.07, recoil: 0.22, pellets: 8, pen: 0, knock: 2.6, noise: 36, flash: 1.5,
    gore: { r: 0.055, d: 0.03, hole: 0.36, power: 3 }, sound: { body: 62, crack: 2100, tail: 1.2, vol: 1.15 }, shell: 'shotgun',
    desc: 'Escopeta automática con cargador. Una picadora.',
  },
  cr308: {
    name: 'Rifle de cerrojo .308', cat: 'sniper', slot: 'main', price: 3500, dmg: 260, rpm: 48, auto: false, mag: 5, reserve: 40, reload: 2.8, bolt: true,
    spread: 0.05, aimSpread: 0.0004, zoom: 3.2, recoil: 0.32, pellets: 1, pen: 4, knock: 3, noise: 40, flash: 1.3,
    gore: { r: 0.075, d: 0.04, hole: 0.55, power: 6 }, sound: { body: 70, crack: 5200, tail: 1.8, vol: 1.3 }, shell: 'rifle',
    desc: 'Atraviesa a cuatro en fila. Las cabezas estallan.',
  },
  al249: {
    name: 'Ametralladora AL-249', cat: 'lmg', slot: 'main', price: 5200, dmg: 40, rpm: 780, auto: true, mag: 100, reserve: 300, reload: 4.2,
    spread: 0.055, aimSpread: 0.022, recoil: 0.045, pellets: 1, pen: 2, knock: 0.9, noise: 34, flash: 1.0, slow: 0.78,
    gore: { r: 0.042, d: 0.016, hole: 0.2, power: 2.5 }, sound: { body: 100, crack: 4400, tail: 0.9, vol: 1.0 }, shell: 'rifle',
    desc: 'Cien balas sin recargar. Pesa: vas más lento.',
  },
  machete: {
    name: 'Machete', cat: 'melee', slot: 'melee', price: 600, dmg: 75, rpm: 75, melee: { range: 1.7, arc: 1.3, swing: 0.8 },
    gore: { r: 0.05, d: 0.03, hole: 0.2, power: 4 }, knock: 1.2, noise: 4,
    desc: 'Silencioso. Corta brazos, piernas y cuellos.',
  },
  saw: {
    name: 'Motosierra', cat: 'melee', slot: 'melee', price: 3800, dmg: 14, rpm: 600, auto: true, mag: 100, reserve: 200, reload: 2.2, fuel: true,
    melee: { range: 1.55, arc: 0.9, continuous: true }, gore: { r: 0.06, d: 0.035, hole: 0.45, power: 5 }, knock: 0.2, noise: 30,
    desc: 'Gasolina y dientes de acero. Lo que sale es carne picada.',
  },
};

export const ORDER = ['p9', 'c45', 'rev', 'hawk', 'rec', 'sf9', 'fa556', 'fk762', 'e12', 'a12', 'cr308', 'al249', 'machete', 'saw'];
export const CAT_LABEL = { pistol: 'Pistola', smg: 'Subfusil', rifle: 'Fusil', shotgun: 'Escopeta', sniper: 'Francotirador', lmg: 'Ametralladora', melee: 'Cuerpo a cuerpo' };

// ------------------------------------------------------------------ models
const MATS = {};
const m = (key, p) => (MATS[key] ??= new THREE.MeshStandardMaterial(p));
const steel = () => m('wSteel', { color: '#2c2f33', roughness: 0.32, metalness: 0.85 });
const blued = () => m('wBlued', { color: '#1d2024', roughness: 0.28, metalness: 0.9 });
const poly = () => m('wPoly', { color: '#161718', roughness: 0.75, metalness: 0.05 });
const tan = () => m('wTan', { color: '#6b5d45', roughness: 0.7 });
const wood = () => m('wWood', { color: '#5b3720', roughness: 0.55 });
const chrome = () => m('wChrome', { color: '#b9bec4', roughness: 0.15, metalness: 1 });
const brass = () => m('wBrass', { color: '#b08a3a', roughness: 0.3, metalness: 1 });
const glass = () => m('wGlass', { color: '#0a1a2a', roughness: 0.05, metalness: 0.6 });
const orange = () => m('wOrange', { color: '#c4561a', roughness: 0.5 });
const blade = () => m('wBlade', { color: '#a9adb0', roughness: 0.25, metalness: 0.95 });

class Parts {
  constructor() { this.byMat = new Map(); this.named = {}; }
  add(geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, name = null) {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.updateMatrix();
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(o.matrix);
    if (name) { (this.named[name] ??= []).push([g, mat]); return this; }
    if (!this.byMat.has(mat)) this.byMat.set(mat, []);
    this.byMat.get(mat).push(g);
    return this;
  }
  box(w, h, d, mat, x, y, z, rx, ry, rz, name) { return this.add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz, name); }
  // cylinder along Z
  cyl(r, len, mat, x, y, z, seg = 12, name = null, r2 = r) { return this.add(new THREE.CylinderGeometry(r2, r, len, seg), mat, x, y, z, Math.PI / 2, 0, 0, name); }
  build() {
    const g = new THREE.Group();
    const strip = (geo) => { for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k); return geo; };
    for (const [mat, list] of this.byMat) {
      const mesh = new THREE.Mesh(mergeGeometries(list.map(strip)), mat);
      mesh.castShadow = true;
      g.add(mesh);
    }
    const named = {};
    for (const [name, list] of Object.entries(this.named)) {
      const sub = new THREE.Group();
      for (const [geo, mat] of list) {
        const mesh = new THREE.Mesh(strip(geo), mat);
        mesh.castShadow = true;
        sub.add(mesh);
      }
      g.add(sub);
      named[name] = sub;
    }
    return { group: g, named };
  }
}

/** A pistol-like grip + trigger guard, shared by most guns. */
function grip(p, mat, angle = 0.28, h = 0.11) {
  p.box(0.03, h, 0.048, mat, 0, -0.01, -0.012, -angle);
  p.box(0.006, 0.006, 0.05, steel(), 0, 0.03, 0.035);
  p.box(0.006, 0.026, 0.006, steel(), 0, 0.018, 0.06);
  p.box(0.004, 0.02, 0.006, steel(), 0, 0.035, 0.03, 0.3);
}

const BUILD = {
  p9() {
    const p = new Parts();
    p.box(0.03, 0.034, 0.19, blued(), 0, 0.058, 0.035);
    p.box(0.028, 0.022, 0.15, poly(), 0, 0.034, 0.03);
    for (let i = 0; i < 6; i++) p.box(0.031, 0.024, 0.003, steel(), 0, 0.06, -0.045 + i * 0.006);
    p.box(0.005, 0.008, 0.008, steel(), 0, 0.079, 0.12);
    p.box(0.012, 0.008, 0.008, steel(), 0, 0.079, -0.05);
    grip(p, poly());
    p.box(0.024, 0.06, 0.035, steel(), 0, -0.02, -0.01, -0.28, 0, 0, 'mag');
    return { ...p.build(), muzzle: [0, 0.058, 0.132], support: 'pistol', eject: [-0.015, 0.075, 0.03], magPos: [0, -0.07, -0.02], slide: true };
  },
  c45() {
    const r = BUILD.p9();
    r.group.scale.set(1.05, 1.05, 0.92);
    return { ...r, muzzle: [0, 0.061, 0.125] };
  },
  rev() {
    const p = new Parts();
    p.cyl(0.011, 0.16, chrome(), 0, 0.06, 0.13);
    p.box(0.012, 0.014, 0.15, chrome(), 0, 0.074, 0.13);
    p.cyl(0.024, 0.048, chrome(), 0, 0.052, 0.035, 12);
    p.box(0.026, 0.06, 0.08, chrome(), 0, 0.045, 0.0);
    p.box(0.008, 0.02, 0.012, steel(), 0, 0.08, -0.035, 0.6);
    p.box(0.032, 0.11, 0.045, wood(), 0, -0.012, -0.022, -0.35);
    p.box(0.006, 0.006, 0.04, chrome(), 0, 0.012, 0.035);
    return { ...p.build(), muzzle: [0, 0.06, 0.212], support: 'pistol', eject: null, magPos: [0, 0.05, 0.035] };
  },
  hawk() {
    const p = new Parts();
    p.box(0.034, 0.042, 0.25, chrome(), 0, 0.062, 0.06);
    p.box(0.03, 0.025, 0.2, steel(), 0, 0.03, 0.05);
    p.box(0.012, 0.01, 0.18, chrome(), 0, 0.087, 0.07);
    grip(p, poly(), 0.25, 0.12);
    p.box(0.026, 0.065, 0.04, steel(), 0, -0.022, -0.012, -0.25, 0, 0, 'mag');
    return { ...p.build(), muzzle: [0, 0.062, 0.185], support: 'pistol', eject: [-0.017, 0.08, 0.05], magPos: [0, -0.075, -0.025], slide: true };
  },
  rec() {
    const p = new Parts();
    for (const x of [0.014, -0.014]) p.cyl(0.0135, 0.4, blued(), x, 0.06, 0.25);
    p.box(0.05, 0.04, 0.12, wood(), 0, 0.03, 0.2);
    p.box(0.05, 0.05, 0.1, blued(), 0, 0.055, 0.02);
    p.box(0.034, 0.12, 0.05, wood(), 0, -0.02, -0.03, -0.45);
    p.box(0.006, 0.006, 0.04, steel(), 0, 0.022, 0.035);
    return { ...p.build(), muzzle: [0, 0.06, 0.45], support: [0.0, 0.0, 0.2], supportGrip: 'fore', eject: null, magPos: [0, 0.06, 0.06] };
  },
  sf9() {
    const p = new Parts();
    p.box(0.042, 0.06, 0.3, poly(), 0, 0.055, 0.06);
    p.cyl(0.018, 0.12, steel(), 0, 0.06, 0.26);
    p.box(0.012, 0.015, 0.2, steel(), 0, 0.094, 0.05);
    grip(p, poly(), 0.2);
    p.box(0.025, 0.17, 0.035, steel(), 0, -0.05, 0.12, 0.08, 0, 0, 'mag');
    for (const y of [0.075, 0.035]) p.cyl(0.005, 0.27, steel(), 0, y, -0.2);
    p.box(0.03, 0.06, 0.012, poly(), 0, 0.055, -0.335);
    return { ...p.build(), muzzle: [0, 0.06, 0.33], support: [0.0, -0.06, 0.12], supportGrip: 'mag', stock: [0, 0.055, -0.34], eject: [-0.022, 0.07, 0.1], magPos: [0, -0.13, 0.12] };
  },
  fa556() {
    const p = new Parts();
    p.box(0.05, 0.07, 0.4, blued(), 0, 0.06, 0.1);
    p.cyl(0.026, 0.3, poly(), 0, 0.068, 0.42, 8);
    p.cyl(0.009, 0.2, steel(), 0, 0.068, 0.66);
    p.cyl(0.013, 0.05, steel(), 0, 0.068, 0.76);
    p.box(0.02, 0.008, 0.62, steel(), 0, 0.104, 0.24);
    p.box(0.034, 0.045, 0.07, poly(), 0, 0.13, 0.04);
    p.add(new THREE.CircleGeometry(0.013, 12), glass(), 0, 0.13, 0.076);
    grip(p, poly(), 0.32);
    p.box(0.028, 0.17, 0.065, steel(), 0, -0.05, 0.1, 0.22, 0, 0, 'mag');
    p.cyl(0.014, 0.2, steel(), 0, 0.06, -0.16);
    p.box(0.04, 0.08, 0.2, poly(), 0, 0.045, -0.24);
    p.box(0.042, 0.11, 0.025, poly(), 0, 0.035, -0.345);
    return { ...p.build(), muzzle: [0, 0.068, 0.79], support: [0.0, 0.035, 0.38], supportGrip: 'fore', stock: [0, 0.05, -0.355], eject: [-0.03, 0.075, 0.06], magPos: [0, -0.12, 0.12] };
  },
  fk762() {
    const p = new Parts();
    p.box(0.05, 0.065, 0.36, steel(), 0, 0.055, 0.1);
    p.box(0.054, 0.05, 0.22, wood(), 0, 0.055, 0.37);
    p.cyl(0.012, 0.16, steel(), 0, 0.09, 0.38);
    p.cyl(0.01, 0.3, steel(), 0, 0.06, 0.6);
    p.box(0.006, 0.03, 0.01, steel(), 0, 0.085, 0.72);
    grip(p, wood(), 0.35);
    p.box(0.028, 0.1, 0.06, steel(), 0, -0.02, 0.11, 0.1, 0, 0, 'mag');
    p.box(0.028, 0.1, 0.055, steel(), 0, -0.1, 0.135, 0.5, 0, 0, 'mag');
    p.box(0.04, 0.07, 0.26, wood(), 0, 0.035, -0.2, 0.08);
    p.box(0.042, 0.11, 0.03, wood(), 0, 0.015, -0.33, 0.08);
    return { ...p.build(), muzzle: [0, 0.06, 0.75], support: [0.0, 0.025, 0.37], supportGrip: 'fore', stock: [0, 0.03, -0.34], eject: [-0.03, 0.07, 0.08], magPos: [0, -0.12, 0.13] };
  },
  e12() {
    const p = new Parts();
    p.box(0.045, 0.07, 0.2, blued(), 0, 0.06, 0.06);
    p.cyl(0.012, 0.5, blued(), 0, 0.075, 0.41);
    p.cyl(0.011, 0.42, blued(), 0, 0.048, 0.37);
    p.cyl(0.025, 0.17, poly(), 0, 0.048, 0.34, 10, 'pump');
    grip(p, poly(), 0.35);
    p.box(0.04, 0.07, 0.3, poly(), 0, 0.04, -0.2, 0.1);
    p.box(0.042, 0.12, 0.03, m('wPad', { color: '#0b0b0b', roughness: 0.95 }), 0, 0.02, -0.355, 0.1);
    p.box(0.008, 0.008, 0.008, chrome(), 0, 0.09, 0.64);
    return { ...p.build(), muzzle: [0, 0.075, 0.66], support: [0.0, 0.025, 0.34], supportGrip: 'fore', stock: [0, 0.03, -0.36], eject: [-0.026, 0.07, 0.07], magPos: [0, 0.03, 0.06], pumpTravel: 0.09 };
  },
  a12() {
    const p = new Parts();
    p.box(0.058, 0.09, 0.42, poly(), 0, 0.06, 0.1);
    p.cyl(0.03, 0.2, poly(), 0, 0.068, 0.4, 8);
    p.cyl(0.016, 0.12, steel(), 0, 0.068, 0.56);
    p.box(0.02, 0.01, 0.4, steel(), 0, 0.11, 0.12);
    grip(p, poly(), 0.3);
    p.box(0.045, 0.16, 0.1, poly(), 0, -0.06, 0.13, 0.1, 0, 0, 'mag');
    p.box(0.04, 0.09, 0.22, poly(), 0, 0.04, -0.2);
    return { ...p.build(), muzzle: [0, 0.068, 0.62], support: [0.0, 0.03, 0.38], supportGrip: 'fore', stock: [0, 0.04, -0.31], eject: [-0.03, 0.08, 0.09], magPos: [0, -0.12, 0.13] };
  },
  cr308() {
    const p = new Parts();
    p.box(0.045, 0.06, 0.25, blued(), 0, 0.06, 0.06);
    p.cyl(0.012, 0.62, blued(), 0, 0.068, 0.5);
    p.cyl(0.017, 0.06, blued(), 0, 0.068, 0.83);
    p.cyl(0.019, 0.3, steel(), 0, 0.125, 0.07);
    p.cyl(0.026, 0.06, steel(), 0, 0.125, 0.23, 12, null, 0.019);
    p.cyl(0.024, 0.05, steel(), 0, 0.125, -0.1, 12, null, 0.019);
    p.add(new THREE.CircleGeometry(0.022, 14), glass(), 0, 0.125, 0.262);
    p.box(0.01, 0.03, 0.01, steel(), 0, 0.1, 0.06);
    p.box(0.052, 0.05, 0.42, tan(), 0, 0.038, 0.32);
    grip(p, tan(), 0.42);
    p.box(0.045, 0.08, 0.32, tan(), 0, 0.035, -0.2, 0.08);
    p.box(0.047, 0.12, 0.03, poly(), 0, 0.02, -0.365, 0.08);
    p.cyl(0.007, 0.06, chrome(), -0.03, 0.06, 0.02, 8, 'bolt');
    p.add(new THREE.SphereGeometry(0.01, 8, 6), chrome(), -0.055, 0.055, 0.0, 0, 0, 0, 'bolt');
    return { ...p.build(), muzzle: [0, 0.068, 0.86], support: [0.0, 0.0, 0.34], supportGrip: 'fore', stock: [0, 0.03, -0.375], eject: [-0.03, 0.07, 0.05], magPos: [0, -0.01, 0.07], scope: [0, 0.125, -0.1] };
  },
  al249() {
    const p = new Parts();
    p.box(0.06, 0.08, 0.44, blued(), 0, 0.06, 0.08);
    p.cyl(0.03, 0.2, poly(), 0, 0.065, 0.4, 8);
    p.cyl(0.013, 0.32, steel(), 0, 0.065, 0.62);
    p.cyl(0.018, 0.06, steel(), 0, 0.065, 0.8);
    p.box(0.012, 0.03, 0.12, steel(), 0, 0.12, 0.18);
    p.box(0.1, 0.11, 0.12, m('wOlive', { color: '#3c4430', roughness: 0.7 }), 0.06, -0.01, 0.12, 0, 0, 0, 'mag');
    grip(p, poly(), 0.3);
    p.box(0.045, 0.09, 0.26, poly(), 0, 0.04, -0.22);
    for (const s of [-1, 1]) p.box(0.008, 0.008, 0.25, steel(), s * 0.02, 0.03, 0.55, 0.2 * s, 0, 0.15 * s);
    return { ...p.build(), muzzle: [0, 0.065, 0.83], support: [0.0, 0.03, 0.4], supportGrip: 'fore', stock: [0, 0.045, -0.35], eject: [-0.035, 0.06, 0.1], magPos: [0.06, -0.01, 0.12] };
  },
  machete() {
    const p = new Parts();
    p.box(0.024, 0.032, 0.13, wood(), 0, 0, 0.0);
    p.box(0.03, 0.04, 0.012, steel(), 0, 0.005, 0.07);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.042, 0);
    shape.quadraticCurveTo(0.06, 0.25, 0.035, 0.46);
    shape.lineTo(0.0, 0.5);
    shape.lineTo(-0.005, 0.25);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false });
    geo.translate(-0.02, 0, -0.002);
    p.add(geo, blade(), 0, 0.0, 0.07, Math.PI / 2, Math.PI / 2, 0);
    return { ...p.build(), muzzle: [0, 0.0, 0.5], support: null, melee: true };
  },
  saw() {
    const p = new Parts();
    p.box(0.12, 0.16, 0.28, orange(), 0.04, 0.06, 0.12);
    p.box(0.1, 0.06, 0.18, poly(), 0.04, 0.0, 0.1);
    p.box(0.02, 0.03, 0.16, poly(), 0.0, 0.0, 0.0);
    p.cyl(0.012, 0.18, poly(), 0.04, 0.17, 0.12, 8);
    p.box(0.012, 0.075, 0.55, steel(), 0.0, 0.05, 0.52);
    p.box(0.016, 0.09, 0.56, m('wChain', { color: '#1a1a1a', roughness: 0.6, metalness: 0.7 }), 0.0, 0.05, 0.525, 0, 0, 0, 'chain');
    return { ...p.build(), muzzle: [0, 0.05, 0.75], support: [0.04, 0.17, 0.12], supportGrip: 'top', melee: true, magPos: [0.08, 0.08, 0.1] };
  },
};

/** Builds the model of a weapon with its handling points as vectors. */
export function buildWeapon(id) {
  const b = BUILD[id]();
  const v = (a) => (a ? new THREE.Vector3(...a) : null);
  const out = {
    id,
    group: b.group,
    named: b.named,
    muzzle: v(b.muzzle),
    support: b.support === 'pistol' ? new THREE.Vector3(0.036, -0.015, 0.0) : v(b.support),
    supportGrip: b.support === 'pistol' ? 'pistol' : b.supportGrip ?? null,
    stock: v(b.stock),
    eject: v(b.eject),
    magPos: v(b.magPos),
    scope: v(b.scope),
    pumpTravel: b.pumpTravel ?? 0,
    melee: !!b.melee,
    slide: !!b.slide,
  };
  out.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return out;
}

/** Small icon of a weapon rendered with the game's renderer (for menus). */
export function weaponIcon(renderer, id, w = 220, h = 110) {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 0.5, -0.5, 0.01, 10);
  const wpn = buildWeapon(id);
  const g = wpn.group;
  g.rotation.y = Math.PI / 2;
  scene.add(g);
  const box = new THREE.Box3().setFromObject(g);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  g.position.sub(c);
  const span = Math.max(size.x, size.y * 2) * 0.58;
  cam.left = -span; cam.right = span; cam.top = span / 2; cam.bottom = -span / 2;
  cam.position.set(0, 0, 3);
  cam.updateProjectionMatrix();
  scene.add(new THREE.HemisphereLight('#ffffff', '#303030', 2.2));
  const key = new THREE.DirectionalLight('#ffffff', 2.5);
  key.position.set(1, 2, 3);
  scene.add(key);
  const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearAlpha();
  renderer.setClearColor('#000000', 0);
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(scene, cam);
  const px = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearAlpha(prevClear);
  rt.dispose();
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}
