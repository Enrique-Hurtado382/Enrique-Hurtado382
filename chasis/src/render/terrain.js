// Gráficos del mapa: terreno con mezcla de 6 texturas según la superficie,
// mallas finas en los rasgos (lomos, carriles, canal), rampas y muros,
// líneas pintadas, carteles, árboles y agua con olas.
import * as THREE from 'three';
import { S } from '../physics/terrain.js';
import { rng } from '../physics/util.js';

const HALF = 336; // zona con mapa de mezcla detallado
const SPLAT = 2048;
const CELL = 4;

function loadTex(loader, name, repeat, srgb = true) {
  const t = loader.load(`textures/${name}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

// Mapa de mezcla: A = (asfalto, concreto, tierra, arena), B = (barro, empedrado, -, -); pasto = resto
function buildSplat(terrain, map) {
  const ca = document.createElement('canvas');
  const cb = document.createElement('canvas');
  ca.width = ca.height = cb.width = cb.height = SPLAT;
  const A = ca.getContext('2d');
  const B = cb.getContext('2d');
  A.fillStyle = 'rgba(0,0,0,0)';
  const px = (x) => ((x + HALF) / (2 * HALF)) * SPLAT;
  const pz = (z) => ((z + HALF) / (2 * HALF)) * SPLAT;
  const imgA = A.createImageData(SPLAT, SPLAT);
  const imgB = B.createImageData(SPLAT, SPLAT);
  // (el canal alfa del canvas no sirve como peso: va premultiplicado)
  for (let k = 3; k < imgA.data.length; k += 4) imgA.data[k] = imgB.data[k] = 255;
  const set = (i, j, s) => {
    const o = (j * SPLAT + i) * 4;
    imgA.data[o] = imgA.data[o + 1] = imgA.data[o + 2] = 0;
    imgB.data[o] = imgB.data[o + 1] = imgB.data[o + 2] = 0;
    if (s === S.ASPHALT) imgA.data[o] = 255;
    else if (s === S.CONCRETE) imgA.data[o + 1] = 255;
    else if (s === S.DIRT) imgA.data[o + 2] = 255;
    else if (s === S.SAND) imgB.data[o] = 255;
    else if (s === S.MUD) imgB.data[o + 1] = 255;
    else if (s === S.COBBLE) imgB.data[o + 2] = 255;
  };
  // zonas planas: se pintan directamente; los rasgos (carriles, lomos…) se
  // muestrean punto a punto sólo dentro de su rectángulo
  const toPx = (r) => [Math.max(0, Math.floor(px(r.x0))), Math.min(SPLAT - 1, Math.ceil(px(r.x1))), Math.max(0, Math.floor(pz(r.z0))), Math.min(SPLAT - 1, Math.ceil(pz(r.z1)))];
  const wx = (i) => (i / SPLAT) * 2 * HALF - HALF + HALF / SPLAT;
  for (const z of map.zones) {
    const [i0, i1, j0, j1] = toPx(z);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) if (!z.inside || z.inside(wx(i), wx(j))) set(i, j, z.surface);
  }
  for (const f of map.features) {
    if (f.s === undefined) continue;
    const [i0, i1, j0, j1] = toPx(f);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) set(i, j, terrain.surfaceAt(wx(i), wx(j)));
  }
  // sólidos (rampas de concreto)
  for (const s of terrain.solids) {
    if (!s.aabb) continue;
    const a = s.aabb;
    for (let j = Math.floor(pz(a[2])); j <= Math.ceil(pz(a[5])); j++)
      for (let i = Math.floor(px(a[0])); i <= Math.ceil(px(a[3])); i++) {
        if (i < 0 || j < 0 || i >= SPLAT || j >= SPLAT) continue;
        set(i, j, S.CONCRETE);
      }
  }
  A.putImageData(imgA, 0, 0);
  B.putImageData(imgB, 0, 0);
  const ta = new THREE.CanvasTexture(ca);
  const tb = new THREE.CanvasTexture(cb);
  for (const t of [ta, tb]) {
    t.colorSpace = THREE.NoColorSpace;
    t.flipY = false;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.premultiplyAlpha = false;
  }
  return [ta, tb];
}

export function terrainMaterial(textures, splats) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  const u = {
    tAsphalt: { value: textures.asphalt }, tConcrete: { value: textures.concrete }, tGrass: { value: textures.grass },
    tDirt: { value: textures.dirt }, tSand: { value: textures.sand }, tMud: { value: textures.mud },
    nAsphalt: { value: textures.asphaltN }, nDirt: { value: textures.dirtN }, nSand: { value: textures.sandN }, nMud: { value: textures.mudN },
    tSplatA: { value: splats[0] }, tSplatB: { value: splats[1] }, uHalf: { value: HALF },
    uWet: { value: 0 },
  };
  m.userData.uniforms = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNorm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNorm = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos; varying vec3 vWNorm;
uniform sampler2D tAsphalt, tConcrete, tGrass, tDirt, tSand, tMud, nAsphalt, nDirt, nSand, nMud, tSplatA, tSplatB;
uniform float uHalf; uniform float uWet;
float tHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tNoise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(tHash(i),tHash(i+vec2(1,0)),f.x),mix(tHash(i+vec2(0,1)),tHash(i+vec2(1,1)),f.x),f.y); }
vec3 wA, wB; float wG; float tMudW;
`)
      .replace('#include <map_fragment>', `
vec2 wp = vWPos.xz;
vec2 suv = (wp + uHalf) / (2.0 * uHalf);
float inside = step(0.0, suv.x) * step(suv.x, 1.0) * step(0.0, suv.y) * step(suv.y, 1.0);
wA = texture2D(tSplatA, suv).rgb * inside;
wB = texture2D(tSplatB, suv).rgb * inside;
// fuera de la zona: pasto y tierra en pendientes
float slope = 1.0 - clamp(vWNorm.y, 0.0, 1.0);
float outside = 1.0 - inside;
wA.b += outside * smoothstep(0.25, 0.5, slope);
float macro = tNoise(wp * 0.05) * 0.6 + tNoise(wp * 0.21) * 0.4;
vec2 rot = vec2(wp.x * 0.86 - wp.y * 0.5, wp.x * 0.5 + wp.y * 0.86);
vec3 cAs = texture2D(tAsphalt, wp / 4.0).rgb;
vec3 cCo = texture2D(tConcrete, wp / 6.0).rgb * 0.72;
vec3 cDi = mix(texture2D(tDirt, wp / 5.0).rgb, texture2D(tDirt, rot / 13.0).rgb, 0.35) * vec3(0.92, 0.88, 0.86);
vec3 cSa = mix(texture2D(tSand, wp / 6.0).rgb, texture2D(tSand, rot / 17.0).rgb, 0.4);
vec3 cMu = texture2D(tMud, wp / 4.0).rgb * 0.8;
vec3 cGr = mix(texture2D(tGrass, wp / 5.0).rgb, texture2D(tGrass, rot / 15.0).rgb, 0.4) * vec3(0.78, 1.0, 0.62);
vec3 cCb = cCo * 0.85;
wG = clamp(1.0 - (wA.r + wA.g + wA.b + wB.r + wB.g + wB.b), 0.0, 1.0);
vec3 col = cAs * wA.r + cCo * wA.g + cDi * wA.b + cSa * wB.r + cMu * wB.g + cCb * wB.b + cGr * wG;
col *= 0.85 + 0.3 * macro;
tMudW = wB.g;
diffuseColor.rgb *= col;
`)
      .replace('#include <roughnessmap_fragment>', `
float roughnessFactor = wA.r * 0.85 + wA.g * 0.8 + wA.b * 0.92 + wB.r * 0.95 + wB.g * mix(0.55, 0.22, smoothstep(0.4, 0.7, tNoise(wp*0.6))) + wB.b * 0.75 + wG * 0.95;
roughnessFactor = mix(roughnessFactor, 0.15, uWet * 0.6);
`)
      .replace('#include <normal_fragment_maps>', `
vec3 nA = texture2D(nAsphalt, wp / 4.0).xyz * 2.0 - 1.0;
vec3 nD = texture2D(nDirt, wp / 5.0).xyz * 2.0 - 1.0;
vec3 nS = texture2D(nSand, wp / 6.0).xyz * 2.0 - 1.0;
vec3 nM = texture2D(nMud, wp / 4.0).xyz * 2.0 - 1.0;
vec3 nFlat = vec3(0.0, 0.0, 1.0);
vec3 tn = normalize(nA * wA.r + nD * (wA.b + wG * 0.5) + nS * wB.r + nM * wB.g + nFlat * (wA.g + wB.b + wG * 0.5 + 0.0001));
tn.xy *= 0.9;
// base tangente simple para un terreno casi horizontal
vec3 Tw = normalize(cross(vec3(0.0, 0.0, 1.0), vWNorm) + vec3(1e-4));
vec3 Bw = normalize(cross(vWNorm, Tw));
vec3 nWorld = normalize(Tw * tn.x + Bw * -tn.y + vWNorm * tn.z);
normal = normalize((viewMatrix * vec4(nWorld, 0.0)).xyz);
`);
  };
  m.customProgramCacheKey = () => 'chasis-terrain';
  return m;
}

export class WorldVisual {
  constructor(scene, terrain, map, onProgress) {
    this.scene = scene;
    this.terrain = terrain;
    this.map = map;
    const loader = new THREE.TextureLoader();
    loader.manager.onLoad = () => onProgress?.('texturas');
    const T = {
      asphalt: loadTex(loader, 'asphalt_diff'), concrete: loadTex(loader, 'concrete_diff'), grass: loadTex(loader, 'grass_diff'),
      dirt: loadTex(loader, 'dirt_diff'), sand: loadTex(loader, 'sand_diff'), mud: loadTex(loader, 'mud_diff'),
      asphaltN: loadTex(loader, 'asphalt_nor', 1, false), dirtN: loadTex(loader, 'dirt_nor', 1, false),
      sandN: loadTex(loader, 'sand_nor', 1, false), mudN: loadTex(loader, 'mud_nor', 1, false), concreteN: loadTex(loader, 'concrete_nor', 1, false),
    };
    this.textures = T;
    this.splats = buildSplat(terrain, map);
    this.material = terrainMaterial(T, this.splats);
    this.group = new THREE.Group();
    scene.add(this.group);
    this.buildGround();
    this.buildSolids();
    this.buildLines();
    this.buildSigns();
    this.buildWater();
    this.buildScenery();
  }

  // ---- terreno: rejilla base + parches finos en los rasgos ----
  buildGround() {
    const T = this.terrain;
    const map = this.map;
    // celdas de 4 m que tocan algún rasgo → se dibujan aparte, con la
    // resolución justa según lo abrupto del relieve en cada celda
    const featureCells = new Map();
    for (const f of map.features) {
      for (let i = Math.floor(f.x0 / CELL); i <= Math.floor((f.x1 - 1e-6) / CELL); i++)
        for (let j = Math.floor(f.z0 / CELL); j <= Math.floor((f.z1 - 1e-6) / CELL); j++) featureCells.set(i + ',' + j, 0);
    }
    for (const key of featureCells.keys()) {
      const [ci, cj] = key.split(',').map(Number);
      const d = 0.1;
      let curv = 0, amp = 0;
      for (let z = cj * CELL + d; z < (cj + 1) * CELL; z += 0.37)
        for (let x = ci * CELL + d; x < (ci + 1) * CELL; x += 0.37) {
          const h = T.groundHeight(x, z);
          amp = Math.max(amp, Math.abs(h));
          const cx = Math.abs(T.groundHeight(x + d, z) - 2 * h + T.groundHeight(x - d, z));
          const cz = Math.abs(T.groundHeight(x, z + d) - 2 * h + T.groundHeight(x, z - d));
          curv = Math.max(curv, cx, cz);
        }
      const res = amp < 0.003 ? 4 : curv < 0.004 ? 1 : curv < 0.012 ? 0.5 : curv < 0.03 ? 0.25 : 0.125;
      featureCells.set(key, res);
    }
    // rejilla base de 4 m en la zona central y 16 m fuera
    const build = (x0, z0, size, step, skip) => {
      const n = Math.round(size / step);
      const pos = [], idx = [];
      const id = new Int32Array((n + 1) * (n + 1)).fill(-1);
      const vert = (i, j) => {
        const k = j * (n + 1) + i;
        if (id[k] >= 0) return id[k];
        const x = x0 + i * step, z = z0 + j * step;
        id[k] = pos.length / 3;
        pos.push(x, T.groundHeight(x, z), z);
        return id[k];
      };
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const x = x0 + i * step, z = z0 + j * step;
          if (skip(x, z, step)) continue;
          const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
          idx.push(a, c, b, b, c, d);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const inner = build(-HALF, -HALF, 2 * HALF, CELL, (x, z) => featureCells.has(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)));
    const outerSize = map.size;
    const outer = build(-outerSize / 2, -outerSize / 2, outerSize, 16, (x, z, s) => x >= -HALF && x + s <= HALF && z >= -HALF && z + s <= HALF);
    for (const g of [inner, outer]) {
      const mesh = new THREE.Mesh(g, this.material);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    // parches finos, agrupados en bloques de 32 m (para recortar lo que no se ve)
    const chunks = new Map();
    for (const [key, res] of featureCells) {
      const [ci, cj] = key.split(',').map(Number);
      const ck = Math.floor((ci * CELL) / 32) + ',' + Math.floor((cj * CELL) / 32);
      let ch = chunks.get(ck);
      if (!ch) chunks.set(ck, (ch = { pos: [], idx: [] }));
      const { pos, idx } = ch;
      const n = Math.max(1, Math.round(CELL / res));
      const step = CELL / n;
      const base = pos.length / 3;
      for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
          const x = ci * CELL + i * step, z = cj * CELL + j * step;
          pos.push(x, T.groundHeight(x, z), z);
        }
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const a = base + j * (n + 1) + i;
          idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
        }
    }
    this.featureTris = 0;
    for (const ch of chunks.values()) {
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(ch.pos, 3));
      fg.setIndex(ch.idx);
      fg.computeVertexNormals();
      const fm = new THREE.Mesh(fg, this.material);
      fm.receiveShadow = true;
      this.group.add(fm);
      this.featureTris += ch.idx.length / 3;
    }
  }

  // ---- rampas, muros, postes, bloques ----
  buildSolids() {
    const conc = new THREE.MeshStandardMaterial({ map: this.textures.concrete, normalMap: this.textures.concreteN, roughness: 0.85, color: 0xd8d8d4 });
    const tex = this.textures.concrete.clone();
    tex.repeat.set(0.4, 0.4);
    const stripe = this.stripeTexture('#e6b800', '#1a1a1a');
    const barrierStripe = this.stripeTexture('#d32020', '#f2f2f2');
    const stripeMat = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6 });
    const redWhite = new THREE.MeshStandardMaterial({ map: barrierStripe, roughness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8c9198, metalness: 0.9, roughness: 0.35 });
    const jersey = new THREE.MeshStandardMaterial({ color: 0xcfcfcb, roughness: 0.85, map: this.textures.concrete });
    for (const s of this.terrain.solids) {
      const v = s.visual;
      if (!v) continue;
      let mesh;
      if (v.type === 'box') {
        const g = new THREE.BoxGeometry(v.hx * 2, v.hy * 2, v.hz * 2);
        this.worldUV(g, v.x, v.y, v.z, v.yaw);
        mesh = new THREE.Mesh(g, v.mat === 'barrier' ? [conc, conc, conc, conc, redWhite, redWhite] : v.mat === 'jersey' ? jersey : conc);
        mesh.position.set(v.x, v.y, v.z);
        mesh.rotation.y = v.yaw;
      } else if (v.type === 'wedge') {
        const g = this.wedgeGeometry(v);
        mesh = new THREE.Mesh(g, [conc, stripeMat]);
      } else if (v.type === 'pole') {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(v.r, v.r, v.y1 - v.y0, 20), steel);
        mesh.position.set(v.x, (v.y0 + v.y1) / 2, v.z);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(v.r + 0.005, v.r + 0.005, 0.5, 20), stripeMat);
        band.position.set(v.x, 0.6, v.z);
        this.group.add(band);
      }
      if (mesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
  }

  worldUV(g, x, y, z, yaw) {
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      if (ny > 0.5) uv.setXY(i, (px + x) / 3, (pz + z) / 3);
      else if (nx > 0.5) uv.setXY(i, pz / 3, py / 3);
      else uv.setXY(i, px / 3, py / 3);
    }
  }

  wedgeGeometry(v) {
    const hw = v.w / 2, hl = v.len / 2;
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    const P = (lx, y, lz) => [v.x + c * lx + s * lz, y, v.z - s * lx + c * lz];
    const h0 = v.h0, h1 = v.h1;
    const corners = {
      bl0: P(-hw, -0.02, -hl), br0: P(hw, -0.02, -hl), bl1: P(-hw, -0.02, hl), br1: P(hw, -0.02, hl),
      tl0: P(-hw, h0, -hl), tr0: P(hw, h0, -hl), tl1: P(-hw, h1, hl), tr1: P(hw, h1, hl),
    };
    const pos = [], uv = [], groups = [];
    const quad = (a, b, c2, d, mat, uvScale = 3) => {
      const start = pos.length / 3;
      for (const p of [a, b, c2, a, c2, d]) pos.push(...p);
      const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const H = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
      uv.push(0, 0, L / uvScale, 0, L / uvScale, H / uvScale, 0, 0, L / uvScale, H / uvScale, 0, H / uvScale);
      groups.push([start, 6, mat]);
    };
    const k = corners;
    quad(k.tl0, k.tr0, k.tr1, k.tl1, 0); // superficie
    quad(k.br0, k.bl0, k.tl0, k.tr0, 0); // canto de entrada
    quad(k.bl1, k.br1, k.tr1, k.tl1, 1, 1); // cara trasera (franjas)
    quad(k.bl0, k.bl1, k.tl1, k.tl0, 1, 1); // laterales (franjas)
    quad(k.br1, k.br0, k.tr0, k.tr1, 1, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    for (const [st, cnt, mi] of groups) g.addGroup(st, cnt, mi);
    g.computeVertexNormals();
    // asegura caras hacia fuera
    return g;
  }

  stripeTexture(a, b) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = b;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = a;
    for (let i = -128; i < 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 32, 0);
      ctx.lineTo(i + 32 + 128, 128);
      ctx.lineTo(i + 128, 128);
      ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  buildLines() {
    const white = new THREE.MeshStandardMaterial({ color: 0xf0f0ea, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
    const geos = { white: [], yellow: [] };
    for (const l of this.map.lines) {
      const col = l.color === 0xffd000 ? 'yellow' : 'white';
      if (l.circle) {
        const g = new THREE.RingGeometry(l.r - l.w / 2, l.r + l.w / 2, 128);
        g.rotateX(-Math.PI / 2);
        g.translate(l.x, 0.012, l.z);
        geos[col].push(g);
      } else {
        const g = new THREE.PlaneGeometry(l.w, l.l);
        g.rotateX(-Math.PI / 2);
        g.rotateY(l.yaw || 0);
        g.translate(l.x, 0.012, l.z);
        geos[col].push(g);
      }
    }
    const yellow = white.clone();
    yellow.color.set(0xf2c200);
    for (const [k, list] of Object.entries(geos)) {
      if (!list.length) continue;
      const merged = mergeGeos(list);
      const mesh = new THREE.Mesh(merged, k === 'white' ? white : yellow);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  buildSigns() {
    const post = new THREE.MeshStandardMaterial({ color: 0x6a6e73, metalness: 0.8, roughness: 0.4 });
    for (const s of this.map.signs) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#123f7a';
      ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 8;
      ctx.strokeRect(8, 8, 496, 112);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 60px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.text, 256, 68, 470);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      const g = new THREE.Group();
      const board = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.8, 0.06), [post, post, post, post, new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }), post]);
      board.position.y = 2.6;
      board.castShadow = true;
      g.add(board);
      for (const x of [-1.3, 1.3]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3, 8), post);
        p.position.set(x, 1.5, -0.05);
        p.castShadow = true;
        g.add(p);
      }
      g.position.set(s.x, this.terrain.groundHeight(s.x, s.z), s.z);
      g.rotation.y = s.yaw + Math.PI;
      this.group.add(g);
    }
  }

  // ---- agua ----
  buildWater() {
    this.waters = [];
    for (const w of this.terrain.water) {
      const sim = w.sim;
      const tex = new THREE.DataTexture(sim.h, sim.nx, sim.nz, THREE.RedFormat, THREE.FloatType);
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      const depthTex = new THREE.DataTexture(sim.depth, sim.nx, sim.nz, THREE.RedFormat, THREE.FloatType);
      depthTex.magFilter = depthTex.minFilter = THREE.LinearFilter;
      depthTex.needsUpdate = true;
      const foamTex = new THREE.DataTexture(sim.foam, sim.nx, sim.nz, THREE.RedFormat, THREE.FloatType);
      foamTex.magFilter = foamTex.minFilter = THREE.LinearFilter;
      foamTex.needsUpdate = true;
      const W = w.x1 - w.x0, D = w.z1 - w.z0;
      const g = new THREE.PlaneGeometry(W, D, Math.min(480, sim.nx - 1), Math.min(96, sim.nz - 1));
      g.rotateX(-Math.PI / 2);
      g.translate((w.x0 + w.x1) / 2, w.level, (w.z0 + w.z1) / 2);
      const mat = waterMaterial(tex, depthTex, foamTex, w);
      const mesh = new THREE.Mesh(g, mat);
      mesh.renderOrder = 3;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.waters.push({ w, tex, foamTex, mesh, mat });
    }
    // charcos del barro
    for (const p of this.map.puddles || []) {
      const g = new THREE.PlaneGeometry(p.x1 - p.x0, p.z1 - p.z0);
      g.rotateX(-Math.PI / 2);
      g.translate((p.x0 + p.x1) / 2, p.level, (p.z0 + p.z1) / 2);
      const m = new THREE.MeshPhysicalMaterial({ color: 0x0e0a06, roughness: 0.05, metalness: 0, ior: 1.333, transparent: true, opacity: 0.7 });
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = 3;
      this.group.add(mesh);
    }
  }

  updateWater(time) {
    for (const w of this.waters) {
      if (w.version !== w.w.sim.version) {
        w.version = w.w.sim.version;
        w.tex.needsUpdate = true;
        w.foamTex.needsUpdate = true;
      }
      w.mat.uniforms ? (w.mat.uniforms.uTime.value = time) : (w.mat.userData.uniforms.uTime.value = time);
    }
  }

  // ---- árboles y rocas alrededor ----
  buildScenery() {
    const T = this.terrain;
    const rnd = rng(42);
    const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 3, 7);
    trunkG.translate(0, 1.5, 0);
    const leafG = new THREE.IcosahedronGeometry(2.2, 1);
    leafG.translate(0, 4.4, 0);
    const pineG = new THREE.ConeGeometry(1.8, 6, 8);
    pineG.translate(0, 5.5, 0);
    const trunkM = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.95 });
    const leafM = new THREE.MeshStandardMaterial({ color: 0x3d5a26, roughness: 0.9, flatShading: true });
    const pineM = new THREE.MeshStandardMaterial({ color: 0x2b4a2c, roughness: 0.9, flatShading: true });
    const rockG = new THREE.DodecahedronGeometry(1, 0);
    const rockM = new THREE.MeshStandardMaterial({ color: 0x7d7a74, roughness: 0.95, flatShading: true });
    const N = 900;
    const trunks = new THREE.InstancedMesh(trunkG, trunkM, N);
    const leaves = new THREE.InstancedMesh(leafG, leafM, N);
    const pines = new THREE.InstancedMesh(pineG, pineM, N);
    const rocks = new THREE.InstancedMesh(rockG, rockM, 300);
    let nt = 0, np = 0, nr = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const busy = (x, z) => {
      if (Math.abs(x) < 190 && Math.abs(z) < 190 && !(Math.abs(x) > 175 || Math.abs(z) > 345)) return true;
      if (Math.abs(x) < 70 && z > 0 && z < 610) return true;
      return false;
    };
    for (let i = 0; i < 4000 && (nt < N || np < N); i++) {
      const x = (rnd() - 0.5) * 1500, z = (rnd() - 0.5) * 1500;
      if (busy(x, z)) continue;
      if (Math.abs(x) < 182 && Math.abs(z) < 345) continue;
      const y = T.groundHeight(x, z);
      if (y > 90) continue;
      const s = 0.7 + rnd() * 0.8;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
      sc.set(s, s * (0.85 + rnd() * 0.3), s);
      m.compose(new THREE.Vector3(x, y - 0.1, z), q, sc);
      if (rnd() < 0.5 && nt < N) {
        trunks.setMatrixAt(nt, m);
        leaves.setMatrixAt(nt, m);
        nt++;
      } else if (np < N) {
        pines.setMatrixAt(np, m);
        np++;
      }
    }
    for (let i = 0; i < 2000 && nr < 300; i++) {
      const x = (rnd() - 0.5) * 1400, z = (rnd() - 0.5) * 1400;
      if (Math.abs(x) < 340 && Math.abs(z) < 340) continue;
      const y = T.groundHeight(x, z);
      const s = 0.5 + rnd() * 2.5;
      q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3));
      m.compose(new THREE.Vector3(x, y - s * 0.3, z), q, sc.set(s, s * 0.7, s));
      rocks.setMatrixAt(nr++, m);
    }
    trunks.count = leaves.count = nt;
    pines.count = np;
    rocks.count = nr;
    for (const im of [trunks, leaves, pines, rocks]) {
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      this.group.add(im);
    }
    // farolas alrededor de la plaza (encendidas de noche)
    this.lamps = [];
    const poleM = new THREE.MeshStandardMaterial({ color: 0x55595e, metalness: 0.8, roughness: 0.4 });
    const headM = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffe2b0, emissiveIntensity: 0 });
    this.lampMat = headM;
    for (const [x, z] of [[-46, -32], [46, -32], [-46, 32], [46, 32], [0, -36], [0, 36], [-14, 150], [14, 300], [-14, 450]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 9, 8), poleM);
      pole.position.set(x, 4.5, z);
      pole.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.35), headM);
      head.position.set(x, 9, z);
      this.group.add(pole, head);
      const l = new THREE.PointLight(0xffd9a0, 0, 45, 1.6);
      l.position.set(x, 8.7, z);
      this.group.add(l);
      this.lamps.push(l);
    }
  }

  setNight(on) {
    this.lampMat.emissiveIntensity = on ? 3 : 0;
    for (const l of this.lamps) l.intensity = on ? 220 : 0;
  }
}

function waterMaterial(hTex, dTex, fTex, w) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x0a1f24, roughness: 0.03, metalness: 0.0, ior: 1.333, transparent: true, opacity: 0.85, envMapIntensity: 1.0, clearcoat: 0 });
  const u = { tH: { value: hTex }, tD: { value: dTex }, tF: { value: fTex }, uTime: { value: 0 }, uRect: { value: new THREE.Vector4(w.x0, w.z0, w.x1 - w.x0, w.z1 - w.z0) } };
  m.userData.uniforms = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tH; uniform vec4 uRect; uniform float uTime; varying vec2 vUvW; varying vec3 vWP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 wpos0 = modelMatrix * vec4(transformed, 1.0);
vUvW = (wpos0.xz - uRect.xy) / uRect.zw;
float hh = texture2D(tH, vUvW).r;
transformed.y += hh + 0.015 * sin(wpos0.x * 1.7 + uTime * 1.3) * sin(wpos0.z * 2.1 - uTime);
vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tH; uniform sampler2D tD; uniform sampler2D tF; uniform vec4 uRect; uniform float uTime; varying vec2 vUvW; varying vec3 vWP;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
vec2 px = vec2(1.0) / vec2(textureSize(tH, 0));
float hl = texture2D(tH, vUvW - vec2(px.x, 0.0)).r, hr = texture2D(tH, vUvW + vec2(px.x, 0.0)).r;
float hd = texture2D(tH, vUvW - vec2(0.0, px.y)).r, hu = texture2D(tH, vUvW + vec2(0.0, px.y)).r;
vec2 cellW = uRect.zw * px;
vec3 nW = normalize(vec3((hl - hr) / (2.0 * cellW.x), 1.0, (hd - hu) / (2.0 * cellW.y)));
nW.x += 0.05 * sin(vWP.x * 3.1 + uTime * 1.7) * cos(vWP.z * 2.3 - uTime * 1.1);
nW.z += 0.05 * cos(vWP.x * 2.6 - uTime * 1.3) * sin(vWP.z * 3.7 + uTime * 1.5);
normal = normalize((viewMatrix * vec4(normalize(nW), 0.0)).xyz);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float dep = texture2D(tD, vUvW).r;
float foam = clamp(texture2D(tF, vUvW).r, 0.0, 1.0);
diffuseColor.rgb = mix(vec3(0.07, 0.09, 0.07), vec3(0.008, 0.035, 0.04), smoothstep(0.0, 1.4, dep));
diffuseColor.a = mix(0.32, 0.94, smoothstep(0.0, 1.3, dep));
float foamN = 0.6 + 0.4 * sin(vWP.x * 9.0 + uTime) * sin(vWP.z * 11.0 - uTime * 0.7);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78), foam * 0.55 * foamN);
diffuseColor.a = max(diffuseColor.a, foam * 0.55 * foamN);`);
  };
  m.customProgramCacheKey = () => 'chasis-water';
  return m;
}

function mergeGeos(list) {
  let count = 0;
  for (const g of list) count += g.index ? g.index.count : g.attributes.position.count;
  const pos = [], nor = [], uv = [];
  for (const g of list) {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(...ng.attributes.position.array);
    nor.push(...ng.attributes.normal.array);
    if (ng.attributes.uv) uv.push(...ng.attributes.uv.array);
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (uv.length) m.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  void count;
  return m;
}
