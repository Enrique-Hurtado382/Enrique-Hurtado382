// All sound is synthesized with the Web Audio API (no audio files):
// gunshots shaped per weapon with a corridor reverb, zombie voices made from
// a buzzing source through vowel formants, flesh and bone impacts, doors,
// steps, shells, chainsaw and a low ambient drone. Sounds are panned and
// attenuated from the listener's position.
export class Audio {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.listener = { x: 0, y: 1.5, z: 0, rx: 1, rz: 0 };
    this.voices = 0;
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const c = new Ctx();
      this.ctx = c;
      this.master = c.createGain();
      this.master.gain.value = this.volume;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp);
      comp.connect(c.destination);
      // corridor reverb
      this.reverb = c.createConvolver();
      this.reverb.buffer = this.impulse(2.4, 2.6);
      this.wet = c.createGain();
      this.wet.gain.value = 0.55;
      this.reverb.connect(this.wet);
      this.wet.connect(this.master);
      const len = c.sampleRate * 2;
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.brown = c.createBuffer(1, len, c.sampleRate);
      const b = this.brown.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
      this.curve = this.makeCurve(28);
      this.startAmbient();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  impulse(seconds, decay) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // early reflections from close walls, then a long tail
        const early = i < c.sampleRate * 0.08 && Math.random() < 0.004 ? 2.5 : 0;
        d[i] = ((Math.random() * 2 - 1) + early) * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  makeCurve(k) {
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / n) * 2 - 1; curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
    return curve;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }
  suspend() { this.ctx?.suspend(); }
  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume(); }
  get ok() { return this.ctx && this.ctx.state === 'running'; }

  setListener(pos, right) {
    Object.assign(this.listener, { x: pos.x, y: pos.y, z: pos.z, rx: right.x, rz: right.z });
  }

  /** Output chain for a sound at a position: gain + pan (+ reverb send). */
  out(pos, { vol = 1, wet = 0.35, range = 30 } = {}) {
    const c = this.ctx;
    const g = c.createGain();
    let gain = vol;
    let pan = 0;
    if (pos) {
      const dx = pos.x - this.listener.x;
      const dy = (pos.y ?? 1) - this.listener.y;
      const dz = pos.z - this.listener.z;
      const d = Math.hypot(dx, dy, dz);
      gain *= 1 / (1 + (d / (range * 0.18)) ** 1.6);
      pan = Math.max(-1, Math.min(1, (dx * this.listener.rx + dz * this.listener.rz) / Math.max(1.5, d)));
    }
    g.gain.value = gain;
    const p = c.createStereoPanner ? c.createStereoPanner() : null;
    if (p) { p.pan.value = pan * 0.8; g.connect(p); p.connect(this.master); } else g.connect(this.master);
    if (wet > 0) {
      const s = c.createGain();
      s.gain.value = wet * Math.min(1, gain * 1.5 + 0.1);
      g.connect(s);
      s.connect(this.reverb);
    }
    return g;
  }

  noiseBurst(dest, { dur, vol, type = 'lowpass', freq = 1000, q = 0.7, at = 0, sweep = null, brown = false, attack = 0.002 }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = brown ? this.brown : this.noise;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  tone(dest, { type = 'sine', from, to = from, dur, vol, at = 0, attack = 0.003 }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  click(dest, freq, vol, at = 0) {
    this.noiseBurst(dest, { dur: 0.025, vol, type: 'bandpass', freq, q: 3, at });
    this.tone(dest, { type: 'square', from: freq * 0.5, to: freq * 0.3, dur: 0.02, vol: vol * 0.3, at });
  }

  // ---------------------------------------------------------------- guns
  shot(s, pos = null) {
    if (!this.ok) return;
    const o = this.out(pos, { vol: s.vol, wet: 0.7, range: 80 });
    // supersonic crack
    this.noiseBurst(o, { dur: 0.05, vol: 1.0, type: 'highpass', freq: s.crack, q: 0.6 });
    // muzzle blast body
    this.noiseBurst(o, { dur: 0.16 + s.tail * 0.12, vol: 1.1, type: 'lowpass', freq: 2400, sweep: 200 });
    this.tone(o, { type: 'triangle', from: s.body * 1.6, to: s.body * 0.4, dur: 0.14 + s.tail * 0.1, vol: 0.9 });
    this.tone(o, { type: 'sine', from: s.body, to: 35, dur: 0.25 + s.tail * 0.2, vol: 0.8 });
    // low rumble tail in the corridor
    this.noiseBurst(o, { dur: 0.6 + s.tail, vol: 0.25, type: 'lowpass', freq: 500, sweep: 80, at: 0.02, brown: true });
  }

  play(name, pos = null, opts = {}) {
    if (!this.ok) return;
    const c = this.out;
    switch (name) {
      case 'empty': { const o = c.call(this, pos, { vol: 0.6, wet: 0.1 }); this.click(o, 3000, 0.4); break; }
      case 'magOut': { const o = c.call(this, pos, { vol: 0.6, wet: 0.15 }); this.click(o, 1800, 0.5); this.noiseBurst(o, { dur: 0.08, vol: 0.2, type: 'bandpass', freq: 900, at: 0.04 }); break; }
      case 'magIn': { const o = c.call(this, pos, { vol: 0.7, wet: 0.15 }); this.click(o, 1400, 0.7); this.click(o, 2200, 0.5, 0.05); break; }
      case 'slide': { const o = c.call(this, pos, { vol: 0.7, wet: 0.15 }); this.noiseBurst(o, { dur: 0.07, vol: 0.35, type: 'bandpass', freq: 2500, q: 2 }); this.click(o, 2600, 0.6, 0.09); break; }
      case 'pump': { const o = c.call(this, pos, { vol: 0.9, wet: 0.2 }); this.noiseBurst(o, { dur: 0.09, vol: 0.5, type: 'bandpass', freq: 1300, q: 2 }); this.click(o, 900, 0.8, 0.08); this.noiseBurst(o, { dur: 0.08, vol: 0.45, type: 'bandpass', freq: 1600, q: 2, at: 0.2 }); this.click(o, 1200, 0.9, 0.28); break; }
      case 'bolt': { const o = c.call(this, pos, { vol: 0.8, wet: 0.15 }); this.click(o, 1600, 0.6); this.noiseBurst(o, { dur: 0.12, vol: 0.3, type: 'bandpass', freq: 2200, q: 3, at: 0.12 }); this.click(o, 1900, 0.7, 0.35); this.click(o, 1300, 0.6, 0.5); break; }
      case 'shellIn': { const o = c.call(this, pos, { vol: 0.6, wet: 0.1 }); this.click(o, 1000, 0.6); break; }
      case 'revolver': { const o = c.call(this, pos, { vol: 0.6, wet: 0.1 }); for (let i = 0; i < 4; i++) this.click(o, 2400 + i * 100, 0.35, i * 0.08); break; }
      case 'swish': { const o = c.call(this, pos, { vol: 0.5, wet: 0.1 }); this.noiseBurst(o, { dur: 0.22, vol: 0.5, type: 'bandpass', freq: 1800, sweep: 5000, q: 1.5, attack: 0.05 }); break; }
      case 'shove': { const o = c.call(this, pos, { vol: 0.6, wet: 0.1 }); this.noiseBurst(o, { dur: 0.15, vol: 0.4, type: 'lowpass', freq: 700 }); break; }
      case 'flesh': {
        const o = c.call(this, pos, { vol: 0.8 * (opts.vol ?? 1), wet: 0.2 });
        this.tone(o, { type: 'sine', from: 140, to: 50, dur: 0.12, vol: 0.6 });
        this.noiseBurst(o, { dur: 0.14, vol: 0.6, type: 'bandpass', freq: 600 + Math.random() * 500, q: 1.2 });
        this.noiseBurst(o, { dur: 0.2, vol: 0.25, type: 'lowpass', freq: 1500, at: 0.03 });
        break;
      }
      case 'bone': {
        const o = c.call(this, pos, { vol: 0.9, wet: 0.2 });
        for (let i = 0; i < 3; i++) this.noiseBurst(o, { dur: 0.03, vol: 0.6, type: 'highpass', freq: 2500 + i * 900, at: i * 0.012 });
        this.tone(o, { type: 'sine', from: 120, to: 40, dur: 0.2, vol: 0.6 });
        break;
      }
      case 'sever':
      case 'splat': {
        const o = c.call(this, pos, { vol: 1, wet: 0.3 });
        this.noiseBurst(o, { dur: 0.35, vol: 0.8, type: 'bandpass', freq: 500, sweep: 180, q: 1.5 });
        this.noiseBurst(o, { dur: 0.25, vol: 0.5, type: 'lowpass', freq: 2500, at: 0.04 });
        for (let i = 0; i < 4; i++) this.noiseBurst(o, { dur: 0.04, vol: 0.3, type: 'bandpass', freq: 800 + Math.random() * 1200, q: 4, at: 0.1 + i * 0.06 });
        this.tone(o, { type: 'sine', from: 90, to: 35, dur: 0.3, vol: 0.7 });
        break;
      }
      case 'ricochet': {
        const o = c.call(this, pos, { vol: 0.5, wet: 0.35 });
        this.noiseBurst(o, { dur: 0.06, vol: 0.6, type: 'bandpass', freq: 1200, q: 1 });
        if (Math.random() < 0.35) this.tone(o, { type: 'sine', from: 3200 + Math.random() * 1500, to: 1800, dur: 0.25, vol: 0.12, at: 0.01 });
        break;
      }
      case 'metal': { const o = c.call(this, pos, { vol: 0.6, wet: 0.3 }); this.tone(o, { type: 'triangle', from: 1800, to: 1500, dur: 0.3, vol: 0.25 }); this.noiseBurst(o, { dur: 0.05, vol: 0.5, type: 'highpass', freq: 3000 }); break; }
      case 'shell': {
        const o = c.call(this, pos, { vol: opts.kind === 'shotgun' ? 0.35 : 0.3, wet: 0.15 });
        if (opts.kind === 'shotgun') this.noiseBurst(o, { dur: 0.05, vol: 0.5, type: 'bandpass', freq: 700, q: 2 });
        else { this.tone(o, { type: 'sine', from: 5200 + Math.random() * 1500, dur: 0.12, vol: 0.18 }); this.tone(o, { type: 'sine', from: 7800 + Math.random() * 900, dur: 0.08, vol: 0.1 }); }
        break;
      }
      case 'thud': { const o = c.call(this, pos, { vol: 0.9, wet: 0.3 }); this.tone(o, { type: 'sine', from: 90, to: 38, dur: 0.25, vol: 0.9 }); this.noiseBurst(o, { dur: 0.18, vol: 0.5, type: 'lowpass', freq: 400 }); break; }
      case 'step': { const o = c.call(this, pos, { vol: 0.22 * (opts.vol ?? 1), wet: 0.12 }); this.noiseBurst(o, { dur: 0.06, vol: 0.6, type: 'bandpass', freq: 220 + Math.random() * 120, q: 1 }); this.noiseBurst(o, { dur: 0.03, vol: 0.2, type: 'highpass', freq: 3000, at: 0.005 }); break; }
      case 'zstep': { const o = c.call(this, pos, { vol: 0.25, wet: 0.2, range: 14 }); this.noiseBurst(o, { dur: 0.22, vol: 0.4, type: 'bandpass', freq: 400, q: 0.8, attack: 0.04 }); break; }
      case 'doorOpen': { const o = c.call(this, pos, { vol: 0.6, wet: 0.35 }); this.click(o, 900, 0.5); this.tone(o, { type: 'sawtooth', from: 180 + Math.random() * 60, to: 120, dur: 0.6, vol: 0.05, at: 0.05, attack: 0.1 }); break; }
      case 'doorClose': { const o = c.call(this, pos, { vol: 0.8, wet: 0.4 }); this.tone(o, { type: 'sine', from: 110, to: 50, dur: 0.2, vol: 0.7 }); this.click(o, 1200, 0.6, 0.02); break; }
      case 'doorBang': { const o = c.call(this, pos, { vol: 1.0, wet: 0.5, range: 40 }); this.tone(o, { type: 'sine', from: 95, to: 45, dur: 0.22, vol: 1 }); this.noiseBurst(o, { dur: 0.2, vol: 0.7, type: 'lowpass', freq: 600 }); break; }
      case 'doorBreak': { const o = c.call(this, pos, { vol: 1.2, wet: 0.6, range: 50 }); this.noiseBurst(o, { dur: 0.6, vol: 1, type: 'lowpass', freq: 2500, sweep: 300 }); this.tone(o, { type: 'sine', from: 80, to: 30, dur: 0.5, vol: 1 }); for (let i = 0; i < 5; i++) this.noiseBurst(o, { dur: 0.05, vol: 0.4, type: 'bandpass', freq: 1500 + Math.random() * 2000, q: 3, at: 0.08 + i * 0.07 }); break; }
      case 'vent': { const o = c.call(this, pos, { vol: 1, wet: 0.6, range: 40 }); this.tone(o, { type: 'triangle', from: 400, to: 250, dur: 0.5, vol: 0.3 }); this.noiseBurst(o, { dur: 0.4, vol: 0.6, type: 'bandpass', freq: 1800, q: 2 }); break; }
      case 'pickup': { const o = c.call(this, null, { vol: 0.5, wet: 0.1 }); this.tone(o, { type: 'triangle', from: 660, dur: 0.08, vol: 0.3 }); this.tone(o, { type: 'triangle', from: 990, dur: 0.12, vol: 0.3, at: 0.08 }); break; }
      case 'cash': { const o = c.call(this, null, { vol: 0.5, wet: 0.1 }); this.noiseBurst(o, { dur: 0.15, vol: 0.4, type: 'highpass', freq: 3500 }); this.tone(o, { type: 'triangle', from: 1320, dur: 0.15, vol: 0.2, at: 0.05 }); break; }
      case 'beep': { const o = c.call(this, null, { vol: 0.5, wet: 0.1 }); this.tone(o, { type: 'square', from: 1400, dur: 0.08, vol: 0.12 }); this.tone(o, { type: 'square', from: 1900, dur: 0.12, vol: 0.12, at: 0.1 }); break; }
      case 'heal': { const o = c.call(this, null, { vol: 0.5, wet: 0.1 }); this.noiseBurst(o, { dur: 0.3, vol: 0.3, type: 'bandpass', freq: 2000, q: 2 }); this.tone(o, { type: 'sine', from: 520, to: 780, dur: 0.3, vol: 0.2, at: 0.2 }); break; }
      case 'hurt': { const o = c.call(this, null, { vol: 0.9, wet: 0.1 }); this.tone(o, { type: 'sine', from: 85, to: 40, dur: 0.3, vol: 0.8 }); this.noiseBurst(o, { dur: 0.15, vol: 0.4, type: 'lowpass', freq: 600 }); this.voice(o, { base: this.male ? 120 : 210, vowel: 'a', dur: 0.25, vol: 0.25, growl: 0.2 }); break; }
      case 'heartbeat': { const o = c.call(this, null, { vol: 0.8, wet: 0 }); this.tone(o, { type: 'sine', from: 62, to: 40, dur: 0.12, vol: 0.7 }); this.tone(o, { type: 'sine', from: 56, to: 38, dur: 0.12, vol: 0.55, at: 0.22 }); break; }
      case 'ui': { const o = c.call(this, null, { vol: 0.4, wet: 0 }); this.tone(o, { type: 'triangle', from: 880, dur: 0.05, vol: 0.2 }); break; }
      case 'explode': { const o = c.call(this, pos, { vol: 1.3, wet: 0.7, range: 60 }); this.noiseBurst(o, { dur: 0.9, vol: 1, type: 'lowpass', freq: 1200, sweep: 120 }); this.tone(o, { type: 'sine', from: 70, to: 25, dur: 0.8, vol: 1 }); this.noiseBurst(o, { dur: 0.5, vol: 0.6, type: 'bandpass', freq: 600, q: 1, at: 0.05 }); break; }
      // zombies
      case 'groan': this.zombie(pos, opts.z, 'groan'); break;
      case 'notice': this.zombie(pos, opts.z, 'notice'); break;
      case 'attack': this.zombie(pos, opts.z, 'attack'); break;
      case 'shriek': this.zombie(pos, opts.z, 'shriek'); break;
      case 'death': this.zombie(pos, opts.z, 'death'); break;
      case 'scream': this.zombie(pos, opts.z, 'scream'); break;
      case 'roar': this.zombie(pos, opts.z, 'roar'); break;
      default: break;
    }
  }

  /** Voice: a buzzing source through two vowel formants, with growl distortion. */
  voice(dest, { base, vowel = 'a', dur, vol, growl = 0.5, glide = 0.8, at = 0, wobble = 6 }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const F = { a: [750, 1200], o: [450, 850], u: [330, 700], e: [550, 1800], i: [350, 2200], ae: [650, 1600] }[vowel];
    const src = c.createOscillator();
    src.type = 'sawtooth';
    src.frequency.setValueAtTime(base, t);
    src.frequency.exponentialRampToValueAtTime(Math.max(30, base * glide), t + dur);
    const lfo = c.createOscillator();
    lfo.frequency.value = wobble + Math.random() * 4;
    const lg = c.createGain();
    lg.gain.value = base * 0.12;
    lfo.connect(lg);
    lg.connect(src.frequency);
    const shaper = c.createWaveShaper();
    shaper.curve = this.curve;
    const pre = c.createGain();
    pre.gain.value = 1 + growl * 6;
    const mixer = c.createGain();
    mixer.gain.value = 0.25;
    src.connect(pre);
    pre.connect(shaper);
    for (const [i, f] of F.entries()) {
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f * (0.9 + Math.random() * 0.2), t);
      bp.frequency.linearRampToValueAtTime(f * (0.8 + Math.random() * 0.3), t + dur);
      bp.Q.value = 5 + i * 2;
      shaper.connect(bp);
      bp.connect(mixer);
    }
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.12, dur * 0.3));
    env.gain.setValueAtTime(vol, t + dur * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    mixer.connect(env);
    env.connect(dest);
    src.start(t);
    lfo.start(t);
    src.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
    // breath / gurgle noise
    this.noiseBurst(dest, { dur, vol: vol * 0.5, type: 'bandpass', freq: F[1] * 1.2, q: 1.5, at, attack: Math.min(0.1, dur * 0.3) });
  }

  zombie(pos, z, kind) {
    if (this.voices > 10) return;
    this.voices++;
    setTimeout(() => { this.voices--; }, 1500);
    const female = z?.kind === 'f';
    const big = z?.type?.brute;
    const base = (female ? 150 : 85) * (big ? 0.55 : 1) * (0.85 + Math.random() * 0.3);
    const o = this.out(pos, { vol: big ? 1.4 : 1, wet: 0.45, range: 40 });
    const vowels = ['a', 'o', 'u', 'ae'];
    const v = vowels[Math.floor(Math.random() * vowels.length)];
    switch (kind) {
      case 'groan':
        this.voice(o, { base, vowel: v, dur: 1.0 + Math.random() * 1.0, vol: 0.32, growl: 0.6, glide: 0.75, wobble: 4 });
        if (Math.random() < 0.4) this.voice(o, { base: base * 1.1, vowel: 'u', dur: 0.6, vol: 0.2, growl: 0.9, glide: 0.7, at: 1.1 });
        break;
      case 'notice':
        this.voice(o, { base: base * 1.4, vowel: 'a', dur: 0.7, vol: 0.45, growl: 0.9, glide: 0.85, wobble: 9 });
        break;
      case 'attack':
        this.voice(o, { base: base * 1.3, vowel: 'ae', dur: 0.45, vol: 0.5, growl: 1, glide: 0.7, wobble: 12 });
        this.noiseBurst(o, { dur: 0.1, vol: 0.4, type: 'bandpass', freq: 2500, q: 2, at: 0.35 });
        break;
      case 'shriek':
        this.voice(o, { base: base * 2.6, vowel: 'i', dur: 0.8, vol: 0.45, growl: 1, glide: 1.25, wobble: 14 });
        break;
      case 'scream':
        this.voice(o, { base: base * 3.2, vowel: 'i', dur: 1.6, vol: 0.7, growl: 0.8, glide: 1.1, wobble: 10 });
        this.voice(o, { base: base * 2.1, vowel: 'e', dur: 1.5, vol: 0.4, growl: 1, glide: 1.3, wobble: 15, at: 0.05 });
        break;
      case 'roar':
        this.voice(o, { base: base * 0.9, vowel: 'o', dur: 1.4, vol: 0.9, growl: 1, glide: 0.6, wobble: 8 });
        this.noiseBurst(o, { dur: 1.2, vol: 0.4, type: 'lowpass', freq: 400, brown: true });
        break;
      case 'death':
        this.voice(o, { base: base * 0.9, vowel: 'u', dur: 0.9, vol: 0.35, growl: 1, glide: 0.5, wobble: 5 });
        this.noiseBurst(o, { dur: 0.6, vol: 0.2, type: 'bandpass', freq: 500, q: 3, at: 0.3 });
        break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- loops
  startAmbient() {
    const c = this.ctx;
    const drone = c.createBufferSource();
    drone.buffer = this.brown;
    drone.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 160;
    const g = c.createGain();
    g.gain.value = 0.22;
    drone.connect(f);
    f.connect(g);
    g.connect(this.master);
    drone.start();
    // electrical hum of the lights
    const hum = c.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 100;
    const hf = c.createBiquadFilter();
    hf.type = 'bandpass';
    hf.frequency.value = 200;
    hf.Q.value = 8;
    this.humGain = c.createGain();
    this.humGain.gain.value = 0.0;
    hum.connect(hf);
    hf.connect(this.humGain);
    this.humGain.connect(this.master);
    hum.start();
    this.ambientT = 0;
  }

  /** Called each frame: distant noises, light hum, chainsaw engine. */
  update(dt, { hum = 0, saw = null } = {}) {
    if (!this.ok) return;
    this.humGain.gain.value += (hum * 0.03 - this.humGain.gain.value) * Math.min(1, dt * 5);
    this.ambientT -= dt;
    if (this.ambientT <= 0) {
      this.ambientT = 6 + Math.random() * 12;
      const far = { x: this.listener.x + (Math.random() - 0.5) * 60, y: 1.5, z: this.listener.z + (Math.random() - 0.5) * 8 };
      const o = this.out(far, { vol: 0.5, wet: 0.9, range: 80 });
      const r = Math.random();
      if (r < 0.3) this.tone(o, { type: 'triangle', from: 300 + Math.random() * 400, to: 200, dur: 1.2, vol: 0.08 });
      else if (r < 0.6) this.noiseBurst(o, { dur: 0.3, vol: 0.4, type: 'lowpass', freq: 500 });
      else if (r < 0.8) this.zombie(far, null, 'groan');
      else { this.click(o, 900, 0.3); this.click(o, 700, 0.3, 0.3); }
    }
    // chainsaw engine
    if (saw) {
      if (!this.saw) {
        const c = this.ctx;
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        const osc2 = c.createOscillator();
        osc2.type = 'square';
        const f = c.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 1400;
        const g = c.createGain();
        g.gain.value = 0;
        osc.connect(f); osc2.connect(f); f.connect(g); g.connect(this.master);
        osc.start(); osc2.start();
        this.saw = { osc, osc2, g, f };
      }
      const rev = saw.rev;
      this.saw.osc.frequency.value = 38 + rev * 70 + Math.random() * 4;
      this.saw.osc2.frequency.value = (38 + rev * 70) * 2.02;
      this.saw.f.frequency.value = 700 + rev * 1800;
      this.saw.g.gain.value = 0.12 + rev * 0.12;
    } else if (this.saw) {
      this.saw.g.gain.value = 0;
    }
  }
}
