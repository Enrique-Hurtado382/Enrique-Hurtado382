// Sonido: motor con síntesis granular a partir de las grabaciones reales
// (cada fragmento se elige según las RPM del motor del juego), motor
// eléctrico sintetizado, neumáticos, viento, agua, choques, cristales,
// rozaduras, intermitentes y claxon.
import { curve, clamp, smoothstep } from '../physics/util.js';

function noiseBuffer(ctx, seconds = 2, pink = false) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (!pink) d[i] = w;
    else {
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  }
  return buf;
}

const HANN = (() => {
  const n = 64;
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.sin((Math.PI * i) / (n - 1)) ** 2;
  return a;
})();

// ---------------- motor con las grabaciones reales ----------------
// Cada capa (ralentí, con carga, sin carga) reproduce tramos LARGOS de la
// grabación. Mientras suena, se ajusta la velocidad de reproducción para que
// las RPM grabadas en ese instante coincidan con las del motor del juego.
// Si hace falta cambiar demasiado la velocidad, o se acaba el tramo, salta al
// punto de la grabación con RPM más parecidas con un fundido cruzado.
// Así se oye el timbre original del coche, no trocitos sintéticos.
const XF = 0.14; // fundido cruzado (s)

export class SampleEngine {
  constructor(ctx, out, buffer, meta, spec) {
    this.ctx = ctx;
    this.buffer = buffer;
    this.spec = spec;
    this.out = out;
    this.map = curve(spec.audio.rpmMap);
    this.hop = meta.hop;
    const pools = { on: [], off: [], idle: [] };
    for (const s of meta.segments) {
      if (s.kind === 'start') {
        this.start = s;
        continue;
      }
      s.end = s.t0 + s.dur;
      const room = Math.min(0.6, s.dur * 0.45);
      for (let i = 0; i < s.rpm.length; i++) {
        const t = s.t0 + i * meta.hop;
        if (t - s.t0 < 0.04 || s.end - t < room) continue;
        pools[s.kind].push({ t, rpm: s.rpm[i], seg: s });
      }
    }
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(out);
    this.layers = {};
    for (const k of ['idle', 'on', 'off']) {
      const p = pools[k];
      p.sort((a, b) => a.rpm - b.rpm);
      const bus = ctx.createGain();
      bus.gain.value = 0;
      let node = bus;
      let filter = null;
      if (k === 'off') {
        filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 3200;
        filter.Q.value = 0.4;
        bus.connect(filter);
        node = filter;
      }
      node.connect(this.master);
      const rmsAll = [];
      for (const s of meta.segments) if (s.kind === k) for (const r of s.rms) rmsAll.push(r);
      rmsAll.sort((a, b) => a - b);
      this.layers[k] = {
        kind: k, pool: p, bus, filter, voice: null,
        min: p.length ? p[0].rpm : 0, max: p.length ? p[p.length - 1].rpm : 0,
        ref: rmsAll.length ? rmsAll[Math.floor(rmsAll.length * 0.6)] : 0.05,
        w: 0,
      };
    }
    this.startEnds = 0;
    this.idleRpm = this.map(spec.powertrain.units[0].engine.idle);
  }

  // RPM / volumen grabados en un instante de un tramo
  rec(seg, t, field = 'rpm') {
    const arr = seg[field];
    const f = (t - seg.t0) / this.hop;
    const i = Math.max(0, Math.min(arr.length - 2, Math.floor(f)));
    const u = Math.max(0, Math.min(1, f - i));
    return arr[i] * (1 - u) + arr[i + 1] * u;
  }

  pick(L, target) {
    const p = L.pool;
    if (!p.length) return null;
    let lo = 0, hi = p.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (p[m].rpm < target) lo = m;
      else hi = m;
    }
    const i = Math.abs(p[lo].rpm - target) < Math.abs(p[hi].rpm - target) ? lo : hi;
    // entre los puntos con casi las mismas RPM, uno al azar (evita repetir siempre el mismo)
    let a = i, b = i;
    while (a > 0 && Math.abs(p[a - 1].rpm - p[i].rpm) / p[i].rpm < 0.025) a--;
    while (b < p.length - 1 && Math.abs(p[b + 1].rpm - p[i].rpm) / p[i].rpm < 0.025) b++;
    return p[a + Math.floor(Math.random() * (b - a + 1))];
  }

  startVoice(L, g, now, level) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level, now + XF);
    src.connect(gain).connect(L.bus);
    src.start(now, g.t, g.seg.end - g.t);
    return { src, gain, seg: g.seg, pos: g.t, born: now, level };
  }

  stopVoice(v, now) {
    if (!v) return;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(v.gain.gain.value, now);
    v.gain.gain.linearRampToValueAtTime(0, now + XF);
    try {
      v.src.stop(now + XF + 0.03);
    } catch (e) {
      /* ya parada */
    }
  }

  layer(L, target, weight, now, dt, pitchMul) {
    if (weight < 0.01 || !L.pool.length) {
      if (L.voice && L.w > 0) L.bus.gain.setTargetAtTime(0, now, 0.05);
      L.w = 0;
      if (L.voice && now - (L.idleSince ?? now) > 0.6) {
        this.stopVoice(L.voice, now);
        L.voice = null;
      }
      L.idleSince = L.idleSince ?? now;
      return;
    }
    L.idleSince = undefined;
    let v = L.voice;
    // destino dentro de lo grabado (fuera de rango se estira la velocidad)
    const clampT = Math.max(L.min * 0.98, Math.min(L.max * 1.02, target));
    let recRpm = v ? this.rec(v.seg, v.pos) : 0;
    const need =
      !v ||
      v.pos > v.seg.end - XF - 0.05 ||
      Math.abs(Math.log(clampT / recRpm)) > 0.16;
    if (need) {
      const g = this.pick(L, clampT);
      if (!g) return;
      const lvl = this.levelAt(L, g.seg, g.t);
      const nv = this.startVoice(L, g, now, lvl);
      this.stopVoice(v, now);
      L.voice = v = nv;
      recRpm = g.rpm;
    }
    const rate = clamp((target / recRpm) * pitchMul, 0.45, 2.3);
    v.src.playbackRate.setTargetAtTime(rate, now, 0.015);
    v.pos += rate * dt;
    if (now > v.born + XF + 0.01) v.gain.gain.setTargetAtTime(this.levelAt(L, v.seg, v.pos), now, 0.08);
    L.bus.gain.setTargetAtTime(weight, now, 0.04);
    L.w = weight;
  }

  // compensa subidas y bajadas de volumen de la grabación (cámara que se mueve…)
  levelAt(L, seg, t) {
    const r = Math.max(0.003, this.rec(seg, t, 'rms'));
    return clamp(Math.pow(L.ref / r, 0.6), 0.55, 2.0);
  }

  playStart(now = this.ctx.currentTime) {
    if (!this.start) return 0;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    const g = this.ctx.createGain();
    g.gain.value = 0.95 * (this.spec.audio.gain || 1);
    src.connect(g).connect(this.out);
    src.start(now, this.start.t0, this.start.dur);
    this.startEnds = now + this.start.dur;
    this.startSrc = src;
    this.startGain = g;
    return this.start.dur;
  }

  stopStart(now = this.ctx.currentTime) {
    if (this.startSrc) {
      this.startGain.gain.setTargetAtTime(0, now, 0.05);
      this.startSrc.stop(now + 0.3);
      this.startSrc = null;
    }
  }

  update(rpm, load, running, pitchMul, volume, now = this.ctx.currentTime, dt = 1 / 60) {
    dt = Math.min(dt, 0.1);
    const target = Math.max(250, this.map(rpm));
    // el ralentí entra cuando el sonido de arranque grabado está terminando
    const startFade = this.startEnds ? smoothstep(this.startEnds - 1.2, this.startEnds - 0.2, now) : 1;
    const want = running ? volume * startFade * (this.spec.audio.gain || 1) : 0;
    this.master.gain.setTargetAtTime(want, now, running ? 0.06 : 0.15);
    const L = this.layers;
    if (!running) {
      for (const k in L) this.layer(L[k], target, 0, now, dt, pitchMul);
      return;
    }
    const wIdle = L.idle.pool.length ? (1 - smoothstep(this.idleRpm * 1.08, this.idleRpm * 1.55, target)) * (1 - smoothstep(0.3, 0.65, load)) : 0;
    const offOk = L.off.pool.length && target > L.off.min * 0.7 && target < L.off.max * 1.5;
    const l = clamp(load, 0, 1);
    // con carga / sin carga (si no hay grabación sin carga a esas RPM, se usa la de
    // carga más apagada)
    let wOn = (1 - wIdle) * (offOk ? Math.sqrt(clamp(0.1 + l * 1.1, 0, 1)) : 1);
    const wOff = offOk ? (1 - wIdle) * Math.sqrt(clamp(1 - l * 1.15, 0, 1)) : 0;
    if (!offOk) wOn *= 0.55 + 0.45 * l;
    if (L.off.filter) L.off.filter.frequency.setTargetAtTime(3200, now, 0.1);
    this.layer(L.idle, target, wIdle, now, dt, pitchMul);
    this.layer(L.on, target, wOn, now, dt, pitchMul);
    this.layer(L.off, target, wOff, now, dt, pitchMul);
  }
}

// ---------------- motor eléctrico ----------------
class ElectricMotor {
  constructor(ctx, out, noise) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(out);
    this.oscs = [];
    for (const [k, type, g] of [[1, 'sine', 0.5], [2.02, 'triangle', 0.22], [3.97, 'sine', 0.12], [6.1, 'sine', 0.05]]) {
      const o = ctx.createOscillator();
      o.type = type;
      const gg = ctx.createGain();
      gg.gain.value = g;
      o.connect(gg).connect(this.out);
      o.start();
      this.oscs.push({ o, k });
    }
    // silbido del inversor + soplido
    this.hiss = ctx.createBufferSource();
    this.hiss.buffer = noise;
    this.hiss.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 6000;
    bp.Q.value = 3;
    this.hissGain = ctx.createGain();
    this.hissGain.gain.value = 0;
    this.hiss.connect(bp).connect(this.hissGain).connect(out);
    this.hiss.start();
    this.bp = bp;
  }
  update(motorRpm, load, speed, pitchMul, volume) {
    const now = this.ctx.currentTime;
    const f = (motorRpm / 60) * 0.9 * pitchMul + 30;
    for (const { o, k } of this.oscs) o.frequency.setTargetAtTime(Math.min(9000, f * k), now, 0.03);
    const v = volume * (0.04 + 0.22 * clamp(load, 0, 1)) * smoothstep(0, 6, speed + load * 6);
    this.out.gain.setTargetAtTime(v, now, 0.05);
    this.hissGain.gain.setTargetAtTime(volume * 0.02 * clamp(load, 0, 1), now, 0.05);
    this.bp.frequency.setTargetAtTime(5000 + motorRpm * 0.15, now, 0.1);
  }
}

// ---------------- sonido continuo por ruido filtrado ----------------
class NoiseLoop {
  constructor(ctx, out, buffer, type, freq, Q) {
    this.ctx = ctx;
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.playbackRate.value = 0.8 + Math.random() * 0.4;
    this.f = ctx.createBiquadFilter();
    this.f.type = type;
    this.f.frequency.value = freq;
    this.f.Q.value = Q;
    this.g = ctx.createGain();
    this.g.gain.value = 0;
    this.src.connect(this.f).connect(this.g).connect(out);
    this.src.start(0, Math.random() * buffer.duration);
  }
  set(gain, freq, rate) {
    const now = this.ctx.currentTime;
    this.g.gain.setTargetAtTime(gain, now, 0.06);
    if (freq) this.f.frequency.setTargetAtTime(freq, now, 0.06);
    if (rate) this.src.playbackRate.setTargetAtTime(rate, now, 0.1);
  }
}

export class Audio {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.ready = false;
    this.buffers = {};
    this.meta = {};
    this.engine = null;
    this.tick = 0;
  }

  // se crea tras un gesto del usuario
  async init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.slow = ctx.createBiquadFilter();
    this.slow.type = 'lowpass';
    this.slow.frequency.value = 20000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    this.master.connect(this.slow).connect(comp).connect(ctx.destination);
    // interior: filtro "cabina"
    this.cabin = ctx.createBiquadFilter();
    this.cabin.type = 'lowpass';
    this.cabin.frequency.value = 20000;
    this.cabin.connect(this.master);
    this.white = noiseBuffer(ctx, 2, false);
    this.pink = noiseBuffer(ctx, 3, true);
    this.roll = new NoiseLoop(ctx, this.cabin, this.pink, 'bandpass', 500, 0.7);
    this.gravel = new NoiseLoop(ctx, this.cabin, this.white, 'bandpass', 2200, 0.9);
    this.squeal = new NoiseLoop(ctx, this.cabin, this.white, 'bandpass', 900, 9);
    this.squeal2 = new NoiseLoop(ctx, this.cabin, this.white, 'bandpass', 1650, 12);
    this.wind = new NoiseLoop(ctx, this.cabin, this.pink, 'bandpass', 700, 0.4);
    this.water = new NoiseLoop(ctx, this.cabin, this.white, 'bandpass', 1300, 0.8);
    this.scrape = new NoiseLoop(ctx, this.master, this.white, 'bandpass', 2600, 2.5);
    this.whine = ctx.createOscillator();
    this.whine.type = 'sine';
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.whine.connect(this.whineGain).connect(this.cabin);
    this.whine.start();
    this.ready = true;
    // OJO: no esperar a ctx.resume() aquí: el navegador sólo deja arrancar el
    // audio después de un toque/clic, y esperar bloquearía la carga del juego.
  }

  // llamar desde un gesto del usuario (botón Empezar, primer toque…)
  unlock() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  async loadCar(spec) {
    if (!this.ctx || spec.audio.kind !== 'samples') return;
    const name = spec.audio.file;
    if (!this.buffers[name]) {
      const [buf, meta] = await Promise.all([
        fetch(`audio/${name}.mp3`).then((r) => r.arrayBuffer()).then((a) => this.ctx.decodeAudioData(a)),
        fetch(`audio/${name}.json`).then((r) => r.json()),
      ]);
      this.buffers[name] = buf;
      this.meta[name] = meta;
    }
  }

  setCar(spec) {
    if (!this.ctx) return;
    if (this.engine) {
      const old = this.engine;
      old.stopStart?.();
      (old.master || old.out).gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      setTimeout(() => {
        (old.master || old.out).disconnect();
        old.oscs?.forEach((o) => o.o.stop());
        old.hiss?.stop();
      }, 400);
    }
    this.spec = spec;
    if (spec.audio.kind === 'samples' && this.buffers[spec.audio.file]) this.engine = new SampleEngine(this.ctx, this.cabin, this.buffers[spec.audio.file], this.meta[spec.audio.file], spec);
    else if (spec.audio.kind === 'electric') this.engine = new ElectricMotor(this.ctx, this.cabin, this.white);
    else this.engine = null;
    this.hornNodes = null;
  }

  engineStart() {
    if (this.engine && this.engine.playStart) return this.engine.playStart();
    if (this.ctx && this.spec?.audio.kind === 'electric') this.chime();
    return 0;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  // estado por cuadro
  update(dt, st) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const ts = st.timeScale;
    const pitchMul = clamp(Math.pow(ts, 0.35), 0.35, 1);
    this.slow.frequency.setTargetAtTime(ts < 0.99 ? 600 + 14000 * ts * ts : 20000, now, 0.1);
    this.cabin.frequency.setTargetAtTime(st.inside ? 3200 : 20000, now, 0.1);
    const v = st.vehicle;
    const spec = v.spec;
    const eng = v.engine;
    if (this.engine) {
      if (spec.audio.kind === 'samples') {
        if (this.engine.startSrc && !eng.starting && !eng.running) this.engine.stopStart();
        this.engine.update(eng.rpm, eng.load, eng.running, pitchMul, 0.9, this.ctx.currentTime, dt);
      } else this.engine.update(eng.rpm, Math.abs(eng.torqueOut) / eng.maxTorque, Math.abs(v.speedFwd), pitchMul, eng.running ? 1 : 0);
    }
    // sobrealimentador (Eleanor)
    if (spec.audio.supercharger) {
      this.whine.frequency.setTargetAtTime((eng.rpm / 6) * pitchMul, now, 0.03);
      this.whineGain.gain.setTargetAtTime(eng.running ? spec.audio.supercharger * eng.load * clamp(eng.rpm / 6000, 0, 1) : 0, now, 0.05);
    } else this.whineGain.gain.setTargetAtTime(0, now, 0.1);
    // petardeos al soltar el acelerador a altas vueltas (Huracán)
    if (spec.audio.crackle && eng.running) {
      if (this.prevLoad > 0.6 && eng.load < 0.2 && eng.rpm > 4200) this.crackleUntil = now + 0.7 + Math.random() * 0.5;
      if (this.crackleUntil > now && Math.random() < dt * 22) this.pop(0.25 + Math.random() * 0.4);
    }
    this.prevLoad = eng.load;
    // neumáticos y entorno
    const speed = v.body.speed();
    let skid = 0, soft = 0, roll = 0, waterW = 0, freq = 900;
    let surfaceSoft = 0;
    for (const w of v.wheels) {
      if (!w.contact || w.broken) continue;
      const sur = w.surface;
      const slip = w.slipSpeed || 0;
      roll += Math.min(1, Math.abs(w.vx || 0) / 30) * 0.25;
      if (sur <= 1 || sur === 6) skid = Math.max(skid, clamp((slip - 1.2) / 8, 0, 1) * clamp(w.Fz / w.load0, 0.2, 1.5));
      else {
        soft = Math.max(soft, clamp((Math.abs(w.vx || 0) + slip * 0.7) / 25, 0, 1));
        surfaceSoft = sur;
      }
      if (w.inWater > 0) waterW = Math.max(waterW, clamp((Math.abs(w.vx || 0) + slip) / 12, 0, 1) * clamp(w.inWater * 5, 0, 1));
      freq = 750 + slip * 25;
    }
    const sk = skid * 0.22 * (st.paused ? 0 : 1);
    this.squeal.set(sk, freq * pitchMul, 0.9 + skid * 0.2);
    this.squeal2.set(sk * 0.5, freq * 1.85 * pitchMul, 1);
    this.roll.set(roll * 0.25, 300 + speed * 12 * pitchMul, 0.7 + speed * 0.01);
    this.gravel.set(soft * (surfaceSoft === 4 ? 0.12 : surfaceSoft === 5 ? 0.1 : 0.22), (surfaceSoft === 4 ? 4000 : surfaceSoft === 5 ? 500 : 2200) * pitchMul, 1);
    this.wind.set(clamp(((speed - 8) / 60) ** 2, 0, 1) * 0.35, 500 + speed * 10, 1);
    this.water.set(waterW * 0.4 + (st.inWater ? 0.04 : 0), 1100 * pitchMul, 1);
    this.scrape.set(clamp(st.scrape, 0, 1) * 0.35, 1800 + st.scrapeSpeed * 60, 1);
    // intermitentes
    if (st.blinkTick) this.click();
    // claxon
    this.hornUpdate(st.horn, spec);
  }

  // ---------- sonidos puntuales ----------
  env(node, when, a, peak, decay) {
    node.gain.setValueAtTime(0, when);
    node.gain.linearRampToValueAtTime(peak, when + a);
    node.gain.exponentialRampToValueAtTime(0.0001, when + a + decay);
  }

  noiseHit(when, gain, f, Q, decay, type = 'bandpass', out = this.master) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.white;
    s.playbackRate.value = 0.7 + Math.random() * 0.6;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = Q;
    const g = ctx.createGain();
    this.env(g, when, 0.002, gain, decay);
    s.connect(fl).connect(g).connect(out);
    s.start(when, Math.random() * 1.5);
    s.stop(when + decay + 0.05);
  }

  tone(when, gain, f0, f1, decay, type = 'sine', out = this.master) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, when);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + decay);
    const g = ctx.createGain();
    this.env(g, when, 0.003, gain, decay);
    o.connect(g).connect(out);
    o.start(when);
    o.stop(when + decay + 0.05);
  }

  // choque metálico: golpe grave + chapa (resonancias inarmónicas) + traqueteo
  crash(intensity, dist = 0, slow = 1) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const att = 1 / (1 + dist / 12);
    const I = clamp(intensity, 0, 1) * att;
    if (I < 0.02) return;
    const sl = clamp(slow, 0.3, 1);
    this.tone(now, 0.9 * I, 110 * sl, 38 * sl, 0.25 / sl);
    this.noiseHit(now, 0.7 * I, 180 * sl, 0.8, 0.18 / sl, 'lowpass');
    const modes = [310, 790, 1330, 2210, 3480, 5100];
    for (const f of modes) {
      const ff = f * (0.85 + Math.random() * 0.3) * sl;
      this.noiseHit(now + Math.random() * 0.02, (0.25 + Math.random() * 0.25) * I, ff, 18 + Math.random() * 20, (0.12 + Math.random() * 0.45 * I) / sl);
    }
    const rattles = Math.round(3 + I * 10);
    for (let i = 0; i < rattles; i++) this.noiseHit(now + 0.03 + Math.random() * 0.35 / sl, 0.12 * I * Math.random(), (1500 + Math.random() * 4000) * sl, 6, 0.04);
  }

  glass(intensity = 1, dist = 0, slow = 1) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const I = clamp(intensity, 0, 1) / (1 + dist / 12);
    const sl = clamp(slow, 0.3, 1);
    this.noiseHit(now, 0.5 * I, 5000 * sl, 0.7, 0.25 / sl, 'highpass');
    for (let i = 0; i < 26; i++) this.tone(now + (Math.random() * 0.5) / sl, 0.05 * I * Math.random(), (3000 + Math.random() * 6000) * sl, (2500 + Math.random() * 5000) * sl, 0.05 + Math.random() * 0.12);
  }

  thump(intensity, slow = 1) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const I = clamp(intensity, 0, 1);
    this.tone(now, 0.5 * I, 75 * slow, 45 * slow, 0.16);
    this.noiseHit(now, 0.2 * I, 300 * slow, 1, 0.08, 'lowpass');
  }

  splash(intensity, dist = 0) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const I = clamp(intensity, 0, 1) / (1 + dist / 15);
    this.noiseHit(now, 0.6 * I, 900, 0.6, 0.6, 'bandpass');
    this.noiseHit(now + 0.05, 0.4 * I, 2500, 0.5, 0.9, 'bandpass');
    this.tone(now, 0.3 * I, 120, 50, 0.3);
  }

  pop(I) {
    this.pops = (this.pops || 0) + 1;
    const now = this.ctx.currentTime;
    this.noiseHit(now, 0.5 * I, 700 + Math.random() * 600, 1.2, 0.04 + Math.random() * 0.04, 'bandpass', this.cabin);
    this.tone(now, 0.25 * I, 140, 60, 0.05, 'sine', this.cabin);
  }

  click() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    this.noiseHit(now, 0.1, 3000, 4, 0.015, 'bandpass', this.master);
    this.tone(now, 0.05, 1900, 1500, 0.02, 'square', this.master);
  }

  chime() {
    const now = this.ctx.currentTime;
    this.tone(now, 0.12, 880, 880, 0.35);
    this.tone(now + 0.12, 0.1, 1320, 1320, 0.45);
  }

  hornUpdate(on, spec) {
    const ctx = this.ctx;
    if (on && !this.hornNodes) {
      const g = ctx.createGain();
      g.gain.value = 0;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2200;
      const os = spec.audio.horn.map((f) => {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = f;
        o.connect(lp);
        o.start();
        return o;
      });
      lp.connect(g).connect(this.master);
      g.gain.setTargetAtTime(0.12, ctx.currentTime, 0.01);
      this.hornNodes = { g, os };
    } else if (!on && this.hornNodes) {
      const h = this.hornNodes;
      h.g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      setTimeout(() => h.os.forEach((o) => o.stop()), 200);
      this.hornNodes = null;
    }
  }
}
