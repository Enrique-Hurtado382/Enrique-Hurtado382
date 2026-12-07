// Mini-intérprete de Molang (el subconjunto que usan las animaciones
// generadas) para probarlas y para la vista previa. Traduce a JavaScript.

const cache = new Map();

/**
 * Compila una expresión (o una lista de sentencias, como las del pre_animation
 * y las stop expressions) a una función (V, Q) → número.
 * @param {string|number} expr
 */
export function compile(expr) {
  if (typeof expr === 'number') return () => expr;
  if (cache.has(expr)) return cache.get(expr);
  let js = expr
    .replace(/\bmath\./g, 'M.')
    .replace(/\b(?:variable|v)\./g, 'V.')
    .replace(/\b(?:temp|t)\./g, 'T.')
    .replace(/\b(?:query|q)\./g, 'Q.');
  // Una asignación suelta o varias sentencias: se ejecutan tal cual.
  const statements = /;\s*$/.test(js.trim()) || /(^|[^=!<>])=([^=]|$)/.test(js);
  if (!/\breturn\b/.test(js) && !statements) js = `return (${js});`;
  // eslint-disable-next-line no-new-func
  const fn = new Function('M', 'V', 'T', 'Q', js);
  const run = (V, Q = {}) => {
    // Como en Molang: una variable sin valor vale 0 y las comparaciones guardan 1/0.
    const VV = new Proxy(V, {
      get: (o, k) => (k in o ? o[k] : 0),
      set: (o, k, v) => {
        o[k] = typeof v === 'boolean' ? (v ? 1 : 0) : v;
        return true;
      },
    });
    const r = fn(MATH, VV, {}, Q);
    return typeof r === 'boolean' ? (r ? 1 : 0) : r;
  };
  cache.set(expr, run);
  return run;
}

const D = Math.PI / 180;
export const MATH = {
  sin: (x) => Math.sin(x * D),
  cos: (x) => Math.cos(x * D),
  clamp: (x, a, b) => Math.min(b, Math.max(a, x)),
  max: Math.max,
  min: Math.min,
  abs: Math.abs,
  sqrt: Math.sqrt,
  mod: (a, b) => a % b,
};

/** Evalúa un canal (número, expresión o [x,y,z]). */
export function evalChannel(ch, V, Q) {
  if (Array.isArray(ch)) return ch.map((c) => compile(c)(V, Q));
  return compile(ch)(V, Q);
}
