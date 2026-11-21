// Conjunto de esferas de colisión de un cuerpo. En los coches las esferas
// son también los "nodos" de deformación: cuando la fuerza de contacto
// supera la resistencia de la estructura, el nodo cede (deformación
// plástica) y arrastra a sus vecinos. La malla visual sigue a los nodos.

export class Collider {
  constructor(spheres, opts = {}) {
    const n = spheres.length;
    this.n = n;
    this.rest = new Float32Array(n * 3);
    this.disp = new Float32Array(n * 3);
    this.r = new Float32Array(n);
    this.yieldF = new Float32Array(n);
    this.maxCrush = new Float32Array(n);
    this.crush = new Float32Array(n);
    this.region = new Uint8Array(n);
    this.deformable = !!opts.deformable;
    this.friction = opts.friction ?? 0.45;
    this.stiffness = opts.stiffness ?? 1.2e6;
    this.restitution = opts.restitution ?? 0.15;
    for (let i = 0; i < n; i++) {
      const s = spheres[i];
      this.rest[i * 3] = s.x;
      this.rest[i * 3 + 1] = s.y;
      this.rest[i * 3 + 2] = s.z;
      this.r[i] = s.r;
      this.yieldF[i] = s.yieldF ?? 1e12;
      this.maxCrush[i] = s.maxCrush ?? 0;
      this.region[i] = s.region ?? 0;
    }
    this.version = 0;
    this.totalCrush = 0;
    this.computeBounds();
    if (this.deformable) this.buildNeighbors(opts.spread ?? 0.42);
  }

  computeBounds() {
    let r = 0;
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.n; i++) {
      const x = this.rest[i * 3], y = this.rest[i * 3 + 1], z = this.rest[i * 3 + 2], rr = this.r[i];
      b[0] = Math.min(b[0], x - rr); b[1] = Math.min(b[1], y - rr); b[2] = Math.min(b[2], z - rr);
      b[3] = Math.max(b[3], x + rr); b[4] = Math.max(b[4], y + rr); b[5] = Math.max(b[5], z + rr);
      r = Math.max(r, Math.hypot(x, y, z) + rr);
    }
    this.aabb = b;
    this.radius = r;
  }

  buildNeighbors(spread) {
    this.spread = spread;
    const n = this.n;
    this.nbr = new Array(n);
    const R2 = (spread * 2.2) ** 2;
    for (let i = 0; i < n; i++) {
      const list = [];
      const xi = this.rest[i * 3], yi = this.rest[i * 3 + 1], zi = this.rest[i * 3 + 2];
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const dx = this.rest[j * 3] - xi, dy = this.rest[j * 3 + 1] - yi, dz = this.rest[j * 3 + 2] - zi;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < R2) list.push(j, Math.exp(-d2 / (spread * spread)));
      }
      this.nbr[i] = list;
    }
  }

  // posición local actual del nodo i (reposo + deformación)
  x(i) { return this.rest[i * 3] + this.disp[i * 3]; }
  y(i) { return this.rest[i * 3 + 1] + this.disp[i * 3 + 1]; }
  z(i) { return this.rest[i * 3 + 2] + this.disp[i * 3 + 2]; }

  // Hunde el nodo i en la dirección local (dx,dy,dz) (hacia dentro del cuerpo)
  deform(i, dx, dy, dz, amount) {
    if (!this.deformable || amount <= 0) return 0;
    const applied = this._push(i, dx, dy, dz, amount);
    const list = this.nbr[i];
    for (let k = 0; k < list.length; k += 2) this._push(list[k], dx, dy, dz, amount * list[k + 1]);
    this.version++;
    this.totalCrush += applied;
    return applied;
  }

  // resistencia actual del nodo: endurece al aplastarse y, pasada la zona
  // deformable (bloque motor, habitáculo), se vuelve mucho más rígido
  strength(i) {
    const c = this.crush[i];
    const soft = this.maxCrush[i];
    const f = this.yieldF[i] * (1 + 2 * c);
    return c < soft ? f : f * 4;
  }

  canCrush(i) {
    return this.deformable && this.crush[i] < this.maxCrush[i] * 1.35 - 1e-4;
  }

  _push(i, dx, dy, dz, amount) {
    const max = this.maxCrush[i] * 1.35;
    const o = i * 3;
    let nx = this.disp[o] + dx * amount;
    let ny = this.disp[o + 1] + dy * amount;
    let nz = this.disp[o + 2] + dz * amount;
    const m = Math.hypot(nx, ny, nz);
    if (m > max) {
      const s = max / m;
      nx *= s; ny *= s; nz *= s;
    }
    const moved = Math.hypot(nx - this.disp[o], ny - this.disp[o + 1], nz - this.disp[o + 2]);
    this.disp[o] = nx;
    this.disp[o + 1] = ny;
    this.disp[o + 2] = nz;
    this.crush[i] = Math.min(max, m);
    return moved;
  }

  repair() {
    this.disp.fill(0);
    this.crush.fill(0);
    this.totalCrush = 0;
    this.version++;
  }
}
