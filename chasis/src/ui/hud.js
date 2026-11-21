// Indicadores en pantalla: velocidad, marcha, rpm, testigos, mapa de daños
// y telemetría de suspensión y neumáticos.
import { SURFACES } from '../physics/terrain.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      speed: $('speed'), gear: $('gear'), rpm: $('rpm-fill'), red: $('rpm-red'),
      left: $('ic-left'), right: $('ic-right'), head: $('ic-head'), fog: $('ic-fog'),
      abs: $('ic-abs'), tcs: $('ic-tcs'), esc: $('ic-esc'), eng: $('ic-eng'),
      name: $('car-name'), slow: $('b-slow'), pause: $('b-pause'), cam: $('b-cam'), tele: $('telemetry'), toast: $('toast'),
    };
    this.dm = ['front', 'rear', 'left', 'right', 'roof'].map((k) => $('dm-' + k));
    this.dw = [0, 1, 2, 3].map((i) => $('dm-w' + i));
    this.t = 0;
    this.toastT = 0;
  }

  toast(text, secs = 2.2) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), secs * 1000);
  }

  update(dt, car, st) {
    this.t += dt;
    const v = car.vehicle;
    const e = this.el;
    const kmh = Math.round(Math.abs(v.speedFwd) * 3.6);
    e.speed.textContent = kmh;
    const g = v.gearbox.gear;
    e.gear.textContent = g < 0 ? 'R' : g === 0 ? 'N' : v.spec.powertrain.electric ? 'D' : (v.transmission === 'auto' ? 'D' : '') + g;
    const es = v.engine.spec;
    const lim = es.limiter || es.redline;
    e.rpm.style.width = Math.min(100, (v.engine.rpm / lim) * 100) + '%';
    e.red.style.width = Math.max(0, (1 - es.redline / lim) * 100 + 6) + '%';
    const blink = (this.t % 0.72) < 0.36;
    e.left.classList.toggle('on', st.indL && blink);
    e.right.classList.toggle('on', st.indR && blink);
    e.head.classList.toggle('on', st.head > 0);
    e.head.textContent = st.head === 2 ? '◉≡' : '◉';
    e.fog.classList.toggle('on', st.fog);
    e.abs.classList.toggle('on', v.wheels.some((w) => w.absActive));
    e.tcs.classList.toggle('on', !!v.tcsActive && v.pedal > 0.1);
    e.esc.classList.toggle('on', !!v.escActive);
    const engBad = v.engine.damage > 0.3 || v.engine.hydrolocked || (!v.engine.running && !v.engine.starting);
    e.eng.classList.toggle('on', engBad);
    e.slow.hidden = !(st.timeScale < 0.999 && !st.paused);
    e.slow.textContent = `CÁMARA LENTA ${st.timeScale.toFixed(2)}×`;
    e.pause.hidden = !st.paused;
    // daños por zonas
    if (Math.floor(this.t * 4) !== this.lastDmg) {
      this.lastDmg = Math.floor(this.t * 4);
      const c = car.collider;
      const sum = [0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0];
      for (let i = 0; i < c.n; i++) {
        const reg = c.region[i];
        let k = reg === 0 ? 0 : reg === 1 ? 1 : reg === 3 ? 4 : reg === 2 ? (c.rest[i * 3] > 0 ? 2 : 3) : -1;
        if (k < 0) continue;
        sum[k] += c.crush[i];
        cnt[k]++;
      }
      for (let k = 0; k < 5; k++) {
        const d = cnt[k] ? Math.min(1, (sum[k] / cnt[k]) / 0.15) : 0;
        this.dm[k].style.fill = dmgColor(d);
      }
      v.wheels.forEach((w, i) => {
        this.dw[i].style.fill = w.broken ? '#ff4b3a' : w.flat || Math.abs(w.toe) > 0.03 ? '#ffb21e' : '#3a4452';
      });
    }
    if (!e.tele.hidden) this.telemetry(v);
  }

  telemetry(v) {
    const rows = v.wheels
      .map((w) => {
        const comp = Math.max(0, Math.min(1, (w.Lmax - w.L) / (w.Lmax - w.Lmin)));
        return `<div class="w"><b>${w.name}</b><div class="bar"><i style="width:${(comp * 100).toFixed(0)}%"></i></div><span>${(w.Fz / 1000).toFixed(1)} kN</span><span>${w.contact ? SURFACES[w.surface].name : 'aire'}</span></div>
        <div class="w"><span></span><div class="bar"><i style="width:${Math.min(100, Math.abs(w.slipRatio) * 200).toFixed(0)}%;background:#ffb21e"></i></div><span>κ ${w.slipRatio.toFixed(2)}</span><span>α ${(w.slipAngle * 57.3).toFixed(1)}°</span></div>`;
      })
      .join('');
    const gx = Math.max(-1.5, Math.min(1.5, v.lateralG)), gy = Math.max(-1.5, Math.min(1.5, v.longG));
    this.el.tele.innerHTML = `${rows}<div class="g"><div id="gball"><i style="transform:translate(${(-gx * 20).toFixed(1)}px,${(-gy * 20).toFixed(1)}px)"></i></div>
      <div>lat ${v.lateralG.toFixed(2)} g<br>long ${v.longG.toFixed(2)} g<br>${Math.round(v.engine.rpm)} rpm · ${Math.round(v.engine.torqueOut)} Nm<br>${v.units.map((u) => (u.locked ? 'acoplado' : 'embrague ' + (u.clutch * 100).toFixed(0) + '%')).join(' / ')}</div></div>`;
  }
}

function dmgColor(d) {
  if (d <= 0.02) return '#3a4452';
  const r = Math.round(80 + 175 * Math.min(1, d * 1.6));
  const g = Math.round(200 * (1 - d));
  return `rgb(${r},${g},40)`;
}
