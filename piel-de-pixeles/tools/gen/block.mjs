// Disfraz de bloque: un bloque de 16×16×16 hecho de trozos de 4×4 píxeles.
// Hay tres geometrías (caras de arriba, laterales y de abajo) para poder usar
// una textura distinta en cada una; comparten los nombres de hueso, así que la
// misma animación las mueve a la vez.

import { rng, r3, ml, PLAYER_SCALE } from '../lib/util.mjs';

const N = 4; // trozos por lado
const C = 16 / N;

export function buildBlock() {
  const rand = rng(77);
  const geos = { top: [], side: [], bottom: [] };
  const chunkBones = [];
  const anim = {
    ppk_root: {
      // El bloque no gira con el jugador: se alinea con el mundo y se queda
      // clavado en su ancla (v.pp_ax..az).
      position: ['v.pp_ox*v.pp_c+v.pp_oz*v.pp_s', 'v.pp_oy', 'v.pp_ox*v.pp_s-v.pp_oz*v.pp_c'],
      rotation: [0, '-q.body_y_rotation', 0],
      scale: ml(1 / PLAYER_SCALE),
    },
  };
  let j = 0;
  for (let cy = N - 1; cy >= 0; cy--) {
    for (let cz = 0; cz < N; cz++) {
      for (let cx = 0; cx < N; cx++) {
        const shell = cx === 0 || cy === 0 || cz === 0 || cx === N - 1 || cy === N - 1 || cz === N - 1;
        if (!shell) continue;
        const x0 = -8 + cx * C, y0 = cy * C, z0 = -8 + cz * C;
        const center = [x0 + C / 2, y0 + C / 2, z0 + C / 2];
        const name = `ppk${j}`;
        const jt = () => r3(rand() * 0.15);
        const cubes = { top: [], side: [], bottom: [] };
        const rowV = (N - 1 - cy) * C;
        if (cy === N - 1) cubes.top.push({ origin: [x0, 16 + jt(), z0], size: [C, 0, C], uv: { up: { uv: [cx * C, cz * C], uv_size: [C, C] } } });
        if (cy === 0) cubes.bottom.push({ origin: [x0, -jt(), z0], size: [C, 0, C], uv: { down: { uv: [cx * C, cz * C], uv_size: [C, C] } } });
        if (cz === 0) cubes.side.push({ origin: [x0, y0, -8 - jt()], size: [C, C, 0], uv: { north: { uv: [cx * C, rowV], uv_size: [C, C] } } });
        if (cz === N - 1) cubes.side.push({ origin: [x0, y0, 8 + jt()], size: [C, C, 0], uv: { south: { uv: [(N - 1 - cx) * C, rowV], uv_size: [C, C] } } });
        if (cx === 0) {
          const f = { uv: [(N - 1 - cz) * C, rowV], uv_size: [C, C] };
          cubes.side.push({ origin: [-8 - jt(), y0, z0], size: [0, C, C], uv: { east: f, west: f } });
        }
        if (cx === N - 1) {
          const f = { uv: [cz * C, rowV], uv_size: [C, C] };
          cubes.side.push({ origin: [8 + jt(), y0, z0], size: [0, C, C], uv: { east: f, west: f } });
        }
        for (const g of ['top', 'side', 'bottom']) {
          geos[g].push({ name, parent: 'ppk_root', pivot: center, ...(cubes[g].length ? { cubes: cubes[g] } : {}) });
        }
        // Los trozos salen del centro del bloque, de arriba abajo con algo de azar.
        const dl = r3(0.6 * ((N - 1 - cy) / (N - 1)) + 0.4 * rand());
        const off = [0 - center[0], 8 - center[1], 0 - center[2]].map((v) => v * 0.9);
        const P = `t.k=math.clamp((v.pp_t-v.pp_xt0-${dl}*0.35)/0.25,0,1);t.e=t.k*t.k*(3-2*t.k);t.e=v.pp_xdir>0?t.e:1-t.e;`;
        const sh = (a) => `v.pp_bj*0.15*math.sin(v.pp_t*${ml(200 + rand() * 200)}+${ml(rand() * 360)})`;
        anim[name] = {
          position: off.map((o, a) => `${P}return ${ml(o)}*(1-t.e)+${sh(a)};`),
          scale: `${P}return t.e;`,
        };
        chunkBones.push(name);
        j++;
      }
    }
  }
  const mk = (id, bones) => ({
    description: {
      identifier: id, texture_width: 16, texture_height: 16,
      visible_bounds_width: 3, visible_bounds_height: 3, visible_bounds_offset: [0, 1, 0],
    },
    bones: [{ name: 'ppk_root', pivot: [0, 0, 0] }, ...bones],
  });
  return {
    geometry: {
      format_version: '1.16.0',
      'minecraft:geometry': [
        mk('geometry.pixelpiel.block_top', geos.top),
        mk('geometry.pixelpiel.block_side', geos.side),
        mk('geometry.pixelpiel.block_bottom', geos.bottom),
      ],
    },
    animations: {
      format_version: '1.10.0',
      animations: { 'animation.pixelpiel.block': { loop: true, bones: anim } },
    },
    chunks: chunkBones.length,
  };
}
