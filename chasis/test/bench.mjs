// Mide prestaciones de cada coche: reposo, 0-100, frenada, giro y choque.
import { makeWorld, addCar, run, CARS } from './harness.js';

const id = process.argv[2];
const cars = id ? CARS.filter((c) => c.id === id) : CARS;
for (const spec of cars) {
  const out = { car: spec.id };
  // reposo
  {
    const w = makeWorld();
    const { v } = addCar(w, spec.id, 0, 400 - 200, 0);
    run(w, 3);
    const b = v.body;
    out.restY = +(b.pos[1] - spec.comHeight).toFixed(3);
    out.loads = v.wheels.map((x) => Math.round(x.Fz));
    out.loadSum = Math.round(v.wheels.reduce((a, x) => a + x.Fz, 0) / 9.81);
    out.comp = v.wheels.map((x) => +x.compression.toFixed(3));
    out.pitch = +(Math.asin(b.R[7]) * 57.3).toFixed(2);
  }
  // 0-100 y 0-200
  {
    const w = makeWorld();
    const { v } = addCar(w, spec.id, 0, 40, 0);
    run(w, 1.0);
    let t100 = null, t200 = null, t = 0;
    const log = [];
    run(w, 25, (tt) => {
      v.input.throttle = 1;
      const kmh = v.speedFwd * 3.6;
      if (t100 === null && kmh >= 100) t100 = tt;
      if (t200 === null && kmh >= 200) t200 = tt;
      if (Math.round(tt * 60) % 30 === 0) log.push(`${tt.toFixed(1)}s ${kmh.toFixed(0)}km/h g${v.gearbox.gear} ${v.rpm.toFixed(0)}rpm sl${v.wheels.map((x) => x.slipRatio.toFixed(2)).join('/')}`);
      t = tt;
      if (t200 !== null) return false;
    });
    out.t100 = t100 && +t100.toFixed(2);
    out.t200 = t200 && +t200.toFixed(2);
    out.vmaxRun = +(v.speedFwd * 3.6).toFixed(0);
    if (process.env.LOG) console.log(log.join('\n'));
  }
  // frenada 100-0
  {
    const w = makeWorld();
    const { v } = addCar(w, spec.id, 0, 40, 0);
    run(w, 1.0);
    run(w, 30, () => {
      v.input.throttle = 1;
      if (v.speedFwd * 3.6 > 103) return false;
    });
    v.input.throttle = 0;
    const p0 = v.body.pos[2];
    let started = false, d = 0;
    run(w, 10, () => {
      v.input.throttle = 0;
      if (!started && v.speedFwd * 3.6 <= 100) {
        started = true;
        d = v.body.pos[2];
      }
      v.input.brake = started ? 1 : 0;
      if (started && v.speedFwd < 0.3) return false;
    });
    out.brake100 = +(v.body.pos[2] - d).toFixed(1);
    v.input.brake = 0;
    void p0;
  }
  // rampa de velocidad con volante fijo → aceleración lateral máxima estable
  {
    const w = makeWorld();
    const { v } = addCar(w, spec.id, 0, -100, 0);
    run(w, 0.5);
    let maxG = 0, sm = 0;
    v.steerAssist = false;
    v.input.analogSteer = true;
    run(w, 30, (t) => {
      v.input.steer = 0.16;
      v.input.throttle = v.speedFwd < 4 + t * 1.2 ? 0.35 : 0;
      const b = v.body;
      const yaw = b.angVel[1];
      const ay = Math.abs(yaw * v.speedFwd) / 9.81;
      sm += (ay - sm) * 0.05;
      const beta = Math.abs(Math.atan2(b.vel[0] * b.R[0] + b.vel[2] * b.R[6], Math.max(v.speedFwd, 2)));
      if (beta < 0.15) maxG = Math.max(maxG, sm);
      if (beta > 0.6) return false;
    });
    out.latG = +maxG.toFixed(2);
  }
  console.log(JSON.stringify(out));
}
