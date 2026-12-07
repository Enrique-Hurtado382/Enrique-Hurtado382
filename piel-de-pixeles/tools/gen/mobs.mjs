// Transformación en mobs: cada mob vanilla se rehace con teselas de 1 píxel
// (una por texel de su textura) agrupadas en trozos de 4×4×4 que aparecen
// uno a uno al transformarse.

import { readFileSync } from 'node:fs';
import { rng, r3, ml, PLAYER_SCALE } from '../lib/util.mjs';
import { FACES, FACE_ORDER, texelMaybeMirror, onFace, tile } from '../lib/boxuv.mjs';

const CHUNK = 4;

// Animaciones de andar/mirar por tipo de esqueleto. Las dibuja la entidad
// acompañante, así que en vez de las consultas del jugador usan lo que ella
// calcula: v.pp_pitch (mirar arriba/abajo), v.pp_tcos (paso), v.pp_air (en el
// aire) y v.pp_t (reloj).
const HEAD = ['math.clamp(v.pp_pitch, -60, 60)', 0, 0];
const RIGS = {
  quadruped: {
    head: HEAD,
    leg0: ['v.pp_tcos*1.4', 0, 0], leg3: ['v.pp_tcos*1.4', 0, 0],
    leg1: ['-v.pp_tcos*1.4', 0, 0], leg2: ['-v.pp_tcos*1.4', 0, 0],
  },
  chicken: {
    head: HEAD,
    leg0: ['v.pp_tcos*1.4', 0, 0], leg1: ['-v.pp_tcos*1.4', 0, 0],
    wing0: [0, 0, 'v.pp_air ? math.sin(v.pp_t*1600)*45 : 0'],
    wing1: [0, 0, 'v.pp_air ? -math.sin(v.pp_t*1600)*45 : 0'],
  },
  zombie: {
    head: HEAD,
    rightArm: ['-90+math.sin(v.pp_t*60)*4', 0, 0], leftArm: ['-90-math.sin(v.pp_t*60)*4', 0, 0],
    rightLeg: ['v.pp_tcos*1.4', 0, 0], leftLeg: ['-v.pp_tcos*1.4', 0, 0],
  },
  skeleton: {
    head: HEAD,
    rightArm: ['-v.pp_tcos', 0, 0], leftArm: ['v.pp_tcos', 0, 0],
    rightLeg: ['v.pp_tcos*1.4', 0, 0], leftLeg: ['-v.pp_tcos*1.4', 0, 0],
  },
  wolf: {
    head: HEAD,
    leg0: ['v.pp_tcos*1.4', 0, 0], leg3: ['v.pp_tcos*1.4', 0, 0],
    leg1: ['-v.pp_tcos*1.4', 0, 0], leg2: ['-v.pp_tcos*1.4', 0, 0],
    tail: ['60+math.sin(v.pp_t*400)*6', 'math.sin(v.pp_t*700)*15', 0],
  },
};
const RIG_OF = { pig: 'quadruped', cow: 'quadruped', creeper: 'quadruped', chicken: 'chicken', zombie: 'zombie', skeleton: 'skeleton', wolf: 'wolf' };

export const MOB_NAMES = {
  pig: 'entity.pig.name', cow: 'entity.cow.name', chicken: 'entity.chicken.name', creeper: 'entity.creeper.name',
  zombie: 'entity.zombie.name', skeleton: 'entity.skeleton.name', wolf: 'entity.wolf.name',
};

export function buildMobs(dataPath) {
  const data = JSON.parse(readFileSync(dataPath, 'utf8'));
  const geometries = [];
  const animations = {};
  const list = [];
  data.mobs.forEach((mob, index) => {
    const id = index + 1;
    const rand = rng(1000 + id);
    const P = `ppm${id}_`;
    // pp_move → pp_yaw colocan y giran el mob como el jugador (generate.mjs).
    const bones = [
      { name: 'pp_move', pivot: [0, 0, 0] },
      { name: 'pp_yaw', parent: 'pp_move', pivot: [0, 0, 0] },
      { name: 'ppm_root', parent: 'pp_yaw', pivot: [0, 0, 0] },
    ];
    // Su dueño, en primera persona, no se ve a sí mismo (la cámara quedaría dentro).
    const anim = { ppm_root: { scale: `v.pp_fp ? 0 : ${ml(1 / PLAYER_SCALE)}` } };
    let chunkCount = 0;
    let tileCount = 0;
    const rig = RIGS[RIG_OF[mob.key]] || {};
    for (const b of mob.bones) {
      const boneName = P + b.name;
      const bone = { name: boneName, parent: b.parent ? P + b.parent : 'ppm_root', pivot: b.pivot };
      if (b.rotation) bone.rotation = b.rotation;
      bones.push(bone);
      if (rig[b.name]) anim[boneName] = { rotation: rig[b.name] };
      (b.cubes || []).forEach((c, ci) => {
        let frame = boneName;
        if (c.rotation) {
          const center = [0, 1, 2].map((a) => c.origin[a] + c.size[a] / 2);
          frame = `${boneName}_r${ci}`;
          bones.push({ name: frame, parent: boneName, pivot: c.pivot || center, rotation: c.rotation });
        }
        const [w, h, d] = c.size;
        const mirror = c.mirror ?? b.mirror ?? false;
        const delta = c.inflate || 0;
        // Agrupa las teselas en trozos de 4×4×4 vóxeles.
        const groups = new Map();
        for (let xi = 0; xi < w; xi++) {
          for (let yi = 0; yi < h; yi++) {
            for (let zi = 0; zi < d; zi++) {
              const faces = FACE_ORDER.filter((f) => onFace(f, xi, yi, zi, w, h, d));
              if (!faces.length) continue;
              const key = `${Math.floor(xi / CHUNK)},${Math.floor(yi / CHUNK)},${Math.floor(zi / CHUNK)}`;
              if (!groups.has(key)) groups.set(key, { cubes: [], n: [0, 0, 0], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
              const g = groups.get(key);
              for (const f of faces) {
                const uv = texelMaybeMirror(mirror, f, xi, yi, zi, w, h, d, c.uv[0], c.uv[1]);
                g.cubes.push(tile(c.origin, c.size, delta, [xi, yi, zi], f, rand() * 0.12, uv));
                for (let a = 0; a < 3; a++) g.n[a] += FACES[f].n[a];
              }
              const p = [xi, yi, zi];
              for (let a = 0; a < 3; a++) {
                g.min[a] = Math.min(g.min[a], c.origin[a] + p[a]);
                g.max[a] = Math.max(g.max[a], c.origin[a] + p[a] + 1);
              }
            }
          }
        }
        for (const g of groups.values()) {
          const name = `ppm${id}c${chunkCount++}`;
          const center = [0, 1, 2].map((a) => r3((g.min[a] + g.max[a]) / 2));
          bones.push({ name, parent: frame, pivot: center, cubes: g.cubes });
          tileCount += g.cubes.length;
          const len = Math.hypot(...g.n) || 1;
          const n = g.n.map((x) => x / len);
          const dl = r3(rand());
          const PR = `t.k=math.clamp((v.pp_t-v.pp_xt0-${dl}*0.4)/0.3,0,1);t.e=t.k*t.k*(3-2*t.k);t.e=v.pp_xd>0?t.e:1-t.e;`;
          anim[name] = {
            position: n.map((x) => `${PR}return ${ml(-3 * x)}*(1-t.e);`),
            scale: `${PR}return t.e;`,
          };
        }
      });
    }
    geometries.push({
      description: {
        identifier: `geometry.pixelpiel.mob.${mob.key}`,
        texture_width: mob.tw, texture_height: mob.th,
        visible_bounds_width: 3, visible_bounds_height: 3, visible_bounds_offset: [0, 1, 0],
      },
      bones,
    });
    animations[`animation.pixelpiel.mob.${mob.key}`] = { loop: true, bones: anim };
    list.push({ id, key: mob.key, entity: mob.entity, texture: mob.texture, name: MOB_NAMES[mob.key], chunks: chunkCount, tiles: tileCount });
  });
  return {
    geometry: { format_version: '1.16.0', 'minecraft:geometry': geometries },
    animations: { format_version: '1.10.0', animations },
    list,
  };
}
