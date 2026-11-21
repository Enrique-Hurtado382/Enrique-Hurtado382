// Genera las esferas de colisión (nodos de deformación) y los puntos de
// flotación de un coche a partir de su forma, en coordenadas del cuerpo
// (origen en el centro de masas).
import { BodyShape, COL, NCOL } from './shape.js';
import { Collider } from '../physics/collider.js';
import { BODIES } from './bodies.js';

export function shapeFor(spec) {
  if (!spec._shape) spec._shape = new BodyShape(BODIES[spec.id]);
  return spec._shape;
}

function regionOf(spec, z, col) {
  const wb = spec.dims.wheelbase;
  if (z > wb / 2 - 0.35) return 'front';
  if (z < -wb / 2 + 0.25) return 'rear';
  if (col <= 2) return 'floor';
  if (col >= COL.edge) return 'roof';
  return 'side';
}

const REGION_ID = { front: 0, rear: 1, side: 2, roof: 3, floor: 4 };

export function buildCollider(spec) {
  const shape = shapeFor(spec);
  const com = [0, spec.comHeight, spec.comZ];
  const spheres = [];
  const cols = [0, 3, 7, 10, 13, 16, 19, 22, NCOL - 1];
  const n = 15;
  const zf = shape.zF - 0.09, zr = shape.zR + 0.09;
  const sec = new Float32Array(NCOL * 2);
  for (let k = 0; k <= n; k++) {
    const z = zr + ((zf - zr) * k) / n;
    shape.section(z, sec);
    for (const c of cols) {
      for (const side of c === 0 || c === NCOL - 1 ? [1] : [1, -1]) {
        const x = sec[c * 2], y = sec[c * 2 + 1];
        // normal aproximada en el plano de la sección
        const c0 = Math.max(0, c - 1), c1 = Math.min(NCOL - 1, c + 1);
        const tx = sec[c1 * 2] - sec[c0 * 2], ty = sec[c1 * 2 + 1] - sec[c0 * 2 + 1];
        const tl = Math.hypot(tx, ty) || 1;
        let nx = ty / tl, ny = -tx / tl; // perpendicular hacia fuera
        if (c === 0) { nx = 0; ny = -1; }
        if (c === NCOL - 1) { nx = 0; ny = 1; }
        const reg = regionOf(spec, z, c);
        const r = reg === 'floor' ? 0.13 : 0.12;
        // ¿dentro de un paso de rueda? se mete hacia dentro
        let px = x, py = y;
        const arch = shape.archAt(z, y, x);
        if (arch) px = Math.min(px, arch.inner - 0.02);
        const cx = (px - nx * r) * side, cy = py - ny * r;
        const d = spec.damage[reg];
        spheres.push({ x: cx - com[0], y: cy - com[1], z: z - com[2], r, yieldF: d.yieldF, maxCrush: d.crush, region: REGION_ID[reg] });
      }
    }
  }
  // caras frontal y trasera (paragolpes)
  for (const [zEnd, reg, dir] of [[shape.zF, 'front', -1], [shape.zR, 'rear', 1]]) {
    const zz = zEnd + dir * 0.13;
    const hw = shape.halfW(zz);
    const sill = shape.sill(zz), belt = shape.belt(zz);
    for (const fx of [-0.72, -0.36, 0, 0.36, 0.72])
      for (const fy of [0.25, 0.7]) {
        const y = sill + (belt - sill) * fy;
        const d = spec.damage[reg];
        spheres.push({ x: fx * hw - com[0], y: y - com[1], z: zz - com[2], r: 0.12, yieldF: d.yieldF * 0.9, maxCrush: d.crush, region: REGION_ID[reg] });
      }
  }
  return new Collider(spheres, { deformable: true, friction: 0.42, stiffness: 1.2e6, spread: 0.36 });
}

// Puntos de flotación: volúmenes internos (habitáculo, vano motor, maletero)
export function buildFloats(spec) {
  const shape = shapeFor(spec);
  const com = [0, spec.comHeight, spec.comZ];
  const wb = spec.dims.wheelbase;
  const floats = [];
  const nz = 10;
  const zf = shape.zF - 0.25, zr = shape.zR + 0.25;
  let total = 0;
  for (let k = 0; k <= nz; k++) {
    const z = zr + ((zf - zr) * k) / nz;
    const hw = shape.halfW(z) * 0.8;
    const floor = shape.floor(z) + 0.08;
    const belt = shape.belt(z);
    const top = shape.top(z) - 0.06;
    const levels = [floor + (belt - floor) * 0.25, floor + (belt - floor) * 0.75];
    if (top > belt + 0.15) levels.push(belt + (top - belt) * 0.5);
    for (let li = 0; li < levels.length; li++) {
      const y = levels[li];
      for (const fx of [-0.6, 0, 0.6]) {
        let group = 'cabin';
        if (z > wb / 2 - 0.5) group = spec.engineBay.front ? 'bay' : 'trunk';
        else if (z < -wb / 2 + 0.3) group = spec.engineBay.front || spec.engineBay.battery ? 'trunk' : 'bay';
        const h = li === 2 ? top - belt : (belt - floor) / 2;
        const vol = (hw * 2 * 0.33) * h * ((zf - zr) / nz) * 0.85;
        total += vol;
        floats.push({
          x: fx * hw - com[0],
          y: y - com[1],
          z: z - com[2],
          vol,
          h: Math.max(0.15, h),
          area: 0,
          cd: 0.9,
          flood: 0,
          group,
          floodRate: group === 'cabin' ? (li === 0 ? 0.03 : 0.012) : group === 'bay' ? 0.15 : 0.05,
          maxFlood: group === 'cabin' ? 1 : 0.95,
          rad: 0.5,
        });
      }
    }
  }
  floats.total = total;
  // áreas para el arrastre del agua (frontal, lateral, inferior)
  floats.drag = {
    front: spec.dims.width * spec.dims.height * 0.85,
    side: spec.dims.length * spec.dims.height * 0.8,
    bottom: spec.dims.length * spec.dims.width * 0.8,
    height: spec.dims.height,
  };
  return floats;
}
