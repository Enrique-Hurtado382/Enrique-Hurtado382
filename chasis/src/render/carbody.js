// Genera la malla de la carrocería a partir de la forma paramétrica:
// rejilla (estaciones × columnas) para cada lado, recorte de pasos de rueda,
// reparto en piezas (capó, puertas, parachoques…), cristales con moldura,
// holgura entre paneles, piel interior oscura y tapas delantera/trasera.
import * as THREE from 'three';
import { NCOL, COL } from '../vehicles/shape.js';

const GAP = 0.0045; // holgura entre paneles (m)

function ruleMatch(r, z, c) {
  return z >= r.z0 && z <= r.z1 && c >= r.c0 && c <= r.c1;
}

export function buildBody(shape, def) {
  // cortes exactos en los límites de piezas y cristales
  const cuts = [];
  for (const r of [...def.parts, ...def.glass]) cuts.push(r.z0, r.z1);
  const zs = shape.stations(cuts, 0.04);
  const nz = zs.length;
  const sec = new Float32Array(NCOL * 2);
  // posiciones de la media rejilla izquierda (x ≥ 0)
  const P = new Float32Array(nz * NCOL * 3);
  for (let k = 0; k < nz; k++) {
    shape.section(zs[k], sec);
    for (let c = 0; c < NCOL; c++) {
      const o = (k * NCOL + c) * 3;
      P[o] = sec[c * 2];
      P[o + 1] = sec[c * 2 + 1];
      P[o + 2] = zs[k];
    }
  }
  const vid = (k, c) => k * NCOL + c;

  // ---- pasos de rueda: se quitan los quads dentro del círculo y se
  // proyectan sus bordes sobre él ----
  const nq = (nz - 1) * (NCOL - 1);
  const removed = new Uint8Array(nq);
  const qid = (k, c) => k * (NCOL - 1) + c;
  for (let k = 0; k < nz - 1; k++)
    for (let c = 0; c < NCOL - 1; c++) {
      let x = 0, y = 0, z = 0;
      for (const [dk, dc] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const o = vid(k + dk, c + dc) * 3;
        x += P[o] / 4; y += P[o + 1] / 4; z += P[o + 2] / 4;
      }
      for (const a of shape.arches) {
        if (x < a.inner) continue;
        const dz = z - a.z, dy = y - a.y;
        if (dz * dz + dy * dy < a.r * a.r && c < COL.belt) removed[qid(k, c)] = 1;
      }
    }
  const archEdge = new Uint8Array(nz * NCOL);
  for (let k = 0; k < nz; k++)
    for (let c = 0; c < NCOL; c++) {
      let rem = 0, keep = 0;
      for (const [dk, dc] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
        const kk = k + dk, cc = c + dc;
        if (kk < 0 || cc < 0 || kk >= nz - 1 || cc >= NCOL - 1) continue;
        if (removed[qid(kk, cc)]) rem++;
        else keep++;
      }
      if (rem && keep) {
        const o = vid(k, c) * 3;
        for (const a of shape.arches) {
          if (P[o] < a.inner - 0.05) continue;
          const dz = P[o + 2] - a.z, dy = P[o + 1] - a.y;
          const d = Math.hypot(dz, dy);
          if (d < a.r * 1.25) {
            const rr = a.r + a.flare;
            P[o + 2] = a.z + (dz / d) * rr;
            P[o + 1] = a.y + (dy / d) * rr;
            P[o] += a.flare * 0.6;
            archEdge[vid(k, c)] = 1;
          }
        }
      }
    }

  // ---- normales de la rejilla (con simetría en el eje central) ----
  const N = new Float32Array(nz * NCOL * 3);
  const get = (k, c, out) => {
    k = Math.max(0, Math.min(nz - 1, k));
    let mirror = false;
    if (c < 0) { c = -c; mirror = true; }
    if (c > NCOL - 1) { c = 2 * (NCOL - 1) - c; mirror = true; }
    const o = vid(k, c) * 3;
    out[0] = mirror ? -P[o] : P[o];
    out[1] = P[o + 1];
    out[2] = P[o + 2];
    return out;
  };
  const a = [0, 0, 0], b = [0, 0, 0], cc = [0, 0, 0], d = [0, 0, 0];
  for (let k = 0; k < nz; k++)
    for (let c = 0; c < NCOL; c++) {
      get(k + 1, c, a); get(k - 1, c, b); get(k, c + 1, cc); get(k, c - 1, d);
      const tzx = a[0] - b[0], tzy = a[1] - b[1], tzz = a[2] - b[2];
      const tcx = cc[0] - d[0], tcy = cc[1] - d[1], tcz = cc[2] - d[2];
      // n = tc × tz  (hacia fuera)
      let nx = tcy * tzz - tcz * tzy, ny = tcz * tzx - tcx * tzz, nzv = tcx * tzy - tcy * tzx;
      const l = Math.hypot(nx, ny, nzv) || 1;
      const o = vid(k, c) * 3;
      N[o] = nx / l; N[o + 1] = ny / l; N[o + 2] = nzv / l;
    }

  // ---- asignación de cada quad: pieza y material ----
  const qPart = new Array(nq);
  const qMat = new Array(nq);
  const glassOf = new Int16Array(nq).fill(-1);
  for (let k = 0; k < nz - 1; k++)
    for (let c = 0; c < NCOL - 1; c++) {
      const q = qid(k, c);
      if (removed[q]) continue;
      const z = (zs[k] + zs[k + 1]) / 2, cm = c + 0.5;
      let part = 'body', mat = 'paint';
      for (let g = 0; g < def.glass.length; g++) {
        if (ruleMatch(def.glass[g], z, cm)) {
          part = def.glass[g].part;
          mat = 'glass:' + g;
          glassOf[q] = g;
          break;
        }
      }
      if (!mat.startsWith('glass')) {
        for (const r of def.parts)
          if (ruleMatch(r, z, cm)) {
            part = r.part;
            if (r.mat) mat = r.mat;
            break;
          }
        if (cm < 2.2) mat = 'under';
        else if (def.lowerTrim && cm < def.lowerTrim && mat === 'paint') mat = 'lower';
      }
      qPart[q] = part;
      qMat[q] = mat;
    }
  // molduras alrededor de los cristales (una fila de quads)
  for (let k = 0; k < nz - 1; k++)
    for (let c = 0; c < NCOL - 1; c++) {
      const q = qid(k, c);
      if (removed[q] || qMat[q].startsWith('glass') || qMat[q] === 'under') continue;
      let touch = false;
      for (const [dk, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const kk = k + dk, cn = c + dc;
        if (kk < 0 || cn < 0 || kk >= nz - 1 || cn >= NCOL - 1) continue;
        if (qMat[qid(kk, cn)] && qMat[qid(kk, cn)].startsWith('glass')) touch = true;
      }
      if (touch && (zs[k + 1] - zs[k]) < 0.08) qMat[q] = 'trim';
      else if (touch) qMat[q] = 'trim';
    }

  // ---- emite geometría por pieza/material, a ambos lados ----
  const groups = new Map(); // key part|mat → arrays
  const grp = (part, mat) => {
    const key = part + '|' + mat;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { part, mat, pos: [], nor: [], idx: [], map: new Map() }));
    return g;
  };
  const partsAt = (k, c) => {
    const set = new Set();
    for (const [dk, dc] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
      const kk = k + dk, cn = c + dc;
      if (kk < 0 || cn < 0 || kk >= nz - 1 || cn >= NCOL - 1) continue;
      const q = qid(kk, cn);
      if (!removed[q]) set.add(qPart[q]);
    }
    return set;
  };
  const vertex = (g, k, c, side) => {
    const key = (k * NCOL + c) * 2 + (side > 0 ? 0 : 1);
    let i = g.map.get(key);
    if (i !== undefined) return i;
    const o = vid(k, c) * 3;
    let x = P[o], y = P[o + 1], z = P[o + 2];
    const nx = N[o], ny = N[o + 1], nzv = N[o + 2];
    // holgura: si el vértice es frontera entre piezas, se mete hacia dentro de la suya
    const ps = partsAt(k, c);
    if (ps.size > 1 && !g.mat.startsWith('glass')) {
      let dx = 0, dy = 0, dz = 0, n = 0;
      for (const [dk, dc] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
        const kk = k + dk, cn = c + dc;
        if (kk < 0 || cn < 0 || kk >= nz - 1 || cn >= NCOL - 1) continue;
        const q = qid(kk, cn);
        if (removed[q] || qPart[q] !== g.part) continue;
        for (const [ek, ec] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const oo = vid(kk + ek, cn + ec) * 3;
          dx += P[oo] - x; dy += P[oo + 1] - y; dz += P[oo + 2] - z; n++;
        }
      }
      const l = Math.hypot(dx, dy, dz);
      if (l > 1e-6) {
        x += (dx / l) * GAP; y += (dy / l) * GAP; z += (dz / l) * GAP;
        x -= nx * 0.002; y -= ny * 0.002; z -= nzv * 0.002;
      }
    }
    if (g.mat.startsWith('glass')) {
      x -= nx * 0.006; y -= ny * 0.006; z -= nzv * 0.006;
    }
    i = g.pos.length / 3;
    g.pos.push(x * side, y, z);
    g.nor.push(nx * side, ny, nzv);
    g.map.set(key, i);
    return i;
  };
  for (const side of [1, -1]) {
    for (let k = 0; k < nz - 1; k++)
      for (let c = 0; c < NCOL - 1; c++) {
        const q = qid(k, c);
        if (removed[q]) continue;
        let part = qPart[q];
        // piezas con lado (puertas, espejos…) llevan sufijo
        if (part === 'door' || part === 'door2' || part === 'fenderF' || part === 'quarter') part += side > 0 ? 'L' : 'R';
        const g = grp(part, qMat[q]);
        const v00 = vertex(g, k, c, side), v10 = vertex(g, k + 1, c, side);
        const v01 = vertex(g, k, c + 1, side), v11 = vertex(g, k + 1, c + 1, side);
        if (side > 0) g.idx.push(v00, v01, v11, v00, v11, v10);
        else g.idx.push(v00, v11, v01, v00, v10, v11);
      }
    // reiniciar mapas de vértices por lado (cada lado tiene los suyos)
    for (const g of groups.values()) g.map = new Map();
  }

  // ---- tapas delantera y trasera ----
  const cap = (k, part, front) => {
    const g = grp(part, 'paint');
    const ring = [];
    for (let c = NCOL - 1; c >= 0; c--) ring.push([P[vid(k, c) * 3], P[vid(k, c) * 3 + 1], P[vid(k, c) * 3 + 2]]);
    for (let c = 1; c < NCOL - 1; c++) ring.push([-P[vid(k, c) * 3], P[vid(k, c) * 3 + 1], P[vid(k, c) * 3 + 2]]);
    let cx = 0, cy = 0, czz = 0;
    for (const p of ring) { cx += p[0]; cy += p[1]; czz += p[2]; }
    cx /= ring.length; cy /= ring.length; czz /= ring.length;
    const base = g.pos.length / 3;
    const nzv = front ? 1 : -1;
    g.pos.push(cx, cy, czz);
    g.nor.push(0, 0, nzv);
    for (const p of ring) {
      g.pos.push(p[0], p[1], p[2]);
      g.nor.push(0, 0, nzv);
    }
    for (let i = 0; i < ring.length; i++) {
      const a = base + 1 + i, b2 = base + 1 + ((i + 1) % ring.length);
      if (front) g.idx.push(base, b2, a);
      else g.idx.push(base, a, b2);
    }
  };
  cap(nz - 1, 'bumperF', true);
  cap(0, 'bumperR', false);

  // ---- a BufferGeometry ----
  const out = [];
  for (const g of groups.values()) {
    if (!g.idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nor, 3));
    geo.setIndex(g.idx);
    out.push({ part: g.part, mat: g.mat, geo });
  }
  return { meshes: out, stations: zs, grid: P, nz };
}

// Piel interior (oscura): copia de los paneles metida hacia dentro
export function innerShell(geo, offset = 0.022) {
  const src = geo.attributes.position.array;
  const nor = geo.attributes.normal.array;
  const pos = new Float32Array(src.length);
  const n2 = new Float32Array(nor.length);
  for (let i = 0; i < src.length; i += 3) {
    pos[i] = src[i] - nor[i] * offset;
    pos[i + 1] = src[i + 1] - nor[i + 1] * offset;
    pos[i + 2] = src[i + 2] - nor[i + 2] * offset;
    n2[i] = -nor[i]; n2[i + 1] = -nor[i + 1]; n2[i + 2] = -nor[i + 2];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(n2, 3));
  const idx = geo.index.array;
  const flipped = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i += 3) {
    flipped[i] = idx[i];
    flipped[i + 1] = idx[i + 2];
    flipped[i + 2] = idx[i + 1];
  }
  g.setIndex(new THREE.BufferAttribute(flipped, 1));
  return g;
}
