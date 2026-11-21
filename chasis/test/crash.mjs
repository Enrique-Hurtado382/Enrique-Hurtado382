// Choque frontal contra el muro de la zona de choques a una velocidad dada.
import { makeWorld, addCar, run, CARS } from './harness.js';

const speedKmh = Number(process.argv[3] || 50);
const ids = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : CARS.map((c) => c.id);
for (const id of ids) {
  const w = makeWorld();
  const { v, e } = addCar(w, id, 90, -36, Math.PI);
  v.aids.tcs = true;
  run(w, 0.5);
  const b = v.body;
  const target = speedKmh / 3.6;
  let impactV = null, peak = 0, sm = 0;
  run(w, 30, (t) => {
    if (impactV === null) {
      if (e.crushed || e.impact.speed > 2) impactV = v.speedFwd * 3.6;
      v.input.throttle = v.speedFwd < target ? 1 : v.speedFwd < target * 1.01 ? 0.3 : 0;
    } else {
      v.input.throttle = 0;
    }
    const a = Math.hypot(b.acc[0], b.acc[2]) / 9.81;
    sm += (a - sm) * 0.25;
    if (impactV !== null) peak = Math.max(peak, sm);
    if (impactV !== null && Math.abs(v.speedFwd) < 0.05 && t > 1) return false;
  }, 1 / 120);
  const c = e.collider;
  let maxCrush = 0;
  for (let i = 0; i < c.n; i++) maxCrush = Math.max(maxCrush, c.crush[i]);
  console.log(JSON.stringify({ id, impactKmh: impactV && +impactV.toFixed(1), peakG: +peak.toFixed(1), maxCrush: +maxCrush.toFixed(2), totalCrush: +c.totalCrush.toFixed(1), endV: +v.speedFwd.toFixed(2), noseToWall: +(b.pos[2] - c.aabb[5] + 161.2).toFixed(2) }));
}
