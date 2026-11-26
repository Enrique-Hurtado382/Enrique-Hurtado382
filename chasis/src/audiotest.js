// Prueba de desarrollo: renderiza el sonido del motor sin tiempo real
// (OfflineAudioContext) para comprobar que suena a la grabación.
import { SampleEngine } from './audio/audio.js';
import { byId } from './vehicles/specs.js';

window.renderEngine = async (carId, scenario, seconds = 16) => {
  const spec = byId(carId);
  const sr = 44100;
  const ctx = new OfflineAudioContext(1, Math.ceil(sr * seconds), sr);
  const [arr, meta] = await Promise.all([
    fetch(`audio/${spec.audio.file}.mp3`).then((r) => r.arrayBuffer()),
    fetch(`audio/${spec.audio.file}.json`).then((r) => r.json()),
  ]);
  const buf = await ctx.decodeAudioData(arr);
  const eng = new SampleEngine(ctx, ctx.destination, buf, meta, spec);
  const idle = spec.powertrain.units[0].engine.idle;
  const startDur = eng.playStart(0);
  const dt = 1 / 60;
  const log = [];
  for (let t = 0; t < seconds; t += dt) {
    const { rpm, load } = scenario === 'drive' ? drive(t, idle, startDur) : rev(t, idle, startDur);
    eng.update(rpm, load, t > startDur - 1.0, 1, 0.9, t, dt);
    if (Math.round(t * 60) % 30 === 0) log.push([+t.toFixed(2), Math.round(rpm), +load.toFixed(2)]);
  }
  const out = await ctx.startRendering();
  return { data: Array.from(out.getChannelData(0)), log };
};

// ralentí y acelerones en punto muerto
function rev(t, idle, s0) {
  t -= s0 + 2;
  if (t < 0) return { rpm: idle, load: 0.05 };
  const cyc = t % 4;
  if (cyc < 0.9) return { rpm: idle + (5800 - idle) * (cyc / 0.9), load: 1 };
  if (cyc < 2.6) return { rpm: 5800 - (5800 - idle) * Math.min(1, (cyc - 0.9) / 1.5), load: 0 };
  return { rpm: idle, load: 0.05 };
}

// aceleración en marchas
function drive(t, idle, s0) {
  t -= s0 + 1;
  if (t < 0) return { rpm: idle, load: 0.05 };
  const gears = [[1500, 6500, 2.2], [4300, 6500, 2.8], [4800, 6500, 3.4]];
  let tt = t;
  for (const [a, b, d] of gears) {
    if (tt < d) return { rpm: a + (b - a) * (tt / d), load: 1 };
    tt -= d;
    if (tt < 0.3) return { rpm: b - (b - a) * (tt / 0.3), load: 0 };
    tt -= 0.3;
  }
  return { rpm: Math.max(1800, 6500 - tt * 900), load: 0 };
}
