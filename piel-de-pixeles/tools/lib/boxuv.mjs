// Mapeo "box UV" de Minecraft: qué texel de la textura corresponde a cada
// vóxel de la superficie de una caja. Es el mismo diseño que usan las skins
// (cabeza en 0,0; torso en 16,16; etc.).
//
// Convenciones (coordenadas de geometría Bedrock):
//   -X = lado derecho del personaje, -Z = delante (cara), +Y = arriba.
// Índices de vóxel: xi en [0,w), yi en [0,h), zi en [0,d), desde la esquina
// mínima de la caja.

import { r3 } from './util.mjs';

export const FACES = {
  nx: { axis: 0, sign: -1, n: [-1, 0, 0], keys: ['east', 'west'] },
  px: { axis: 0, sign: 1, n: [1, 0, 0], keys: ['east', 'west'] },
  ny: { axis: 1, sign: -1, n: [0, -1, 0], keys: ['down'] },
  py: { axis: 1, sign: 1, n: [0, 1, 0], keys: ['up'] },
  nz: { axis: 2, sign: -1, n: [0, 0, -1], keys: ['north'] },
  pz: { axis: 2, sign: 1, n: [0, 0, 1], keys: ['south'] },
};
export const FACE_ORDER = ['nz', 'pz', 'nx', 'px', 'py', 'ny'];

/** Texel [u, v] del vóxel (xi,yi,zi) en la cara `face` de una caja w×h×d con UV base (u0,v0). */
export function texel(face, xi, yi, zi, w, h, d, u0, v0) {
  const r = h - 1 - yi;
  switch (face) {
    case 'nx': return [u0 + d - 1 - zi, v0 + d + r];
    case 'nz': return [u0 + d + xi, v0 + d + r];
    case 'px': return [u0 + d + w + zi, v0 + d + r];
    case 'pz': return [u0 + 2 * d + w + (w - 1 - xi), v0 + d + r];
    case 'py': return [u0 + d + xi, v0 + d - 1 - zi];
    case 'ny': return [u0 + d + w + xi, v0 + d - 1 - zi];
    default: throw new Error('cara desconocida ' + face);
  }
}

/** Igual que texel() pero para cajas con "mirror": true (espejo en X). */
export function texelMaybeMirror(mirror, face, xi, yi, zi, w, h, d, u0, v0) {
  if (!mirror) return texel(face, xi, yi, zi, w, h, d, u0, v0);
  const f = face === 'nx' ? 'px' : face === 'px' ? 'nx' : face;
  return texel(f, w - 1 - xi, yi, zi, w, h, d, u0, v0);
}

/** ¿El vóxel está en la cara `face` de la caja? */
export function onFace(face, xi, yi, zi, w, h, d) {
  switch (face) {
    case 'nx': return xi === 0;
    case 'px': return xi === w - 1;
    case 'ny': return yi === 0;
    case 'py': return yi === h - 1;
    case 'nz': return zi === 0;
    case 'pz': return zi === d - 1;
  }
  return false;
}

/**
 * Tesela plana (cubo de grosor 0) que dibuja un único texel de la cara de un
 * vóxel. `delta` = inflado de la caja (capas exteriores de la skin) y `dj` =
 * desplazamiento hacia fuera (da el aspecto "de píxeles sueltos").
 */
export function tile(o, s, delta, idx, face, dj, uv) {
  const F = FACES[face];
  const origin = [0, 0, 0];
  const size = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    const k = (s[a] + 2 * delta) / s[a];
    if (a === F.axis) {
      origin[a] = F.sign < 0 ? o[a] - delta - dj : o[a] + s[a] + delta + dj;
      size[a] = 0;
    } else {
      origin[a] = o[a] - delta + idx[a] * k;
      size[a] = k;
    }
  }
  const uvObj = {};
  for (const key of F.keys) uvObj[key] = { uv: [uv[0], uv[1]], uv_size: [1, 1] };
  return { origin: origin.map(r3), size: size.map(r3), uv: uvObj };
}

/** Rectángulo UV (texels) que cubren varios vóxeles de una misma cara. */
export function rectOf(texels) {
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const [u, v] of texels) {
    u0 = Math.min(u0, u); v0 = Math.min(v0, v);
    u1 = Math.max(u1, u); v1 = Math.max(v1, v);
  }
  return { uv: [u0, v0], uv_size: [u1 - u0 + 1, v1 - v0 + 1] };
}
