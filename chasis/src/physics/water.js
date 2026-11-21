// Agua: simulación de olas en rejilla (ecuación de onda amortiguada)
// acoplada a los cuerpos que la atraviesan (desplazan volumen → olas, estela).

export class WaterSim {
  constructor(vol, terrain, cell = 0.25) {
    this.vol = vol;
    this.cell = cell;
    this.nx = Math.round((vol.x1 - vol.x0) / cell) + 1;
    this.nz = Math.round((vol.z1 - vol.z0) / cell) + 1;
    const n = this.nx * this.nz;
    this.h = new Float32Array(n);
    this.v = new Float32Array(n);
    this.occ = new Float32Array(n);
    this.prevOcc = new Float32Array(n);
    this.depth = new Float32Array(n);
    this.speed = new Float32Array(n);
    this.foam = new Float32Array(n);
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) {
        const x = vol.x0 + i * cell, z = vol.z0 + j * cell;
        const d = vol.level - terrain.groundHeight(x, z);
        const k = j * this.nx + i;
        this.depth[k] = d;
        this.speed[k] = d > 0.02 ? Math.min(6, Math.sqrt(9.81 * Math.max(d, 0.05))) : 0;
      }
    this.acc = 0;
    this.version = 0;
    this.quiet = 1e9; // segundos sin perturbaciones (si es alto, no se simula)
  }

  idx(x, z) {
    const i = Math.round((x - this.vol.x0) / this.cell);
    const j = Math.round((z - this.vol.z0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }

  heightAt(x, z) {
    const fx = (x - this.vol.x0) / this.cell, fz = (z - this.vol.z0) / this.cell;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return 0;
    const tx = fx - i, tz = fz - j;
    const k = j * this.nx + i;
    const h = this.h;
    return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - tz) + (h[k + this.nx] * (1 - tx) + h[k + this.nx + 1] * tx) * tz;
  }

  // volumen desplazado por un cuerpo en (x,z) con radio r (se acumula por paso de agua)
  displace(x, z, r, volume) {
    const c = this.cell;
    const rc = Math.max(1, Math.round(r / c));
    const i0 = Math.round((x - this.vol.x0) / c), j0 = Math.round((z - this.vol.z0) / c);
    let wsum = 0;
    for (let dj = -rc; dj <= rc; dj++)
      for (let di = -rc; di <= rc; di++) {
        const d2 = (di * di + dj * dj) / (rc * rc);
        if (d2 <= 1) wsum += 1 - d2;
      }
    if (wsum <= 0) return;
    this.quiet = 0;
    const per = volume / (wsum * c * c);
    for (let dj = -rc; dj <= rc; dj++) {
      const j = j0 + dj;
      if (j < 1 || j >= this.nz - 1) continue;
      for (let di = -rc; di <= rc; di++) {
        const i = i0 + di;
        if (i < 1 || i >= this.nx - 1) continue;
        const d2 = (di * di + dj * dj) / (rc * rc);
        if (d2 <= 1) this.occ[j * this.nx + i] += per * (1 - d2);
      }
    }
  }

  splash(x, z, strength) {
    this.quiet = 0;
    const k = this.idx(x, z);
    if (k >= 0 && this.depth[k] > 0) this.v[k] += strength;
  }

  step(dt) {
    // el agua en calma no necesita simularse (las olas ya se apagaron)
    this.quiet += dt;
    if (this.quiet > 25) return;
    const { nx, nz, h, v, occ, prevOcc, speed, foam } = this;
    const c2dx = 1 / (this.cell * this.cell);
    // acople: el cambio de ocupación empuja el agua
    for (let k = 0; k < h.length; k++) {
      const d = occ[k] - prevOcc[k];
      if (d !== 0 && speed[k] > 0) {
        h[k] -= d * 0.5;
        foam[k] = Math.min(1, foam[k] + Math.abs(d) * 0.8);
      }
      prevOcc[k] = occ[k];
      occ[k] = 0;
    }
    const sub = 2;
    const sdt = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let j = 1; j < nz - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const k = j * nx + i;
          const c = speed[k];
          if (c === 0) {
            v[k] = 0;
            h[k] *= 0.9;
            continue;
          }
          // vecinos secos se tratan como pared (reflejan)
          const hl = speed[k - 1] ? h[k - 1] : h[k];
          const hr = speed[k + 1] ? h[k + 1] : h[k];
          const hd = speed[k - nx] ? h[k - nx] : h[k];
          const hu = speed[k + nx] ? h[k + nx] : h[k];
          const lap = (hl + hr + hd + hu - 4 * h[k]) * c2dx;
          v[k] += c * c * lap * sdt;
          v[k] *= 1 - 1.2 * sdt;
        }
      }
      for (let k = 0; k < h.length; k++) {
        h[k] += v[k] * sdt;
        h[k] *= 1 - 0.15 * sdt;
        if (h[k] > 0.6) h[k] = 0.6;
        else if (h[k] < -0.6) h[k] = -0.6;
      }
    }
    for (let k = 0; k < foam.length; k++) foam[k] = Math.max(0, foam[k] - dt * 0.5 + Math.max(0, Math.abs(v[k]) - 0.6) * dt * 0.8);
    this.version++;
  }
}
