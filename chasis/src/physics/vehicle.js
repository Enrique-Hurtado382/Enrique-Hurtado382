// Dinámica del vehículo: suspensión independiente con masa no suspendida,
// contacto rueda-suelo por perfil circular, modelo de neumático con
// deslizamiento combinado, tren motriz, frenos con ABS, control de
// tracción/estabilidad, aerodinámica, superficies blandas y agua.
import { RigidBody } from './body.js';
import { Engine, Gearbox, DriveUnit, solveDriveUnit, RPM } from './powertrain.js';
import { SURFACES } from './terrain.js';
import { clamp, smoothstep, lerp } from './util.js';

const GRAV = 9.81;
const RHO = 1.225;
const VMIN = 2.5; // velocidad mínima para normalizar deslizamientos
const RIM_ANGLES = [-1.15, -0.8, -0.5, -0.25, 0, 0.25, 0.5, 0.8, 1.15];

// Curva normalizada del neumático: pico 1 en s=1, cae a "slide" deslizando
function tireShape(s, slide) {
  if (s <= 1) return (2 * s) / (1 + s * s);
  return slide + (1 - slide) * ((2 * s) / (1 + s * s));
}

const tmpA = [0, 0, 0];
const tmpB = [0, 0, 0];
const tmpC = [0, 0, 0];

export class Wheel {
  constructor(o) {
    this.Ldot = 0;
    this.vAbs = 0;
    this.omega = 0;
    this.angle = 0;
    this.steer = 0;
    this.contact = false;
    this.Fz = 0;
    this.Fx = 0;
    this.Fy = 0;
    this.slipRatio = 0;
    this.slipAngle = 0;
    this.slipSpeed = 0;
    this.surface = 0;
    this.sink = 0;
    this.dig = 0;
    this.inWater = 0;
    this.absP = 1;
    this.point = [0, 0, 0];
    this.normal = [0, 1, 0];
    this.center = [0, 0, 0];
    this.mountW = [0, 0, 0];
    this.up = [0, 1, 0];
    this.fwd = [0, 0, 1];
    this.compression = 0;
    this.bumpHit = 0;
    this.broken = false;
    this.flat = false;
    this.toe = 0; // daño
    this.camber = 0;
    this.offset = [0, 0, 0]; // desplazamiento del anclaje por daño (local)
    this.Lcontact = 1e9;
    this.prevLcontact = null;
    this.tireDefl = 0;
    this.load0 = 0;
    this.hitSpeed = 0;
    Object.assign(this, o);
    this.L = this.Lstatic;
  }
  get rpm() {
    return this.omega * RPM;
  }
}

export class Vehicle {
  constructor(spec, terrain) {
    this.spec = spec;
    this.terrain = terrain;
    this.id = spec.id;
    const d = spec.dims;
    const unsprung = spec.wheels.front.unsprung * 2 + spec.wheels.rear.unsprung * 2;
    const ms = spec.mass - unsprung;
    const k = spec.inertiaScale ?? 0.82;
    const L = d.length, W = d.width, H = d.height;
    this.body = new RigidBody(ms, (ms * (L * L + H * H)) / 12 * k, (ms * (L * L + W * W)) / 12 * k, (ms * (W * W + H * H)) / 12 * k * 0.9);
    this.body.vehicle = this;
    this.com = [0, spec.comHeight, spec.comZ]; // en espacio de diseño (suelo y=0, centro entre ejes z=0)

    // ---- ruedas ----
    this.wheels = [];
    const wb = d.wheelbase;
    const fShare = (spec.comZ + wb / 2) / wb;
    const corners = [
      ['FL', 1, wb / 2, d.trackF, spec.wheels.front, spec.susp.front, fShare],
      ['FR', -1, wb / 2, d.trackF, spec.wheels.front, spec.susp.front, fShare],
      ['RL', 1, -wb / 2, d.trackR, spec.wheels.rear, spec.susp.rear, 1 - fShare],
      ['RR', -1, -wb / 2, d.trackR, spec.wheels.rear, spec.susp.rear, 1 - fShare],
    ];
    for (const [name, side, z, track, wh, su, share] of corners) {
      const front = name[0] === 'F';
      const Lstatic = 0.3;
      const bumpTravel = su.travel * 0.45;
      const droopTravel = su.travel * 0.55;
      const cornerSprung = (ms * share) / 2;
      const Fstatic = cornerSprung * GRAV;
      const kSpring = su.k;
      const crit = 2 * Math.sqrt(kSpring * cornerSprung);
      const designCenter = [(side * track) / 2, wh.radius, z];
      const mount = [designCenter[0] - this.com[0], designCenter[1] + Lstatic - this.com[1], designCenter[2] - this.com[2]];
      this.wheels.push(
        new Wheel({
          name,
          index: this.wheels.length,
          side,
          front,
          radius: wh.radius,
          radius0: wh.radius,
          width: wh.width,
          mass: wh.unsprung,
          inertia: wh.inertia,
          mount,
          mount0: mount.slice(),
          Lstatic,
          Lmin: Lstatic - bumpTravel,
          Lmax: Lstatic + droopTravel,
          Lfree: Lstatic + Fstatic / kSpring,
          k: kSpring,
          cBump: crit * su.bump,
          cReb: crit * su.rebound,
          arb: su.arb,
          kTire: wh.kTire ?? 260000,
          cTire: 650,
          steerable: front,
          driven: false,
          brakeMax: front ? spec.brakes.front : spec.brakes.rear,
          handbrake: front ? 0 : spec.brakes.handbrake,
          load0: (spec.mass * share * GRAV) / 2,
        })
      );
    }

    // ---- tren motriz ----
    this.units = [];
    const pt = spec.powertrain;
    this.gearbox = new Gearbox(pt.gearbox);
    for (const u of pt.units) {
      const eng = new Engine(u.engine);
      const unit = new DriveUnit(eng, this.gearbox, u.axle === 'front' ? [0, 1] : [2, 3], u.diff, { efficiency: u.efficiency ?? 0.92, share: u.share ?? 1 });
      unit.clutchCap = eng.maxTorque * (u.clutchFactor ?? 1.6);
      for (const i of unit.wheels) this.wheels[i].driven = true;
      this.units.push(unit);
    }
    this.engine = this.units[this.units.length - 1].engine; // el principal (rpm del tacómetro)
    this.transmission = spec.powertrain.electric ? 'auto' : spec.transmission ?? 'auto';
    this.aids = { abs: spec.aids.abs, tcs: spec.aids.tcs, esc: spec.aids.esc };

    // ---- estado de mandos ----
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    this.steerState = 0;
    this.pedal = 0;
    this.brakePedal = 0;
    this.tcsFactor = 1;
    this.escBrake = [0, 0, 0, 0];
    this.reverseTimer = 0;
    this.speedFwd = 0;
    this.lateralG = 0;
    this.longG = 0;
    this.shiftLock = 0;
    this.steerAssist = true;
    this.speedLimit = spec.speedLimit || 0;

    // eventos para sonido/efectos
    this.events = [];
    this.collider = null; // lo asigna el modelo de daños
    this.waterLevelAtIntake = -1;
    this.submerged = 0;
    this.ignition = true;
    this.horn = false;
  }

  place(x, y, z, yaw) {
    const b = this.body;
    b.setRotationY(yaw);
    b.pos[0] = x;
    b.pos[2] = z;
    b.vel[0] = b.vel[1] = b.vel[2] = 0;
    b.angVel[0] = b.angVel[1] = b.angVel[2] = 0;
    // altura: CoM sobre el suelo con la suspensión en reposo
    const ground = this.terrain.heightAt(x, z);
    b.pos[1] = ground + this.com[1] + (y || 0) + 0.02;
    b.updateDerived();
    for (const w of this.wheels) {
      w.L = w.Lstatic;
      w.Ldot = 0;
      w.vAbs = 0;
      w.omega = 0;
      w.prevLcontact = null;
    }
    for (const u of this.units) {
      u.engine.omega = u.engine.running ? (u.engine.spec.idle || 0) / RPM : 0;
      u.locked = false;
    }
    this.gearbox.gear = 1;
    this.gearbox.pending = null;
  }

  forward(out = [0, 0, 0]) {
    return this.body.dirToWorld(0, 0, 1, out);
  }

  // ----------------------------------------------------------------
  controls(dt) {
    const inp = this.input;
    const b = this.body;
    const fwd = this.forward(tmpA);
    const v = b.vel[0] * fwd[0] + b.vel[1] * fwd[1] + b.vel[2] * fwd[2];
    this.speedFwd = v;
    const gb = this.gearbox;
    let throttle = inp.throttle;
    let brake = inp.brake;

    if (this.transmission === 'auto') {
      // marcha atrás automática: freno con el coche parado
      if (gb.gear >= 1 && !gb.shifting) {
        if (brake > 0.1 && throttle < 0.05 && v < 0.4) {
          this.reverseTimer += dt;
          if (this.reverseTimer > 0.35) {
            gb.shift(-1);
            this.reverseTimer = 0;
          }
        } else this.reverseTimer = 0;
      } else if (gb.gear === -1 && !gb.shifting) {
        if (throttle > 0.1 && brake < 0.05 && v > -0.4) {
          this.reverseTimer += dt;
          if (this.reverseTimer > 0.35) {
            gb.shift(1);
            this.reverseTimer = 0;
          }
        } else this.reverseTimer = 0;
      }
      if (gb.gear === -1 || gb.pending === -1) {
        const t = throttle;
        throttle = brake;
        brake = t;
      }
      // cambios automáticos
      if (gb.gear >= 1 && !gb.shifting && gb.cooldown <= 0 && gb.count > 1 && this.engine.running) {
        const rpm = this.engine.rpm;
        const es = this.engine.spec;
        const thr = clamp(throttle, 0, 1);
        const up = lerp(es.redline * 0.42, es.redline * 0.97, thr);
        const launching = gb.gear === 1 && Math.abs(v) < 4;
        if (rpm > up && gb.gear < gb.count && !launching) gb.shift(gb.gear + 1);
        else if (gb.gear > 1) {
          const down = lerp(es.idle * 1.6, es.redline * 0.45, thr);
          const lower = (rpm * gb.ratio(gb.gear - 1)) / gb.ratio(gb.gear);
          if (rpm < down && lower < es.redline * 0.9) gb.shift(gb.gear - 1);
        }
      }
    }

    // embrague automático
    gb.update(dt);
    for (const u of this.units) {
      const e = u.engine;
      if (e.electric) {
        u.clutch = gb.gear === 0 ? 0 : 1;
        continue;
      }
      if (gb.shifting) u.clutch = this.spec.powertrain.gearbox.dct ? 0.15 : 0;
      else if (gb.gear === 0 || !e.running) u.clutch = 0;
      else {
        const s = e.spec;
        const wm = (this.wheels[u.wheels[0]].omega + this.wheels[u.wheels[1]].omega) / 2;
        const wheelRpm = Math.abs(gb.ratio() * wm) * RPM;
        // centrífugo: engrana con las rpm; si las ruedas ya giran rápido, del todo
        const byRpm = smoothstep(s.idle * 1.02, s.idle + s.launch, e.rpm);
        const byWheel = smoothstep(s.idle * 0.85, s.idle * 1.15, wheelRpm);
        u.clutch = Math.max(byRpm, byWheel);
      }
    }

    // pedal durante un cambio manual/auto: se levanta (salvo doble embrague)
    if (gb.shifting && !this.spec.powertrain.gearbox.dct && !this.spec.powertrain.electric) throttle *= 0.0;

    // límite de velocidad (Tesla)
    if (this.speedLimit && Math.abs(v) > this.speedLimit) throttle = 0;

    this.pedal = throttle;
    this.brakePedal = brake;

    // dirección con asistencia según la velocidad (para teclado)
    const target = clamp(inp.steer, -1, 1);
    const rate = Math.abs(target) > Math.abs(this.steerState) && Math.sign(target) === Math.sign(this.steerState || target) ? 2.6 : 4.5;
    this.steerState += clamp(target - this.steerState, -rate * dt, rate * dt);
    if (inp.analogSteer) this.steerState = target;
  }

  steerAngle() {
    const s = this.spec.steering;
    let max = s.maxAngle;
    if (this.steerAssist) {
      const v = Math.max(Math.abs(this.speedFwd), 1);
      const grip = Math.atan((this.spec.dims.wheelbase * 11) / (v * v)) + 0.1;
      max = Math.min(max, Math.max(grip, max * 0.12));
    }
    return this.steerState * max;
  }

  // ----------------------------------------------------------------
  // Fuerzas de un subpaso (antes de integrar el cuerpo)
  computeForces(dt) {
    const b = this.body;
    const R = b.R;
    const T = this.terrain;
    const up = [R[1], R[4], R[7]];
    const carFwd = [R[2], R[5], R[8]];
    const carLeft = [R[0], R[3], R[6]];
    const delta = this.steerAngle();
    const wb = this.spec.dims.wheelbase;
    const tire = this.spec.tires;

    // Ackermann
    let dl = delta, dr = delta;
    if (Math.abs(delta) > 1e-4) {
      const Rt = wb / Math.tan(Math.abs(delta));
      const tr = this.spec.dims.trackF / 2;
      const inner = Math.atan(wb / (Rt - tr));
      const outer = Math.atan(wb / (Rt + tr));
      if (delta > 0) {
        dl = inner;
        dr = outer;
      } else {
        dl = -outer;
        dr = -inner;
      }
    }

    const W = this.wheels;
    for (const w of W) {
      if (w.broken) {
        w.contact = false;
        w.Fz = 0;
        w.a = 0;
        w.m = w.inertia;
        w.dOmega = 0;
        continue;
      }
      // dirección de la rueda (con daño de convergencia)
      w.steer = (w.steerable ? (w.side > 0 ? dl : dr) : 0) + w.toe;
      const cs = Math.cos(w.steer), sn = Math.sin(w.steer);
      const fx = carFwd[0] * cs + carLeft[0] * sn;
      const fy = carFwd[1] * cs + carLeft[1] * sn;
      const fz = carFwd[2] * cs + carLeft[2] * sn;
      w.fwd[0] = fx; w.fwd[1] = fy; w.fwd[2] = fz;
      w.up[0] = up[0]; w.up[1] = up[1]; w.up[2] = up[2];
      const ax = carLeft[0] * cs - carFwd[0] * sn;
      const ay = carLeft[1] * cs - carFwd[1] * sn;
      const az = carLeft[2] * cs - carFwd[2] * sn;

      // anclaje (con deformación por daño)
      const M = b.toWorld(w.mount[0] + w.offset[0], w.mount[1] + w.offset[1], w.mount[2] + w.offset[2], w.mountW);
      const D = [-up[0], -up[1], -up[2]];
      // ---- contacto: rueda como círculo contra el perfil del suelo ----
      const r = w.radius;
      const cx = M[0] + D[0] * w.Lmax, cy = M[1] + D[1] * w.Lmax, cz = M[2] + D[2] * w.Lmax;
      let bestL = 1e9, bi = -1;
      let bpx = 0, bpy = 0, bpz = 0;
      const upY = Math.max(up[1], 0.25);
      const halfW = w.width * 0.38;
      for (let j = 0; j < RIM_ANGLES.length; j++) {
        const th = RIM_ANGLES[j];
        const so = Math.sin(th) * r, co = Math.cos(th) * r;
        const qx = cx + fx * so - up[0] * co, qy = cy + fy * so - up[1] * co, qz = cz + fz * so - up[2] * co;
        // dos bordes de la banda de rodadura
        const pxl = qx + ax * halfW, pyl = qy + ay * halfW, pzl = qz + az * halfW;
        const pxr = qx - ax * halfW, pyr = qy - ay * halfW, pzr = qz - az * halfW;
        const gl = T.heightAt(pxl, pzl) - w.sink;
        const gr = T.heightAt(pxr, pzr) - w.sink;
        const Ll = w.Lmax - (gl - pyl) / upY;
        const Lr = w.Lmax - (gr - pyr) / upY;
        const Lc = Math.min(Ll, Lr);
        if (Lc < bestL) {
          bestL = Lc;
          bi = j;
          // punto de contacto: se desplaza hacia el borde que más apoya
          const k = Math.max(-1, Math.min(1, (Lr - Ll) / 0.02));
          bpx = qx + ax * halfW * k;
          bpz = qz + az * halfW * k;
          bpy = (gl + gr) / 2 + ((gl - gr) / 2) * k;
        }
      }
      w.rimAngle = bi >= 0 ? RIM_ANGLES[bi] : 0;
      w.Lcontact = bestL;
      const pen = w.L - bestL; // > 0 neumático aplastado
      // centro actual de la rueda
      const Cx = M[0] + D[0] * w.L, Cy = M[1] + D[1] * w.L, Cz = M[2] + D[2] * w.L;
      w.center[0] = Cx; w.center[1] = Cy; w.center[2] = Cz;
      const LcRate = w.prevLcontact === null ? 0 : (bestL - w.prevLcontact) / dt;
      w.prevLcontact = bestL;

      // ---- suspensión ----
      const comp = w.Lstatic - w.L;
      w.compression = comp;
      let Fs = Math.max(0, w.k * (w.Lfree - w.L));
      Fs -= (w.Ldot < 0 ? w.cBump : w.cReb) * w.Ldot;
      if (w.L < w.Lmin) {
        const x = w.Lmin - w.L;
        Fs += 300000 * x * (1 + (x / 0.02) ** 2) - 1500 * w.Ldot;
        if (w.Ldot < -1.5) w.bumpHit = Math.max(w.bumpHit, -w.Ldot);
      }
      w.Fspring = Fs;

      // ---- neumático ----
      w.contact = pen > 0;
      let Fz = 0;
      if (w.contact) {
        // normal: la del suelo; si el apoyo está muy adelante/atrás (bordillo,
        // escalón) se usa la del círculo de la rueda en su plano
        const gn = T.normalAt(bpx, bpz, tmpA);
        let nx = gn[0], ny = gn[1], nz = gn[2];
        const th = Math.abs(w.rimAngle);
        if (th > 0.2) {
          let qx = Cx - bpx, qy = Cy - bpy, qz = Cz - bpz;
          const qa = qx * ax + qy * ay + qz * az;
          qx -= qa * ax; qy -= qa * ay; qz -= qa * az;
          const ql = Math.hypot(qx, qy, qz) || 1;
          const b2 = Math.min(1, (th - 0.2) / 0.3);
          nx = nx * (1 - b2) + (qx / ql) * b2;
          ny = ny * (1 - b2) + (qy / ql) * b2;
          nz = nz * (1 - b2) + (qz / ql) * b2;
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
        }
        w.normal[0] = nx; w.normal[1] = ny; w.normal[2] = nz;
        w.point[0] = bpx; w.point[1] = bpy; w.point[2] = bpz;
        const penRate = w.Ldot - LcRate;
        Fz = Math.max(0, w.kTire * pen + w.cTire * penRate);
        w.tireDefl = pen;
      } else {
        w.tireDefl = 0;
      }
      w.Fz = Fz;
      w.a = 0;
      w.m = w.inertia;
      w.Fx0 = 0;
      w.kx = 0;
      w.Fy = 0;
      if (!w.contact || Fz <= 0) {
        w.slipRatio = 0;
        w.slipAngle = 0;
        w.slipSpeed = 0;
        w.inWater = 0;
        w.dig *= 0.99;
        const rr = 0.002 * Math.sign(w.omega);
        w.a = rr * 50;
        continue;
      }

      // marco de contacto
      const n = w.normal;
      let X0 = fx - (fx * n[0] + fy * n[1] + fz * n[2]) * n[0];
      let X1 = fy - (fx * n[0] + fy * n[1] + fz * n[2]) * n[1];
      let X2 = fz - (fx * n[0] + fy * n[1] + fz * n[2]) * n[2];
      const xl = Math.hypot(X0, X1, X2) || 1;
      X0 /= xl; X1 /= xl; X2 /= xl;
      const Y0 = n[1] * X2 - n[2] * X1;
      const Y1 = n[2] * X0 - n[0] * X2;
      const Y2 = n[0] * X1 - n[1] * X0;
      w.X = [X0, X1, X2];
      w.Y = [Y0, Y1, Y2];
      const vc = b.pointVel(bpx, bpy, bpz, tmpB);
      const vx = vc[0] * X0 + vc[1] * X1 + vc[2] * X2;
      const vy = vc[0] * Y0 + vc[1] * Y1 + vc[2] * Y2;
      w.vx = vx;
      w.vy = vy;

      // superficie
      const sid = T.surfaceOn(bpx, bpz, bpy);
      w.surface = sid;
      const surf = SURFACES[sid];
      const water = T.waterAt(bpx, bpz);
      const wdepth = water ? water.level + (water.sim ? water.sim.heightAt(bpx, bpz) : 0) - bpy : 0;
      w.inWater = wdepth > 0 ? wdepth : 0;
      const wet = w.inWater > 0 ? 0.72 : 1;

      // hundimiento en suelo blando y excavación al patinar
      const loose = surf.loose;
      const targetSink = surf.sink * Math.sqrt(Fz / w.load0);
      w.sink += (targetSink + w.dig - w.sink) * Math.min(1, dt * 3);
      const slipVel = Math.abs(w.omega * w.radius - vx);
      if (loose > 0.5 && slipVel > 2) w.dig = Math.min(surf.sink * 2.2, w.dig + dt * 0.012 * loose * Math.min(slipVel, 12) * 0.25);
      else w.dig *= 1 - dt * 0.6 * Math.min(1, Math.abs(vx) / 2);

      // agarre
      const loadRatio = Fz / w.load0;
      const flatMul = w.flat ? 0.55 : 1;
      const mu = tire.mu * surf.mu * wet * flatMul * clamp(1 - tire.loadSens * (loadRatio - 1), 0.6, 1.25) * (1 - Math.abs(w.camber) * 0.6);
      const kP = tire.kPeak * (1 + loose * 1.6);
      const aP = tire.aPeak * (1 + loose * 0.7);
      const slide = Math.min(1.02, tire.slide + loose * 0.22);
      const Dmax = mu * Fz;
      const denom = Math.max(Math.abs(vx), VMIN);
      const rEff = w.radius - pen * 0.3;
      w.rEff = rEff;
      const lat = vy / denom / aP;
      const fxAt = (om) => {
        const kap = (om * rEff - vx) / denom;
        const sx = kap / kP;
        const s = Math.hypot(sx, lat);
        if (s < 1e-6) return 0;
        return (Dmax * tireShape(s, slide) * sx) / s;
      };
      const Fx0 = fxAt(w.omega);
      const eps = 0.25;
      const kx = Math.max(0, (fxAt(w.omega + eps) - Fx0) / eps);
      {
        const kap = (w.omega * rEff - vx) / denom;
        const sx = kap / kP;
        const s = Math.hypot(sx, lat);
        w.Fy = s > 1e-6 ? (-Dmax * tire.latFactor * tireShape(s, slide) * lat) / s : 0;
        w.slipRatio = kap;
        w.slipAngle = Math.atan2(vy, Math.max(Math.abs(vx), 0.5));
        w.slipSpeed = Math.hypot(w.omega * rEff - vx, vy);
      }
      w.Fx0 = Fx0;
      w.kx = kx;
      // rodadura + "excavado" + arrastre del agua
      let rrCoef = surf.rr * (w.flat ? 3 : 1) + (w.sink / Math.max(w.radius, 0.2)) * 0.8 * loose + (Math.min(w.inWater, w.radius) / w.radius) * 0.05 * (1 + Math.abs(vx) / 6);
      const Trr = rrCoef * Fz * rEff * Math.tanh(w.omega * 2);
      w.a = rEff * Fx0 + Trr;
      w.m = w.inertia + dt * rEff * kx;
      w.mu = mu;
    }

    // ---- ayudas: TCS (regulador de deslizamiento) ----
    if (this.aids.tcs) {
      let spin = 0;
      for (const w of W) if (w.driven && w.contact) spin = Math.max(spin, w.slipRatio * Math.min(1, Math.abs(w.vx || 0) / 1.5 + 0.4));
      const target = tire.kPeak * 1.15 + 0.02;
      const err = spin - target;
      if (err > 0) this.tcsFactor = Math.max(0.12, this.tcsFactor - dt * Math.min(err, 1) * 30);
      else this.tcsFactor = Math.min(1, this.tcsFactor + dt * (1.5 + Math.min(-err, 0.2) * 20));
    } else this.tcsFactor = 1;
    this.tcsActive = this.tcsFactor < 0.98;

    // ---- ESC (simplificado): actúa con derrape claro de la trasera o
    // cuando el coche no gira aunque las ruedas delanteras ya patinan ----
    this.escBrake[0] = this.escBrake[1] = this.escBrake[2] = this.escBrake[3] = 0;
    this.escActive = false;
    if (this.aids.esc && this.speedFwd > 6) {
      const v = this.speedFwd;
      const yaw = b.angVel[0] * up[0] + b.angVel[1] * up[1] + b.angVel[2] * up[2];
      const latV = b.vel[0] * carLeft[0] + b.vel[1] * carLeft[1] + b.vel[2] * carLeft[2];
      const beta = Math.atan2(latV, v); // derrape del chasis
      let desired = (v * Math.tan(delta)) / (wb * (1 + 0.0006 * v * v));
      const maxYaw = (GRAV * tire.mu * 1.05) / v;
      desired = clamp(desired, -maxYaw, maxYaw);
      const excess = Math.abs(yaw) - Math.abs(desired);
      const oversteer = (Math.abs(beta) > 0.09 && Math.sign(beta) === -Math.sign(yaw)) || (excess > 0.18 && Math.sign(yaw) !== Math.sign(desired || yaw) * -1);
      if (oversteer && Math.abs(yaw) > 0.1) {
        const outer = yaw > 0 ? 1 : 0;
        const amt = Math.max(Math.abs(beta) - 0.07, excess - 0.12, 0);
        this.escBrake[outer] = clamp(amt * 9000, 0, 2600);
        this.escActive = this.escBrake[outer] > 50;
        if (this.escActive) this.tcsFactor = Math.min(this.tcsFactor, 0.5);
      } else {
        const frontSlip = Math.max(Math.abs(W[0].slipAngle || 0), Math.abs(W[1].slipAngle || 0));
        if (-excess > 0.2 && frontSlip > tire.aPeak * 1.3 && Math.abs(delta) > 0.03) {
          const inner = desired > 0 ? 2 : 3;
          this.escBrake[inner] = clamp((-excess - 0.2) * 3000, 0, 1500);
          this.escActive = this.escBrake[inner] > 50;
        }
      }
    }

    // ---- tren motriz (resuelve velocidades de giro) ----
    const pedal = this.engine.running || this.engine.electric ? this.pedal * this.tcsFactor : 0;
    for (const u of this.units) {
      // límite de par por adherencia (control de tracción anticipativo)
      u.torqueCap = Infinity;
      const G = Math.abs(u.ratio());
      if (this.aids.tcs && G > 0) {
        let cap = 0;
        for (const i of u.wheels) {
          const w = W[i];
          if (w.contact) cap += (w.mu || 1) * w.Fz * (w.rEff || w.radius);
        }
        u.torqueCap = Math.max(40, (cap * 1.08) / G);
      }
      solveDriveUnit(u, W, dt, pedal);
    }
    for (const w of W) if (!w.driven && !w.broken) w.dOmega = (dt * -w.a) / w.m;

    // ---- frenos (fricción con bloqueo) + ABS ----
    const brake = this.brakePedal;
    const hb = this.input.handbrake;
    for (const w of W) {
      if (w.broken) continue;
      let Tb = w.brakeMax * brake + w.handbrake * hb + this.escBrake[w.index];
      if (this.aids.abs && w.contact && brake > 0.05 && Math.abs(w.vx || 0) > 2.5) {
        if (w.slipRatio < -tire.kPeak * 1.25) w.absP = Math.max(0.15, w.absP - dt * 14);
        else w.absP = Math.min(1, w.absP + dt * 7);
        if (hb < 0.5) Tb = w.brakeMax * brake * w.absP + this.escBrake[w.index];
      } else w.absP = 1;
      w.absActive = w.absP < 0.97;
      const free = w.omega + w.dOmega;
      const stop = (Tb * dt) / w.m;
      let nw;
      if (Math.abs(free) <= stop) nw = 0;
      else nw = free - Math.sign(free) * stop;
      w.dOmega = nw - w.omega;
    }
    // re-sincroniza el motor si va acoplado
    for (const u of this.units) {
      if (u.locked && !u.engine.electric) {
        const wm = (W[u.wheels[0]].omega + W[u.wheels[0]].dOmega + W[u.wheels[1]].omega + W[u.wheels[1]].dOmega) / 2;
        u.engine.omega = Math.max(0, u.ratio() * wm);
      } else if (u.locked && u.engine.electric) {
        const wm = (W[u.wheels[0]].omega + W[u.wheels[0]].dOmega + W[u.wheels[1]].omega + W[u.wheels[1]].dOmega) / 2;
        u.engine.omega = Math.abs(u.ratio() * wm);
      }
    }

    // ---- aplica fuerzas de rueda al chasis ----
    for (const w of W) {
      if (w.broken) continue;
      const M = w.mountW;
      const D0 = -up[0], D1 = -up[1], D2 = -up[2];
      // muelle: empuja el chasis hacia arriba
      b.addForceAt(-D0 * w.Fspring, -D1 * w.Fspring, -D2 * w.Fspring, M[0], M[1], M[2]);
      let TD = 0;
      if (w.contact && w.Fz > 0) {
        const Fx = w.Fx0 + w.kx * w.dOmega * (w.flat ? 1 : 1);
        const lim = w.mu * w.Fz * 1.05;
        w.Fx = clamp(Fx, -lim, lim);
        const n = w.normal, X = w.X, Y = w.Y;
        const tx = n[0] * w.Fz + X[0] * w.Fx + Y[0] * w.Fy;
        const ty = n[1] * w.Fz + X[1] * w.Fx + Y[1] * w.Fy;
        const tz = n[2] * w.Fz + X[2] * w.Fx + Y[2] * w.Fy;
        TD = tx * D0 + ty * D1 + tz * D2;
        // componentes perpendiculares al eje de la suspensión → chasis
        const px = tx - TD * D0, py = ty - TD * D1, pz = tz - TD * D2;
        b.addForceAt(px, py, pz, w.point[0], w.point[1], w.point[2]);
      } else {
        w.Fx = 0;
        w.Fy = 0;
      }
      // dinámica vertical de la rueda (masa no suspendida)
      const vM = b.pointVel(M[0], M[1], M[2], tmpC);
      w.vAbs = vM[0] * D0 + vM[1] * D1 + vM[2] * D2 + w.Ldot;
      const aW = (w.Fspring + TD) / w.mass - GRAV * D1;
      w.vAbs += aW * dt;
      w.omega += w.dOmega;
      w.angle += w.omega * dt;
    }

    // barras estabilizadoras
    for (let i = 0; i < 4; i += 2) {
      const a = W[i], c = W[i + 1];
      if (a.broken || c.broken) continue;
      const f = a.arb * ((a.Lstatic - a.L) - (c.Lstatic - c.L));
      // f > 0: la izquierda más comprimida → empuja su rueda hacia abajo y la derecha hacia arriba
      b.addForceAt(-D(up, 0) * f, -D(up, 1) * f, -D(up, 2) * f, a.mountW[0], a.mountW[1], a.mountW[2]);
      b.addForceAt(D(up, 0) * f, D(up, 1) * f, D(up, 2) * f, c.mountW[0], c.mountW[1], c.mountW[2]);
      a.vAbs += (f / a.mass) * dt;
      c.vAbs -= (f / c.mass) * dt;
    }

    // ---- aerodinámica ----
    const v2 = b.vel[0] ** 2 + b.vel[1] ** 2 + b.vel[2] ** 2;
    if (v2 > 0.01) {
      const ae = this.spec.aero;
      const vmag = Math.sqrt(v2);
      const drag = 0.5 * RHO * ae.cdA * vmag;
      b.addForce(-drag * b.vel[0], -drag * b.vel[1], -drag * b.vel[2]);
      const vf = b.vel[0] * carFwd[0] + b.vel[1] * carFwd[1] + b.vel[2] * carFwd[2];
      const q = 0.5 * RHO * vf * vf;
      const fz = q * ae.clF;
      const rz = q * ae.clR;
      const pf = b.toWorld(0, 0, wb / 2 - this.com[2], tmpA);
      b.addForceAt(-up[0] * fz, -up[1] * fz, -up[2] * fz, pf[0], pf[1], pf[2]);
      const pr = b.toWorld(0, 0, -wb / 2 - this.com[2], tmpA);
      b.addForceAt(-up[0] * rz, -up[1] * rz, -up[2] * rz, pr[0], pr[1], pr[2]);
    }
  }

  // Después de integrar el chasis: mueve las ruedas según su velocidad absoluta
  postIntegrate(dt) {
    const b = this.body;
    const R = b.R;
    const up = [R[1], R[4], R[7]];
    for (const w of this.wheels) {
      if (w.broken) continue;
      const M = b.toWorld(w.mount[0] + w.offset[0], w.mount[1] + w.offset[1], w.mount[2] + w.offset[2], w.mountW);
      const vM = b.pointVel(M[0], M[1], M[2], tmpC);
      const vMD = -(vM[0] * up[0] + vM[1] * up[1] + vM[2] * up[2]);
      w.Ldot = w.vAbs - vMD;
      w.L += w.Ldot * dt;
      if (w.L > w.Lmax) {
        w.L = w.Lmax;
        if (w.Ldot > 0) w.Ldot = 0;
      }
      const hard = w.Lmin - 0.07;
      if (w.L < hard) {
        w.L = hard;
        if (w.Ldot < 0) w.Ldot = 0;
      }
    }
    // medidas para HUD/cámara
    const fwd = [R[2], R[5], R[8]];
    const left = [R[0], R[3], R[6]];
    const a = b.acc;
    this.longG = (a[0] * fwd[0] + a[1] * fwd[1] + a[2] * fwd[2]) / GRAV;
    this.lateralG = (a[0] * left[0] + a[1] * left[1] + a[2] * left[2]) / GRAV;
  }

  get speed() {
    return this.body.speed();
  }

  get rpm() {
    return this.engine.rpm;
  }
}

function D(up, i) {
  return -up[i];
}
