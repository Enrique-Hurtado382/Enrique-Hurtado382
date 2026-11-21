// Objetos móviles del mapa (conos, barriles, cajas) y escombros de los
// coches: cuerpos rígidos con esferas de colisión.
import * as THREE from 'three';
import { RigidBody } from '../physics/body.js';
import { Collider } from '../physics/collider.js';

const mats = {};
function mat(name) {
  if (mats[name]) return mats[name];
  const m = {
    cone: new THREE.MeshStandardMaterial({ color: 0xff5a0a, roughness: 0.6 }),
    coneBand: new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4, emissive: 0x333333 }),
    base: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 }),
    barrel: new THREE.MeshStandardMaterial({ color: 0x1d4f9c, roughness: 0.45, metalness: 0.1 }),
    barrelRim: new THREE.MeshStandardMaterial({ color: 0xdedede, roughness: 0.5 }),
    crate: new THREE.MeshStandardMaterial({ color: 0x9b7444, roughness: 0.85 }),
    crateDark: new THREE.MeshStandardMaterial({ color: 0x6c4e2c, roughness: 0.9 }),
  }[name];
  mats[name] = m;
  return m;
}

function boxInertia(m, x, y, z) {
  return [(m * (y * y + z * z)) / 12, (m * (x * x + z * z)) / 12, (m * (x * x + y * y)) / 12];
}

export function makeProp(type) {
  const g = new THREE.Group();
  let mass, I, spheres, floats;
  if (type === 'cone') {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.62, 20, 1, true), mat('cone'));
    cone.position.y = 0.33;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.12, 0.12, 20, 1, true), mat('coneBand'));
    band.position.y = 0.38;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.42), mat('base'));
    base.position.y = 0.02;
    g.add(cone, band, base);
    mass = 3.5;
    I = boxInertia(mass, 0.35, 0.5, 0.35);
    spheres = [
      { x: 0.14, y: 0.06, z: 0.14, r: 0.06 }, { x: -0.14, y: 0.06, z: 0.14, r: 0.06 },
      { x: 0.14, y: 0.06, z: -0.14, r: 0.06 }, { x: -0.14, y: 0.06, z: -0.14, r: 0.06 },
      { x: 0, y: 0.35, z: 0, r: 0.1 }, { x: 0, y: 0.58, z: 0, r: 0.05 },
    ];
    floats = [{ x: 0, y: 0.25, z: 0, vol: 0.004, h: 0.4, area: 0.1, cd: 1, flood: 0 }];
  } else if (type === 'barrel') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 24), mat('barrel'));
    body.position.y = 0.44;
    for (const y of [0.25, 0.63]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.015, 6, 24), mat('barrelRim'));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = y;
      g.add(rim);
    }
    g.add(body);
    mass = 45;
    I = boxInertia(mass, 0.58, 0.88, 0.58);
    spheres = [];
    for (const y of [0.18, 0.7])
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        spheres.push({ x: Math.cos(a) * 0.17, y, z: Math.sin(a) * 0.17, r: 0.13 });
      }
    floats = [{ x: 0, y: 0.44, z: 0, vol: 0.06, h: 0.88, area: 0.4, cd: 1, flood: 0 }];
  } else {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [mat('crate'), mat('crate'), mat('crateDark'), mat('crateDark'), mat('crate'), mat('crate')]);
    box.position.y = 0.5;
    g.add(box);
    for (const s of [-1, 1]) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.12, 1.02), mat('crateDark'));
      plank.position.y = 0.5 + s * 0.38;
      g.add(plank);
    }
    mass = 22;
    I = boxInertia(mass, 1, 1, 1);
    spheres = [];
    for (const x of [-0.38, 0.38]) for (const y of [0.12, 0.88]) for (const z of [-0.38, 0.38]) spheres.push({ x, y, z, r: 0.12 });
    spheres.push({ x: 0, y: 0.5, z: 0, r: 0.38 });
    floats = [{ x: 0, y: 0.5, z: 0, vol: 0.5, h: 1, area: 1, cd: 1.1, flood: 0, floodRate: 0.05 }];
  }
  // el origen del cuerpo es su centro de masas (aprox.)
  const comY = type === 'cone' ? 0.18 : type === 'barrel' ? 0.44 : 0.5;
  for (const s of spheres) s.y -= comY;
  for (const f of floats) f.y -= comY;
  for (const c of g.children) {
    c.position.y -= comY;
    c.castShadow = true;
    c.receiveShadow = true;
  }
  const body = new RigidBody(mass, ...I);
  body.linearDamping = 0.02;
  body.angularDamping = 0.1;
  const collider = new Collider(spheres, { friction: 0.5, stiffness: 2e5 });
  return { kind: 'prop', type, body, collider, floats, visual: g, canSleep: true, comY };
}

// Escombro a partir de una pieza desprendida del coche
export function makeDebris(group, centerLocal, size, mass) {
  const body = new RigidBody(mass, ...boxInertia(mass, Math.max(0.1, size.x), Math.max(0.05, size.y), Math.max(0.1, size.z)));
  body.linearDamping = 0.05;
  body.angularDamping = 0.15;
  // esferas en las esquinas de la caja de la pieza (en coordenadas del centro)
  const hx = Math.max(0.03, size.x / 2 - 0.04), hy = Math.max(0.02, size.y / 2 - 0.03), hz = Math.max(0.03, size.z / 2 - 0.04);
  const r = Math.max(0.03, Math.min(0.09, Math.min(size.x, size.y, size.z) / 2));
  const spheres = [];
  for (const x of [-hx, hx]) for (const y of [-hy, hy]) for (const z of [-hz, hz]) spheres.push({ x, y, z, r });
  const collider = new Collider(spheres, { friction: 0.55, stiffness: 1.5e5 });
  // la malla se reubica para que su centro coincida con el origen del cuerpo
  const holder = new THREE.Group();
  group.position.copy(centerLocal).negate();
  group.quaternion.identity();
  group.scale.set(1, 1, 1);
  holder.add(group);
  return { kind: 'debris', body, collider, visual: holder, canSleep: true, floats: [{ x: 0, y: 0, z: 0, vol: mass / 1800, h: 0.2, area: size.x * size.z * 0.5, cd: 1, flood: 0 }] };
}
