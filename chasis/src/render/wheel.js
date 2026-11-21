// Ruedas: neumático (flanco + banda con dibujo), llanta según el estilo,
// disco de freno y pinza. El eje de giro es X local; +X mira hacia fuera.
import * as THREE from 'three';
import { treadNormal } from './textures.js';

const shared = {};

function tireMaterials() {
  if (shared.tire) return shared.tire;
  const tread = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.92, metalness: 0, normalMap: treadNormal('sport') });
  if (tread.normalMap) {
    tread.normalMap.repeat.set(1, 1);
    tread.normalScale.set(1.2, 1.2);
  }
  const wall = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.8, metalness: 0 });
  shared.tire = { tread, wall };
  return shared.tire;
}

// Lathe alrededor de X (convierte perfil [r, x] en geometría)
function latheX(points, segments, uMul = 1) {
  const pts = points.map(([r, x]) => new THREE.Vector2(r, x));
  const g = new THREE.LatheGeometry(pts, segments);
  g.rotateZ(-Math.PI / 2); // eje Y → X
  if (uMul !== 1) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * uMul);
  }
  return g;
}

export function buildTire(radius, width, rimR) {
  const m = tireMaterials();
  const hw = width / 2;
  const sh = Math.min(0.025, (radius - rimR) * 0.25);
  const wallPts = [
    [rimR - 0.005, -hw * 0.86],
    [rimR + (radius - rimR) * 0.25, -hw * 0.99],
    [rimR + (radius - rimR) * 0.6, -hw * 1.0],
    [radius - sh, -hw * 0.94],
  ];
  const g = new THREE.Group();
  const inner = new THREE.Mesh(latheX(wallPts, 48), m.wall);
  const outerPts = wallPts.map(([r, x]) => [r, -x]).reverse();
  const outer = new THREE.Mesh(latheX(outerPts, 48), m.wall);
  const treadPts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const x = -hw * 0.94 + t * hw * 1.88;
    const bulge = 1 - Math.pow(Math.abs(t * 2 - 1), 4);
    treadPts.push([radius - sh + sh * bulge, x]);
  }
  const tread = new THREE.Mesh(latheX(treadPts.reverse(), 72, 3), m.tread);
  g.add(inner, outer, tread);
  for (const c of g.children) {
    c.castShadow = true;
    c.receiveShadow = true;
  }
  return g;
}

function rimMaterial(style) {
  const key = 'rim' + style;
  if (shared[key]) return shared[key];
  let m;
  if (style === 'eleanor') m = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.22 });
  else if (style === 'huracan') m = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.75, roughness: 0.4 });
  else m = new THREE.MeshStandardMaterial({ color: 0x3b3e43, metalness: 0.85, roughness: 0.3 });
  shared[key] = m;
  return m;
}

function chrome() {
  if (!shared.chrome) shared.chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.07 });
  return shared.chrome;
}

// Cara de la llanta: disco con huecos entre radios
function rimFace(style, R) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, R, 0, Math.PI * 2, false);
  let spokes, rIn, rOut, spokeW, twist;
  if (style === 'eleanor') { spokes = 5; rIn = R * 0.3; rOut = R * 0.86; spokeW = 0.33; twist = 0.0; }
  else if (style === 'huracan') { spokes = 10; rIn = R * 0.3; rOut = R * 0.9; spokeW = 0.21; twist = 0.06; }
  else { spokes = 10; rIn = R * 0.28; rOut = R * 0.88; spokeW = 0.2; twist = 0.22; }
  const sector = (Math.PI * 2) / spokes;
  for (let i = 0; i < spokes; i++) {
    const a0 = i * sector + sector * spokeW * 0.5;
    const a1 = (i + 1) * sector - sector * spokeW * 0.5;
    // Huracán: radios en Y (parejas), huecos alternos más estrechos
    let b0 = a0, b1 = a1;
    if (style === 'huracan' && i % 2 === 1) {
      const mid = (a0 + a1) / 2;
      b0 = mid - sector * 0.12;
      b1 = mid + sector * 0.12;
    }
    const hole = new THREE.Path();
    const n = 6;
    for (let k = 0; k <= n; k++) {
      const a = b0 + ((b1 - b0) * k) / n + twist;
      hole[k === 0 ? 'moveTo' : 'lineTo'](Math.cos(a) * rOut, Math.sin(a) * rOut);
    }
    for (let k = n; k >= 0; k--) {
      const a = b0 + ((b1 - b0) * k) / n - twist * 0.3;
      const ri = rIn + (style === 'eleanor' ? R * 0.06 : 0);
      hole.lineTo(Math.cos(a) * ri * (1 + 0.15 * Math.sin((k / n) * Math.PI)), Math.sin(a) * ri * (1 + 0.15 * Math.sin((k / n) * Math.PI)));
    }
    shape.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.028, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 1, curveSegments: 20 });
  g.rotateY(Math.PI / 2); // cara hacia +X
  return g;
}

export function buildRim(style, rimR, width) {
  const g = new THREE.Group();
  const mat = rimMaterial(style);
  const face = new THREE.Mesh(rimFace(style, rimR * 0.97), mat);
  face.position.x = width * 0.32;
  g.add(face);
  // barril
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.98, rimR * 0.98, width * 0.85, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0x55585c, metalness: 0.9, roughness: 0.45, side: THREE.DoubleSide }));
  barrel.rotation.z = Math.PI / 2;
  g.add(barrel);
  // labio exterior
  const lip = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.985, 0.011, 8, 56), style === 'eleanor' ? chrome() : mat);
  lip.rotation.y = Math.PI / 2;
  lip.position.x = width * 0.4;
  g.add(lip);
  // centro
  if (style === 'huracan') {
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.13, rimR * 0.15, 0.05, 6), new THREE.MeshStandardMaterial({ color: 0xb08a2a, metalness: 1, roughness: 0.3 }));
    nut.rotation.z = Math.PI / 2;
    nut.position.x = width * 0.38;
    g.add(nut);
  } else {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.17, rimR * 0.19, 0.03, 24), style === 'eleanor' ? chrome() : new THREE.MeshStandardMaterial({ color: 0x1e1f22, metalness: 0.6, roughness: 0.35 }));
    cap.rotation.z = Math.PI / 2;
    cap.position.x = width * 0.36;
    g.add(cap);
    const lugs = 5;
    for (let i = 0; i < lugs; i++) {
      const a = (i / lugs) * Math.PI * 2;
      const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 6), chrome());
      lug.rotation.z = Math.PI / 2;
      lug.position.set(width * 0.36, Math.cos(a) * rimR * 0.26, Math.sin(a) * rimR * 0.26);
      g.add(lug);
    }
  }
  for (const c of g.children) c.castShadow = true;
  return g;
}

export function buildBrake(rimR, width, caliperColor) {
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.028, 40), new THREE.MeshStandardMaterial({ color: 0x8a8b8d, metalness: 0.9, roughness: 0.35 }));
  disc.rotation.z = Math.PI / 2;
  disc.position.x = width * 0.05;
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.36, rimR * 0.36, 0.05, 24), new THREE.MeshStandardMaterial({ color: 0x2c2d2f, metalness: 0.7, roughness: 0.5 }));
  hat.rotation.z = Math.PI / 2;
  hat.position.x = width * 0.1;
  const caliper = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.68, 0.035, 6, 12, 0.9), new THREE.MeshStandardMaterial({ color: caliperColor, metalness: 0.3, roughness: 0.35 }));
  caliper.rotation.y = Math.PI / 2;
  caliper.rotation.x = Math.PI * 0.62;
  caliper.position.x = width * 0.08;
  return { disc, hat, caliper };
}

// Rueda completa. side: +1 izquierda (cara hacia +X), -1 derecha
export function buildWheel(spec, front, side) {
  const wh = front ? spec.wheels.front : spec.wheels.rear;
  const style = spec.id;
  const rimInch = style === 'eleanor' ? 17 : style === 'huracan' ? 20 : 21;
  const rimR = (rimInch * 0.0254) / 2 + 0.012;
  const root = new THREE.Group();
  const spin = new THREE.Group();
  const mirror = new THREE.Group();
  if (side < 0) mirror.rotation.y = Math.PI;
  const tire = buildTire(wh.radius, wh.width, rimR);
  const rim = buildRim(style, rimR, wh.width);
  const brake = buildBrake(rimR, wh.width, style === 'huracan' ? 0xe8a20c : style === 'tesla' ? 0xb3141c : 0xb5281e);
  mirror.add(tire, rim, brake.disc, brake.hat);
  spin.add(mirror);
  root.add(spin);
  const calGroup = new THREE.Group();
  if (side < 0) calGroup.rotation.y = Math.PI;
  calGroup.add(brake.caliper);
  root.add(calGroup);
  root.userData = { spin, tire, radius: wh.radius, width: wh.width };
  return root;
}
