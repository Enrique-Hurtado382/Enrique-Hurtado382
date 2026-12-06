// Procedural surface textures drawn on canvases (color + normal map from a
// height field), plus the CC0 photo textures shipped in public/textures.
// Every material in the levels is mapped in world space (see worldMaterial),
// so a texture covers `scale` metres.
import * as THREE from 'three';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** Value noise on a tiling grid, used for stains and speckles. */
function noiseField(size, cells, seed) {
  const r = rng(seed);
  const g = new Float32Array(cells * cells).map(() => r());
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const v = (i, j) => g[((j + cells) % cells) * cells + ((i + cells) % cells)];
      const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
      const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
      out[y * size + x] = a + (b - a) * sy;
    }
  }
  return out;
}

function fbm(size, seed, octaves = 4, base = 4) {
  const out = new Float32Array(size * size);
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const f = noiseField(size, base << o, seed + o * 31);
    for (let i = 0; i < out.length; i++) out[i] += f[i] * amp;
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const hex = (c) => new THREE.Color(c);

/**
 * Builds a texture pair. `paint(px, x, y)` fills px = { r, g, b, h, rough } for each texel
 * (colour 0..1, height 0..1). Returns { map, normalMap, roughnessMap }.
 */
function makeSurface(size, paint, { normalStrength = 2.5, scale = 1 } = {}) {
  const color = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);
  const rough = new Uint8ClampedArray(size * size * 4);
  const px = { r: 0, g: 0, b: 0, h: 0, rough: 0.8 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      px.r = px.g = px.b = 0.5; px.h = 0.5; px.rough = 0.8;
      paint(px, x, y);
      const i = y * size + x;
      color[i * 4] = px.r * 255;
      color[i * 4 + 1] = px.g * 255;
      color[i * 4 + 2] = px.b * 255;
      color[i * 4 + 3] = 255;
      height[i] = px.h;
      const rv = px.rough * 255;
      rough[i * 4] = rv; rough[i * 4 + 1] = rv; rough[i * 4 + 2] = rv; rough[i * 4 + 3] = 255;
    }
  }
  const normal = new Uint8ClampedArray(size * size * 4);
  const h = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * normalStrength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * normalStrength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      normal[i] = (-dx / len * 0.5 + 0.5) * 255;
      normal[i + 1] = (dy / len * 0.5 + 0.5) * 255;
      normal[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      normal[i + 3] = 255;
    }
  }
  const tex = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(color, true), normalMap: tex(normal, false), roughnessMap: tex(rough, false), scale };
}

const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (e0, e1, v) => { const t = clamp01((v - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };

/** Glossy ceramic tiles with grout, chips and grime. */
function tiles({ size = 512, cols = 4, rows = 4, color = '#e6ebe6', grout = '#8d8f86', vary = 0.05, gloss = 0.25, bevel = 0.04, seed = 1, offsetRows = false, scale = 0.6 }) {
  const c = hex(color);
  const gc = hex(grout);
  const n = fbm(size, seed, 4, 4);
  const speck = noiseField(size, 128, seed + 7);
  const r = rng(seed);
  const tint = Array.from({ length: cols * rows * 2 }, () => 1 + (r() - 0.5) * vary * 2);
  return makeSurface(size, (px, x, y) => {
    const tw = size / cols;
    const th = size / rows;
    const row = Math.floor(y / th);
    const shift = offsetRows && row % 2 ? tw / 2 : 0;
    const col = Math.floor(((x + shift) % size) / tw);
    const lx = ((x + shift) % tw) / tw;
    const ly = (y % th) / th;
    const edge = Math.min(lx, 1 - lx, ly * (th / tw), (1 - ly) * (th / tw));
    const g = edge < 0.025;
    const bev = smooth(0, bevel, edge);
    const t = tint[(row * cols + col) % tint.length];
    const dirt = n[y * size + x];
    if (g) {
      px.r = gc.r * (0.7 + dirt * 0.4); px.g = gc.g * (0.7 + dirt * 0.4); px.b = gc.b * (0.7 + dirt * 0.4);
      px.h = 0.1; px.rough = 0.95;
    } else {
      const k = t * (0.92 + dirt * 0.12) * (speck[y * size + x] > 0.93 ? 0.85 : 1);
      px.r = c.r * k; px.g = c.g * k; px.b = c.b * k;
      px.h = 0.45 + bev * 0.5;
      px.rough = gloss + dirt * 0.35;
    }
  }, { normalStrength: 3, scale });
}

/** Speckled vinyl sheet floor with faint seams. */
function linoleum({ size = 512, color = '#9fa89a', speck = '#5d635a', seed = 3, scale = 2.4, seams = 2 }) {
  const c = hex(color);
  const s = hex(speck);
  const n = fbm(size, seed, 5, 3);
  const sp = noiseField(size, 200, seed + 2);
  const sp2 = noiseField(size, 90, seed + 9);
  return makeSurface(size, (px, x, y) => {
    const dirt = n[y * size + x];
    const k = 0.86 + dirt * 0.22;
    let r = c.r * k; let g = c.g * k; let b = c.b * k;
    const v = sp[y * size + x];
    if (v > 0.8) { const t = (v - 0.8) * 3; r = mix(r, s.r, t); g = mix(g, s.g, t); b = mix(b, s.b, t); }
    if (sp2[y * size + x] > 0.9) { r *= 1.08; g *= 1.08; b *= 1.08; }
    const seam = (x % (size / seams)) < 2 || (y % (size / seams)) < 2;
    if (seam) { r *= 0.7; g *= 0.7; b *= 0.7; }
    px.r = r; px.g = g; px.b = b;
    px.h = seam ? 0.3 : 0.5 + dirt * 0.05;
    px.rough = 0.35 + dirt * 0.4;
  }, { normalStrength: 1.5, scale });
}

/** Two-tone vinyl tiles (school). */
function checker({ size = 512, a = '#b9b4a6', b = '#3d4a5c', n = 4, seed = 5, scale = 1.2 }) {
  const ca = hex(a);
  const cb = hex(b);
  const f = fbm(size, seed, 5, 4);
  const sp = noiseField(size, 160, seed + 1);
  return makeSurface(size, (px, x, y) => {
    const t = size / n;
    const which = (Math.floor(x / t) + Math.floor(y / t)) % 2;
    const c = which ? ca : cb;
    const dirt = f[y * size + x];
    const k = 0.82 + dirt * 0.3 - (sp[y * size + x] > 0.85 ? 0.08 : 0);
    const seam = x % t < 1.5 || y % t < 1.5;
    px.r = c.r * k * (seam ? 0.6 : 1); px.g = c.g * k * (seam ? 0.6 : 1); px.b = c.b * k * (seam ? 0.6 : 1);
    px.h = seam ? 0.35 : 0.5;
    px.rough = 0.4 + dirt * 0.35;
  }, { normalStrength: 1.5, scale });
}

/** Low pile carpet; `pattern` adds a hotel diamond motif. */
function carpet({ size = 512, color = '#4a4f57', accent = '#2f3339', pattern = false, seed = 7, scale = 1.6 }) {
  const c = hex(color);
  const a = hex(accent);
  const fib = noiseField(size, 256, seed);
  const fib2 = noiseField(size, 180, seed + 3);
  const n = fbm(size, seed + 5, 4, 3);
  return makeSurface(size, (px, x, y) => {
    let m = 0;
    if (pattern) {
      const u = (x / size) * 4;
      const v = (y / size) * 4;
      const du = Math.abs((u % 1) - 0.5);
      const dv = Math.abs((v % 1) - 0.5);
      const d = du + dv;
      m = (d > 0.38 && d < 0.46) || d < 0.1 ? 1 : 0;
      if (Math.abs(du - dv) < 0.02 && d > 0.46) m = 0.6;
    }
    const f = fib[y * size + x] * 0.6 + fib2[y * size + x] * 0.4;
    const dirt = n[y * size + x];
    const k = (0.72 + f * 0.45) * (0.8 + dirt * 0.3);
    px.r = mix(c.r, a.r, m) * k; px.g = mix(c.g, a.g, m) * k; px.b = mix(c.b, a.b, m) * k;
    px.h = f;
    px.rough = 0.97;
  }, { normalStrength: 2, scale });
}

/** Damask-like wallpaper with vertical stripes. */
function wallpaper({ size = 512, color = '#6b5a45', accent = '#4c3d2c', seed = 9, scale = 1.0 }) {
  const c = hex(color);
  const a = hex(accent);
  const n = fbm(size, seed, 5, 3);
  return makeSurface(size, (px, x, y) => {
    const u = x / size;
    const v = y / size;
    const stripe = Math.abs(((u * 6) % 1) - 0.5) < 0.04 ? 1 : 0;
    const cx = ((u * 3) % 1) - 0.5;
    const cy = ((v * 2) % 1) - 0.5;
    const leaf = Math.abs(Math.sin(Math.atan2(cy, cx) * 4)) * 0.18 + 0.12;
    const motif = Math.hypot(cx * 1.6, cy) < leaf ? 1 : 0;
    const dirt = n[y * size + x];
    const m = Math.max(stripe * 0.7, motif * 0.85);
    const k = 0.78 + dirt * 0.32;
    px.r = mix(c.r, a.r, m) * k; px.g = mix(c.g, a.g, m) * k; px.b = mix(c.b, a.b, m) * k;
    px.h = 0.5 + m * 0.08;
    px.rough = 0.8;
  }, { normalStrength: 1.2, scale });
}

/** Acoustic ceiling tiles in a metal grid. */
function ceilingTiles({ size = 256, color = '#b9b7ae', seed = 11, scale = 1.2 }) {
  const c = hex(color);
  const holes = noiseField(size, 96, seed);
  const n = fbm(size, seed + 1, 4, 2);
  return makeSurface(size, (px, x, y) => {
    const t = size / 2;
    const grid = x % t < 3 || y % t < 3;
    const dirt = n[y * size + x];
    const stain = dirt > 0.62 ? (dirt - 0.62) * 2.2 : 0;
    const k = (holes[y * size + x] > 0.78 ? 0.75 : 1) * (0.9 + dirt * 0.15);
    if (grid) { px.r = 0.55; px.g = 0.55; px.b = 0.53; px.h = 0.3; px.rough = 0.5; return; }
    px.r = c.r * k - stain * 0.25; px.g = c.g * k - stain * 0.3; px.b = c.b * k - stain * 0.4;
    px.h = holes[y * size + x] > 0.78 ? 0.42 : 0.55;
    px.rough = 0.95;
  }, { normalStrength: 2, scale });
}

/** Painted steel panels with seams and rivets (lab, bunker, prison doors). */
function metalPanels({ size = 512, color = '#6d7378', seed = 13, cols = 2, rows = 2, scale = 2.4, rust = 0.0 }) {
  const c = hex(color);
  const n = fbm(size, seed, 5, 4);
  const sc = noiseField(size, 220, seed + 4);
  return makeSurface(size, (px, x, y) => {
    const tw = size / cols;
    const th = size / rows;
    const lx = x % tw;
    const ly = y % th;
    const seam = lx < 2 || ly < 2;
    const rx = Math.min(lx, tw - lx);
    const ry = Math.min(ly, th - ly);
    const rivet = rx > 8 && rx < 16 && ry > 8 && ry < 16 && Math.hypot((lx % (tw / 6)) - 12, ry - 12) < 4;
    const dirt = n[y * size + x];
    const scratch = sc[y * size + x] > 0.9 ? 0.15 : 0;
    const rs = rust > 0 ? smooth(0.55 - rust * 0.3, 0.75, dirt) : 0;
    const k = 0.8 + dirt * 0.3 + scratch;
    px.r = mix(c.r * k, 0.35 * k, rs); px.g = mix(c.g * k, 0.18 * k, rs); px.b = mix(c.b * k, 0.08 * k, rs);
    if (seam) { px.r *= 0.45; px.g *= 0.45; px.b *= 0.45; }
    px.h = seam ? 0.2 : rivet ? 0.9 : 0.5 + dirt * 0.04;
    px.rough = seam ? 0.9 : 0.45 + dirt * 0.35 + rs * 0.4;
  }, { normalStrength: 3, scale });
}

/** Locker fronts (school): vertical doors with vents and handles. */
function lockers({ size = 512, color = '#3e5a7a', seed = 15, scale = 1.6 }) {
  const c = hex(color);
  const n = fbm(size, seed, 4, 4);
  return makeSurface(size, (px, x, y) => {
    const tw = size / 4;
    const lx = x % tw;
    const v = y / size;
    const seam = lx < 3;
    const vent = (v < 0.12 && v > 0.04 && lx > 14 && lx < tw - 14 && y % 8 < 4) || (v > 0.85 && v < 0.93 && lx > 14 && lx < tw - 14 && y % 8 < 4);
    const handle = lx > tw - 22 && lx < tw - 12 && v > 0.45 && v < 0.56;
    const dirt = n[y * size + x];
    const k = 0.78 + dirt * 0.34;
    px.r = c.r * k; px.g = c.g * k; px.b = c.b * k;
    if (seam || vent) { px.r *= 0.35; px.g *= 0.35; px.b *= 0.35; }
    if (handle) { px.r = 0.6; px.g = 0.6; px.b = 0.62; }
    px.h = seam ? 0.1 : vent ? 0.3 : handle ? 0.85 : 0.55;
    px.rough = handle ? 0.3 : 0.5 + dirt * 0.3;
  }, { normalStrength: 2.5, scale });
}

/** Terrazzo / polished concrete for the metro. */
function terrazzo({ size = 512, color = '#8a857b', seed = 17, scale = 2 }) {
  const c = hex(color);
  const chips = noiseField(size, 140, seed);
  const chips2 = noiseField(size, 70, seed + 3);
  const n = fbm(size, seed + 6, 5, 3);
  return makeSurface(size, (px, x, y) => {
    const a = chips[y * size + x];
    const b = chips2[y * size + x];
    const dirt = n[y * size + x];
    let k = 0.85 + dirt * 0.25;
    let r = c.r; let g = c.g; let bl = c.b;
    if (a > 0.78) { r = 0.82; g = 0.8; bl = 0.76; }
    if (b > 0.83) { r = 0.32; g = 0.3; bl = 0.28; }
    if (a < 0.12) { r = 0.55; g = 0.42; bl = 0.33; }
    k *= dirt > 0.66 ? 0.8 : 1;
    px.r = r * k; px.g = g * k; px.b = bl * k;
    px.h = 0.5;
    px.rough = 0.25 + dirt * 0.5;
  }, { normalStrength: 1, scale });
}

/** Painted concrete block wall (prison, school basement). */
function blockWall({ size = 512, color = '#8f9488', seed = 19, scale = 1.6 }) {
  const c = hex(color);
  const n = fbm(size, seed, 5, 4);
  const pores = noiseField(size, 200, seed + 2);
  return makeSurface(size, (px, x, y) => {
    const bw = size / 2;
    const bh = size / 4;
    const row = Math.floor(y / bh);
    const lx = (x + (row % 2 ? bw / 2 : 0)) % bw;
    const ly = y % bh;
    const mortar = lx < 5 || ly < 5;
    const dirt = n[y * size + x];
    const pore = pores[y * size + x] > 0.86;
    const k = (0.82 + dirt * 0.28) * (pore ? 0.85 : 1);
    px.r = c.r * k * (mortar ? 0.85 : 1); px.g = c.g * k * (mortar ? 0.85 : 1); px.b = c.b * k * (mortar ? 0.85 : 1);
    px.h = mortar ? 0.25 : pore ? 0.45 : 0.55;
    px.rough = 0.85;
  }, { normalStrength: 2.5, scale });
}

/** Diamond plate steel floor. */
function diamondPlate({ size = 256, color = '#6a6e70', seed = 21, scale = 0.8 }) {
  const c = hex(color);
  const n = fbm(size, seed, 4, 3);
  return makeSurface(size, (px, x, y) => {
    const u = (x / size) * 8;
    const v = (y / size) * 8;
    const iu = Math.floor(u);
    const iv = Math.floor(v);
    const fu = u - iu - 0.5;
    const fv = v - iv - 0.5;
    const dir = (iu + iv) % 2 ? 1 : -1;
    const a = fu * 0.7 + fv * 0.7 * dir;
    const b = -fu * 0.7 * dir + fv * 0.7;
    const bump = Math.abs(a) < 0.32 && Math.abs(b) < 0.08 ? 1 : 0;
    const dirt = n[y * size + x];
    const k = 0.7 + dirt * 0.4;
    px.r = c.r * k; px.g = c.g * k; px.b = c.b * k;
    px.h = 0.4 + bump * 0.4;
    px.rough = 0.35 + dirt * 0.45;
  }, { normalStrength: 3, scale });
}

/** Loads a CC0 photo texture pair from public/textures. */
function photo(loader, name, scale, aniso) {
  const map = loader.load(`textures/${name}_diff.jpg`);
  const normalMap = loader.load(`textures/${name}_nor_gl.jpg`);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; }
  return { map, normalMap, scale };
}

/** All surfaces, created lazily so a level only pays for what it uses. */
export class TextureBank {
  constructor(manager, aniso = 4) {
    this.loader = new THREE.TextureLoader(manager);
    this.aniso = aniso;
    this.cache = new Map();
    this.recipes = {
      // photographs (CC0, Poly Haven)
      concrete: () => photo(this.loader, 'concrete_wall_008', 2.5, aniso),
      plaster: () => photo(this.loader, 'damaged_plaster', 2.2, aniso),
      brick: () => photo(this.loader, 'red_brick_03', 2.0, aniso),
      rust: () => photo(this.loader, 'rusty_metal_02', 2.0, aniso),
      wood: () => photo(this.loader, 'wood_planks', 2.0, aniso),
      shutter: () => photo(this.loader, 'rusted_shutter', 2.0, aniso),
      asphalt: () => photo(this.loader, 'asphalt_02', 3.0, aniso),
      // procedural
      hospitalTiles: () => tiles({ color: '#d8e2da', grout: '#7d857c', cols: 4, rows: 4, scale: 0.6, seed: 2 }),
      metroTiles: () => tiles({ color: '#e7e1cf', grout: '#6d6a60', cols: 4, rows: 8, offsetRows: true, scale: 0.6, gloss: 0.15, seed: 4 }),
      labTiles: () => tiles({ color: '#d2d6d8', grout: '#4d5357', cols: 2, rows: 2, scale: 1.2, gloss: 0.3, seed: 6 }),
      showerTiles: () => tiles({ color: '#8fa7a8', grout: '#3a4141', cols: 8, rows: 8, scale: 0.8, seed: 8 }),
      linoleum: () => linoleum({}),
      linoleumBlue: () => linoleum({ color: '#8d9aa3', speck: '#4c555c', seed: 10 }),
      checker: () => checker({}),
      officeCarpet: () => carpet({ color: '#4c5159', accent: '#3a3e45' }),
      hotelCarpet: () => carpet({ color: '#5a1d22', accent: '#a07a3a', pattern: true, seed: 12, scale: 2.4 }),
      wallpaper: () => wallpaper({}),
      wallpaperGreen: () => wallpaper({ color: '#3f5245', accent: '#2c3a30', seed: 14 }),
      ceiling: () => ceilingTiles({}),
      metal: () => metalPanels({}),
      labMetal: () => metalPanels({ color: '#9aa3a8', cols: 2, rows: 1, scale: 2.4, seed: 16 }),
      bunkerMetal: () => metalPanels({ color: '#4c5446', cols: 1, rows: 2, scale: 2.0, rust: 0.5, seed: 18 }),
      lockers: () => lockers({}),
      terrazzo: () => terrazzo({}),
      block: () => blockWall({}),
      blockGreen: () => blockWall({ color: '#6f8270', seed: 20 }),
      plate: () => diamondPlate({}),
    };
  }

  get(name) {
    if (!this.cache.has(name)) this.cache.set(name, this.recipes[name]());
    return this.cache.get(name);
  }
}

/**
 * Standard material mapped in world space (box mapping on the dominant axis),
 * with grime that gathers near the floor and in big blotches.
 */
export function worldMaterial(bank, name, { color = '#ffffff', roughness = 0.85, metalness = 0, grime = 0.5, scale = null, emissive = null } = {}) {
  const t = bank.get(name);
  const mat = new THREE.MeshStandardMaterial({
    color, roughness, metalness,
    map: t.map, normalMap: t.normalMap,
    roughnessMap: t.roughnessMap ?? null,
  });
  if (emissive) mat.emissive = new THREE.Color(emissive);
  const s = scale ?? t.scale;
  mat.normalScale.set(1, 1);
  mat.userData.uniforms = { uTexScale: { value: s }, uGrime: { value: grime } };
  mat.customProgramCacheKey = () => `world-${t.roughnessMap ? 'r' : 'n'}`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTexScale;\nvarying vec3 vWorldP;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
{
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
  vec3 wn = abs(normalize(mat3(modelMatrix) * normal));
  vec2 wuv = wn.x > 0.57 ? vec2(wp.z, wp.y) : (wn.y > 0.57 ? wp.xz : wp.xy);
  wuv /= uTexScale;
  vMapUv = wuv;
  vNormalMapUv = wuv;
  ${t.roughnessMap ? 'vRoughnessMapUv = wuv;' : ''}
  vWorldP = wp;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uGrime;
varying vec3 vWorldP;
float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1,0,0)), f.x), mix(wHash(i + vec3(0,1,0)), wHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0,0,1)), wHash(i + vec3(1,0,1)), f.x), mix(wHash(i + vec3(0,1,1)), wHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  float big = wNoise(vWorldP * 0.45) * 0.6 + wNoise(vWorldP * 1.7) * 0.4;
  float low = 1.0 - smoothstep(0.0, 0.7, vWorldP.y);
  float streak = smoothstep(0.55, 0.9, wNoise(vec3(vWorldP.x * 3.0, vWorldP.y * 0.25, vWorldP.z * 3.0)));
  float g = clamp(big * 0.55 + low * 0.5 + streak * 0.25, 0.0, 1.0) * uGrime;
  diffuseColor.rgb *= mix(1.0, 0.45, g);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.95, 0.85, 0.7), g * 0.5);
}`);
  };
  return mat;
}

/** Text drawn on a canvas, for signs, room numbers and posters. */
export function signTexture(lines, { w = 512, h = 128, bg = '#0d4d2a', fg = '#e8ffe8', font = 'bold 72px Arial', border = null, glow = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  if (border) { g.strokeStyle = border; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12); }
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (glow) { g.shadowColor = fg; g.shadowBlur = 18; }
  const list = Array.isArray(lines) ? lines : [lines];
  list.forEach((line, i) => g.fillText(line, w / 2, (h / (list.length + 1)) * (i + 1)));
  // wear
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.25})`;
    g.fillRect(Math.random() * w, Math.random() * h, Math.random() * 30, Math.random() * 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Soft round sprite (dust, mist, glow). */
export function softSprite(size = 64, inner = 0.0) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, size * inner * 0.5, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/**
 * Blood/decal atlas (2x2): 0 big splatter, 1 drops, 2 smear/drag, 3 bullet hole.
 * White on transparent; tinted per instance.
 */
export function decalAtlas(size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const half = size / 2;
  const r = rng(99);
  const blob = (cx, cy, rad, a = 1) => {
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.beginPath();
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const rr = rad * (0.75 + r() * 0.5);
      const x = cx + Math.cos(ang) * rr;
      const y = cy + Math.sin(ang) * rr;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
  };
  // 0: splatter with spikes and satellite drops
  g.save();
  g.translate(0, 0);
  blob(half / 2, half / 2, half * 0.2, 0.95);
  for (let i = 0; i < 26; i++) {
    const ang = r() * Math.PI * 2;
    const len = half * (0.15 + r() * 0.3);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 2 + r() * 6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(half / 2, half / 2);
    g.lineTo(half / 2 + Math.cos(ang) * len, half / 2 + Math.sin(ang) * len);
    g.stroke();
    blob(half / 2 + Math.cos(ang) * len * (1.05 + r() * 0.3), half / 2 + Math.sin(ang) * len * (1.05 + r() * 0.3), 2 + r() * 6);
  }
  g.restore();
  // 1: scattered drops
  for (let i = 0; i < 55; i++) {
    const rad = r() * half * 0.42;
    const ang = r() * Math.PI * 2;
    blob(half + half / 2 + Math.cos(ang) * rad, half / 2 + Math.sin(ang) * rad, 2 + r() * 9 * (1 - rad / half), 0.9);
  }
  // 2: smear (dragged pool)
  for (let i = 0; i < 40; i++) {
    const t = i / 40;
    blob(half * 0.15 + t * half * 0.7, half + half / 2 + Math.sin(t * 5) * 8, half * 0.16 * (1 - t * 0.6), 0.25);
  }
  blob(half * 0.25, half + half / 2, half * 0.2, 0.9);
  // 3: bullet hole (dark centre, cracked ring)
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.beginPath(); g.arc(half + half / 2, half + half / 2, half * 0.2, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,1)';
  g.beginPath(); g.arc(half + half / 2, half + half / 2, half * 0.08, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  g.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    const ang = r() * Math.PI * 2;
    g.beginPath();
    g.moveTo(half + half / 2, half + half / 2);
    g.lineTo(half + half / 2 + Math.cos(ang) * half * 0.32, half + half / 2 + Math.sin(ang) * half * 0.32);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
