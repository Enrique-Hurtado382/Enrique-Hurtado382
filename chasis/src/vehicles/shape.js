// Forma paramétrica de la carrocería. La sección transversal en cada
// estación z se construye con 7 puntos de control (bajo centro, borde del
// piso, estribo, punto más ancho, línea de cintura, borde del techo/capó y
// centro superior) unidos con Catmull-Rom centrípeta. Los perfiles a lo largo
// del coche son curvas monótonas. Lo usan la malla visual y las esferas de
// colisión, así física y gráfico coinciden.
import { curve, clamp } from '../physics/util.js';

export const SEG = [3, 3, 3, 4, 5, 7];
export const NCOL = SEG.reduce((a, b) => a + b, 0) + 1; // 26 puntos por media sección
export const COL = { bottom: 0, floor: 3, sill: 6, wide: 9, belt: 13, edge: 18, top: NCOL - 1 };

function crPoint(p0, p1, p2, p3, t, out) {
  // Catmull-Rom centrípeta (alpha = 0.5)
  const d = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-6, 0.5);
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const tt = t1 + (t2 - t1) * t;
  for (let k = 0; k < 2; k++) {
    const a1 = ((t1 - tt) / (t1 - t0)) * p0[k] + ((tt - t0) / (t1 - t0)) * p1[k];
    const a2 = ((t2 - tt) / (t2 - t1)) * p1[k] + ((tt - t1) / (t2 - t1)) * p2[k];
    const a3 = ((t3 - tt) / (t3 - t2)) * p2[k] + ((tt - t2) / (t3 - t2)) * p3[k];
    const b1 = ((t2 - tt) / (t2 - t0)) * a1 + ((tt - t0) / (t2 - t0)) * a2;
    const b2 = ((t3 - tt) / (t3 - t1)) * a2 + ((tt - t1) / (t3 - t1)) * a3;
    out[k] = ((t2 - tt) / (t2 - t1)) * b1 + ((tt - t1) / (t2 - t1)) * b2;
  }
  return out;
}

export class BodyShape {
  constructor(def) {
    this.def = def;
    this.zF = def.zFront;
    this.zR = def.zRear;
    const c = (k) => (Array.isArray(def[k]) ? curve(def[k]) : () => def[k]);
    this.top = c('top');
    this.belt = c('belt');
    this.sill = c('sill');
    this.floor = c('floor');
    this.halfW = c('halfW');
    this.beltW = c('beltW');
    this.edgeW = c('edgeW');
    this.edgeY = c('edgeY');
    this.widePos = def.widePos ?? 0.38;
    this.floorRatio = def.floorRatio ?? 0.8;
    this.sharp = def.sharp || [0, 0, 0, 0, 0, 0]; // por segmento: 0 curvo … 1 recto
    this.arches = def.arches || [];
    this.ends = def.ends || {};
  }

  // Redondeo de los extremos (morro y cola): perfil circular que baja la
  // parte alta, sube la baja y estrecha en planta.
  endFactor(z) {
    const f = this.ends.front, r = this.ends.rear;
    if (f && z > this.zF - f.len) {
      const t = Math.min(1, (z - (this.zF - f.len)) / f.len);
      return [f, 1 - Math.sqrt(Math.max(0, 1 - t * t))];
    }
    if (r && z < this.zR + r.len) {
      const t = Math.min(1, (this.zR + r.len - z) / r.len);
      return [r, 1 - Math.sqrt(Math.max(0, 1 - t * t))];
    }
    return null;
  }

  controlPoints(z) {
    let hw = this.halfW(z);
    let sill = this.sill(z);
    let belt = this.belt(z);
    let floor = this.floor(z);
    let bw = this.beltW(z), ew = this.edgeW(z), ey = this.edgeY(z), top = this.top(z);
    const e = this.endFactor(z);
    if (e) {
      const [p, f] = e;
      top -= p.drop * f;
      ey -= p.drop * f;
      belt -= p.drop * 0.8 * f;
      sill += p.rise * f;
      floor += p.rise * f;
      hw -= p.inset * f;
      bw -= p.inset * 1.08 * f;
      ew -= p.inset * 1.15 * f;
    }
    floor = Math.min(floor, sill - 0.01);
    return [
      [0, floor],
      [hw * this.floorRatio, floor],
      [hw * 0.965, sill],
      [hw, sill + (belt - sill) * this.widePos],
      [bw, belt],
      [ew, ey],
      [0, top],
    ];
  }

  // media sección: NCOL puntos [x, y] desde el centro inferior al superior
  section(z, out = new Float32Array(NCOL * 2)) {
    const P = this.controlPoints(z);
    const ext = [[-P[1][0], P[1][1]], ...P, [-P[5][0], P[5][1]]];
    let k = 0;
    const tmp = [0, 0];
    for (let s = 0; s < SEG.length; s++) {
      const n = SEG[s];
      const sharp = this.sharp[s];
      for (let i = 0; i < n; i++) {
        const t = i / n;
        crPoint(ext[s], ext[s + 1], ext[s + 2], ext[s + 3], t, tmp);
        const lx = P[s][0] + (P[s + 1][0] - P[s][0]) * t;
        const ly = P[s][1] + (P[s + 1][1] - P[s][1]) * t;
        out[k * 2] = tmp[0] + (lx - tmp[0]) * sharp;
        out[k * 2 + 1] = tmp[1] + (ly - tmp[1]) * sharp;
        k++;
      }
    }
    out[k * 2] = 0;
    out[k * 2 + 1] = P[6][1];
    return out;
  }

  // Estaciones a lo largo del coche (más densas en los extremos y en los cortes)
  stations(extra = [], step = 0.045) {
    const zs = new Set();
    for (let z = this.zR; z <= this.zF + 1e-6; z += step) zs.add(+z.toFixed(4));
    for (let i = 1; i <= 6; i++) {
      zs.add(+(this.zF - (i * i) * 0.004).toFixed(4));
      zs.add(+(this.zR + (i * i) * 0.004).toFixed(4));
    }
    zs.add(this.zF);
    zs.add(this.zR);
    for (const z of extra) if (z > this.zR && z < this.zF) zs.add(+z.toFixed(4));
    for (const a of this.arches) for (let k = -8; k <= 8; k++) zs.add(+(a.z + (k / 8) * a.r * 1.05).toFixed(4));
    return [...zs].filter((z) => z >= this.zR && z <= this.zF).sort((a, b) => a - b);
  }

  // ¿El punto (de un lado exterior) cae dentro de un paso de rueda?
  archAt(z, y, x) {
    for (const a of this.arches) {
      if (x < a.inner) continue;
      const dz = z - a.z, dy = y - a.y;
      if (dz * dz + dy * dy < a.r * a.r) return a;
    }
    return null;
  }

  // Punto sobre la superficie (lado izquierdo +x) en estación z y columna fraccional
  point(z, col) {
    const s = this.section(z);
    const i = clamp(Math.floor(col), 0, NCOL - 2);
    const t = clamp(col - i, 0, 1);
    return [s[i * 2] + (s[i * 2 + 2] - s[i * 2]) * t, s[i * 2 + 1] + (s[i * 2 + 3] - s[i * 2 + 1]) * t, z];
  }

  // Medidas de la sección ya redondeada (para colocar detalles)
  dims(z) {
    const P = this.controlPoints(z);
    return { floor: P[0][1], halfW: P[3][0], sill: P[2][1], belt: P[4][1], beltW: P[4][0], edgeW: P[5][0], edgeY: P[5][1], top: P[6][1] };
  }

  // Altura de la superficie superior en (x, z) buscando en la mitad superior
  topAt(z, x) {
    const s = this.section(z);
    x = Math.abs(x);
    for (let i = NCOL - 1; i > COL.belt; i--) {
      const x0 = s[i * 2], x1 = s[(i - 1) * 2];
      if (x >= x0 && x <= x1) {
        const t = (x - x0) / (x1 - x0 || 1);
        return s[i * 2 + 1] + (s[(i - 1) * 2 + 1] - s[i * 2 + 1]) * t;
      }
    }
    return s[COL.belt * 2 + 1];
  }

  // y en el costado: busca la columna donde la sección cruza la altura y
  sideX(z, y) {
    const s = this.section(z);
    for (let i = COL.floor; i < COL.edge; i++) {
      const y0 = s[i * 2 + 1], y1 = s[i * 2 + 3];
      if ((y >= y0 && y <= y1) || (y <= y0 && y >= y1)) {
        const t = (y - y0) / (y1 - y0 || 1);
        return s[i * 2] + (s[i * 2 + 2] - s[i * 2]) * t;
      }
    }
    return this.halfW(z);
  }
}
