// Mapa de pruebas: zonas, rasgos del terreno, sólidos, agua y objetos.
//
//                         N (+z)
//              pista recta (asfalto) hasta z≈560
//   saltos x≈-110..-96   |        suspensión x≈50..152
//   ─────────────────── PLAZA (0,0) ───────────────────
//   superficies (oeste)  |        zona de choques (sureste)
//   tierra/arena/barro/agua    pista de derrape (sur)
//
// Coordenadas: x hacia el este (= izquierda del coche cuando mira al norte), z al norte.
import { box, wedge, Pole, S } from '../physics/terrain.js';
import { noise2, smoothstep, clamp } from '../physics/util.js';

const FLAT = 330;

function base(x, z) {
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax < FLAT && az < FLAT) return 0;
  const d = Math.pow(ax ** 4 + az ** 4, 0.25);
  const t = smoothstep(FLAT, 560, d);
  if (t <= 0) return 0;
  const n1 = noise2(x / 160, z / 160);
  const n2 = noise2(x / 45 + 7, z / 45 - 3);
  const edge = smoothstep(660, 820, d);
  return t * (16 + 22 * n1 + 4 * n2) * (0.6 + 0.4 * t) + edge * 140 + t * 0.4 * noise2(x / 9, z / 9);
}

function baseSurface(x, z) {
  return S.GRASS;
}

// --- utilidades de perfiles ---
const bell = (u) => (Math.abs(u) >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * u)); // u ∈ [-1, 1]
const ramp = (v, a, b) => clamp((v - a) / (b - a), 0, 1);

function feature(x0, x1, z0, z1, h, s, opts = {}) {
  return { x0, x1, z0, z1, h, s, res: opts.res ?? 0.25, label: opts.label };
}

// Lomo transversal (a lo ancho del carril) centrado en zc con perfil "shape"
function bump(x0, x1, zc, len, height, shape = 'round', opts = {}) {
  const half = len / 2;
  const f = (x, z) => {
    const u = (z - zc) / half; // -1..1
    let p;
    switch (shape) {
      case 'round': // circular
        p = Math.sqrt(Math.max(0, 1 - u * u));
        break;
      case 'sine': // lomo de burro suave
        p = bell(u);
        break;
      case 'sharp': // tope agresivo (trapecio corto)
        p = clamp((1 - Math.abs(u)) / 0.35, 0, 1);
        break;
      case 'table': {
        // mesa: rampas de 1.2 m y parte plana
        const d = half - Math.abs(z - zc);
        p = clamp(d / 1.2, 0, 1);
        p = p * p * (3 - 2 * p);
        break;
      }
      default:
        p = 0;
    }
    // bordes laterales suaves para que no sea un escalón por el costado
    const side = opts.sideSoft ? Math.min(ramp(x, x0, x0 + 0.25), ramp(x, x1, x1 - 0.25)) : 1;
    return height * p * side;
  };
  return feature(x0, x1, zc - half - 0.05, zc + half + 0.05, f, opts.s, { res: Math.min(0.08, len / 10) });
}

function buildMap() {
  const features = [];
  const zones = [];
  const solids = [];
  const props = [];
  const lines = []; // líneas pintadas (decorado)
  const signs = [];
  const zone = (x0, x1, z0, z1, surface, inside) => zones.push({ x0, x1, z0, z1, surface, inside });

  // ---------------- Zonas de superficie plana ----------------
  zone(-48, 48, -34, 34, S.CONCRETE); // plaza
  zone(-12, 12, 34, 540, S.ASPHALT); // pista recta
  zone(-60, 60, 500, 600, S.ASPHALT, (x, z) => x * x + (z - 548) ** 2 < 48 * 48); // retorno
  zone(-182, 152, 34, 48, S.ASPHALT); // vía de enlace norte
  zone(-182, -168, -34, 48, S.ASPHALT); // retorno oeste
  zone(-40, 40, -172, -34, S.ASPHALT); // pista de derrape
  zone(48, 172, -172, -34, S.CONCRETE); // zona de choques
  zone(-112, -94, 48, 340, S.ASPHALT); // carril de saltos
  zone(48, 126, 48, 330, S.ASPHALT); // carriles de suspensión

  // ---------------- Carriles de superficies (oeste) ----------------
  const LX0 = -168, LX1 = -48;
  // Tierra: z 18..28
  features.push(
    feature(LX0, LX1, 18, 28, (x, z) => {
      const edge = Math.min(ramp(z, 18, 18.6), ramp(z, 28, 27.4), ramp(x, LX1, LX1 - 3), ramp(x, LX0, LX0 + 3));
      let h = 0.05 * noise2(x / 2.2, z / 2.2) + 0.02 * noise2(x / 0.7, z / 0.7);
      // montículos
      h += 0.45 * bell(Math.hypot(x + 85, z - 23) / 4.5) + 0.3 * bell(Math.hypot(x + 125, z - 21) / 3.5);
      // roderas
      h -= 0.05 * (bell((z - 21.8) / 0.5) + bell((z - 24.2) / 0.5));
      return h * edge;
    }, S.DIRT, { res: 0.25, label: 'TIERRA' })
  );
  // Arena: z 4..14
  features.push(
    feature(LX0, LX1, 4, 14, (x, z) => {
      const edge = Math.min(ramp(z, 4, 4.8), ramp(z, 14, 13.2), ramp(x, LX1, LX1 - 3), ramp(x, LX0, LX0 + 3));
      let h = 0.07 * Math.sin(x * 0.9 + z * 0.35) + 0.03 * noise2(x / 1.3, z / 1.3);
      h += 0.9 * bell((x + 100) / 9) * (0.85 + 0.15 * Math.sin(z * 0.6)) + 1.3 * bell((x + 137) / 11);
      return h * edge;
    }, S.SAND, { res: 0.25, label: 'ARENA' })
  );
  // Barro: z -10..0, hundido 25 cm con rampas
  features.push(
    feature(LX0, LX1, -10, 0, (x, z) => {
      const along = Math.min(ramp(x, LX1, LX1 - 6), ramp(x, LX0, LX0 + 6));
      const across = Math.min(ramp(z, -10, -9), ramp(z, 0, -1));
      const depth = 0.28 * Math.min(along, across);
      const rough = 0.07 * noise2(x / 1.6, z / 1.6) + 0.025 * noise2(x / 0.45, z / 0.45);
      return -depth + rough * along * across;
    }, S.MUD, { res: 0.25, label: 'BARRO' })
  );
  // Agua: z -26..-14 (canal), nivel del agua -0.08
  const depthProfile = (x) => {
    // se recorre hacia el oeste (x decreciente)
    const pts = [
      [-48, 0], [-56, -0.45], [-80, -0.45], [-92, -1.0], [-104, -3.0],
      [-132, -3.0], [-146, -0.45], [-160, -0.45], [-168, 0],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      const [xa, ha] = pts[i];
      const [xb, hb] = pts[i + 1];
      if (x <= xa && x >= xb) {
        const t = (xa - x) / (xa - xb);
        const s = t * t * (3 - 2 * t);
        return ha + (hb - ha) * s;
      }
    }
    return 0;
  };
  features.push(
    feature(LX0, LX1, -26, -14, (x, z) => {
      const d = depthProfile(x);
      const toEdge = Math.min(z + 26, -14 - z); // distancia a la orilla
      const bank = -toEdge * 1.1;
      return Math.max(d, bank) + 0.015 * noise2(x / 1.5, z / 1.5);
    }, (x, z) => (depthProfile(x) < -0.6 ? S.SAND : S.DIRT), { res: 0.25, label: 'AGUA' })
  );
  const water = [{ x0: LX0, x1: LX1, z0: -26, z1: -14, level: -0.08, name: 'canal' }];
  const puddles = [{ x0: LX0 + 4, x1: LX1 - 4, z0: -9.5, z1: -0.5, level: -0.26 }];

  // ---------------- Saltos (noroeste) ----------------
  const JX = -103; // centro del carril de saltos
  solids.push(wedge(JX, 102, 8, 4, 0, 0.55, 0, { surface: S.CONCRETE, visual: { label: 'Salto 1' } }));
  solids.push(wedge(JX, 163.5, 8, 7, 0, 1.3, 0, { surface: S.CONCRETE }));
  solids.push(wedge(JX, 187.5, 8, 15, 0, 1.3, Math.PI, { surface: S.CONCRETE })); // aterrizaje
  solids.push(wedge(JX, 256, 9, 12, 0, 2.6, 0, { surface: S.CONCRETE }));
  solids.push(wedge(JX, 297.5, 9, 25, 0, 2.6, Math.PI, { surface: S.CONCRETE }));
  // carril de tierra paralelo: mesa y "whoops"
  features.push(
    feature(-132, -114, 100, 280, (x, z) => {
      const edge = Math.min(ramp(x, -132, -131), ramp(x, -114, -115));
      let h = 0;
      // mesa: sube 120..131, plana 131..150, baja 150..163
      h += 1.6 * Math.min(ramp(z, 120, 131), ramp(z, 163, 150));
      // whoops: montículos de 0.55 m cada 6.5 m
      if (z > 190 && z < 262) h += 0.55 * Math.pow(Math.sin(((z - 190) / 6.5) * Math.PI), 2);
      h += 0.03 * noise2(x / 1.4, z / 1.4);
      return h * edge;
    }, S.DIRT, { res: 0.2, label: 'MESA Y WHOOPS' })
  );

  // ---------------- Suspensión (noreste) ----------------
  // S1 rompemuelles x 50..62
  const s1 = [50, 62];
  features.push(bump(s1[0], s1[1], 80, 3.7, 0.09, 'sine'));
  features.push(bump(s1[0], s1[1], 110, 0.6, 0.1, 'round'));
  features.push(bump(s1[0], s1[1], 140, 0.45, 0.14, 'sharp'));
  features.push(bump(s1[0], s1[1], 170, 6.5, 0.09, 'table'));
  features.push(bump(s1[0], s1[1], 200, 0.35, 0.05, 'round'));
  features.push(bump(s1[0], s1[1], 201.2, 0.35, 0.05, 'round'));
  features.push(bump(s1[0], 56, 230, 1.3, -0.12, 'round', { sideSoft: true })); // bache izq.
  features.push(bump(56, s1[1], 260, 1.6, -0.16, 'round', { sideSoft: true })); // bache der.
  features.push(bump(54.5, 57.5, 290, 2.6, 0.08, 'sine', { sideSoft: true })); // cojín
  // S2 ondulaciones x 70..82
  features.push(
    feature(70, 82, 60, 320, (x, z) => {
      const e = Math.min(ramp(x, 70, 70.3), ramp(x, 82, 81.7));
      let h = 0;
      if (z < 112) h += 0.025 * Math.sin((2 * Math.PI * z) / 0.65) * Math.min(ramp(z, 60, 61), ramp(z, 112, 111));
      else if (z < 196) h += 0.17 * Math.sin((2 * Math.PI * (z - 122)) / 9) * Math.min(ramp(z, 122, 126), ramp(z, 194, 190));
      else if (z < 264) h += (0.07 * noise2(x / 1.1, z / 1.1) + 0.04 * noise2(x / 0.45, z / 0.45)) * Math.min(ramp(z, 198, 201), ramp(z, 262, 259));
      else h += 0.45 * Math.pow(Math.sin((Math.PI * (z - 270)) / 14), 2) * (z > 270 && z < 312 ? 1 : 0);
      return h * e;
    }, S.ASPHALT, { res: 0.12, label: 'ONDULACIONES' })
  );
  // S3 articulación x 90..102
  features.push(
    feature(90, 102, 60, 310, (x, z) => {
      let h = 0;
      if (z >= 66 && z < 152) {
        // lomos alternos izquierda/derecha
        const k = Math.floor((z - 66) / 5);
        const zc = 66 + k * 5 + 2.5;
        const left = k % 2 === 0;
        const xc = left ? 97.5 : 94.5;
        const across = bell((x - xc) / 1.5);
        h += 0.35 * bell((z - zc) / 2.2) * across;
      } else if (z >= 160 && z < 232) {
        // zanja diagonal
        const zc = 196 + 0.4 * (x - 96);
        h -= 0.32 * bell((z - zc) / 2.4);
      } else if (z >= 240) {
        h += 0.32 * Math.max(0, noise2(x / 2.4, z / 2.4)) * Math.min(ramp(z, 240, 244), ramp(z, 310, 306));
      }
      return h * Math.min(ramp(x, 90, 90.4), ramp(x, 102, 101.6));
    }, S.ASPHALT, { res: 0.15, label: 'ARTICULACIÓN' })
  );
  // S4 bordillos, empedrado y vías x 110..122
  features.push(
    feature(110, 122, 62, 300, (x, z) => {
      const e = Math.min(ramp(x, 110, 110.3), ramp(x, 122, 121.7));
      let h = 0;
      if (z < 92) {
        // empedrado: adoquines de 18x18 cm con bordes redondeados
        const u = (x / 0.18) % 1, v = (z / 0.18) % 1;
        const bx = Math.min(u, 1 - u), bz = Math.min(v, 1 - v);
        h += 0.012 * Math.min(1, Math.min(bx, bz) / 0.12) + 0.006 * noise2(Math.floor(x / 0.18), Math.floor(z / 0.18));
      }
      const step = (a, b, hh) => (z >= a && z < b ? hh : 0);
      h += step(100, 110, 0.1) + step(125, 135, 0.15) + step(150, 160, 0.2);
      // vía de tren: dos rieles de 5 cm
      if (z > 179 && z < 183) h += 0.05 * (Math.abs(z - 180.2) < 0.035 || Math.abs(z - 181.635) < 0.035 ? 1 : 0) + 0.02 * (z > 179.6 && z < 182.2 ? 1 : 0);
      if (z >= 200) h += 0.04 * noise2(x / 1.0, z / 1.0) + 0.015 * noise2(x / 0.3, z / 0.3);
      return h * e;
    }, (x, z) => (z < 92 ? S.COBBLE : z >= 200 ? S.DIRT : undefined), { res: 0.05, label: 'BORDILLOS' })
  );
  // S5 colina x 132..152
  features.push(
    feature(132, 152, 62, 260, (x, z) => {
      const e = Math.min(ramp(x, 132, 134), ramp(x, 152, 150));
      let h = 0;
      if (z < 170) h = 12 * Math.min(ramp(z, 70, 110), ramp(z, 160, 130));
      else h = Math.max(0, (x - 142) * 0.28 + 2.8) * Math.min(ramp(z, 175, 185), ramp(z, 250, 240));
      return h * e;
    }, S.DIRT, { res: 0.5, label: 'PENDIENTES' })
  );

  // ---------------- Zona de choques (sureste) ----------------
  solids.push(box(90, 1.0, -162, 20, 1.0, 0.8, 0, { surface: S.CONCRETE, visual: { mat: 'barrier' } })); // muro
  solids.push(new Pole(132, -128, 0.16, -0.5, 4.5, { visual: { mat: 'steel' } }));
  solids.push(box(152, 1.0, -118, 1.0, 1.0, 1.0, 0.3, { surface: S.CONCRETE, visual: { mat: 'concrete' } }));
  for (let z = -152; z <= -56; z += 3.4) solids.push(box(168, 0.42, z, 0.3, 0.42, 1.6, 0, { visual: { mat: 'jersey' } }));
  solids.push(wedge(58.5, -92, 2.4, 6, 0, 0.95, Math.PI, { surface: S.CONCRETE, visual: { label: 'Rampa de vuelco' } }));

  // ---------------- Objetos móviles ----------------
  for (let i = 0; i < 9; i++) props.push({ type: 'cone', x: -24, z: -52 - i * 12 });
  for (let i = 0; i < 6; i++) props.push({ type: 'cone', x: 22 + (i % 2) * 0.0, z: -60 - i * 16 });
  for (let i = 0; i < 8; i++) props.push({ type: 'barrel', x: 118 + (i % 4) * 0.75, z: -78 - Math.floor(i / 4) * 0.75 });
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < 3 - r; i++) props.push({ type: 'crate', x: 138 + i * 1.02 + r * 0.51, z: -62, y: 0.5 + r * 1.0 });
  for (let i = 0; i < 6; i++) props.push({ type: 'cone', x: 86 + i * 1.6, z: -150 });

  // ---------------- Líneas pintadas ----------------
  for (let z = 40; z < 520; z += 9) lines.push({ x: 0, z: z + 2, w: 0.15, l: 4, yaw: 0 });
  lines.push({ x: -11, z: 287, w: 0.2, l: 494, yaw: 0 }, { x: 11, z: 287, w: 0.2, l: 494, yaw: 0 });
  lines.push({ circle: true, x: 0, z: -100, r: 30, w: 0.25 });
  lines.push({ circle: true, x: 0, z: -100, r: 40, w: 0.25 });
  lines.push({ x: 90, z: -60, w: 40, l: 0.5, yaw: 0, color: 0xffd000 }); // línea de salida choques
  for (let i = 0; i < 6; i++) lines.push({ x: 90, z: -60 - i * 20, w: 0.2, l: 2, yaw: 0, color: 0xffffff });

  // ---------------- Carteles ----------------
  signs.push(
    { x: -44, z: 23, yaw: -Math.PI / 2, text: 'TIERRA' },
    { x: -44, z: 9, yaw: -Math.PI / 2, text: 'ARENA' },
    { x: -44, z: -5, yaw: -Math.PI / 2, text: 'BARRO' },
    { x: -44, z: -20, yaw: -Math.PI / 2, text: 'AGUA' },
    { x: -103, z: 56, yaw: Math.PI, text: 'SALTOS' },
    { x: -123, z: 96, yaw: Math.PI, text: 'MESA · WHOOPS' },
    { x: 56, z: 56, yaw: Math.PI, text: 'ROMPEMUELLES' },
    { x: 76, z: 56, yaw: Math.PI, text: 'ONDULACIONES' },
    { x: 96, z: 56, yaw: Math.PI, text: 'ARTICULACIÓN' },
    { x: 116, z: 56, yaw: Math.PI, text: 'BORDILLOS' },
    { x: 142, z: 56, yaw: Math.PI, text: 'PENDIENTES' },
    { x: 90, z: -42, yaw: 0, text: 'CHOQUES' },
    { x: 0, z: -42, yaw: 0, text: 'DERRAPE' },
    { x: 0, z: 36, yaw: Math.PI, text: 'RECTA' }
  );

  return {
    base,
    baseSurface,
    features,
    zones,
    solids,
    water,
    puddles,
    props,
    lines,
    signs,
    flat: FLAT,
    size: 1600,
    spawn: { x: 0, z: 0, yaw: 0 },
  };
}

export const MAP = buildMap();
