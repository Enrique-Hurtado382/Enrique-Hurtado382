// Estabilidad: recorre rompemuelles, ondulaciones, articulación y saltos
// a distintas velocidades y comprueba que la física no explota.
import { makeWorld, addCar, run, CARS } from './harness.js';

function drive(id, x, z, yaw, kmh, seconds) {
  const w = makeWorld();
  const { v, e } = addCar(w, id, x, z, yaw);
  v.aids.tcs = true;
  run(w, 0.5);
  let maxAcc = 0, bad = false, maxPitch = 0, airborne = 0, maxRoll = 0;
  run(w, seconds, (t) => {
    v.input.throttle = v.speedFwd * 3.6 < kmh ? 0.8 : 0;
    v.input.brake = v.speedFwd * 3.6 > kmh + 8 ? 0.3 : 0;
    const b = v.body;
    if (!b.pos.every(Number.isFinite) || !b.vel.every(Number.isFinite)) bad = true;
    const a = Math.hypot(...b.acc) / 9.81;
    maxAcc = Math.max(maxAcc, a);
    maxPitch = Math.max(maxPitch, Math.abs(Math.asin(Math.max(-1, Math.min(1, b.R[7])))) * 57.3);
    maxRoll = Math.max(maxRoll, Math.abs(Math.asin(Math.max(-1, Math.min(1, b.R[3])))) * 57.3);
    if (v.wheels.every((wh) => !wh.contact)) airborne += 1 / 60;
    if (bad) return false;
  });
  return { id, kmh, bad, z: +v.body.pos[2].toFixed(1), x: +v.body.pos[0].toFixed(1), y: +v.body.pos[1].toFixed(2), maxAccG: +maxAcc.toFixed(1), maxPitch: +maxPitch.toFixed(1), maxRoll: +maxRoll.toFixed(1), air: +airborne.toFixed(2), crush: +e.collider.totalCrush.toFixed(2), upright: v.body.R[4] > 0.5 };
}

const ids = process.argv[2] ? [process.argv[2]] : CARS.map((c) => c.id);
for (const id of ids) {
  console.log('rompemuelles', JSON.stringify(drive(id, 56, 62, 0, 40, 22)));
  console.log('ondulaciones', JSON.stringify(drive(id, 76, 62, 0, 50, 18)));
  console.log('articulación', JSON.stringify(drive(id, 96, 62, 0, 15, 40)));
  console.log('bordillos', JSON.stringify(drive(id, 116, 62, 0, 25, 25)));
  console.log('salto medio', JSON.stringify(drive(id, -103, 110, 0, 75, 6)));
  console.log('salto grande', JSON.stringify(drive(id, -103, 160, 0, 105, 9)));
  console.log('whoops', JSON.stringify(drive(id, -123, 185, 0, 45, 8)));
}
