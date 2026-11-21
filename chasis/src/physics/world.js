// Mundo físico: integra coches, objetos y escombros en subpasos fijos,
// resuelve contactos con el terreno, los sólidos, entre cuerpos y el agua.
import { SURFACES } from './terrain.js';
import { WaterSim } from './water.js';

const GRAV = 9.81;
const RHO_W = 1000;
const tP = [0, 0, 0];
const tV = [0, 0, 0];
const tN = [0, 0, 0];
const tL = [0, 0, 0];
const tQ = [0, 0, 0];
const tV2 = [0, 0, 0];

export class World {
  constructor(terrain) {
    this.terrain = terrain;
    this.entities = [];
    this.time = 0;
    this.maxStep = 1 / 400;
    this.events = [];
    for (const w of terrain.water) w.sim = new WaterSim(w, terrain);
    this.waterAcc = 0;
    this.groundN = [0, 0, 0];
  }

  add(e) {
    e.impact = { speed: 0, x: 0, y: 0, z: 0, other: null, energy: 0 };
    e.scrape = { level: 0, x: 0, y: 0, z: 0, surface: 0 };
    e.splash = 0;
    e.inWater = 0;
    this.entities.push(e);
    return e;
  }

  remove(e) {
    const i = this.entities.indexOf(e);
    if (i >= 0) this.entities.splice(i, 1);
  }

  // Avanza "simDt" segundos de simulación en subpasos estables
  update(simDt) {
    if (simDt <= 0) return 0;
    const steps = Math.max(1, Math.ceil(simDt / this.maxStep - 1e-6));
    const dt = simDt / steps;
    for (const e of this.entities) if (e.vehicle) e.vehicle.controls(simDt);
    for (let s = 0; s < steps; s++) this.step(dt);
    // olas del agua a ~60 Hz de simulación
    this.waterAcc += simDt;
    while (this.waterAcc >= 1 / 60) {
      this.waterAcc -= 1 / 60;
      for (const w of this.terrain.water) w.sim.step(1 / 60);
    }
    return steps;
  }

  step(dt) {
    const ents = this.entities;
    for (const e of ents) {
      if (e.body.sleeping) continue;
      this.terrainContacts(e, dt);
      if (e.floats) this.waterForces(e, dt);
    }
    for (let i = 0; i < ents.length; i++)
      for (let j = i + 1; j < ents.length; j++) this.pairContacts(ents[i], ents[j], dt);
    for (const e of ents) {
      if (e.body.sleeping) continue;
      if (e.vehicle) e.vehicle.computeForces(dt);
      e.body.integrate(dt, -GRAV);
      if (e.vehicle) e.vehicle.postIntegrate(dt);
      if (e.canSleep) this.sleepCheck(e, dt);
    }
    this.time += dt;
  }

  sleepCheck(e, dt) {
    const b = e.body;
    const v = b.speed();
    const w = Math.hypot(b.angVel[0], b.angVel[1], b.angVel[2]);
    if (v < 0.06 && w < 0.08) {
      b.sleepTimer += dt;
      if (b.sleepTimer > 0.8) {
        b.sleeping = true;
        b.vel[0] = b.vel[1] = b.vel[2] = 0;
        b.angVel[0] = b.angVel[1] = b.angVel[2] = 0;
      }
    } else b.sleepTimer = 0;
  }

  wake(e) {
    e.body.sleeping = false;
    e.body.sleepTimer = 0;
  }

  groundNormal(x, z, out) {
    const T = this.terrain;
    const eps = 0.08;
    const hx = T.groundHeight(x + eps, z) - T.groundHeight(x - eps, z);
    const hz = T.groundHeight(x, z + eps) - T.groundHeight(x, z - eps);
    const l = Math.hypot(hx, 2 * eps, hz);
    out[0] = -hx / l;
    out[1] = (2 * eps) / l;
    out[2] = -hz / l;
    return out;
  }

  // ---------------- contactos con el entorno estático ----------------
  terrainContacts(e, dt) {
    const T = this.terrain;
    const b = e.body;
    const c = e.collider;
    if (!c) return;
    // rechazo rápido: todo el cuerpo muy por encima del suelo
    const gh0 = T.groundHeight(b.pos[0], b.pos[2]);
    const far = b.pos[1] - c.radius > gh0 + 6 && T.solidsAt(b.pos[0], b.pos[2]).length === 0;
    if (far) return;
    for (let i = 0; i < c.n; i++) {
      const p = b.toWorld(c.x(i), c.y(i), c.z(i), tP);
      const r = c.r[i];
      const gh = T.groundHeight(p[0], p[2]);
      if (p[1] - r < gh + 0.05) {
        const n = this.groundNormal(p[0], p[2], tN);
        const pen = (gh - (p[1] - r)) * n[1];
        if (pen > 0) {
          const surf = SURFACES[T.surfaceAt(p[0], p[2])];
          this.contact(e, i, p[0], p[1], p[2], r, n[0], n[1], n[2], pen, c.friction * (0.55 + 0.45 * surf.mu), dt, null, surf);
        }
      }
      const sl = T.solidsAt(p[0], p[2]);
      for (let k = 0; k < sl.length; k++) {
        const pen = sl[k].sphere(p[0], p[1], p[2], r, tN);
        if (pen > 0) this.contact(e, i, p[0], p[1], p[2], r, tN[0], tN[1], tN[2], pen, c.friction * 0.9, dt, sl[k], null);
      }
    }
    // ruedas contra muros y bordes (no contra el suelo: eso lo hace el neumático)
    if (e.vehicle) {
      for (const w of e.vehicle.wheels) {
        if (w.broken) continue;
        const p = w.center;
        const sl = T.solidsAt(p[0], p[2]);
        for (let k = 0; k < sl.length; k++) {
          const pen = sl[k].sphere(p[0], p[1], p[2], w.radius * 0.92, tN);
          if (pen > 0 && Math.abs(tN[1]) < 0.55) this.wheelContact(e, w, tN, pen, dt);
        }
      }
    }
  }

  wheelContact(e, w, n, pen, dt) {
    const b = e.body;
    const p = w.center;
    const cpx = p[0] - n[0] * w.radius, cpy = p[1] - n[1] * w.radius, cpz = p[2] - n[2] * w.radius;
    const v = b.pointVel(cpx, cpy, cpz, tV);
    const vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
    const k = 8e5;
    const meff = b.effMass(cpx, cpy, cpz, n[0], n[1], n[2]);
    let F = Math.max(0, k * pen - 2 * 0.4 * Math.sqrt(k * meff) * vn);
    F = this.wheelYield(e, w, F, pen, k, n[0], n[1], n[2]);
    b.addForceAt(n[0] * F, n[1] * F, n[2] * F, cpx, cpy, cpz);
    if (vn < -4) {
      w.hitSpeed = Math.max(w.hitSpeed || 0, -vn);
      this.recordImpact(e, -vn, cpx, cpy, cpz, null, F);
    }
  }

  // La rueda (brazos, mangueta) cede ante golpes fuertes: se desplaza su
  // anclaje y, si se pasa de cierto punto, se rompe y se suelta.
  wheelYield(e, w, F, pen, k, nx, ny, nz) {
    const Fy = 42000;
    if (F <= Fy) return F;
    const excess = pen - Fy / k;
    if (excess > 0 && !w.broken) {
      const ln = e.body.dirToLocal(nx, ny, nz, tL);
      w.offset[0] += ln[0] * excess;
      w.offset[1] += ln[1] * excess * 0.5;
      w.offset[2] += ln[2] * excess;
      const m = Math.hypot(w.offset[0], w.offset[1], w.offset[2]);
      if (m > 0.3) {
        w.broken = true;
        w.brokenEvent = true;
      }
      w.damaged = true;
    }
    return Fy;
  }

  contact(e, i, px, py, pz, r, nx, ny, nz, pen, mu, dt, solid, surf) {
    const b = e.body;
    const c = e.collider;
    const cpx = px - nx * r, cpy = py - ny * r, cpz = pz - nz * r;
    const v = b.pointVel(cpx, cpy, cpz, tV);
    const vn = v[0] * nx + v[1] * ny + v[2] * nz;
    const k = Math.min(c.stiffness, b.mass * 5000);
    const meff = b.effMass(cpx, cpy, cpz, nx, ny, nz);
    // fuerza de contacto (muelle + amortiguador); si supera la resistencia
    // de la estructura, ésta cede: la fuerza queda limitada y el nodo se hunde
    const zeta = c.deformable ? 0.6 : 0.3;
    let F = Math.max(0, k * pen - 2 * zeta * Math.sqrt(k * meff) * vn);
    if (c.canCrush(i)) {
      const Fy = c.strength(i);
      if (F > Fy) {
        const excess = pen - Fy / k;
        if (excess > 0) {
          const ln = b.dirToLocal(nx, ny, nz, tL);
          c.deform(i, ln[0], ln[1], ln[2], excess);
          e.crushed = true;
        }
        F = Fy;
      }
    }
    if (F <= 0) return;
    b.addForceAt(nx * F, ny * F, nz * F, cpx, cpy, cpz);
    // fricción (Coulomb regularizado)
    const tx = v[0] - vn * nx, ty = v[1] - vn * ny, tz = v[2] - vn * nz;
    const vt = Math.hypot(tx, ty, tz);
    if (vt > 1e-5) {
      const Ft = (mu * F) / Math.max(vt, 0.12);
      b.addForceAt(-tx * Ft, -ty * Ft, -tz * Ft, cpx, cpy, cpz);
    }
    if (vn < -1.5) this.recordImpact(e, -vn, cpx, cpy, cpz, solid, F);
    if (vt > 2.5 && F > 1500) {
      const s = e.scrape;
      const lvl = Math.min(1, vt / 20) * Math.min(1, F / 15000);
      if (lvl > s.level) {
        s.level = lvl;
        s.x = cpx; s.y = cpy; s.z = cpz;
        s.surface = surf ? SURFACES.indexOf(surf) : -1;
        s.vx = tx; s.vy = ty; s.vz = tz;
      }
    }
    if (b.sleeping) this.wake(e);
  }

  recordImpact(e, speed, x, y, z, other, F) {
    const im = e.impact;
    if (speed > im.speed) {
      im.speed = speed;
      im.x = x; im.y = y; im.z = z;
      im.other = other;
    }
    im.energy += F * 0.0001;
  }

  // ---------------- contactos entre cuerpos ----------------
  pairContacts(A, B, dt) {
    if (A.body.sleeping && B.body.sleeping) return;
    if (A.noCollide === B || B.noCollide === A) return;
    const ca = A.collider, cb = B.collider;
    if (!ca || !cb) return;
    const pa = A.body.pos, pb = B.body.pos;
    const dx = pa[0] - pb[0], dy = pa[1] - pb[1], dz = pa[2] - pb[2];
    const rr = ca.radius + cb.radius + 0.6;
    if (dx * dx + dy * dy + dz * dz > rr * rr) return;
    // el más pequeño se recorre transformándolo al marco del mayor
    let big = A, small = B;
    if (cb.n > ca.n) {
      big = B;
      small = A;
    }
    const bb = big.body, sb = small.body;
    const cB = big.collider, cS = small.collider;
    const box = cB.aabb;
    const extraS = small.vehicle ? small.vehicle.wheels : null;
    const extraB = big.vehicle ? big.vehicle.wheels : null;
    for (let jj = 0; jj < cS.n + (extraS ? 4 : 0); jj++) {
      let wx, wy, wz, rj, wheel = null;
      if (jj < cS.n) {
        const p = sb.toWorld(cS.x(jj), cS.y(jj), cS.z(jj), tP);
        wx = p[0]; wy = p[1]; wz = p[2];
        rj = cS.r[jj];
      } else {
        wheel = extraS[jj - cS.n];
        if (wheel.broken) continue;
        wx = wheel.center[0]; wy = wheel.center[1]; wz = wheel.center[2];
        rj = wheel.radius * 0.9;
      }
      const q = bb.toLocal(wx, wy, wz, tQ);
      const inBox = !(q[0] < box[0] - rj || q[0] > box[3] + rj || q[1] < box[1] - rj || q[1] > box[4] + rj || q[2] < box[2] - rj || q[2] > box[5] + rj);
      if (inBox) for (let i = 0; i < cB.n; i++) {
        const ox = q[0] - cB.x(i), oy = q[1] - cB.y(i), oz = q[2] - cB.z(i);
        const rs = cB.r[i] + rj;
        const d2 = ox * ox + oy * oy + oz * oz;
        if (d2 >= rs * rs) continue;
        const d = Math.sqrt(d2) || 1e-6;
        // normal en mundo: del pequeño al grande (empuja al grande)
        // (ox,oy,oz)/d va de la esfera del grande a la del pequeño; la normal
        // que se pasa va del pequeño al grande
        const wn = bb.dirToWorld(-ox / d, -oy / d, -oz / d, tN);
        this.resolvePair(big, i, null, small, wheel ? -1 : jj, wheel, wx, wy, wz, rj, wn[0], wn[1], wn[2], rs - d, dt);
      }
      if (extraB) {
        for (const w of extraB) {
          if (w.broken) continue;
          const ox = wx - w.center[0], oy = wy - w.center[1], oz = wz - w.center[2];
          const rs = w.radius * 0.9 + rj;
          const d2 = ox * ox + oy * oy + oz * oz;
          if (d2 >= rs * rs) continue;
          const d = Math.sqrt(d2) || 1e-6;
          // normal del pequeño hacia el grande
          this.resolvePair(big, -1, w, small, wheel ? -1 : jj, wheel, wx, wy, wz, rj, -ox / d, -oy / d, -oz / d, rs - d, dt);
        }
      }
    }
  }

  // n apunta desde el cuerpo pequeño hacia el grande (fuerza +n sobre el grande)
  resolvePair(big, i, bigWheel, small, j, smallWheel, sx, sy, sz, rj, nx, ny, nz, pen, dt) {
    const bb = big.body, sb = small.body;
    const cB = big.collider, cS = small.collider;
    // punto de contacto: superficie de la esfera pequeña
    const cpx = sx + nx * rj, cpy = sy + ny * rj, cpz = sz + nz * rj;
    const va = bb.pointVel(cpx, cpy, cpz, tV);
    const vb = sb.pointVel(cpx, cpy, cpz, tV2);
    const rvx = va[0] - vb[0], rvy = va[1] - vb[1], rvz = va[2] - vb[2];
    const vn = rvx * nx + rvy * ny + rvz * nz; // < 0: se acercan
    const k = Math.min(cB.stiffness, cS.stiffness, bb.mass * 5000, sb.mass * 5000);
    const mA = bb.effMass(cpx, cpy, cpz, nx, ny, nz);
    const mB = sb.effMass(cpx, cpy, cpz, nx, ny, nz);
    const meff = (mA * mB) / (mA + mB);
    const fyB = !bigWheel && i >= 0 && cB.canCrush(i) ? cB.strength(i) : Infinity;
    const fyS = j >= 0 && cS.canCrush(j) ? cS.strength(j) : Infinity;
    const Fy = Math.min(fyB, fyS);
    const zeta = cB.deformable || cS.deformable ? 0.6 : 0.3;
    let F = Math.max(0, k * pen - 2 * zeta * Math.sqrt(k * meff) * vn);
    if (F > Fy) {
      const excess = pen - Fy / k;
      if (excess > 0) {
        const shareB = fyS === Infinity ? 1 : fyB === Infinity ? 0 : fyS / (fyB + fyS);
        if (shareB > 0) {
          const ln = bb.dirToLocal(nx, ny, nz, tL);
          cB.deform(i, ln[0], ln[1], ln[2], excess * shareB);
        }
        if (shareB < 1) {
          const ln = sb.dirToLocal(-nx, -ny, -nz, tL);
          cS.deform(j, ln[0], ln[1], ln[2], excess * (1 - shareB));
        }
        big.crushed = small.crushed = true;
      }
      F = Fy;
    }
    // las ruedas también ceden
    if (bigWheel) F = this.wheelYield(big, bigWheel, F, pen, k, nx, ny, nz);
    if (smallWheel) F = this.wheelYield(small, smallWheel, F, pen, k, -nx, -ny, -nz);
    if (F <= 0) return;
    bb.addForceAt(nx * F, ny * F, nz * F, cpx, cpy, cpz);
    sb.addForceAt(-nx * F, -ny * F, -nz * F, cpx, cpy, cpz);
    const tx = rvx - vn * nx, ty = rvy - vn * ny, tz = rvz - vn * nz;
    const vt = Math.hypot(tx, ty, tz);
    if (vt > 1e-5) {
      const mu = Math.min(cB.friction, cS.friction);
      const Ft = (mu * F) / Math.max(vt, 0.15);
      bb.addForceAt(-tx * Ft, -ty * Ft, -tz * Ft, cpx, cpy, cpz);
      sb.addForceAt(tx * Ft, ty * Ft, tz * Ft, cpx, cpy, cpz);
    }
    if (bb.sleeping) this.wake(big);
    if (sb.sleeping) this.wake(small);
    if (vn < -1.2) {
      this.recordImpact(big, -vn, cpx, cpy, cpz, small, F);
      this.recordImpact(small, -vn, cpx, cpy, cpz, big, F);
    }
    if (vt > 2.5 && F > 2000) {
      for (const e of [big, small]) {
        const lvl = Math.min(1, vt / 20) * Math.min(1, F / 15000);
        if (lvl > e.scrape.level) {
          e.scrape.level = lvl;
          e.scrape.x = cpx; e.scrape.y = cpy; e.scrape.z = cpz;
          e.scrape.surface = -1;
        }
      }
    }
  }

  // ---------------- agua ----------------
  waterForces(e, dt) {
    const T = this.terrain;
    const b = e.body;
    const fl = e.floats;
    let sub = 0, subVol = 0, cx = 0, cy = 0, cz = 0, total = 0;
    let anyWater = false;
    for (let i = 0; i < fl.length; i++) {
      const f = fl[i];
      total += f.vol;
      const p = b.toWorld(f.x, f.y, f.z, tP);
      const w = T.waterAt(p[0], p[2]);
      if (!w) {
        f.depth = -1;
        if (f.flood > 0) f.flood = Math.max(0, f.flood - dt * 0.05);
        continue;
      }
      anyWater = true;
      const level = w.level + w.sim.heightAt(p[0], p[2]);
      const depth = level - p[1];
      const frac = Math.min(1, Math.max(0, (depth + f.h * 0.5) / f.h));
      const wasIn = f.depth > -f.h * 0.5;
      f.depth = depth;
      if (frac <= 0) continue;
      sub += frac * f.vol;
      cx += p[0] * frac * f.vol; cy += p[1] * frac * f.vol; cz += p[2] * frac * f.vol;
      // empuje de Arquímedes (los huecos se inundan con el tiempo)
      const Fb = RHO_W * GRAV * f.vol * frac * (1 - f.flood);
      const v = b.pointVel(p[0], p[1], p[2], tV);
      if (fl.drag) b.addForceAt(0, Fb, 0, p[0], p[1], p[2]);
      else {
        // objetos pequeños: arrastre por punto
        const vm = Math.hypot(v[0], v[1], v[2]);
        const cq = 0.5 * RHO_W * f.cd * f.area * frac;
        const cl = 40 * f.area * frac;
        b.addForceAt(-v[0] * (cq * vm + cl), Fb - v[1] * (cq * vm + cl * 2), -v[2] * (cq * vm + cl), p[0], p[1], p[2]);
      }
      if (f.floodRate) f.flood = Math.min(f.maxFlood ?? 1, f.flood + dt * f.floodRate * frac * (e.floodBoost || 1));
      // acople con las olas
      w.sim.displace(p[0], p[2], f.rad || 0.4, f.vol * frac * 0.35);
      if (!wasIn && v[1] < -1.5) {
        e.splash = Math.max(e.splash, -v[1] * Math.sqrt(f.vol));
        e.splashPos = [p[0], level, p[2]];
        w.sim.splash(p[0], p[2], v[1] * 0.4);
      }
      const vm = Math.hypot(v[0], v[2]);
      if (vm > 3 && frac > 0.1 && frac < 0.95) {
        e.spray = Math.max(e.spray || 0, vm * frac);
        e.sprayPos = [p[0], level, p[2]];
      }
    }
    e.inWater = anyWater ? sub : 0;
    // arrastre de cuerpo entero con áreas según la dirección (coches)
    if (fl.drag && sub > 0) {
      const d = fl.drag;
      const fsub = Math.min(1, sub / Math.max(1e-6, total));
      cx /= sub; cy /= sub; cz /= sub;
      const v = b.pointVel(cx, cy, cz, tV);
      const l = b.dirToLocal(v[0], v[1], v[2], tL);
      const hs = Math.min(1, fsub * 1.6);
      const ax = d.side * hs, ay = d.bottom * Math.min(1, fsub * 4), az = d.front * hs;
      const fx = -0.5 * RHO_W * 1.0 * ax * Math.abs(l[0]) * l[0] - 300 * ax * l[0];
      const fy = -0.5 * RHO_W * 1.1 * ay * Math.abs(l[1]) * l[1] - 900 * ay * l[1];
      const fz = -0.5 * RHO_W * 0.75 * az * Math.abs(l[2]) * l[2] - 150 * az * l[2];
      const wv = b.dirToWorld(fx, fy, fz, tQ);
      b.addForceAt(wv[0], wv[1], wv[2], cx, cy, cz);
      // giro amortiguado en el agua
      const k = 1500 * fsub;
      b.torque[0] -= b.angVel[0] * k * 2;
      b.torque[1] -= b.angVel[1] * k;
      b.torque[2] -= b.angVel[2] * k * 2;
    }
  }

  // vacía eventos acumulados (impactos, roces, salpicaduras) del último cuadro
  collectEvents() {
    const out = [];
    for (const e of this.entities) {
      if (e.impact.speed > 0) {
        out.push({ type: 'impact', e, ...e.impact });
        e.impact.speed = 0;
        e.impact.energy = 0;
        e.impact.other = null;
      }
      if (e.scrape.level > 0) {
        out.push({ type: 'scrape', e, ...e.scrape });
        e.scrape.level = 0;
      }
      if (e.splash > 0) {
        out.push({ type: 'splash', e, strength: e.splash, pos: e.splashPos });
        e.splash = 0;
      }
      if (e.spray > 0) {
        out.push({ type: 'spray', e, strength: e.spray, pos: e.sprayPos });
        e.spray = 0;
      }
    }
    return out;
  }
}
