// Texturas generadas por código (sin descargas): dibujo del neumático,
// rejillas, fibra de carbono, formas de luces LED y esferas de reloj.
import * as THREE from 'three';

const cache = new Map();

function canvas(w, h) {
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) return null;
  c.width = w;
  c.height = h;
  return c;
}

function tex(c, opts = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// Altura → mapa de normales
function heightToNormal(h, w, hh, strength) {
  const c = canvas(w, hh);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, hh);
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < w; x++) {
      const l = h[y * w + ((x - 1 + w) % w)], r = h[y * w + ((x + 1) % w)];
      const u = h[((y - 1 + hh) % hh) * w + x], d = h[((y + 1) % hh) * w + x];
      let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const o = (y * w + x) * 4;
      img.data[o] = ((nx / len) * 0.5 + 0.5) * 255;
      img.data[o + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      img.data[o + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Dibujo de la banda de rodadura (u: alrededor, v: a lo ancho)
export function treadNormal(style = 'sport') {
  const key = 'tread' + style;
  if (cache.has(key)) return cache.get(key);
  const w = 512, h = 128;
  const H = new Float32Array(w * h).fill(1);
  const grooves = style === 'sport' ? [0.18, 0.42, 0.62, 0.84] : [0.25, 0.5, 0.75];
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      let hgt = 1;
      for (const g of grooves) if (Math.abs(v - g) < 0.028) hgt = 0;
      // ranuras laterales en los hombros
      const lug = (u * 64 + (v < 0.5 ? 0 : 0.5)) % 1;
      if ((v < 0.16 || v > 0.86) && lug < 0.22) hgt = Math.min(hgt, 0.15);
      // laminillas finas en el centro
      if (v > 0.45 && v < 0.6 && ((u * 96 + v * 3) % 1) < 0.08) hgt = Math.min(hgt, 0.5);
      H[y * w + x] = hgt;
    }
  }
  const c = heightToNormal(H, w, h, 2.2);
  const t = c ? tex(c, { linear: true }) : null;
  cache.set(key, t);
  return t;
}

export function honeycomb(color = '#0a0a0a', bg = '#000000', cell = 16) {
  const key = 'hc' + color + cell;
  if (cache.has(key)) return cache.get(key);
  const c = canvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  const r = cell;
  const hh = Math.sqrt(3) * r;
  for (let y = -1; y < 256 / hh + 1; y++)
    for (let x = -1; x < 256 / (1.5 * r) + 1; x++) {
      const cx = x * 1.5 * r, cy = y * hh + (x % 2 ? hh / 2 : 0);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ctx.lineTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
      }
      ctx.closePath();
      ctx.stroke();
    }
  const t = tex(c);
  cache.set(key, t);
  return t;
}

export function carbon() {
  if (cache.has('carbon')) return cache.get('carbon');
  const c = canvas(128, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const odd = (x + y) % 2;
      const g = ctx.createLinearGradient(x * 8, y * 8, x * 8 + (odd ? 8 : 0), y * 8 + (odd ? 0 : 8));
      g.addColorStop(0, '#1b1b1d');
      g.addColorStop(0.5, '#3a3b3f');
      g.addColorStop(1, '#141415');
      ctx.fillStyle = g;
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
  const t = tex(c);
  t.repeat.set(6, 6);
  cache.set('carbon', t);
  return t;
}

// Formas de luz (máscara de emisión): blanco = encendido
export function lightShape(kind) {
  const key = 'light' + kind;
  if (cache.has(key)) return cache.get(key);
  const c = canvas(256, 64);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  ctx.lineCap = 'round';
  if (kind === 'Y') {
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(18, 32); ctx.lineTo(150, 32);
    ctx.moveTo(150, 32); ctx.lineTo(220, 10);
    ctx.moveTo(150, 32); ctx.lineTo(220, 54);
    ctx.stroke();
  } else if (kind === 'Ytail') {
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(10, 32); ctx.lineTo(120, 32); ctx.lineTo(170, 10);
    ctx.moveTo(120, 32); ctx.lineTo(170, 54);
    ctx.moveTo(170, 10); ctx.lineTo(246, 10);
    ctx.moveTo(170, 54); ctx.lineTo(246, 54);
    ctx.stroke();
  } else if (kind === 'L') {
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(14, 46); ctx.lineTo(200, 46); ctx.lineTo(240, 16);
    ctx.stroke();
  } else if (kind === 'strip') {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(14, 14); ctx.lineTo(230, 40);
    ctx.stroke();
  } else if (kind === 'bar') {
    ctx.fillRect(6, 10, 244, 44);
  } else {
    ctx.fillRect(0, 0, 256, 64);
  }
  const t = tex(c, { clamp: true });
  cache.set(key, t);
  return t;
}

// Esfera de reloj analógico (velocímetro / cuentarrevoluciones)
export function gaugeFace(max, step, label, red) {
  const key = `gauge${max}${label}`;
  if (cache.has(key)) return cache.get(key);
  const c = canvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0b0b0c';
  ctx.beginPath();
  ctx.arc(128, 128, 126, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ddd';
  ctx.fillStyle = '#eee';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let v = 0; v <= max; v += step / 2) {
    const a = Math.PI * 0.75 + (v / max) * Math.PI * 1.5;
    const major = v % step === 0;
    ctx.lineWidth = major ? 4 : 2;
    if (red && v >= red) ctx.strokeStyle = '#e33';
    else ctx.strokeStyle = '#ddd';
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 110, 128 + Math.sin(a) * 110);
    ctx.lineTo(128 + Math.cos(a) * (major ? 92 : 100), 128 + Math.sin(a) * (major ? 92 : 100));
    ctx.stroke();
    if (major) ctx.fillText(String(label === 'rpm' ? v / 1000 : v), 128 + Math.cos(a) * 74, 128 + Math.sin(a) * 74);
  }
  ctx.font = '16px sans-serif';
  ctx.fillText(label === 'rpm' ? 'RPM x1000' : 'KM/H', 128, 175);
  const t = tex(c, { clamp: true });
  cache.set(key, t);
  return t;
}

export function plate(text = 'CHASIS') {
  const key = 'plate' + text;
  if (cache.has(key)) return cache.get(key);
  const c = canvas(256, 128);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e9e6dc';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 244, 116);
  ctx.fillStyle = '#1b2a4a';
  ctx.font = 'bold 58px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 68);
  const t = tex(c, { clamp: true });
  cache.set(key, t);
  return t;
}

// Pantalla dinámica (Tesla / Huracán): se redibuja desde el coche
export function screen(w = 512, h = 320) {
  const c = canvas(w, h);
  if (!c) return null;
  const t = tex(c, { clamp: true });
  return { canvas: c, ctx: c.getContext('2d'), texture: t };
}

// Grietas de cristal (máscara)
export function cracks() {
  if (cache.has('cracks')) return cache.get('cracks');
  const c = canvas(256, 256);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.2;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    let x = 128, y = 128;
    const a0 = rnd() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 9; s++) {
      const a = a0 + (rnd() - 0.5) * 0.7;
      x += Math.cos(a) * (10 + rnd() * 14);
      y += Math.sin(a) * (10 + rnd() * 14);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let r = 20; r < 120; r += 22 + rnd() * 12) {
    ctx.beginPath();
    for (let k = 0; k <= 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const rr = r + (rnd() - 0.5) * 8;
      ctx.lineTo(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr);
    }
    ctx.stroke();
  }
  const t = tex(c, { clamp: true });
  cache.set('cracks', t);
  return t;
}
