// Tren motriz: motor de combustión o eléctrico, embrague automático,
// caja de cambios y diferenciales. La parte acoplada motor-ruedas se
// resuelve de forma semi-implícita para que sea estable a cualquier paso.
import { clamp, curve, smoothstep, lerp } from './util.js';

const RPM = 60 / (2 * Math.PI); // rad/s → rpm

export class Engine {
  constructor(spec) {
    this.spec = spec;
    this.electric = spec.type === 'electric';
    this.curve = curve(spec.torque); // par a plena carga [rpm, Nm]
    this.inertia = spec.inertia;
    this.omega = 0;
    this.running = false;
    this.starting = 0; // tiempo restante de arranque
    this.throttle = 0; // acelerador efectivo (con retardo de admisión)
    this.limiterCut = 0;
    this.damage = 0; // 0..1 (pérdida de potencia)
    this.hydrolocked = false;
    this.load = 0; // 0..1 para el sonido
    this.torqueOut = 0;
    this.stallTimer = 0;
    this.maxTorque = Math.max(...spec.torque.map((p) => p[1]));
    if (this.electric) {
      this.running = true;
    }
  }

  get rpm() {
    return this.omega * RPM;
  }

  start() {
    if (this.electric) {
      this.running = !this.hydrolocked;
      return;
    }
    if (this.running || this.starting > 0 || this.hydrolocked) return;
    this.starting = this.spec.startTime ?? 1.1;
  }

  stop() {
    this.running = false;
    this.starting = 0;
  }

  // Par neto en el cigüeñal (Nm) para el acelerador y rpm actuales
  torque(pedal, dt) {
    const s = this.spec;
    const rpm = this.rpm;
    if (this.electric) {
      if (!this.running) return 0;
      const w = Math.max(this.omega, 1);
      const maxT = Math.min(this.maxTorque, (s.power * 1000) / w) * (1 - this.damage * 0.85);
      this.throttle += (pedal - this.throttle) * Math.min(1, dt * 25);
      let t = this.throttle * maxT;
      // regeneración al soltar (como el "one pedal" de los eléctricos)
      if (pedal < 0.02 && this.omega > 60) {
        const regen = Math.min(s.regenTorque, (s.regenPower * 1000) / w) * smoothstep(60, 200, this.omega);
        t -= regen;
      }
      if (rpm > s.limiter) t = Math.min(t, 0);
      this.load = clamp(Math.abs(t) / this.maxTorque, 0, 1);
      this.torqueOut = t;
      return t - 0.002 * this.omega;
    }

    // --- combustión ---
    const fric = s.friction[0] + s.friction[1] * (rpm / 1000) + s.friction[2] * (rpm / 1000) ** 2;
    if (this.starting > 0) {
      this.starting -= dt;
      // motor de arranque: lo lleva a ~250 rpm; al final "prende"
      const target = this.starting > 0.25 ? 230 : s.idle * 1.7;
      const t = (target / RPM - this.omega) * this.inertia * 18;
      if (this.starting <= 0) this.running = true;
      this.load = 0.2;
      this.torqueOut = t;
      return t;
    }
    if (!this.running) {
      this.load = 0;
      this.throttle = 0;
      this.torqueOut = -fric * Math.sign(this.omega);
      return this.omega > 0.5 ? -fric : -this.omega * this.inertia * 10;
    }
    // ralentí: mariposa mínima que mantiene las rpm
    const idleT = clamp((s.idle - rpm) / 260, 0, 0.35);
    let thr = Math.max(pedal, idleT);
    if (this.limiterCut > 0) {
      this.limiterCut -= dt;
      thr = 0;
    } else if (rpm > s.limiter) {
      this.limiterCut = 0.045;
      thr = 0;
    }
    this.throttle += (thr - this.throttle) * Math.min(1, dt * (thr > this.throttle ? 14 : 20));
    const full = this.curve(clamp(rpm, s.torque[0][0], s.torque[s.torque.length - 1][0])) * (1 - this.damage * 0.75);
    const t = this.throttle * full - fric * (1 - this.throttle * 0.7);
    this.load = clamp(this.throttle * (0.25 + 0.75 * clamp(full / this.maxTorque, 0, 1)), 0, 1);
    this.torqueOut = t;
    if (rpm < s.stall && this.running && !this.starting) {
      this.stallTimer += dt;
      if (this.stallTimer > 0.4) this.running = false;
    } else this.stallTimer = 0;
    return t;
  }
}

// Unidad de tracción: una fuente (motor), relación y un eje con diferencial
export class DriveUnit {
  constructor(engine, gearbox, wheels, diff, opts = {}) {
    this.engine = engine;
    this.gearbox = gearbox; // null = relación fija
    this.wheels = wheels; // índices [izq, der]
    this.diff = diff; // { type:'open'|'lsd', preload, bias }
    this.fixedRatio = opts.ratio || 1;
    this.efficiency = opts.efficiency ?? 0.92;
    this.share = opts.share ?? 1; // fracción del pedal que recibe
    this.clutch = 0;
    this.locked = false;
    this.lsdTorque = 0;
  }

  ratio() {
    if (!this.gearbox) return this.fixedRatio;
    return this.gearbox.ratio();
  }
}

export class Gearbox {
  constructor(spec) {
    this.spec = spec;
    this.gear = 1; // -1 R, 0 N, 1..n
    this.shiftTimer = 0;
    this.pending = null;
    this.cooldown = 0;
  }
  get count() {
    return this.spec.ratios.length;
  }
  ratio(g = this.gear) {
    if (g === 0) return 0;
    if (g < 0) return -this.spec.reverse * this.spec.final;
    return this.spec.ratios[g - 1] * this.spec.final;
  }
  shift(to) {
    to = clamp(to, -1, this.count);
    if (to === this.gear && !this.pending) return false;
    this.pending = to;
    this.shiftTimer = this.spec.shiftTime;
    this.cooldown = this.spec.shiftTime + 0.8;
    return true;
  }
  update(dt) {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.pending === null) return;
    this.shiftTimer -= dt;
    // la marcha nueva entra a mitad del cambio
    if (this.shiftTimer < this.spec.shiftTime * 0.5 && this.gear !== this.pending) this.gear = this.pending;
    if (this.shiftTimer <= 0) this.pending = null;
  }
  get shifting() {
    return this.pending !== null;
  }
}

// Resuelve un paso del eje motriz. W = datos por rueda calculados por el vehículo:
//   w.I (inercia), w.a (par resistente lineal: r*Fx0 + rodadura), w.m (I + dt*r*k)
// Devuelve el par en la entrada del diferencial y escribe w.dOmega.
export function solveDriveUnit(unit, W, dt, pedal) {
  const eng = unit.engine;
  const G = unit.ratio();
  const [iL, iR] = unit.wheels;
  const L = W[iL], R = W[iR];
  let Te = eng.torque(pedal, dt);
  if (unit.torqueCap !== undefined && Te > unit.torqueCap && G !== 0) Te = unit.torqueCap;
  const eta = unit.efficiency;
  const Ie = eng.inertia;

  // diferencial autoblocante: par de bloqueo entre ruedas (viscoso + precarga)
  let lsd = 0;
  if (unit.diff.type === 'lsd') {
    const dw = L.omega - R.omega;
    const cap = unit.diff.preload + unit.diff.bias * Math.abs(unit.lastTin || 0);
    lsd = clamp(dw * unit.diff.visc, -cap, cap);
  } else if (unit.diff.type === 'locked') {
    const dw = L.omega - R.omega;
    lsd = clamp(dw * 400, -4000, 4000);
  }
  const aL = L.a + lsd;
  const aR = R.a - lsd;

  if (G === 0 || unit.clutch <= 0.001) {
    // punto muerto o embrague abierto: motor libre
    if (!eng.electric || G === 0) {
      eng.omega += (dt * Te) / Ie;
      if (eng.omega < 0) eng.omega = 0;
    }
    L.dOmega = (dt * (0 - aL)) / L.m;
    R.dOmega = (dt * (0 - aR)) / R.m;
    unit.locked = false;
    unit.lastTin = 0;
    return 0;
  }

  const A = 1 / (2 * L.m) + 1 / (2 * R.m);
  const B = aL / L.m + aR / R.m;
  const wm = (L.omega + R.omega) / 2;
  const slip = eng.omega - G * wm;
  const cap = unit.clutchCap * unit.clutch;

  // intento de acople rígido
  const TeEff = Te > 0 ? Te * eta : Te;
  // Ie·G·(ΔωL+ΔωR)/2 = dt·(Te − Tin/G),  Δωi = dt·(Tin/2 − ai)/mi
  let Tin = (TeEff + (Ie * G * B) / 2) / ((Ie * G * A) / 2 + 1 / G);
  const canLock = eng.electric || (Math.abs(slip) < 12 && Math.abs(Tin / G) <= cap);
  if (canLock) {
    L.dOmega = (dt * (Tin / 2 - aL)) / L.m;
    R.dOmega = (dt * (Tin / 2 - aR)) / R.m;
    eng.omega = G * (wm + (L.dOmega + R.dOmega) / 2);
    if (!eng.electric && eng.omega < 0) eng.omega = 0;
    unit.locked = true;
    unit.lastTin = Tin;
    return Tin;
  }
  // embrague patinando: par de Coulomb constante
  const dir = Math.sign(slip) || Math.sign(Te) || 1;
  const Tc = dir * cap;
  Tin = Tc * G * (Tc > 0 ? eta : 1);
  eng.omega += (dt * (Te - Tc)) / Ie;
  if (eng.omega < 0) eng.omega = 0;
  L.dOmega = (dt * (Tin / 2 - aL)) / L.m;
  R.dOmega = (dt * (Tin / 2 - aR)) / R.m;
  // si cruzan velocidades en este paso, quedará acoplado en el siguiente
  unit.locked = false;
  unit.lastTin = Tin;
  return Tin;
}

export { RPM };
