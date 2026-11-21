// Terreno físico: función de altura analítica (base + rasgos locales),
// tipos de superficie, sólidos convexos (rampas, muros, bloques) y postes.
// No depende de three.js para poder probarse en Node.

export const SURFACES = [
  // mu: agarre máximo relativo; rr: resistencia a la rodadura;
  // loose: cuánto se comporta como suelo suelto (el neumático "excava");
  // sink: hundimiento base de la rueda (m); dust: polvo que levanta
  { name: 'asfalto', mu: 1.0, rr: 0.011, loose: 0, sink: 0, dust: 0, rough: 0.0 },
  { name: 'concreto', mu: 0.95, rr: 0.012, loose: 0, sink: 0, dust: 0, rough: 0.0 },
  { name: 'pasto', mu: 0.58, rr: 0.05, loose: 0.35, sink: 0.012, dust: 0.25, rough: 0.012 },
  { name: 'tierra', mu: 0.68, rr: 0.04, loose: 0.75, sink: 0.015, dust: 1.0, rough: 0.008 },
  { name: 'arena', mu: 0.56, rr: 0.15, loose: 1.0, sink: 0.07, dust: 0.8, rough: 0.004 },
  { name: 'barro', mu: 0.32, rr: 0.12, loose: 0.9, sink: 0.09, dust: 0.0, rough: 0.01 },
  { name: 'empedrado', mu: 0.85, rr: 0.02, loose: 0, sink: 0, dust: 0, rough: 0.0 },
];
export const S = { ASPHALT: 0, CONCRETE: 1, GRASS: 2, DIRT: 3, SAND: 4, MUD: 5, COBBLE: 6 };

const CELL = 16; // tamaño de celda del índice espacial

class Grid {
  constructor() {
    this.cells = new Map();
  }
  key(i, j) {
    return i * 100003 + j;
  }
  insert(item, x0, x1, z0, z1) {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = this.key(i, j);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(item);
      }
  }
  at(x, z) {
    return this.cells.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL))) || EMPTY;
  }
}
const EMPTY = [];

// Sólido convexo definido por planos (n·p ≤ d dentro).
export class Convex {
  constructor(planes, aabb, opts = {}) {
    this.planes = planes; // [nx, ny, nz, d] …
    this.aabb = aabb; // [x0, y0, z0, x1, y1, z1]
    this.surface = opts.surface ?? S.CONCRETE;
    this.kind = opts.kind || 'convex';
    this.visual = opts.visual || null;
    this.friction = opts.friction ?? 0.7;
  }
  inFootprint(x, z) {
    const a = this.aabb;
    if (x < a[0] || x > a[3] || z < a[2] || z > a[5]) return false;
    for (const p of this.planes) {
      if (Math.abs(p[1]) > 0.2) continue;
      if (p[0] * x + p[2] * z - p[3] > 1e-6) return false;
    }
    return true;
  }
  topAt(x, z) {
    let top = Infinity;
    for (const p of this.planes) if (p[1] > 0.2) top = Math.min(top, (p[3] - p[0] * x - p[2] * z) / p[1]);
    return top;
  }
  // distancia con signo aproximada de una esfera: devuelve penetración > 0 y normal
  sphere(cx, cy, cz, r, out) {
    const a = this.aabb;
    if (cx + r < a[0] || cx - r > a[3] || cy + r < a[1] || cy - r > a[4] || cz + r < a[2] || cz - r > a[5]) return 0;
    let best = -Infinity;
    let bp = null;
    for (const p of this.planes) {
      const dist = p[0] * cx + p[1] * cy + p[2] * cz - p[3];
      if (dist > r) return 0;
      if (dist > best) {
        best = dist;
        bp = p;
      }
    }
    out[0] = bp[0];
    out[1] = bp[1];
    out[2] = bp[2];
    return r - best;
  }
}

// Caja orientada en el eje Y (yaw), centrada en (x, y, z)
export function box(x, y, z, hx, hy, hz, yaw = 0, opts) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // ejes locales en mundo
  const ax = [c, 0, -s];
  const az = [s, 0, c];
  const planes = [];
  const add = (n, h) => planes.push([n[0], n[1], n[2], n[0] * x + n[1] * y + n[2] * z + h]);
  add(ax, hx);
  add([-ax[0], 0, -ax[2]], hx);
  add(az, hz);
  add([-az[0], 0, -az[2]], hz);
  add([0, 1, 0], hy);
  add([0, -1, 0], hy);
  const ex = Math.abs(c) * hx + Math.abs(s) * hz;
  const ez = Math.abs(s) * hx + Math.abs(c) * hz;
  return new Convex(planes, [x - ex, y - hy, z - ez, x + ex, y + hy, z + ez], { kind: 'box', ...opts, visual: { type: 'box', x, y, z, hx, hy, hz, yaw, ...(opts && opts.visual) } });
}

// Rampa: base rectangular (ancho w, largo len) que sube a lo largo de su
// dirección "dir" (yaw) desde h0 hasta h1. Cara trasera vertical.
export function wedge(x, z, w, len, h0, h1, yaw = 0, opts) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const ax = [c, 0, -s]; // lateral
  const az = [s, 0, c]; // avance (sube)
  const planes = [];
  const add = (nx, ny, nz, px, py, pz) => {
    const l = Math.hypot(nx, ny, nz);
    nx /= l; ny /= l; nz /= l;
    planes.push([nx, ny, nz, nx * px + ny * py + nz * pz]);
  };
  const hw = w / 2, hl = len / 2;
  add(ax[0], 0, ax[2], x + ax[0] * hw, 0, z + ax[2] * hw);
  add(-ax[0], 0, -ax[2], x - ax[0] * hw, 0, z - ax[2] * hw);
  add(az[0], 0, az[2], x + az[0] * hl, 0, z + az[2] * hl); // cara trasera (alta)
  add(-az[0], 0, -az[2], x - az[0] * hl, 0, z - az[2] * hl); // canto de entrada
  add(0, -1, 0, x, -0.5, z);
  // superficie: plano que pasa por (inicio, h0) y (fin, h1)
  const slope = (h1 - h0) / len;
  add(-az[0] * slope, 1, -az[2] * slope, x, (h0 + h1) / 2, z);
  const ex = Math.abs(c) * hw + Math.abs(s) * hl;
  const ez = Math.abs(s) * hw + Math.abs(c) * hl;
  return new Convex(planes, [x - ex, -0.5, z - ez, x + ex, Math.max(h0, h1), z + ez], {
    kind: 'wedge',
    ...opts,
    visual: { type: 'wedge', x, z, w, len, h0, h1, yaw, ...(opts && opts.visual) },
  });
}

export class Pole {
  constructor(x, z, r, y0, y1, opts = {}) {
    this.x = x; this.z = z; this.r = r; this.y0 = y0; this.y1 = y1;
    this.aabb = [x - r, y0, z - r, x + r, y1, z + r];
    this.kind = 'pole';
    this.visual = { type: 'pole', x, z, r, y0, y1, ...(opts.visual || {}) };
    this.friction = 0.5;
  }
  inFootprint() {
    return false;
  }
  sphere(cx, cy, cz, r, out) {
    if (cy + r < this.y0 || cy - r > this.y1) return 0;
    const dx = cx - this.x, dz = cz - this.z;
    const d = Math.hypot(dx, dz);
    const pen = this.r + r - d;
    if (pen <= 0) return 0;
    if (cy > this.y1) {
      out[0] = 0; out[1] = 1; out[2] = 0;
      return Math.min(pen, this.y1 + r - cy);
    }
    out[0] = d > 1e-6 ? dx / d : 1;
    out[1] = 0;
    out[2] = d > 1e-6 ? dz / d : 0;
    return pen;
  }
}

export class Terrain {
  constructor(map) {
    this.map = map;
    this.base = map.base; // (x, z) => altura base
    this.baseSurface = map.baseSurface; // (x, z) => superficie base
    this.features = new Grid();
    this.zones = new Grid();
    this.solidGrid = new Grid();
    this.solids = [];
    for (const f of map.features) this.features.insert(f, f.x0, f.x1, f.z0, f.z1);
    for (const z of map.zones) this.zones.insert(z, z.x0, z.x1, z.z0, z.z1);
    for (const s of map.solids) this.addSolid(s);
    this.water = map.water || [];
    this._n = [0, 0, 0];
  }

  addSolid(s) {
    this.solids.push(s);
    const a = s.aabb;
    this.solidGrid.insert(s, a[0] - 1, a[3] + 1, a[2] - 1, a[5] + 1);
  }

  // Altura del suelo "blando" (sin sólidos)
  groundHeight(x, z) {
    let h = this.base(x, z);
    const list = this.features.at(x, z);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) h += f.h(x, z);
    }
    return h;
  }

  // Altura incluyendo la cara superior de rampas y bloques (lo que pisan las ruedas)
  heightAt(x, z) {
    let h = this.groundHeight(x, z);
    const list = this.solidGrid.at(x, z);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.inFootprint(x, z)) {
        const t = s.topAt(x, z);
        if (t > h) h = t;
      }
    }
    return h;
  }

  surfaceAt(x, z) {
    const list = this.features.at(x, z);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (f.s !== undefined && x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) {
        const v = typeof f.s === 'function' ? f.s(x, z) : f.s;
        if (v !== undefined && v !== null) return v;
      }
    }
    const zl = this.zones.at(x, z);
    for (let i = zl.length - 1; i >= 0; i--) {
      const q = zl[i];
      if (x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1 && (!q.inside || q.inside(x, z))) return q.surface;
    }
    return this.baseSurface(x, z);
  }

  // Superficie considerando si se está sobre un sólido
  surfaceOn(x, z, y) {
    const list = this.solidGrid.at(x, z);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.surface !== undefined && s.inFootprint(x, z) && Math.abs(s.topAt(x, z) - y) < 0.15) return s.surface;
    }
    return this.surfaceAt(x, z);
  }

  normalAt(x, z, out, eps = 0.06) {
    const hx = this.heightAt(x + eps, z) - this.heightAt(x - eps, z);
    const hz = this.heightAt(x, z + eps) - this.heightAt(x, z - eps);
    const nx = -hx, ny = 2 * eps, nz = -hz;
    const l = Math.hypot(nx, ny, nz);
    out[0] = nx / l;
    out[1] = ny / l;
    out[2] = nz / l;
    return out;
  }

  solidsAt(x, z) {
    return this.solidGrid.at(x, z);
  }

  waterAt(x, z) {
    for (const w of this.water) if (x >= w.x0 && x <= w.x1 && z >= w.z0 && z <= w.z1) return w;
    return null;
  }
}
