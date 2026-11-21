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

// ---------------- motor por síntesis granular ----------------
class GranularEngine {
  constructor(ctx, out, buffer, meta, spec) {
    this.ctx = ctx;
    this.buffer = buffer;
    this.spec = spec;
    this.map = curve(spec.audio.rpmMap);
    this.pools = { on: [], off: [], idle: [] };
    for (const s of meta.segments) {
      if (s.kind === 'start') {
        this.start = s;
        continue;
      }
      const pool = this.pools[s.kind];
      for (let i = 0; i < s.rpm.length; i++) {
        const t = s.t0 + i * meta.hop;
        if (t - s.t0 < 0.06 || s.t0 + s.dur - t < 0.06) continue;
        pool.push({ t, rpm: s.rpm[i], rms: s.rms[i] || 0.05, seg: s });
      }
    }
    for (const k of Object.keys(this.pools)) {
      const p = this.pools[k];
      p.sorted = [...p].sort((a, b) => a.rpm - b.rpm);
      p.min = p.sorted.length ? p.sorted[0].rpm : 0;
      p.max = p.sorted.length ? p.sorted[p.sorted.length - 1].rpm : 0;
      p.head = null;
      const r = p.map((g) => g.rms).sort((a, b) => a - b);
      p.refRms = r.length ? r[Math.floor(r.length * 0.6)] : 0.05;
    }
    this.onBus = ctx.createGain();
    this.offBus = ctx.createGain();
    this.offFilter = ctx.createBiquadFilter();
    this.offFilter.type = 'lowpass';
    this.offFilter.frequency.value = 2400;
    this.offFilter.Q.value = 0.5;
    this.offBus.connect(this.offFilter);
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.onBus.connect(this.master);
    this.offFilter.connect(this.master);
    this.master.connect(out);
    this.out = out;
    this.next = 0;
    this.grain = 0.085;
    this.rpm = 0;
    this.load = 0;
    this.fade = 0;
    this.on = false;
  }

  playStart() {
    if (!this.start) return 0;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    const g = this.ctx.createGain();
    g.gain.value = 0.9 * (this.spec.audio.gain || 1);
    src.connect(g).connect(this.out);
    const now = this.ctx.currentTime;
    src.start(now, this.start.t0, this.start.dur);
    this.startEnds = now + this.start.dur;
    this.startSrc = src;
    this.startGain = g;
    return this.start.dur;
  }

  stopStart() {
    if (this.startSrc) {
      const now = this.ctx.currentTime;
      this.startGain.gain.setTargetAtTime(0, now, 0.05);
      this.startSrc.stop(now + 0.3);
      this.startSrc = null;
    }
  }

  pick(pool, target) {
    const s = pool.sorted;
    if (!s.length) return null;
    // ¿seguir donde íbamos?
    if (pool.head) {
      const h = pool.head;
      const nxt = h.seg && h.t + this.grain * 0.5 * (target / h.rpm) < h.seg.t0 + h.seg.dur - 0.06 ? this.at(h.seg, h.t + this.grain * 0.5 * clamp(target / h.rpm, 0.5, 2)) : null;
      if (nxt && Math.abs(nxt.rpm - target) / target < 0.035) return nxt;
    }
    let lo = 0, hi = s.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (s[m].rpm < target) lo = m;
      else hi = m;
    }
    let best = Math.abs(s[lo].rpm - target) < Math.abs(s[hi].rpm - target) ? lo : hi;
    // un poco de variación entre candidatos cercanos
    const span = Math.max(1, Math.floor(s.length * 0.01));
    best = clamp(best + Math.round((Math.random() - 0.5) * 2 * span), 0, s.length - 1);
    return s[best];
  }

  at(seg, t) {
    const i = Math.round((t - seg.t0) / 0.01);
    if (i < 0 || i >= seg.rpm.length) return null;
    return { t, rpm: seg.rpm[i], rms: seg.rms[i] || 0.05, seg };
  }

  play(pool, bus, target, when, gain, pitchMul) {
    const g0 = this.pick(pool, target);
    if (!g0) return;
    pool.head = g0;
    const rate = clamp((target / g0.rpm) * pitchMul, 0.45, 2.3);
    const dur = this.grain;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = rate;
    const env = this.ctx.createGain();
    env.gain.value = 0;
    const level = clamp((pool.refRms / Math.max(0.004, g0.rms)) ** 0.7, 0.4, 2.5) * gain;
    const curveArr = new Float32Array(HANN.length);
    for (let i = 0; i < HANN.length; i++) curveArr[i] = HANN[i] * level;
    env.gain.setValueCurveAtTime(curveArr, when, dur);
    src.connect(env).connect(bus);
    const off = Math.max(0, g0.t - (dur * rate) / 2);
    src.start(when, off, dur * rate + 0.01);
    src.stop(when + dur + 0.02);
  }

  update(rpm, load, running, pitchMul, volume) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const target = Math.max(200, this.map(rpm));
    this.rpm = target;
    const startFade = this.startEnds ? smoothstep(this.startEnds - 1.0, this.startEnds - 0.1, now) : 1;
    const want = running ? volume * startFade : 0;
    this.master.gain.setTargetAtTime(want * (this.spec.audio.gain || 1), now, running ? 0.05 : 0.12);
    if (!running && this.master.gain.value < 0.002) {
      this.next = now;
      return;
    }
    if (this.next < now) this.next = now + 0.01;
    const idleRpm = this.map(this.spec.powertrain.units[0].engine.idle);
    const P = this.pools;
    const wIdle = P.idle.length ? (1 - smoothstep(idleRpm * 1.05, idleRpm * 1.45, target)) * (1 - smoothstep(0.35, 0.7, load)) : 0;
    const offUsable = P.off.length && target > P.off.min * 0.6 && target < P.off.max * 1.7;
    const wOn = (1 - wIdle) * (offUsable ? clamp(0.15 + load * 1.1, 0, 1) : 1);
    const wOff = offUsable ? (1 - wIdle) * clamp(1 - load * 1.2, 0, 1) : 0;
    this.offFilter.frequency.setTargetAtTime(offUsable ? 3500 : 900 + load * 6000, now, 0.05);
    const step = this.grain / 2;
    while (this.next < now + 0.12) {
      const w = this.next;
      if (wIdle > 0.02) this.play(P.idle, this.onBus, target, w, wIdle, pitchMul);
      if (wOn > 0.02) this.play(P.on, this.onBus, target, w, wOn * (0.55 + 0.45 * load), pitchMul);
      if (wOff > 0.02) this.play(P.off, this.offBus, target, w, wOff * 0.6, pitchMul);
      if (!offUsable && wOn < 0.99) this.play(P.on, this.offBus, target, w, (1 - load) * 0.45 * (1 - wIdle), pitchMul);
      this.next += step;
    }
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
    if (ctx.state === 'suspended') await ctx.resume();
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
    if (spec.audio.kind === 'samples' && this.buffers[spec.audio.file]) this.engine = new GranularEngine(this.ctx, this.cabin, this.buffers[spec.audio.file], this.meta[spec.audio.file], spec);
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
        this.engine.update(eng.rpm, eng.load, eng.running, pitchMul, 0.85);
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
