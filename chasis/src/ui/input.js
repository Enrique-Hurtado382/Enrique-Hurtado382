// Mandos: teclado, mando (Gamepad API) y controles táctiles en pantalla.
export class Input {
  constructor() {
    this.keys = new Set();
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: 0, up: 0, down: 0, fast: false, analogSteer: false, clutch: 0 };
    this.handlers = {};
    this.touch = { left: 0, right: 0, gas: 0, brake: 0, hand: 0 };
    this.gamepadIndex = null;
    this.prevButtons = [];
    this.enabled = true;
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
      this.emit('gamepad', true);
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadIndex = null;
      this.emit('gamepad', false);
    });
  }

  on(action, fn) {
    this.handlers[action] = fn;
  }

  emit(action, arg) {
    this.handlers[action]?.(arg);
  }

  onKey(e, down) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    const k = e.code;
    if (down) {
      if (!this.keys.has(k)) this.keyAction(k, e);
      this.keys.add(k);
    } else this.keys.delete(k);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(k)) e.preventDefault();
    if (k === 'KeyH') this.emit('horn', down);
  }

  keyAction(k, e) {
    const map = {
      KeyC: 'camera', KeyL: 'lights', KeyK: 'fog', KeyZ: 'indL', KeyX: 'indR', KeyV: 'hazard',
      KeyE: 'gearUp', KeyQ: 'gearDown', KeyN: 'neutral', KeyR: 'reset', KeyT: 'slowmo', KeyP: 'pause',
      Escape: 'menu', KeyM: 'menu', KeyI: 'ignition', Backspace: 'repair', KeyF: 'freecam', KeyG: 'hud', KeyJ: 'telemetry',
      Digit1: 'cam1', Digit2: 'cam2', Digit3: 'cam3', Digit4: 'cam4', Digit5: 'cam5', Digit6: 'cam6', Digit7: 'cam7', Digit8: 'cam8',
    };
    const a = map[k];
    if (a) {
      if (k === 'Backspace') e.preventDefault();
      this.emit(a);
    }
  }

  // Lectura continua (llamar cada cuadro)
  update(dt) {
    const s = this.state;
    const K = this.keys;
    const kThr = K.has('KeyW') || K.has('ArrowUp') ? 1 : 0;
    const kBrk = K.has('KeyS') || K.has('ArrowDown') ? 1 : 0;
    const kL = K.has('KeyA') || K.has('ArrowLeft') ? 1 : 0;
    const kR = K.has('KeyD') || K.has('ArrowRight') ? 1 : 0;
    let throttle = Math.max(kThr, this.touch.gas);
    let brake = Math.max(kBrk, this.touch.brake);
    let steer = (kL || this.touch.left ? 1 : 0) - (kR || this.touch.right ? 1 : 0);
    let hand = K.has('Space') || this.touch.hand ? 1 : 0;
    s.up = K.has('KeyE') || K.has('PageUp') ? 1 : 0;
    s.down = K.has('KeyQ') || K.has('PageDown') ? 1 : 0;
    s.fast = K.has('ShiftLeft') || K.has('ShiftRight');
    let analog = false;
    // mando
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = this.gamepadIndex !== null ? pads[this.gamepadIndex] : [...pads].find((p) => p);
    if (gp) {
      const ax = gp.axes[0] || 0;
      const dead = 0.08;
      const st = Math.abs(ax) < dead ? 0 : (ax - Math.sign(ax) * dead) / (1 - dead);
      if (Math.abs(st) > 0.001) {
        steer = -Math.sign(st) * Math.pow(Math.abs(st), 1.4);
        analog = true;
      }
      const rt = gp.buttons[7]?.value || 0, lt = gp.buttons[6]?.value || 0;
      throttle = Math.max(throttle, rt);
      brake = Math.max(brake, lt);
      if (gp.buttons[0]?.pressed) hand = 1;
      const pressed = (i) => gp.buttons[i]?.pressed && !this.prevButtons[i];
      if (pressed(5)) this.emit('gearUp');
      if (pressed(4)) this.emit('gearDown');
      if (pressed(3)) this.emit('camera');
      if (pressed(1)) this.emit('reset');
      if (pressed(14)) this.emit('indL');
      if (pressed(15)) this.emit('indR');
      if (pressed(12)) this.emit('lights');
      if (pressed(13)) this.emit('hazard');
      if (pressed(9)) this.emit('menu');
      if (pressed(8)) this.emit('slowmo');
      if (gp.buttons[2]?.pressed !== !!this.prevButtons[2]) this.emit('horn', !!gp.buttons[2]?.pressed);
      this.prevButtons = gp.buttons.map((b) => b.pressed);
      const ry = gp.axes[3] || 0, rx = gp.axes[2] || 0;
      if (Math.abs(rx) > 0.15 || Math.abs(ry) > 0.15) this.emit('look', { dx: rx * 12, dy: ry * 8 });
    }
    // rampa suave para teclado (como pisar un pedal)
    const ramp = (cur, target, up, down) => (target > cur ? Math.min(target, cur + up * dt) : Math.max(target, cur - down * dt));
    s.throttle = analog || gp ? throttle : ramp(s.throttle, throttle, 3.5, 7);
    s.brake = analog || gp ? brake : ramp(s.brake, brake, 5, 9);
    s.steer = steer;
    s.analogSteer = analog;
    s.handbrake = hand;
    if (!this.enabled) {
      s.throttle = s.brake = s.steer = s.handbrake = 0;
    }
    return s;
  }

  // Controles táctiles
  bindTouch(root) {
    const bind = (el, key) => {
      const set = (v) => (e) => {
        e.preventDefault();
        this.touch[key] = v;
        el.classList.toggle('on', !!v);
      };
      el.addEventListener('pointerdown', set(1));
      el.addEventListener('pointerup', set(0));
      el.addEventListener('pointercancel', set(0));
      el.addEventListener('pointerleave', set(0));
    };
    for (const el of root.querySelectorAll('[data-touch]')) bind(el, el.dataset.touch);
    for (const el of root.querySelectorAll('[data-action]')) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.emit(el.dataset.action);
      });
    }
  }
}
