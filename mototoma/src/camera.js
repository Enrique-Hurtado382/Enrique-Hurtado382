// Cámara y grabación con las APIs web (funcionan dentro de la app de Android).

const MIMES_CON_AUDIO = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];
const MIMES_SIN_AUDIO = [
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export function elegirMime(conAudio) {
  if (typeof MediaRecorder === 'undefined') return null;
  const lista = conAudio ? MIMES_CON_AUDIO : MIMES_SIN_AUDIO;
  return lista.find((m) => {
    try {
      return MediaRecorder.isTypeSupported(m);
    } catch {
      return false;
    }
  }) || '';
}

export function extension(mime) {
  return mime && mime.includes('mp4') ? 'mp4' : 'webm';
}

/** Calidades que se pueden pedir. Cada móvil decide la máxima que da a la app. */
export const CALIDADES = {
  '2160': { nombre: '4K', w: 3840, h: 2160 },
  '1440': { nombre: '2K', w: 2560, h: 1440 },
  '1080': { nombre: '1080p', w: 1920, h: 1080 },
  '720': { nombre: '720p', w: 1280, h: 720 },
};

export function nombreResolucion(w, h) {
  const m = Math.min(w || 0, h || 0);
  if (m >= 2100) return '4K';
  if (m >= 1400) return '2K';
  if (m >= 1000) return '1080p';
  return m ? `${m}p` : '—';
}

/** Bits por segundo según resolución y fps (4K30 ≈ 50 Mb/s, 1080p30 ≈ 12 Mb/s). */
export function bitrate(w, h, fps) {
  const b = Math.round((w || 1920) * (h || 1080) * (fps || 30) * 0.2);
  return Math.max(6_000_000, Math.min(60_000_000, b));
}

/** fps que se piden para una toma: el ajuste manda; en automático, lo que pida la toma. */
export function fpsDeseado(toma, ajuste = 'auto') {
  if (String(ajuste) === '60') return 60;
  if (String(ajuste) === '30') return 30;
  return toma?.fps || 30;
}

function es169(w, h) {
  const r = Math.max(w, h) / Math.min(w, h);
  return Math.abs(r - 16 / 9) < 0.08;
}

export class Camara {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.deviceId = null;
    this.lentes = [];
    this.conAudio = false;
    this.linternaOn = false;
  }

  async iniciar({ calidad = '1080', fps = 30, deviceId = null } = {}) {
    this.detener();
    const c = CALIDADES[calidad] || CALIDADES['1080'];
    const [W, H] = [c.w, c.h];
    const video = (w, h) => ({
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
      width: { ideal: w },
      height: { ideal: h },
      frameRate: { ideal: fps },
    });
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: video(W, H), audio });
      this.conAudio = true;
    } catch (e) {
      if (e && (e.name === 'NotAllowedError' || e.name === 'NotFoundError' || e.name === 'NotReadableError')) {
        // quizá solo falla el micrófono
        stream = await navigator.mediaDevices.getUserMedia({ video: video(W, H), audio: false });
        this.conAudio = false;
      } else {
        throw e;
      }
    }

    // Algunos móviles devuelven 4:3 si piden 16:9 en vertical: prueba al revés.
    const s = stream.getVideoTracks()[0]?.getSettings?.() || {};
    if (s.width && s.height && !es169(s.width, s.height)) {
      try {
        await stream.getVideoTracks()[0].applyConstraints(video(H, W));
      } catch {
        /* se queda como está */
      }
    }

    this.stream = stream;
    this.deviceId = stream.getVideoTracks()[0]?.getSettings?.().deviceId || deviceId;
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.setAttribute('playsinline', '');
    await this.video.play().catch(() => {});
    await this.listarLentes();
    return this.info();
  }

  async listarLentes() {
    try {
      const todos = await navigator.mediaDevices.enumerateDevices();
      const camaras = todos.filter((d) => d.kind === 'videoinput');
      const traseras = camaras.filter((d) => /back|rear|trasera|environment/i.test(d.label));
      this.lentes = traseras.length ? traseras : camaras;
    } catch {
      this.lentes = [];
    }
    return this.lentes;
  }

  /** Cambia a la siguiente cámara trasera (gran angular, tele…). */
  async siguienteLente(opciones) {
    if (this.lentes.length < 2) return null;
    const i = this.lentes.findIndex((l) => l.deviceId === this.deviceId);
    const sig = this.lentes[(i + 1) % this.lentes.length];
    return this.iniciar({ ...opciones, deviceId: sig.deviceId });
  }

  info() {
    const t = this.stream?.getVideoTracks()[0];
    const s = t?.getSettings?.() || {};
    const c = t?.getCapabilities?.() || {};
    return {
      ancho: s.width || this.video.videoWidth,
      alto: s.height || this.video.videoHeight,
      fps: s.frameRate ? Math.round(s.frameRate) : null,
      linterna: !!c.torch,
      zoom: c.zoom ? { min: c.zoom.min, max: c.zoom.max, paso: c.zoom.step || 0.1, actual: s.zoom || c.zoom.min } : null,
      lentes: this.lentes.length,
      audio: this.conAudio,
    };
  }

  async linterna(on) {
    const t = this.stream?.getVideoTracks()[0];
    if (!t) return false;
    try {
      await t.applyConstraints({ advanced: [{ torch: on }] });
      this.linternaOn = on;
      return true;
    } catch {
      return false;
    }
  }

  async zoom(valor) {
    const t = this.stream?.getVideoTracks()[0];
    if (!t) return;
    try {
      await t.applyConstraints({ advanced: [{ zoom: valor }] });
    } catch {
      /* sin zoom */
    }
  }

  detener() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }
}

export class Grabadora {
  constructor(stream) {
    this.stream = stream;
    const conAudio = stream.getAudioTracks().length > 0;
    this.mime = elegirMime(conAudio);
    const s = stream.getVideoTracks()[0]?.getSettings?.() || {};
    this.bits = bitrate(s.width, s.height, s.frameRate);
    this.trozos = [];
    this.rec = null;
    this.inicio = 0;
    this.error = null;
  }

  iniciar() {
    const op = { videoBitsPerSecond: this.bits, audioBitsPerSecond: 160_000 };
    if (this.mime) op.mimeType = this.mime;
    this.rec = new MediaRecorder(this.stream, op);
    this.mime = this.rec.mimeType || this.mime || 'video/webm';
    this.trozos = [];
    this.rec.ondataavailable = (e) => {
      if (e.data && e.data.size) this.trozos.push(e.data);
    };
    this.rec.onerror = (e) => {
      this.error = e?.error || e;
    };
    this.rec.start(1000);
    this.inicio = performance.now();
  }

  get segundos() {
    return this.rec ? (performance.now() - this.inicio) / 1000 : 0;
  }

  detener() {
    return new Promise((resolve) => {
      if (!this.rec || this.rec.state === 'inactive') {
        resolve(null);
        return;
      }
      const segundos = this.segundos;
      this.rec.onstop = () => {
        const tipo = this.mime.split(';')[0] || 'video/webm';
        const blob = new Blob(this.trozos, { type: tipo });
        resolve({ blob, mime: tipo, ext: extension(tipo), segundos, error: this.error });
      };
      this.rec.stop();
    });
  }
}

/**
 * Comprueba qué calidades da la cámara trasera a la app.
 * Devuelve { maximo: {ancho, alto, fps}, pruebas: [{calidad, fpsPedidos, ancho, alto, fps}] }.
 */
export async function comprobarCamara() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  const track = stream.getVideoTracks()[0];
  try {
    const cap = track.getCapabilities?.() || {};
    const maximo = { ancho: cap.width?.max || null, alto: cap.height?.max || null, fps: cap.frameRate?.max ? Math.round(cap.frameRate.max) : null };
    const pruebas = [];
    for (const calidad of ['2160', '1440', '1080']) {
      for (const fps of [60, 30]) {
        const c = CALIDADES[calidad];
        try {
          await track.applyConstraints({ width: { ideal: c.w }, height: { ideal: c.h }, frameRate: { ideal: fps } });
          const s = track.getSettings();
          pruebas.push({ calidad, fpsPedidos: fps, ancho: s.width, alto: s.height, fps: s.frameRate ? Math.round(s.frameRate) : null });
        } catch {
          pruebas.push({ calidad, fpsPedidos: fps, ancho: null, alto: null, fps: null });
        }
      }
    }
    return { maximo, pruebas };
  } finally {
    for (const t of stream.getTracks()) t.stop();
  }
}
