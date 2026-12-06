// Input (keyboard + mouse with pointer lock, or touch: floating joystick,
// drag-to-look, tap-to-aim in 2D, buttons) and the two camera rigs:
// a third-person camera over the shoulder and a 2D side camera that looks
// into the corridor like a cut-away dollhouse.
import * as THREE from 'three';

const KEYMAP = {
  KeyR: 'reload', KeyE: 'use', KeyF: 'shove', KeyQ: 'last', KeyH: 'heal', KeyL: 'light',
  KeyC: 'camera', KeyV: 'camera', Digit1: 'slot0', Digit2: 'slot1', Digit3: 'slot2', Digit4: 'slot3',
  Escape: 'pause', KeyP: 'pause', Space: 'shove',
};

export class Input {
  constructor(layer, canvas) {
    this.layer = layer;
    this.canvas = canvas;
    this.move = { x: 0, y: 0 };
    this.look = { dx: 0, dy: 0 };
    this.held = new Set();
    this.pressed = new Set();
    this.keys = new Set();
    this.mouse = { x: innerWidth / 2, y: innerHeight / 2, inside: false };
    this.touchAim = null; // { id, x, y } in 2D
    this.stick = null;
    this.lookPointer = null;
    this.sensitivity = 1;
    this.mode = '3d';
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.enabled = false;
    this.lockFailed = false;
    this.wheel = 0;
    this.sprintToggle = false;

    const knob = layer.querySelector('#stick');
    const inner = layer.querySelector('#stick-knob');
    const R = 56;

    layer.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.target.closest('button')) return;
      if (e.pointerType === 'mouse') return; // mouse handled below
      this.lastTouch = performance.now();
      this.touch = true;
      document.body.classList.add('touch');
      const left = e.clientX < innerWidth * 0.4;
      if (left && !this.stick) {
        this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY };
        knob.style.left = `${e.clientX}px`;
        knob.style.top = `${e.clientY}px`;
        knob.classList.add('on');
      } else if (!left) {
        if (this.mode === '2d' && !this.touchAim) {
          this.touchAim = { id: e.pointerId, x: e.clientX, y: e.clientY };
          this.held.add('fire');
          this.pressed.add('fire');
        } else if (this.mode === '3d' && !this.lookPointer) {
          this.lookPointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }
      }
      try { layer.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    });
    layer.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') return;
      if (this.stick?.id === e.pointerId) {
        let dx = e.clientX - this.stick.x;
        let dy = e.clientY - this.stick.y;
        const len = Math.hypot(dx, dy);
        if (len > R) { dx *= R / len; dy *= R / len; }
        inner.style.transform = `translate(${dx}px, ${dy}px)`;
        this.move.x = dx / R;
        this.move.y = -dy / R;
      } else if (this.lookPointer?.id === e.pointerId) {
        this.look.dx += (e.clientX - this.lookPointer.x) * 2.1 * this.sensitivity;
        this.look.dy += (e.clientY - this.lookPointer.y) * 2.1 * this.sensitivity;
        this.lookPointer.x = e.clientX;
        this.lookPointer.y = e.clientY;
      } else if (this.touchAim?.id === e.pointerId) {
        this.touchAim.x = e.clientX;
        this.touchAim.y = e.clientY;
      }
    });
    const end = (e) => {
      if (this.stick?.id === e.pointerId) {
        this.stick = null;
        this.move.x = this.move.y = 0;
        inner.style.transform = '';
        knob.classList.remove('on');
      }
      if (this.lookPointer?.id === e.pointerId) this.lookPointer = null;
      if (this.touchAim?.id === e.pointerId) { this.touchAim.done = true; this.held.delete('fire'); }
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);

    // on-screen buttons
    for (const btn of document.querySelectorAll('[data-btn]')) {
      const name = btn.dataset.btn;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        try { btn.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
        if (name === 'sprint') { this.sprintToggle = !this.sprintToggle; btn.classList.toggle('on', this.sprintToggle); return; }
        if (name === 'aim') { this.aimToggle = !this.aimToggle; btn.classList.toggle('on', this.aimToggle); return; }
        this.held.add(name);
        this.pressed.add(name);
        btn.classList.add('down');
      });
      const up = () => { this.held.delete(name); btn.classList.remove('down'); };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // keyboard
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      const a = KEYMAP[e.code];
      if (a) { this.pressed.add(a); this.held.add(a); }
      if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      const a = KEYMAP[e.code];
      if (a) this.held.delete(a);
    });
    addEventListener('blur', () => { this.keys.clear(); this.held.clear(); });

    // mouse (the touch layer lies over the canvas, so listen on both)
    const onMouseDown = (e) => {
      if (!this.enabled) return;
      if (e.sourceCapabilities?.firesTouchEvents || performance.now() - (this.lastTouch ?? -1e9) < 900) return;
      if (e.target.closest?.('button')) return;
      this.touch = false;
      document.body.classList.remove('touch');
      if (this.mode === '3d' && document.pointerLockElement !== canvas) {
        this.requestLock();
        if (!this.lockFailed) return;
      }
      if (e.button === 0) { this.held.add('fire'); this.pressed.add('fire'); }
      if (e.button === 2) this.held.add('aim');
    };
    canvas.addEventListener('mousedown', onMouseDown);
    layer.addEventListener('mousedown', onMouseDown);
    layer.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.held.delete('fire');
      if (e.button === 2) this.held.delete('aim');
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) {
        this.look.dx += e.movementX * this.sensitivity;
        this.look.dy += e.movementY * this.sensitivity;
      } else {
        // no pointer lock (refused by the page's frame): free mouse look
        if (this.lockFailed && this.mode === '3d' && this.enabled) {
          this.look.dx += (e.movementX || 0) * this.sensitivity * 1.4;
          this.look.dy += (e.movementY || 0) * this.sensitivity * 1.4;
        }
        this.mouse.x = e.clientX;
        this.mouse.y = e.clientY;
        this.mouse.inside = true;
      }
    });
    document.addEventListener('mouseleave', () => { this.mouse.inside = false; });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; });
    document.addEventListener('pointerlockchange', () => { if (this.locked) this.lockFailed = false; });
    canvas.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
  }

  get locked() { return document.pointerLockElement === this.canvas; }

  /** Asks for pointer lock; some embedding frames refuse it, then the free-mouse fallback is used. */
  requestLock() {
    if (this.touch || this.locked) return;
    if (!this.canvas.requestPointerLock) { this.lockFailed = true; return; }
    try {
      const r = this.canvas.requestPointerLock();
      if (r && r.catch) r.catch(() => { this.lockFailed = true; });
    } catch {
      this.lockFailed = true;
    }
    // some frames neither grant nor refuse it
    clearTimeout(this.lockTimer);
    this.lockTimer = setTimeout(() => { if (!this.locked) this.lockFailed = true; }, 700);
  }

  moveVector() {
    let x = this.move.x;
    let y = this.move.y;
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }

  get sprint() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.sprintToggle; }
  get aiming() { return this.held.has('aim') || !!this.aimToggle; }

  consumeLook() {
    // free-mouse fallback: keep turning while the cursor rests at a side edge
    if (this.lockFailed && this.mode === '3d' && this.mouse.inside && !this.touch) {
      const ex = this.mouse.x / innerWidth;
      if (ex < 0.05) this.look.dx -= 12 * this.sensitivity;
      else if (ex > 0.95) this.look.dx += 12 * this.sensitivity;
    }
    const l = { dx: this.look.dx, dy: this.look.dy };
    this.look.dx = this.look.dy = 0;
    return l;
  }

  consumeWheel() { const w = this.wheel; this.wheel = 0; return w; }

  take(name) {
    const had = this.pressed.has(name);
    this.pressed.delete(name);
    return had;
  }

  reset() {
    this.move.x = this.move.y = 0;
    this.held.clear();
    this.pressed.clear();
    this.stick = null;
    this.lookPointer = null;
    this.touchAim = null;
    this.look.dx = this.look.dy = 0;
    this.layer.querySelector('#stick')?.classList.remove('on');
  }
}

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

/** Third-person camera over the right shoulder. */
export class ThirdPerson {
  constructor(camera) {
    this.camera = camera;
    this.yaw = Math.PI / 2;
    this.pitch = 0.08;
    this.aim = 0;
    this.kick = 0;
    this.shake = 0;
    this.pos = null;
    this.fov = 62;
    this.side = 1;
  }

  reset(yaw = Math.PI / 2) { this.yaw = yaw; this.pitch = 0.08; this.pos = null; this.kick = 0; }

  applyLook(l, zoom = 1) {
    const s = 0.0024 / zoom;
    this.yaw -= l.dx * s;
    this.pitch = THREE.MathUtils.clamp(this.pitch + l.dy * s, -0.95, 0.95);
  }

  forward(out = new THREE.Vector3()) {
    const p = this.pitch - this.kick;
    return out.set(Math.sin(this.yaw) * Math.cos(p), -Math.sin(p), Math.cos(this.yaw) * Math.cos(p));
  }

  update(dt, player, world, { aiming, zoom = 1, crouch = 0 }) {
    this.aim += ((aiming ? 1 : 0) - this.aim) * (1 - Math.exp(-dt * 12));
    this.kick *= Math.exp(-dt * 7);
    const a = this.aim;
    const dist = THREE.MathUtils.lerp(2.55, 1.15, a);
    const side = THREE.MathUtils.lerp(0.5, 0.58, a) * this.side;
    const height = THREE.MathUtils.lerp(1.62, 1.58, a) - crouch;
    const head = _v.set(player.pos.x, height, player.pos.z);
    const fwd = this.forward(_d);
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    // shoulder pivot, pulled in when the wall is close on the right
    let sideMax = side;
    const sh = world.raycast(head, right.clone().multiplyScalar(Math.sign(side)), Math.abs(side) + 0.25);
    if (sh) sideMax = Math.sign(side) * Math.max(0.05, sh.t - 0.25);
    const pivot = head.clone().addScaledVector(right, sideMax);
    const back = fwd.clone().negate();
    let d = dist;
    const hit = world.raycast(pivot, back, dist + 0.2);
    if (hit) d = Math.max(0.25, hit.t - 0.2);
    const want = pivot.clone().addScaledVector(back, d);
    want.y = Math.max(0.3, Math.min(world.H - 0.15, want.y));
    if (!this.pos) this.pos = want.clone();
    // follow tightly (the camera must never lag when aiming)
    this.pos.lerp(want, 1 - Math.exp(-dt * (hit ? 30 : 22)));
    if (hit && this.pos.distanceTo(pivot) > d) this.pos.copy(want);
    const cam = this.camera;
    cam.position.copy(this.pos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.2);
      const s = this.shake * this.shake * 0.08;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
    }
    cam.lookAt(cam.position.clone().add(fwd));
    const fov = THREE.MathUtils.lerp(62, 50, a) / (aiming ? zoom : 1);
    this.fov += (fov - this.fov) * (1 - Math.exp(-dt * 14));
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    this.distToPlayer = this.pos.distanceTo(head);
  }
}

/** Side camera for the 2D mode (looks along -Z into the cut-away level). */
export class SideView {
  constructor(camera) {
    this.camera = camera;
    this.pos = null;
    this.lead = 0;
    this.shake = 0;
    this.kick = 0;
    this.fov = 24;
    this.dist = 8.4;
  }

  reset() { this.pos = null; }

  update(dt, player, world, { laneZ, facing }) {
    const cam = this.camera;
    this.lead += (facing * 1.6 - this.lead) * (1 - Math.exp(-dt * 2.5));
    const aspect = cam.aspect;
    // keep a similar framing on tall and wide screens
    const dist = this.dist * THREE.MathUtils.clamp(1.9 / aspect, 0.85, 1.6);
    let x = player.pos.x + this.lead;
    const halfW = Math.tan(THREE.MathUtils.degToRad(this.fov / 2)) * dist * aspect;
    x = THREE.MathUtils.clamp(x, Math.min(world.L / 2, halfW - 0.6), Math.max(world.L / 2, world.L - halfW + 0.6));
    const want = new THREE.Vector3(x, world.H * 0.5 + 0.05, laneZ + dist);
    if (!this.pos) this.pos = want.clone();
    this.pos.x += (want.x - this.pos.x) * (1 - Math.exp(-dt * 5));
    this.pos.y += (want.y - this.pos.y) * (1 - Math.exp(-dt * 5));
    this.pos.z += (want.z - this.pos.z) * (1 - Math.exp(-dt * 4));
    cam.position.copy(this.pos);
    this.kick *= Math.exp(-dt * 10);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.2);
      const s = this.shake * this.shake * 0.06;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
    }
    cam.position.y += this.kick * 0.05;
    cam.lookAt(cam.position.x, cam.position.y - 0.02, cam.position.z - 10);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }

  /** Screen point → world point on the plane z = laneZ. */
  screenToLane(sx, sy, laneZ, out = new THREE.Vector3()) {
    const cam = this.camera;
    const ndc = new THREE.Vector3((sx / innerWidth) * 2 - 1, -(sy / innerHeight) * 2 + 1, 0.5);
    ndc.unproject(cam);
    const dir = ndc.sub(cam.position).normalize();
    const t = (laneZ - cam.position.z) / dir.z;
    return out.copy(cam.position).addScaledVector(dir, t);
  }
}
