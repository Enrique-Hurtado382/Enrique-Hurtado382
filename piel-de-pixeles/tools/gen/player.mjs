// Cuerpo de píxeles del jugador.
//
// La geometría tiene dos copias de cada "racimo" de píxeles (celda de 2×2×2
// píxeles de la skin):
//   * Set A (ppa*): teselas de 1 píxel pegadas a los huesos vanilla (cabeza,
//     brazos…), así que en "forma cubo" el cuerpo usa TODAS las animaciones
//     vanilla (andar, atacar, agacharse, nadar…). Cada texel es su propia
//     tesela, ligeramente desplazada hacia fuera: el cuerpo se ve hecho de
//     píxeles sueltos.
//   * Set B (ppb*): un trozo 2×2×2 por racimo, libre (cuelga de pp_free, fuera
//     de la jerarquía vanilla). Lo mueve la animación procedural: explosiones,
//     barca, blob, enjambre…  Las posiciones las calcula el script y las manda
//     al cliente como variables Molang.
// Cuando un racimo se "suelta", se oculta en A y aparece en B.

import { rng, r3, ml } from '../lib/util.mjs';
import { buildLayouts } from './layouts.mjs';
import { FACES, FACE_ORDER, texel, onFace, tile, rectOf } from '../lib/boxuv.mjs';

export const PARTS = [
  { key: 'head', bone: 'head', o: [-4, 24, -4], s: [8, 8, 8], uv: [0, 0], ov: [32, 0], ovInf: 0.5 },
  { key: 'body', bone: 'body', o: [-4, 12, -2], s: [8, 12, 4], uv: [16, 16], ov: [16, 32], ovInf: 0.25 },
  { key: 'rightArm', bone: 'rightArm', o: [-8, 12, -2], s: [4, 12, 4], uv: [40, 16], ov: [40, 32], ovInf: 0.25,
    arm: 'r', slim: { o: [-7, 11.5, -2], s: [3, 12, 4] } },
  { key: 'leftArm', bone: 'leftArm', o: [4, 12, -2], s: [4, 12, 4], uv: [32, 48], ov: [48, 48], ovInf: 0.25,
    arm: 'l', slim: { o: [4, 11.5, -2], s: [3, 12, 4] } },
  { key: 'rightLeg', bone: 'rightLeg', o: [-3.9, 0, -2], s: [4, 12, 4], uv: [0, 16], ov: [0, 32], ovInf: 0.25 },
  { key: 'leftLeg', bone: 'leftLeg', o: [-0.1, 0, -2], s: [4, 12, 4], uv: [16, 48], ov: [0, 48], ovInf: 0.25 },
];

const CELL = 2;

/** Celdas de superficie (racimos) de una caja. Orden estable: de arriba abajo. */
function cellsOf(o, s) {
  const [w, h, d] = s;
  const nx = Math.ceil(w / CELL), ny = Math.ceil(h / CELL), nz = Math.ceil(d / CELL);
  const out = [];
  for (let cy = ny - 1; cy >= 0; cy--) {
    for (let cz = 0; cz < nz; cz++) {
      for (let cx = 0; cx < nx; cx++) {
        const min = [cx * CELL, cy * CELL, cz * CELL];
        const max = [Math.min(w, min[0] + CELL), Math.min(h, min[1] + CELL), Math.min(d, min[2] + CELL)];
        const voxels = [];
        for (let xi = min[0]; xi < max[0]; xi++) {
          for (let yi = min[1]; yi < max[1]; yi++) {
            for (let zi = min[2]; zi < max[2]; zi++) {
              const faces = FACE_ORDER.filter((f) => onFace(f, xi, yi, zi, w, h, d));
              if (faces.length) voxels.push({ xi, yi, zi, faces });
            }
          }
        }
        if (!voxels.length) continue;
        const center = [0, 1, 2].map((a) => o[a] + (min[a] + max[a]) / 2);
        const nrm = [0, 0, 0];
        for (const v of voxels) for (const f of v.faces) for (let a = 0; a < 3; a++) nrm[a] += FACES[f].n[a];
        const len = Math.hypot(...nrm) || 1;
        out.push({ min, max, voxels, center, normal: nrm.map((x) => x / len) });
      }
    }
  }
  return out;
}

/** Trozo 2×2×2 con UV por cara (para el Set B). */
function chunkCubes(part, o, s, cell) {
  const [w, h, d] = s;
  const faceRect = (base) => {
    const rects = {};
    let primary = null;
    for (const f of FACE_ORDER) {
      const tex = [];
      for (const v of cell.voxels) {
        if (v.faces.includes(f)) tex.push(texel(f, v.xi, v.yi, v.zi, w, h, d, base[0], base[1]));
      }
      if (tex.length) {
        rects[f] = rectOf(tex);
        if (!primary) primary = rects[f];
      }
    }
    // Las caras interiores del trozo reciben el color de su cara exterior
    // principal, así el trozo se ve del color de la skin al girar.
    const get = (f) => {
      const r = rects[f] || primary;
      return { uv: r.uv, uv_size: r.uv_size };
    };
    // east = lado -X (derecha del personaje), como en el "box UV" de Bedrock.
    return { north: get('nz'), south: get('pz'), east: get('nx'), west: get('px'), up: get('py'), down: get('ny') };
  };
  const origin = [0, 1, 2].map((a) => r3(o[a] + cell.min[a]));
  const size = [0, 1, 2].map((a) => r3(cell.max[a] - cell.min[a]));
  return [
    { origin, size, inflate: -0.05, uv: faceRect(part.uv) },
    { origin, size, inflate: 0.25, uv: faceRect(part.ov) },
  ];
}

/** Teselas de 1 píxel (Set A) de una celda: capa base + capa exterior. */
function tileCubes(part, o, s, cell, rand) {
  const [w, h, d] = s;
  const cubes = [];
  for (const v of cell.voxels) {
    for (const f of v.faces) {
      const dj = rand() * 0.2;
      const idx = [v.xi, v.yi, v.zi];
      cubes.push(tile(o, s, 0, idx, f, dj, texel(f, v.xi, v.yi, v.zi, w, h, d, part.uv[0], part.uv[1])));
      cubes.push(tile(o, s, part.ovInf, idx, f, dj, texel(f, v.xi, v.yi, v.zi, w, h, d, part.ov[0], part.ov[1])));
    }
  }
  return cubes;
}

export function buildPlayer() {
  const rand = rng(20261206);
  const bones = [
    { name: 'root', pivot: [0, 0, 0] },
    { name: 'waist', parent: 'root', pivot: [0, 12, 0] },
    { name: 'body', parent: 'waist', pivot: [0, 24, 0] },
    { name: 'head', parent: 'body', pivot: [0, 24, 0] },
    { name: 'helmet', parent: 'head', pivot: [0, 24, 0] },
    { name: 'rightArm', parent: 'body', pivot: [-5, 22, 0] },
    { name: 'leftArm', parent: 'body', pivot: [5, 22, 0] },
    { name: 'rightItem', parent: 'rightArm', pivot: [-6, 15, 1], locators: { lead_hold: [-6, 15, 1] } },
    { name: 'leftItem', parent: 'leftArm', pivot: [6, 15, 1] },
    { name: 'rightArmArmor', parent: 'rightArm', pivot: [-5, 22, 0] },
    { name: 'leftArmArmor', parent: 'leftArm', pivot: [5, 22, 0] },
    { name: 'bodyArmor', parent: 'body', pivot: [0, 24, 0] },
    { name: 'belt', parent: 'body', pivot: [0, 24, 0] },
    { name: 'cape', parent: 'body', pivot: [0, 24, -3] },
    { name: 'rightLeg', parent: 'root', pivot: [-1.9, 12, 0] },
    { name: 'leftLeg', parent: 'root', pivot: [1.9, 12, 0] },
    { name: 'rightLegging', parent: 'rightLeg', pivot: [-1.9, 12, 0] },
    { name: 'leftLegging', parent: 'leftLeg', pivot: [1.9, 12, 0] },
    { name: 'rightBoot', parent: 'rightLeg', pivot: [-1.9, 12, 0] },
    { name: 'leftBoot', parent: 'leftLeg', pivot: [1.9, 12, 0] },
    { name: 'rightSock', parent: 'rightLeg', pivot: [-1.9, 12, 0] },
    { name: 'leftSock', parent: 'leftLeg', pivot: [1.9, 12, 0] },
    { name: 'pparm_rw', parent: 'rightArm', pivot: [-5, 22, 0] },
    { name: 'pparm_rs', parent: 'rightArm', pivot: [-5, 22, 0] },
    { name: 'pparm_lw', parent: 'leftArm', pivot: [5, 22, 0] },
    { name: 'pparm_ls', parent: 'leftArm', pivot: [5, 22, 0] },
    { name: 'pp_free', pivot: [0, 6, 0] },
    { name: 'ppbf_rw', parent: 'pp_free', pivot: [0, 0, 0] },
    { name: 'ppbf_rs', parent: 'pp_free', pivot: [0, 0, 0] },
    { name: 'ppbf_lw', parent: 'pp_free', pivot: [0, 0, 0] },
    { name: 'ppbf_ls', parent: 'pp_free', pivot: [0, 0, 0] },
  ];

  const clusters = []; // datos para el script
  const setA = {}; // animación Set A
  const setB = {}; // animación Set B
  const cores = [];
  const bVariants = [];

  PARTS.forEach((part, pIndex) => {
    const variants = part.arm
      ? [{ o: part.o, s: part.s, suffix: '', tag: 'w' }, { o: part.slim.o, s: part.slim.s, suffix: 's', tag: 's' }]
      : [{ o: part.o, s: part.s, suffix: '', tag: '' }];
    const firstIndex = clusters.length;
    variants.forEach((variant, vIndex) => {
      const aParent = part.arm ? `pparm_${part.arm}${variant.tag}` : part.bone;
      const bParent = part.arm ? `ppbf_${part.arm}${variant.tag}` : 'pp_free';
      const coreName = `ppcore_${part.key}${variant.suffix}`;
      cores.push(coreName);
      bones.push({
        name: coreName, parent: aParent, pivot: bones.find((b) => b.name === part.bone).pivot,
        cubes: [{ origin: variant.o, size: variant.s, uv: part.uv, inflate: -0.3 }],
      });
      const cells = cellsOf(variant.o, variant.s);
      cells.forEach((cell, ci) => {
        const i = firstIndex + ci;
        if (vIndex === 0) {
          const dl = Math.min(1, Math.max(0, 0.7 * (cell.center[1] / 32) + 0.3 * rand()));
          clusters[i] = {
            p: pIndex, r: cell.center.map(r3), rs: null, n: cell.normal.map(r3), dl: r3(dl),
            k: {
              fx: 220 + rand() * 260, fy: 220 + rand() * 260, fz: 220 + rand() * 260,
              px: rand() * 360, py: rand() * 360, pz: rand() * 360,
              rx: (rand() < 0.5 ? -1 : 1) * (180 + rand() * 360),
              ry: (rand() < 0.5 ? -1 : 1) * (90 + rand() * 270),
              rz: (rand() < 0.5 ? -1 : 1) * (180 + rand() * 360),
              ak: 0.6 + rand() * 0.8,
            },
          };
        } else {
          if (!clusters[i]) throw new Error('las variantes de brazo no cuadran');
          clusters[i].rs = cell.center.map(r3);
        }
        const c = clusters[i];
        const aName = `ppa${i}${variant.suffix}`;
        const bName = `ppb${i}${variant.suffix}`;
        bones.push({ name: aName, parent: aParent, pivot: cell.center.map(r3), cubes: tileCubes(part, variant.o, variant.s, cell, rand) });
        bones.push({ name: bName, parent: bParent, pivot: cell.center.map(r3), cubes: chunkCubes(part, variant.o, variant.s, cell) });
        setA[aName] = { scale: setAScale(i, c.dl) };
        bVariants.push({ bName, i, center: cell.center });
      });
    });
  });

  const layouts = buildLayouts(clusters, PARTS.map((p) => p.key));
  for (const v of bVariants) setB[v.bName] = setBChannels(v.i, v.center, clusters[v.i], layouts);

  const geometry = {
    format_version: '1.16.0',
    'minecraft:geometry': [
      {
        description: {
          identifier: 'geometry.pixelpiel.player',
          texture_width: 64,
          texture_height: 64,
          visible_bounds_width: 10,
          visible_bounds_height: 8,
          visible_bounds_offset: [0, 1.5, 0],
        },
        bones,
      },
    ],
  };

  const baseBones = {
    // En primera persona nunca se esconde nada (brazo y objeto en la mano).
    root: { scale: '(v.pp_hide && !v.is_first_person) ? 0 : 1' },
    // En las formas, el grupo libre se pega a paredes y techos (modo trepar).
    pp_free: {
      scale: 'v.pp_on ? 1 : 0',
      rotation: ['90*v.pp_wmz+180*v.pp_ceil', 0, '-90*v.pp_wmx'],
      position: [0, '18*v.pp_ceil', 0],
    },
    pparm_rw: { scale: 'v.pp_slim ? 0 : 1' },
    pparm_lw: { scale: 'v.pp_slim ? 0 : 1' },
    pparm_rs: { scale: 'v.pp_slim ? 1 : 0' },
    pparm_ls: { scale: 'v.pp_slim ? 1 : 0' },
    ppbf_rw: { scale: 'v.pp_slim ? 0 : 1' },
    ppbf_lw: { scale: 'v.pp_slim ? 0 : 1' },
    ppbf_rs: { scale: 'v.pp_slim ? 1 : 0' },
    ppbf_ls: { scale: 'v.pp_slim ? 1 : 0' },
  };
  // Objetos en la mano, capa y armadura desaparecen cuando el cuerpo cambia de forma.
  for (const b of ['rightItem', 'leftItem', 'cape', 'helmet', 'bodyArmor', 'belt', 'rightArmArmor', 'leftArmArmor',
    'rightLegging', 'leftLegging', 'rightBoot', 'leftBoot', 'rightSock', 'leftSock']) {
    baseBones[b] = { scale: '(v.pp_all && !v.is_first_person) ? 0 : 1' };
  }
  for (const core of cores) baseBones[core] = { scale: '(v.pp_dmg || v.pp_all) ? 0 : 1' };

  const animations = {
    format_version: '1.10.0',
    animations: {
      'animation.pixelpiel.base': { loop: true, bones: baseBones },
      'animation.pixelpiel.seta': { loop: true, bones: setA },
      'animation.pixelpiel.setb': { loop: true, bones: setB },
      // Animación vacía: el script la lanza con playAnimation y usa su
      // stop_expression para escribir variables Molang en cada cliente.
      'animation.pixelpiel.data': { loop: false, animation_length: 0.05, bones: { pp_data_dummy: { position: [0, 0, 0] } } },
    },
  };

  const scriptData = clusters.map((c) => ({ p: c.p, r: c.r, rs: c.rs, n: c.n, dl: c.dl }));
  return { geometry, animations, clusters: scriptData, boneCount: bones.length };
}

const T = 'v.pp_t';
// Retardo del racimo i: escalonado fijo (dl·stag) + retardo propio enviado por el script (q).
const delay = (i, dl) => `(${T}-v.pp_t0-${ml(dl)}*v.pp_stag-v.pp_q${i})`;
function progress(i, dl) {
  return `t.u=math.clamp(${delay(i, dl)}/math.max(v.pp_dur,0.01),0,1);t.e=v.pp_yo?math.sin(180*t.u):t.u*t.u*(3-2*t.u);`;
}
// d = 1: suelto; d = 2: suelto solo hasta que acaba su propio movimiento.
// v.pp_ra = 1 hace que todos se vuelvan a pegar al acabar (vuelta a la forma cubo).
function detachedNow(i, dl) {
  return `(v.pp_all||v.pp_d${i}>0.5)&&!((v.pp_ra||v.pp_d${i}>1.5)&&${delay(i, dl)}>=v.pp_dur)`;
}
function setAScale(i, dl) {
  return `(${detachedNow(i, dl)})?0:1`;
}

const num = (v) => (typeof v === 'number' ? v : null);
/** Desplazamiento (desde el reposo R) de una forma fija en el eje a. */
function layoutOffset(v, R) {
  const n = num(v);
  return n !== null ? ml(r3(n - R)) : `(${v}-${ml(R)})`;
}

/**
 * Posición del trozo i. Cada extremo (desde/hasta) es:
 *   * una forma fija (v.pp_lf / v.pp_lt: reposo, barca, blob, enjambre, cubo), o
 *   * una posición propia que manda el script (v.pp_m{i} / v.pp_n{i}):
 *       1 = ejes del mundo, anclada al punto fijo v.pp_ax..az (px);
 *       2 = desplazamiento en el modelo desde el reposo (gira con el cuerpo).
 * El modelo de Bedrock está espejado respecto al mundo, así que el paso de
 * mundo a modelo es una reflexión: mx = wx·c + wz·s; mz = wx·s − wz·c.
 */
function setBChannels(i, R, c, layouts) {
  const k = c.k;
  const P = progress(i, c.dl);
  const L = [layouts.boat[i], layouts.blob[i], layouts.swarm[i], layouts.cube[i]];
  // Ternarios anidados siempre entre paréntesis (Molang no los asocia bien solo).
  const shape = (sel, a) =>
    `(${sel}==2?${layoutOffset(L[0][a], R[a])}:(${sel}==3?${layoutOffset(L[1][a], R[a])}:` +
    `(${sel}==4?${layoutOffset(L[2][a], R[a])}:(${sel}==5?${layoutOffset(L[3][a], R[a])}:0))))`;
  const own = (pre, a) => {
    const v = (ax) => `v.pp_${pre}${ax}${i}`;
    if (a === 1) return `${v('y')}+v.pp_oy-${ml(R[1])}`;
    const wx = `(${v('x')}+v.pp_ox)`, wz = `(${v('z')}+v.pp_oz)`;
    return a === 0 ? `${wx}*v.pp_c+${wz}*v.pp_s-${ml(R[0])}` : `${wx}*v.pp_s-${wz}*v.pp_c-${ml(R[2])}`;
  };
  const end = (mode, pre, sel, a) => {
    const ax = ['x', 'y', 'z'][a];
    return `(${mode}==1?(${own(pre, a)}):(${mode}==2?v.pp_${pre}${ax}${i}:${shape(sel, a)}))`;
  };
  const from = (a) => end(`v.pp_m${i}`, 'f', 'v.pp_lf', a);
  const to = (a) => end(`v.pp_n${i}`, 't', 'v.pp_lt', a);
  const jit = (f, p) => `v.pp_jit*math.sin(${T}*${ml(r3(f))}+${ml(r3(p))})`;
  const axis = (a, f, p, extra = '') =>
    `${P}t.a=${from(a)};t.b=${to(a)};return t.a+(t.b-t.a)*t.e${extra}+${jit(f, p)};`;
  const rot = (m, f, p) =>
    `${P}return (v.pp_tum*math.sin(180*t.u)+v.pp_spn*math.sin(${T}*${ml(r3(f))}+${ml(r3(p))}))*${ml(r3(m))};`;
  return {
    position: [
      axis(0, k.fx, k.px),
      axis(1, k.fy, k.py, `+v.pp_arc*${ml(r3(k.ak))}*4*t.u*(1-t.u)`),
      axis(2, k.fz, k.pz),
    ],
    rotation: [rot(k.rx, k.fy * 0.5, k.pz), rot(k.ry, k.fz * 0.5, k.px), rot(k.rz, k.fx * 0.5, k.py)],
    scale: `(${detachedNow(i, c.dl)})?v.pp_bs:0`,
  };
}
