// Utilidades para probar la física sin gráficos.
import { Terrain } from '../src/physics/terrain.js';
import { World } from '../src/physics/world.js';
import { Vehicle } from '../src/physics/vehicle.js';
import { MAP } from '../src/world/map.js';
import { CARS, byId } from '../src/vehicles/specs.js';
import { buildCollider, buildFloats } from '../src/vehicles/collision.js';
import { RPM } from '../src/physics/powertrain.js';

export function makeWorld() {
  const terrain = new Terrain(MAP);
  return new World(terrain);
}

export function addCar(world, id, x = 0, z = 0, yaw = 0) {
  const spec = byId(id);
  const v = new Vehicle(spec, world.terrain);
  v.place(x, 0, z, yaw);
  for (const u of v.units) {
    u.engine.running = true;
    u.engine.omega = (u.engine.spec.idle || 0) / RPM;
  }
  const e = world.add({ kind: 'vehicle', vehicle: v, body: v.body, collider: buildCollider(spec), floats: buildFloats(spec) });
  return { v, e, spec };
}

export function run(world, seconds, each, dt = 1 / 60) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    if (each && each(i * dt) === false) return i * dt;
    world.update(dt);
  }
  return seconds;
}

export { CARS };
