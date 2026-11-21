// Detalles de cada coche (luces, rejillas, tomas, retrovisores, alerón,
// escapes, limpiaparabrisas, motor, interior). Todo en espacio de diseño:
// suelo y=0, z=0 entre ejes, +z adelante, +x izquierda.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { NCOL, COL } from '../vehicles/shape.js';
import { honeycomb, carbon, lightShape, gaugeFace, plate, screen } from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function makeMaterials(spec, paint) {
  const chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.06 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, metalness: 0.2, roughness: 0.55 });
  const blackGloss = new THREE.MeshStandardMaterial({ color: 0x050506, metalness: 0.3, roughness: 0.12 });
  const plastic = new THREE.MeshStandardMaterial({ color: 0x18191b, metalness: 0, roughness: 0.75 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x1b2328, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.3, envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false });
  const darkGlass = new THREE.MeshPhysicalMaterial({ color: 0x030405, metalness: 0.2, roughness: 0.04, transparent: true, opacity: 0.94, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
  const lens = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.22, envMapIntensity: 2, depthWrite: false });
  const under = new THREE.MeshStandardMaterial({ color: 0x1c1c1d, metalness: 0.3, roughness: 0.85 });
  const inner = new THREE.MeshStandardMaterial({ color: 0x141416, metalness: 0.1, roughness: 0.8, side: THREE.DoubleSide });
  const hc = honeycomb();
  const grille = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.5, roughness: 0.45, map: hc, alphaTest: 0.0 });
  if (hc) { grille.map = hc.clone(); grille.map.needsUpdate = true; grille.map.repeat.set(5, 2); }
  const carbonTex = carbon();
  const carbonMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: carbonTex, metalness: 0.3, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
  const leather = new THREE.MeshStandardMaterial({ color: spec.id === 'tesla' ? 0x1c1c1e : spec.id === 'huracan' ? 0x161616 : 0x121212, roughness: 0.6, metalness: 0 });
  const accent = new THREE.MeshStandardMaterial({ color: spec.id === 'huracan' ? 0xd99a00 : 0x8a0f0f, roughness: 0.5 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x9a9da1, metalness: 0.9, roughness: 0.35 });
  const engine = new THREE.MeshStandardMaterial({ color: 0x2a2b2d, metalness: 0.7, roughness: 0.5 });
  const trim = spec.id === 'eleanor' ? chrome : black;
  const hole = new THREE.MeshStandardMaterial({ color: 0x030303, metalness: 0, roughness: 1, envMapIntensity: 0.15 });
  if (hc) {
    grille.envMapIntensity = 0.35;
  }
  return { paint, chrome, black, blackGloss, plastic, glass, darkGlass, lens, under, inner, grille, carbon: carbonMat, leather, accent, metal, engine, trim, hole };
}

export class Detailer {
  constructor(spec, shape, mats, add, addLight) {
    this.spec = spec;
    this.shape = shape;
    this.m = mats;
    this.add = add; // add(part, mesh)
    this.addLight = addLight;
    this.sec = new Float32Array(NCOL * 2);
  }

  // Punto de la superficie (lado: +1 izq., -1 der.) en estación z y columna c
  surf(z, c, side = 1) {
    const s = this.shape;
    const p = s.point(z, c);
    const pz1 = s.point(z + 0.01, c), pz0 = s.point(z - 0.01, c);
    const pc1 = s.point(z, Math.min(NCOL - 1, c + 0.25)), pc0 = s.point(z, Math.max(0, c - 0.25));
    const tz = V(pz1[0] - pz0[0], pz1[1] - pz0[1], 0.02);
    const tc = V(pc1[0] - pc0[0], pc1[1] - pc0[1], pc1[2] - pc0[2]);
    const n = new THREE.Vector3().crossVectors(tc, tz).normalize();
    return { p: V(p[0] * side, p[1], p[2]), n: V(n.x * side, n.y, n.z) };
  }

  // Columna (fraccional) a la que la sección z alcanza altura y en el costado
  colAtY(z, y) {
    const s = this.shape.section(z, this.sec);
    for (let c = COL.floor; c < COL.edge; c++) {
      const y0 = s[c * 2 + 1], y1 = s[c * 2 + 3];
      if ((y - y0) * (y - y1) <= 0) return c + (y - y0) / (y1 - y0 || 1);
    }
    return COL.wide;
  }

  // Columna a la que la parte superior alcanza |x|
  colAtX(z, x) {
    const s = this.shape.section(z, this.sec);
    for (let c = NCOL - 1; c > COL.belt; c--) {
      const x0 = s[c * 2], x1 = s[(c - 1) * 2];
      if (x >= x0 && x <= x1) return c - (x - x0) / (x1 - x0 || 1);
    }
    return COL.edge;
  }

  // Malla que copia la superficie de la carrocería (para tomas, rejillas, persianas)
  patch(part, z0, z1, c0, c1, side, mat, offset = 0.004, nz = 10, nc = 6, uvScale = [1, 1]) {
    const pos = [], nor = [], uv = [], idx = [];
    for (let i = 0; i <= nz; i++)
      for (let j = 0; j <= nc; j++) {
        const z = z0 + ((z1 - z0) * i) / nz;
        const c = c0 + ((c1 - c0) * j) / nc;
        const { p, n } = this.surf(z, c, side);
        pos.push(p.x + n.x * offset, p.y + n.y * offset, p.z + n.z * offset);
        nor.push(n.x, n.y, n.z);
        uv.push((i / nz) * uvScale[0], (j / nc) * uvScale[1]);
      }
    for (let i = 0; i < nz; i++)
      for (let j = 0; j < nc; j++) {
        const a = i * (nc + 1) + j, b = a + nc + 1;
        if (side > 0) idx.push(a, a + 1, b + 1, a, b + 1, b);
        else idx.push(a, b + 1, a + 1, a, b, b + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, mat);
    this.add(part, mesh);
    return mesh;
  }

  // Coloca un objeto en p mirando hacia n (su +Z local → n)
  place(obj, p, n, up = V(0, 1, 0)) {
    obj.position.copy(p);
    const m = new THREE.Matrix4();
    const z = n.clone().normalize();
    let x = new THREE.Vector3().crossVectors(up, z);
    if (x.lengthSq() < 1e-6) x = V(1, 0, 0);
    x.normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    m.makeBasis(x, y, z);
    obj.quaternion.setFromRotationMatrix(m);
    return obj;
  }

  box(w, h, d, mat, r = 0) {
    const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)) : new THREE.BoxGeometry(w, h, d);
    return new THREE.Mesh(g, mat);
  }

  cyl(r1, r2, h, mat, seg = 24) {
    return new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
  }

  // Unidad de luz: carcasa + emisor (con forma opcional) + lente
  light(part, { type, side = 0, w, h, p, n, color, shape, round = false, depth = 0.04, housing, intensity = 1 }) {
    const g = new THREE.Group();
    const emMat = new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(color),
      emissiveIntensity: 0,
      emissiveMap: shape ? lightShape(shape) : null,
      roughness: 0.3,
      metalness: 0,
    });
    const offMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(type === 'head' || type === 'fog' || type === 'drl' || type === 'rev' ? 0.6 : 0.35), roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.85 });
    let body, em, cover;
    if (round) {
      body = this.cyl(w / 2 + 0.008, w / 2 + 0.012, depth, housing || this.m.chrome, 32);
      body.rotation.x = Math.PI / 2;
      em = new THREE.Mesh(new THREE.CircleGeometry(w / 2 - 0.004, 32), emMat);
      em.position.z = depth / 2 + 0.001;
      const refl = new THREE.Mesh(new THREE.CircleGeometry(w / 2 - 0.002, 32), offMat);
      refl.position.z = depth / 2 + 0.0005;
      cover = new THREE.Mesh(new THREE.SphereGeometry(w / 2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.6), this.m.lens);
      cover.rotation.x = Math.PI / 2;
      cover.position.z = depth / 2 - 0.004;
      g.add(body, refl, em, cover);
    } else {
      body = this.box(w + 0.012, h + 0.012, depth, housing || this.m.blackGloss, Math.min(w, h, depth) * 0.3);
      em = new THREE.Mesh(new THREE.PlaneGeometry(w, h), emMat);
      em.position.z = depth / 2 + 0.001;
      const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), offMat);
      back.position.z = depth / 2 + 0.0005;
      cover = this.box(w + 0.004, h + 0.004, 0.01, this.m.lens, Math.min(w, h) * 0.2);
      cover.position.z = depth / 2 + 0.004;
      g.add(body, back, em, cover);
    }
    this.place(g, p, n);
    this.add(part, g);
    const unit = { type, side, mat: emMat, offMat, group: g, pos: p.clone(), normal: n.clone(), intensity, broken: false, part };
    this.addLight(unit);
    return unit;
  }

  // Faro/piloto integrado en la chapa: base oscura + emisor con forma + lente
  lightPatch(part, { type, side, z0, z1, c0, c1, color, shape, flipU = false }) {
    const nz = 8, nc = 5;
    this.patch(part, z0, z1, c0, c1, side, this.m.blackGloss, 0.002, nz, nc);
    const emMat = new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(color),
      emissiveIntensity: 0,
      emissiveMap: shape ? lightShape(shape) : null,
      roughness: 0.3,
      transparent: true,
      alphaMap: shape ? lightShape(shape) : null,
    });
    const em = this.patch(part, z0, z1, c0, c1, side, emMat, 0.004, nz, nc);
    if (flipU) {
      const uv = em.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    const offMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.25), roughness: 0.2 });
    const lens = this.patch(part, z0, z1, c0, c1, side, this.m.lens, 0.007, nz, nc);
    const zc = (z0 + z1) / 2, cc = (c0 + c1) / 2;
    const { p, n } = this.surf(zc, cc, side);
    const unit = { type, side, mat: emMat, offMat, group: lens, pos: p, normal: n, intensity: 1, broken: false, part };
    this.addLight(unit);
    return unit;
  }

  mirror(side, z, y, style) {
    const s = this.shape;
    const x = s.sideX(z, y) - 0.01;
    const g = new THREE.Group();
    const m = this.m;
    if (style === 'bullet') {
      const stalk = this.cyl(0.012, 0.016, 0.1, m.chrome, 10);
      stalk.rotation.z = Math.PI / 2;
      stalk.position.set(0.05, 0, 0);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 12), m.chrome);
      head.scale.set(1, 0.75, 0.9);
      head.position.set(0.12, 0.02, 0);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.052, 20), new THREE.MeshStandardMaterial({ color: 0x9fb4c0, metalness: 1, roughness: 0.02 }));
      face.position.set(0.12, 0.02, -0.052);
      face.rotation.y = Math.PI;
      g.add(stalk, head, face);
    } else {
      const stalk = this.box(0.1, 0.025, 0.06, style === 'stalk' ? m.black : m.paint, 0.01);
      stalk.position.set(0.05, -0.02, 0);
      const head = this.box(0.2, 0.1, 0.07, m.paint, 0.03);
      head.position.set(0.15, 0.02, 0);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.085), new THREE.MeshStandardMaterial({ color: 0x9fb4c0, metalness: 1, roughness: 0.02 }));
      face.position.set(0.15, 0.02, -0.036);
      face.rotation.y = Math.PI;
      const cap = this.box(0.205, 0.105, 0.03, style === 'stalk' ? m.carbon : m.paint, 0.012);
      cap.position.set(0.15, 0.02, 0.02);
      g.add(stalk, head, cap, face);
    }
    g.position.set(x * side, y, z);
    if (side < 0) g.scale.x = -1;
    for (const c of g.children) c.castShadow = true;
    this.add('mirror' + (side > 0 ? 'L' : 'R'), g);
  }

  wipers(z, y, len, xs) {
    for (const x of xs) {
      const arm = this.box(len, 0.012, 0.014, this.m.black);
      arm.position.set(x, y, z);
      arm.rotation.z = x > 0 ? 0.08 : -0.08;
      arm.rotation.y = 0.12 * Math.sign(x);
      this.add('body', arm);
    }
  }

  plateAt(z, y, front, text) {
    const t = plate(text);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.15), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.2 }));
    mesh.position.set(0, y, z + (front ? 0.004 : -0.004));
    if (!front) mesh.rotation.y = Math.PI;
    this.add(front ? 'bumperF' : 'bumperR', mesh);
  }

  // Elemento plano sobre una de las tapas (frontal/trasera)
  onFace(part, front, x, y, w, h, mat, depth = 0.01, r = 0) {
    const z = front ? this.shape.zF : this.shape.zR;
    const mesh = this.box(w, h, depth, mat, r);
    mesh.position.set(x, y, z + (front ? depth / 2 : -depth / 2));
    this.add(part, mesh);
    return mesh;
  }

  engineBay(z0, z1, front) {
    const m = this.m;
    const s = this.shape;
    const zc = (z0 + z1) / 2;
    const floor = s.floor(zc);
    const g = new THREE.Group();
    if (this.spec.id === 'eleanor') {
      const block = this.box(0.55, 0.34, 0.62, m.engine, 0.03);
      block.position.set(0, floor + 0.35, zc);
      const vcL = this.box(0.1, 0.07, 0.55, m.chrome, 0.02);
      vcL.position.set(0.2, floor + 0.55, zc);
      vcL.rotation.z = -0.5;
      const vcR = vcL.clone();
      vcR.position.x = -0.2;
      vcR.rotation.z = 0.5;
      const blower = this.box(0.28, 0.14, 0.4, m.metal, 0.04);
      blower.position.set(0, floor + 0.6, zc - 0.02);
      const air = this.cyl(0.17, 0.17, 0.06, m.chrome, 32);
      air.position.set(0, floor + 0.7, zc + 0.05);
      const rad = this.box(1.1, 0.42, 0.06, m.black);
      rad.position.set(0, floor + 0.36, z1 - 0.12);
      const bat = this.box(0.22, 0.18, 0.15, m.black, 0.01);
      bat.position.set(0.5, floor + 0.3, z1 - 0.35);
      g.add(block, vcL, vcR, blower, air, rad, bat);
    } else if (this.spec.id === 'tesla') {
      const tub = this.box(1.1, 0.3, 0.6, m.plastic, 0.04);
      tub.position.set(0, floor + 0.32, zc + 0.1);
      g.add(tub);
    } else {
      const block = this.box(0.7, 0.32, 0.8, m.engine, 0.03);
      block.position.set(0, floor + 0.36, zc);
      const plen = this.box(0.6, 0.12, 0.7, m.carbon, 0.03);
      plen.position.set(0, floor + 0.58, zc);
      g.add(block, plen);
    }
    for (const c of g.children) this.add('body', c);
  }
}

// ---------------- detalles por coche ----------------

export function eleanorDetails(d) {
  const { m, shape } = d;
  const zF = shape.zF, zR = shape.zR;
  // rejilla delantera ancha con faros redondos en los extremos
  const gr = d.onFace('body', true, 0, 0.605, 1.26, 0.2, m.grille, 0.012, 0.02);
  gr.material = m.grille;
  const frame = d.onFace('body', true, 0, 0.605, 1.3, 0.24, m.chrome, 0.006, 0.03);
  frame.position.z -= 0.003;
  for (const side of [1, -1]) {
    d.light('body', { type: 'head', side, w: 0.17, p: V(0.55 * side, 0.605, zF + 0.03), n: V(0, 0, 1), color: 0xfff2dc, round: true, depth: 0.05 });
    d.light('body', { type: 'fog', side, w: 0.11, p: V(0.17 * side, 0.6, zF + 0.035), n: V(0, 0, 1), color: 0xfff6e6, round: true, depth: 0.06, housing: m.black });
    d.light('bumperF', { type: 'ind', side, w: 0.12, h: 0.035, p: V(0.6 * side, 0.41, zF + 0.012), n: V(0, 0, 1), color: 0xff8a00, depth: 0.02 });
  }
  d.onFace('bumperF', true, 0, 0.405, 0.9, 0.05, m.black, 0.012, 0.01);
  d.plateAt(zF + 0.02, 0.48, true, 'CHASIS');
  // toma del capó
  const scoop = d.box(0.42, 0.07, 0.58, m.paint, 0.03);
  scoop.position.set(0, shape.top(1.62) + 0.02, 1.62);
  scoop.rotation.x = -0.03;
  d.add('hood', scoop);
  const mouth = d.box(0.34, 0.035, 0.02, m.black, 0.008);
  mouth.position.set(0, shape.top(1.91) + 0.035, 1.915);
  d.add('hood', mouth);
  for (const side of [1, -1]) {
    const pin = d.cyl(0.018, 0.018, 0.012, m.chrome, 12);
    pin.position.set(0.5 * side, shape.top(2.15) - 0.004, 2.15);
    d.add('hood', pin);
  }
  // tomas laterales detrás de las puertas, tubos de escape laterales, tiradores
  for (const side of [1, -1]) {
    d.patch('quarter' + (side > 0 ? 'L' : 'R'), -1.02, -0.76, d.colAtY(-0.9, 0.56), d.colAtY(-0.9, 0.76), side, m.hole, 0.012, 6, 4);
    const lip = d.box(0.03, 0.2, 0.26, m.paint, 0.01);
    const sp = d.surf(-0.89, d.colAtY(-0.89, 0.66), side);
    lip.position.copy(sp.p).addScaledVector(sp.n, 0.02);
    d.add('quarter' + (side > 0 ? 'L' : 'R'), lip);
    const pipe = d.cyl(0.042, 0.042, 1.12, m.chrome, 20);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set((shape.halfW(0) + 0.025) * side, 0.235, -0.04);
    d.add('body', pipe);
    const tip = d.cyl(0.036, 0.036, 0.02, m.black, 16);
    tip.rotation.x = Math.PI / 2;
    tip.position.set((shape.halfW(0) + 0.025) * side, 0.235, -0.61);
    d.add('body', tip);
    const handle = d.box(0.1, 0.022, 0.025, m.chrome, 0.008);
    const hp = d.surf(-0.55, d.colAtY(-0.55, 0.84), side);
    handle.position.copy(hp.p).addScaledVector(hp.n, 0.008);
    d.add('door' + (side > 0 ? 'L' : 'R'), handle);
    d.mirror(side, 0.34, 0.95, 'bullet');
  }
  d.wipers(0.38, shape.top(0.38) + 0.02, 0.42, [0.3, -0.25]);
  // trasera: pilotos anchos con marco cromado, tapón de combustible central
  for (const side of [1, -1]) {
    d.onFace('body', false, 0.43 * side, 0.775, 0.66, 0.12, m.chrome, 0.012, 0.02);
    d.light('body', { type: 'tail', side, w: 0.6, h: 0.085, p: V(0.43 * side, 0.775, zR - 0.016), n: V(0, 0, -1), color: 0xff1010, depth: 0.012, shape: 'bar' });
    d.light('bumperR', { type: 'rev', side, w: 0.08, h: 0.04, p: V(0.24 * side, 0.47, zR - 0.01), n: V(0, 0, -1), color: 0xffffff, depth: 0.015 });
  }
  const fuel = d.cyl(0.06, 0.06, 0.02, m.chrome, 24);
  fuel.rotation.x = Math.PI / 2;
  fuel.position.set(0, 0.775, zR - 0.012);
  d.add('trunk', fuel);
  d.plateAt(zR - 0.008, 0.56, false, 'CHASIS');
  const duck = d.box(1.45, 0.025, 0.1, m.paint, 0.01);
  duck.position.set(0, shape.top(-2.27) + 0.005, -2.27);
  duck.rotation.x = 0.15;
  d.add('trunk', duck);
  d.engineBay(0.55, 2.25, true);
}

export function huracanDetails(d) {
  const { m, shape } = d;
  const zF = shape.zF, zR = shape.zR;
  // morro: splitter y tomas hexagonales
  const split = d.box(1.5, 0.022, 0.2, m.carbon, 0.008);
  split.position.set(0, 0.125, zF - 0.08);
  d.add('bumperF', split);
  for (const side of [1, -1]) {
    d.onFace('bumperF', true, 0.33 * side, 0.27, 0.32, 0.17, m.grille, 0.014, 0.02);
    // tomas laterales en las esquinas del morro
    d.patch('bumperF', zF - 0.34, zF - 0.06, COL.sill + 0.5, COL.wide + 2, side, m.grille, 0.006, 6, 4);
  }
  d.onFace('bumperF', true, 0, 0.21, 0.24, 0.09, m.grille, 0.012, 0.02);
  // faros finos con DRL en Y
  for (const side of [1, -1]) {
    d.lightPatch('bumperF', { type: 'head', side, z0: 1.9, z1: 2.2, c0: COL.edge - 0.6, c1: COL.edge + 1.6, color: 0xf2f6ff, shape: 'Y', flipU: true });
    d.light('bumperF', { type: 'ind', side, w: 0.08, h: 0.03, p: V(0.74 * side, 0.36, zF - 0.08), n: V(0.4 * side, 0, 1).normalize(), color: 0xff8a00, depth: 0.02 });
  }
  // respiraderos del capó y persianas sobre las aletas
  for (const side of [1, -1]) {
    d.patch('hood', 1.45, 1.85, d.colAtX(1.65, 0.42), d.colAtX(1.65, 0.16), side, m.grille, 0.006, 6, 4);
    d.patch('fenderF' + (side > 0 ? 'L' : 'R'), 1.05, 1.55, COL.edge - 1.6, COL.edge - 0.4, side, m.grille, 0.006, 6, 3);
    // toma lateral grande detrás de la puerta
    d.patch('quarter' + (side > 0 ? 'L' : 'R'), -1.08, -0.68, d.colAtY(-0.88, 0.34), d.colAtY(-0.88, 0.74), side, m.grille, 0.008, 8, 5);
    d.mirror(side, 0.42, 0.97, 'stalk');
  }
  // toma de techo y aleta de tiburón
  const snork = d.box(0.3, 0.075, 0.5, m.carbon, 0.03);
  snork.position.set(0, shape.top(-0.32) + 0.03, -0.32);
  d.add('body', snork);
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.62, 0);
  finShape.lineTo(-0.62, 0.04);
  finShape.lineTo(-1.95, 0.24);
  finShape.lineTo(-2.05, 0.0);
  const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape, { depth: 0.012, bevelEnabled: false }), m.carbon);
  fin.geometry.rotateY(-Math.PI / 2);
  fin.geometry.translate(0.006, 0, 0);
  const fpos = fin.geometry.attributes.position;
  for (let i = 0; i < fpos.count; i++) {
    const z = fpos.getZ(i);
    fpos.setY(i, fpos.getY(i) + shape.dims(z).top - 0.012);
  }
  fin.geometry.computeVertexNormals();
  d.add('trunk', fin);
  // persianas de la tapa del motor
  for (const side of [1, -1]) d.patch('trunk', -1.85, -0.98, d.colAtX(-1.4, 0.58), d.colAtX(-1.4, 0.04), side, m.grille, 0.005, 8, 5);
  // alerón trasero (perfil invertido: genera carga hacia abajo)
  const foil = new THREE.Shape();
  foil.moveTo(0, 0);
  foil.bezierCurveTo(0.08, -0.045, 0.22, -0.04, 0.32, -0.004);
  foil.bezierCurveTo(0.2, -0.008, 0.08, 0.012, 0, 0);
  const wingGeo = new THREE.ExtrudeGeometry(foil, { depth: 1.72, bevelEnabled: false, curveSegments: 12 });
  wingGeo.rotateY(-Math.PI / 2); // cuerda → +z, envergadura → -x
  wingGeo.translate(0.86, 0, 0);
  const wing = new THREE.Mesh(wingGeo, m.carbon);
  wing.rotation.set(0.16, Math.PI, 0);
  wing.position.set(0, 1.21, -1.93);
  d.add('wing', wing);
  for (const side of [1, -1]) {
    const plate2 = d.box(0.012, 0.19, 0.38, m.carbon, 0.004);
    plate2.position.set(0.865 * side, 1.18, -2.1);
    d.add('wing', plate2);
    const pylon = d.box(0.014, 0.2, 0.14, m.carbon, 0.004);
    pylon.position.set(0.34 * side, 1.1, -2.07);
    d.add('wing', pylon);
  }
  // trasera: pilotos en Y, escapes altos, rejilla y difusor
  for (const side of [1, -1]) {
    d.light('bumperR', { type: 'tail', side, w: 0.54, h: 0.05, p: V(0.56 * side, 0.835, zR - 0.006), n: V(0, 0, -1), color: 0xff1206, depth: 0.012, shape: 'Ytail' });
    d.light('bumperR', { type: 'rev', side, w: 0.06, h: 0.03, p: V(0.18 * side, 0.36, zR - 0.006), n: V(0, 0, -1), color: 0xffffff, depth: 0.01 });
    const ex = d.cyl(0.05, 0.055, 0.12, m.blackGloss, 20);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(0.1 * side, 0.82, zR - 0.02);
    d.add('bumperR', ex);
    const exIn = d.cyl(0.04, 0.04, 0.122, m.black, 16);
    exIn.rotation.x = Math.PI / 2;
    exIn.position.copy(ex.position);
    d.add('bumperR', exIn);
  }
  d.onFace('bumperR', false, 0, 0.6, 1.6, 0.26, m.grille, 0.012, 0.02);
  d.onFace('bumperR', false, 0, 0.28, 1.5, 0.16, m.carbon, 0.02, 0.01);
  for (let i = -3; i <= 3; i++) {
    const fin2 = d.box(0.01, 0.12, 0.34, m.carbon);
    fin2.position.set(i * 0.2, 0.24, zR + 0.12);
    d.add('bumperR', fin2);
  }
  d.plateAt(zR - 0.02, 0.5, false, 'CHASIS');
  d.engineBay(-1.9, -0.9, false);
}

export function teslaDetails(d) {
  const { m, shape } = d;
  const zF = shape.zF, zR = shape.zR;
  d.onFace('bumperF', true, 0, 0.35, 0.95, 0.1, m.grille, 0.012, 0.03);
  for (const side of [1, -1]) {
    d.onFace('bumperF', true, 0.57 * side, 0.34, 0.12, 0.09, m.black, 0.012, 0.02);
    d.lightPatch('bumperF', { type: 'head', side, z0: 2.0, z1: 2.3, c0: COL.edge - 1.4, c1: COL.edge + 0.6, color: 0xf4f8ff, shape: 'strip', flipU: true });
    d.lightPatch('bumperF', { type: 'ind', side, z0: 1.96, z1: 2.04, c0: COL.edge - 1.3, c1: COL.edge - 0.2, color: 0xff8a00 });
    // pilotos traseros que envuelven la esquina
    d.lightPatch('quarter' + (side > 0 ? 'L' : 'R'), { type: 'tail', side, z0: -2.52, z1: -2.28, c0: COL.belt - 0.6, c1: COL.belt + 0.4, color: 0xff1010, shape: 'bar' });
  }
  // tiradores enrasados y retrovisores
  for (const side of [1, -1]) {
    for (const [part, z] of [['door', 0.04], ['door2', -0.86]]) {
      const hp = d.surf(z, d.colAtY(z, 0.93), side);
      const h = d.box(0.24, 0.022, 0.012, m.chrome, 0.006);
      d.place(h, hp.p.clone().addScaledVector(hp.n, 0.002), hp.n);
      h.rotation.z += 0;
      h.rotateZ(0);
      d.add(part + (side > 0 ? 'L' : 'R'), h);
    }
    d.mirror(side, 0.62, 1.0, 'body');
  }
  d.wipers(0.8, shape.top(0.8) + 0.015, 0.5, [0.32, -0.28]);
  // trasera: pilotos en L, alerón de carbono, difusor
  for (const side of [1, -1]) {
    d.light('trunk', { type: 'tail', side, w: 0.42, h: 0.07, p: V(0.55 * side, 0.86, zR - 0.006), n: V(0, 0, -1), color: 0xff1010, depth: 0.012, shape: 'L' });
    d.light('bumperR', { type: 'rev', side, w: 0.07, h: 0.03, p: V(0.5 * side, 0.46, zR - 0.006), n: V(0, 0, -1), color: 0xffffff, depth: 0.01 });
  }
  const lip = d.box(1.2, 0.018, 0.08, m.carbon, 0.006);
  lip.position.set(0, shape.top(-2.45) + 0.012, -2.45);
  lip.rotation.x = 0.18;
  d.add('trunk', lip);
  d.onFace('bumperR', false, 0, 0.37, 1.3, 0.1, m.black, 0.02, 0.01);
  d.plateAt(zR - 0.01, 0.62, false, 'CHASIS');
  d.engineBay(1.0, 2.2, true);
}

// ---------------- interior ----------------
export function interior(d, spec) {
  const { m, shape } = d;
  const g = new THREE.Group();
  const drv = spec.driver;
  const wsBase = { eleanor: 0.42, huracan: 0.7, tesla: 0.8 }[spec.id];
  const belt = shape.belt(wsBase - 0.2);
  const floor = shape.floor(0) + 0.02;
  const hw = shape.beltW(0) - 0.1;
  // suelo
  const carpet = d.box(hw * 2, 0.02, 2.0, new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 1 }));
  carpet.position.set(0, floor, wsBase - 1.2);
  g.add(carpet);
  // salpicadero
  const dashMat = spec.id === 'eleanor' ? new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.6, roughness: 0.4 }) : m.plastic;
  const dash = d.box(hw * 2, 0.16, 0.42, dashMat, 0.05);
  dash.position.set(0, belt - 0.05, wsBase - 0.28);
  g.add(dash);
  const lower = d.box(hw * 2, 0.3, 0.2, m.plastic, 0.04);
  lower.position.set(0, belt - 0.25, wsBase - 0.4);
  g.add(lower);
  // consola central
  const cons = d.box(0.24, 0.22, 1.0, m.plastic, 0.04);
  cons.position.set(0, floor + 0.13, wsBase - 1.0);
  g.add(cons);
  // asientos
  const seat = (x, z, w = 0.5, bench = false) => {
    const base = d.box(w, 0.14, 0.5, m.leather, 0.05);
    base.position.set(x, floor + 0.2, z);
    const back = d.box(w, 0.62, 0.14, m.leather, 0.05);
    back.position.set(x, floor + 0.55, z - 0.27);
    back.rotation.x = -0.22;
    g.add(base, back);
    if (!bench) {
      const bolsterL = d.box(0.08, 0.5, 0.16, m.leather, 0.03);
      bolsterL.position.set(x + w / 2 - 0.02, floor + 0.55, z - 0.24);
      bolsterL.rotation.x = -0.22;
      const bolsterR = bolsterL.clone();
      bolsterR.position.x = x - w / 2 + 0.02;
      const head = d.box(w * 0.55, 0.16, 0.1, m.leather, 0.04);
      head.position.set(x, floor + 0.93, z - 0.36);
      g.add(bolsterL, bolsterR, head);
    }
  };
  const sz = drv.z - 0.05;
  seat(drv.x, sz);
  seat(-drv.x, sz);
  if (spec.id !== 'huracan') seat(0, sz - 0.85, hw * 1.7, true);
  // volante
  const wheel = new THREE.Group();
  const col = new THREE.Vector3(drv.x, belt - 0.02, wsBase - 0.55);
  if (spec.id === 'tesla') {
    // "yoke"
    const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.018, 8, 24, Math.PI), m.leather);
    yoke.rotation.z = Math.PI;
    const top1 = d.box(0.08, 0.035, 0.035, m.leather, 0.012);
    top1.position.set(0.15, 0.02, 0);
    const top2 = top1.clone();
    top2.position.x = -0.15;
    const bar = d.box(0.3, 0.03, 0.03, m.plastic, 0.01);
    bar.position.y = -0.06;
    wheel.add(yoke, top1, top2, bar);
  } else {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(spec.id === 'eleanor' ? 0.19 : 0.17, 0.016, 8, 32), spec.id === 'eleanor' ? new THREE.MeshStandardMaterial({ color: 0x3a2412, roughness: 0.4 }) : m.leather);
    wheel.add(rim);
    for (const a of [0, 2.2, -2.2]) {
      const sp = d.box(0.16, 0.025, 0.012, spec.id === 'eleanor' ? m.chrome : m.plastic);
      sp.position.set(Math.cos(a - Math.PI / 2) * 0.08, Math.sin(a - Math.PI / 2) * 0.08, 0);
      sp.rotation.z = a - Math.PI / 2;
      wheel.add(sp);
    }
    if (spec.id === 'huracan') {
      const top = d.box(0.02, 0.025, 0.02, m.accent);
      top.position.y = 0.17;
      wheel.add(top);
      for (const s of [1, -1]) {
        const paddle = d.box(0.06, 0.12, 0.01, m.carbon, 0.01);
        paddle.position.set(0.12 * s, 0.03, -0.05);
        wheel.add(paddle);
      }
    }
  }
  const hub = d.cyl(0.05, 0.05, 0.05, m.plastic, 16);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  wheel.position.copy(col);
  wheel.rotation.x = -0.35;
  wheel.rotation.order = 'XYZ';
  g.add(wheel);
  const column = d.cyl(0.03, 0.03, 0.3, m.plastic, 10);
  column.position.set(col.x, col.y + 0.05, col.z + 0.15);
  column.rotation.x = Math.PI / 2 - 0.35;
  g.add(column);
  // instrumentos
  const instruments = {};
  if (spec.id === 'eleanor') {
    for (const [i, max, step, label, red] of [[0, 160, 20, 'mph', 0], [1, 8000, 1000, 'rpm', 6500]]) {
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.06, 32), new THREE.MeshStandardMaterial({ map: gaugeFace(label === 'rpm' ? 8000 : 280, label === 'rpm' ? 1000 : 40, label === 'rpm' ? 'rpm' : 'kmh', red), emissive: 0x222222, emissiveIntensity: 0.4, roughness: 0.4 }));
      face.position.set(drv.x + (i ? -0.075 : 0.075), belt + 0.01, wsBase - 0.47);
      face.rotation.y = Math.PI;
      face.rotation.x = -0.3;
      g.add(face);
      const needle = d.box(0.05, 0.004, 0.002, new THREE.MeshStandardMaterial({ color: 0xff3b1f, emissive: 0xff3b1f, emissiveIntensity: 0.6 }));
      needle.geometry.translate(0.022, 0, 0);
      const pivot = new THREE.Group();
      pivot.position.copy(face.position).add(V(0, 0, -0.004));
      pivot.rotation.copy(face.rotation);
      pivot.add(needle);
      g.add(pivot);
      instruments[label === 'rpm' ? 'rpmNeedle' : 'speedNeedle'] = needle;
    }
    const stick = d.cyl(0.008, 0.01, 0.28, m.chrome, 8);
    stick.position.set(0, floor + 0.36, wsBase - 0.95);
    stick.rotation.x = -0.2;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 }));
    knob.position.set(0, floor + 0.5, wsBase - 0.98);
    g.add(stick, knob);
  } else {
    const scr = screen(spec.id === 'tesla' ? 512 : 384, spec.id === 'tesla' ? 300 : 160);
    if (scr) {
      const mat = new THREE.MeshBasicMaterial({ map: scr.texture, toneMapped: false });
      const w = spec.id === 'tesla' ? 0.36 : 0.24, h = spec.id === 'tesla' ? 0.21 : 0.1;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      if (spec.id === 'tesla') panel.position.set(0, belt + 0.09, wsBase - 0.45);
      else panel.position.set(drv.x, belt + 0.03, wsBase - 0.47);
      panel.rotation.y = Math.PI;
      panel.rotation.x = -0.25;
      g.add(panel);
      instruments.screen = scr;
      if (spec.id === 'tesla') {
        const scr2 = d.box(w + 0.02, h + 0.02, 0.015, m.blackGloss, 0.01);
        scr2.position.copy(panel.position).add(V(0, 0, 0.01));
        scr2.rotation.copy(panel.rotation);
        g.add(scr2);
      }
    }
  }
  for (const c of g.children) c.castShadow = false;
  d.add('body', g);
  return { wheel, instruments, column: col };
}
