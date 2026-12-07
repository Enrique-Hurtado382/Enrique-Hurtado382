// Utilidades de vectores y conversión entre el mundo y el modelo del jugador.

/** Píxeles de modelo por bloque (el jugador se dibuja a escala 0,9375). */
export const K = 16 / 0.9375;

/** @typedef {import('@minecraft/server').Vector3} Vector3 */

/** @returns {Vector3} */
export const v3 = (x, y, z) => ({ x, y, z });
/** @param {Vector3} a @param {Vector3} b */
export const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
/** @param {Vector3} a @param {Vector3} b */
export const sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
/** @param {Vector3} a @param {number} k */
export const mul = (a, k) => v3(a.x * k, a.y * k, a.z * k);
/** @param {Vector3} a @param {Vector3} b */
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
/** @param {Vector3} a @param {Vector3} b */
export const cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
/** @param {Vector3} a */
export const len = (a) => Math.hypot(a.x, a.y, a.z);
/** @param {Vector3} a */
export const norm = (a) => {
  const l = len(a);
  return l > 1e-6 ? mul(a, 1 / l) : v3(0, 0, 0);
};
/** @param {Vector3} a */
export const copy = (a) => v3(a.x, a.y, a.z);
/** @param {number[]} a */
export const fromArr = (a) => v3(a[0], a[1], a[2]);
/** @param {Vector3} a */
export const toArr = (a) => [a.x, a.y, a.z];
export const rand = (a = -1, b = 1) => a + Math.random() * (b - a);
/** @param {number} x @param {number} a @param {number} b */
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/**
 * Del modelo (px, frente = -Z, derecha del personaje = -X) al mundo (bloques).
 * Es una reflexión con el giro del cuerpo, igual que en las animaciones.
 * @param {Vector3} m @param {number} yawDeg
 */
export function modelToWorld(m, yawDeg) {
  const r = (yawDeg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return v3((m.x * c + m.z * s) / K, m.y / K, (m.x * s - m.z * c) / K);
}

/** Del mundo (bloques) al modelo (px). @param {Vector3} w @param {number} yawDeg */
export function worldToModel(w, yawDeg) {
  const r = (yawDeg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return v3((w.x * c + w.z * s) * K, w.y * K, (w.x * s - w.z * c) * K);
}

/** Dirección horizontal a la que mira un giro (grados). @param {number} yawDeg */
export function yawDir(yawDeg) {
  const r = (yawDeg * Math.PI) / 180;
  return v3(-Math.sin(r), 0, Math.cos(r));
}
