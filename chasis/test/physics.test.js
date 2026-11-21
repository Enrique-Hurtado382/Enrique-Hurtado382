// Pruebas de la física (node --test): reposo, prestaciones, choques y estabilidad.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, addCar, run, CARS } from './harness.js';

for (const spec of CARS) {
  test(`${spec.id}: en reposo las ruedas cargan todo el peso`, () => {
    const w = makeWorld();
    const { v } = addCar(w, spec.id, 0, 200, 0);
    run(w, 3);
    const kg = v.wheels.reduce((a, x) => a + x.Fz, 0) / 9.81;
    assert.ok(Math.abs(kg - spec.mass) / spec.mass < 0.03, `peso ${kg} vs ${spec.mass}`);
    assert.ok(Math.abs(v.body.angVel[2]) < 0.01, 'sin balanceo residual');
  });

  test(`${spec.id}: acelera y frena con cifras realistas`, () => {
    const w = makeWorld();
    const { v } = addCar(w, spec.id, 0, 40, 0);
    v.aids.tcs = true;
    run(w, 1);
    let t100 = null;
    run(w, 12, (t) => {
      v.input.throttle = 1;
      if (v.speedFwd * 3.6 >= 100) {
        t100 = t;
        return false;
      }
    });
    assert.ok(t100 !== null && t100 > 2 && t100 < 8, `0-100 en ${t100}`);
    v.input.throttle = 0;
    const z0 = v.body.pos[2];
    run(w, 8, () => {
      v.input.brake = 1;
      if (v.speedFwd < 0.2) return false;
    });
    const d = v.body.pos[2] - z0;
    assert.ok(d > 25 && d < 50, `frenada 100-0 en ${d} m`);
  });

  test(`${spec.id}: choque frontal a 50 km/h deforma el frente`, () => {
    const w = makeWorld();
    const { v, e } = addCar(w, spec.id, 90, -150, Math.PI);
    run(w, 0.3);
    const f = v.forward();
    const s = 50 / 3.6;
    v.body.vel[0] = f[0] * s;
    v.body.vel[2] = f[2] * s;
    for (const wh of v.wheels) wh.omega = s / wh.radius;
    for (const u of v.units) u.engine.omega = u.engine.electric ? 0 : 3000 / 9.55;
    run(w, 3);
    let max = 0;
    for (let i = 0; i < e.collider.n; i++) max = Math.max(max, e.collider.crush[i]);
    assert.ok(max > 0.2 && max < 1.0, `aplastamiento ${max}`);
    assert.ok(Math.abs(v.speedFwd) < 1.5, 'queda casi parado');
    assert.ok(v.body.pos.every(Number.isFinite));
  });

  test(`${spec.id}: pasa rompemuelles y saltos sin inestabilidades`, () => {
    for (const [x, z, kmh, secs] of [[56, 62, 40, 15], [-103, 140, 80, 5]]) {
      const w = makeWorld();
      const { v } = addCar(w, spec.id, x, z, 0);
      v.aids.tcs = true;
      run(w, 0.5);
      run(w, secs, () => {
        v.input.throttle = v.speedFwd * 3.6 < kmh ? 0.8 : 0;
        assert.ok(v.body.pos.every(Number.isFinite) && v.body.vel.every(Number.isFinite));
      });
      assert.ok(v.body.R[4] > 0.5, 'sigue con las ruedas abajo');
    }
  });
}

test('un coche flota en el agua honda y luego se hunde', () => {
  const w = makeWorld();
  const { v, e } = addCar(w, 'eleanor', -118, -20, -Math.PI / 2);
  v.body.pos[1] = 0.6;
  let maxSub = 0;
  run(w, 4, () => {
    maxSub = Math.max(maxSub, e.inWater);
  });
  const yFloat = v.body.pos[1];
  assert.ok(maxSub > 0.5, 'se sumerge parcialmente');
  assert.ok(yFloat > -2.0, `flota al principio (y=${yFloat})`);
  run(w, 90);
  assert.ok(v.body.pos[1] < yFloat - 0.4, `acaba hundiéndose (${v.body.pos[1]} vs ${yFloat})`);
});
