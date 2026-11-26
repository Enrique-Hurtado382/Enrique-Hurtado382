// Chasis: bucle principal, coches, efectos, sonido, menú y HUD.
import * as THREE from 'three';
import { Terrain, SURFACES, S } from './physics/terrain.js';
import { World } from './physics/world.js';
import { Vehicle } from './physics/vehicle.js';
import { RPM } from './physics/powertrain.js';
import { MAP } from './world/map.js';
import { makeProp, makeDebris } from './world/props.js';
import { CARS, byId } from './vehicles/specs.js';
import { buildCollider, buildFloats } from './vehicles/collision.js';
import { Env, TIMES } from './render/env.js';
import { WorldVisual } from './render/terrain.js';
import { CarVisual } from './render/car.js';
import { buildWheel } from './render/wheel.js';
import { Effects } from './render/fx.js';
import { CameraRig, CAMERAS } from './render/camera.js';
import { Input } from './ui/input.js';
import { Hud } from './ui/hud.js';
import { Audio } from './audio/audio.js';
import { clamp } from './physics/util.js';
import { App } from '@capacitor/app';

const $ = (id) => document.getElementById(id);
const PARAMS = new URLSearchParams(location.search);
const DEBUG = new Set((PARAMS.get('debug') || '').split(',').filter(Boolean));
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('chasis.' + k);
      return v === null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('chasis.' + k, JSON.stringify(v));
    } catch {}
  },
};

const TELEPORTS = [
  ['Plaza (inicio)', 0, 0, 0],
  ['Pista recta', 0, 45, 0],
  ['Saltos', -103, 60, 0],
  ['Mesa y whoops (tierra)', -123, 95, 0],
  ['Rompemuelles y baches', 56, 62, 0],
  ['Ondulaciones', 76, 62, 0],
  ['Articulación (cruce de ejes)', 96, 62, 0],
  ['Bordillos, empedrado y vías', 116, 62, 0],
  ['Pendientes', 142, 62, 0],
  ['Carril de tierra', -44, 23, -Math.PI / 2],
  ['Carril de arena', -44, 9, -Math.PI / 2],
  ['Carril de barro', -44, -5, -Math.PI / 2],
  ['Carril de agua', -44, -20, -Math.PI / 2],
  ['Zona de choques (muro)', 90, -45, Math.PI],
  ['Poste y bloque', 132, -95, Math.PI],
  ['Pista de derrape', 0, -60, Math.PI],
];

class Game {
  constructor() {
    this.settings = {
      quality: store.get('quality', matchMedia('(pointer: coarse)').matches ? 'baja' : 'media'),
      volume: store.get('volume', 0.8),
      car: store.get('car', 'eleanor'),
      colors: store.get('colors', {}),
      assist: store.get('assist', true),
      time: 'day',
      touch: store.get('touch', matchMedia('(pointer: coarse)').matches),
    };
    this.timeScale = 1;
    this.slowValue = 0.25;
    this.paused = false;
    this.cars = [];
    this.props = [];
    this.debris = [];
    this.time = 0;
    this.lastBlink = false;
    this.horn = false;
  }

  async boot() {
    const bar = $('load-bar'), text = $('load-text');
    let done = 0;
    const total = 6;
    const step = (msg) => {
      done++;
      bar.style.width = Math.min(100, (done / total) * 100) + '%';
      if (msg) text.textContent = msg;
    };
    this.env = new Env($('view'), this.settings.quality);
    this.scene = this.env.scene;
    this.terrain = new Terrain(MAP);
    this.world = new World(this.terrain);
    step('Construyendo el mapa…');
    await frame();
    this.skyInfo = await fetch('sky/skies.json').then((r) => r.json());
    await this.env.loadSky('day', this.skyInfo);
    this.env.setTime('day');
    step('Cielo listo');
    await frame();
    this.worldVis = new WorldVisual(this.scene, this.terrain, MAP);
    step('Terreno listo');
    await frame();
    this.fx = new Effects(this.scene, this.terrain);
    this.camera = new CameraRig(this.env.camera, this.terrain);
    this.input = new Input();
    this.hud = new Hud();
    this.audio = new Audio();
    this.spawnProps();
    this.spawnPlayer(this.settings.car);
    step('Coches listos');
    await frame();
    // sonido: el contexto se crea ya (suspendido) para decodificar
    try {
      await this.audio.init();
      await Promise.all(CARS.filter((c) => c.audio.kind === 'samples').map((c) => this.audio.loadCar(c)));
      this.audio.setCar(this.player.spec);
      this.audio.setVolume(this.settings.volume);
    } catch (e) {
      console.warn('audio', e);
    }
    step('Sonido listo');
    this.bindUI();
    this.env.applyQuality(this.settings.quality);
    if (PARAMS.get('scale')) {
      this.env.renderer.setPixelRatio(+PARAMS.get('scale'));
      this.env.resize();
    }
    window.addEventListener('resize', () => this.env.resize());
    step('¡Listo!');
    $('btn-start').hidden = false;
    $('btn-start').onclick = () => this.begin();
    window.__ready = true;
    this.last = performance.now();
    requestAnimationFrame((t) => this.loop(t));
    // otras horas del día en segundo plano
    this.env.loadSky('sunset', this.skyInfo).catch(() => {});
    this.env.loadSky('night', this.skyInfo).catch(() => {});
  }

  begin() {
    $('loading').hidden = true;
    $('hud').hidden = false;
    $('touch').hidden = !this.settings.touch;
    document.body.classList.toggle('touch-mode', !!this.settings.touch);
    this.audio.unlock();
    this.started = true;
    this.startEngine(this.player);
    this.hud.toast('Esc: menú · C: cámaras · T: cámara lenta', 3.5);
  }

  // ---------------- coches ----------------
  createCar(id, x, z, yaw, opts = {}) {
    const spec = byId(id);
    const vehicle = new Vehicle(spec, this.terrain);
    vehicle.place(x, 0, z, yaw);
    vehicle.steerAssist = this.settings.assist;
    const collider = buildCollider(spec);
    const floats = buildFloats(spec);
    const entity = this.world.add({ kind: 'vehicle', vehicle, body: vehicle.body, collider, floats });
    const color = opts.color || this.settings.colors[id] || spec.paint.color;
    const visual = new CarVisual(spec, vehicle, collider, { color, realLights: !!opts.player });
    this.scene.add(visual.root);
    const car = { spec, vehicle, collider, entity, visual, color, player: !!opts.player, lights: { head: 0, fog: false, indL: false, indR: false, hazard: false } };
    entity.car = car;
    for (const u of vehicle.units) {
      u.engine.running = u.engine.electric;
      u.engine.omega = 0;
    }
    visual.update(0, car.lights);
    this.cars.push(car);
    return car;
  }

  removeCar(car) {
    this.world.remove(car.entity);
    this.scene.remove(car.visual.root);
    car.visual.dispose();
    this.cars = this.cars.filter((c) => c !== car);
  }

  spawnPlayer(id, pos) {
    const p = pos || { x: MAP.spawn.x, z: MAP.spawn.z, yaw: MAP.spawn.yaw };
    let lights;
    if (this.player) {
      lights = this.player.lights;
      this.removeCar(this.player);
    }
    this.player = this.createCar(id, p.x, p.z, p.yaw, { player: true });
    if (lights) this.player.lights = lights;
    this.player.vehicle.transmission = this.player.spec.powertrain.electric ? 'auto' : store.get('trans', 'auto');
    this.settings.car = id;
    store.set('car', id);
    this.camera.snap = true;
    if (this.audio?.ready) {
      this.audio.setCar(this.player.spec);
      if (this.started) this.startEngine(this.player);
    }
    this.refreshMenu?.();
    $('car-name').textContent = this.player.spec.name;
  }

  startEngine(car) {
    const v = car.vehicle;
    if (v.engine.hydrolocked) {
      this.hud.toast('El motor está ahogado (hidrobloqueo). Repara el coche.');
      return;
    }
    for (const u of v.units) u.engine.start();
    v.ignition = true;
    if (car.player) this.audio.engineStart();
  }

  toggleEngine() {
    const v = this.player.vehicle;
    if (v.engine.running || v.engine.starting > 0) {
      for (const u of v.units) u.engine.stop();
      v.ignition = false;
      this.hud.toast('Motor apagado');
    } else this.startEngine(this.player);
  }

  spawnParked(id) {
    const b = this.player.vehicle.body;
    const fwd = this.player.vehicle.forward();
    const x = b.pos[0] + fwd[0] * 14, z = b.pos[2] + fwd[2] * 14;
    const yaw = Math.atan2(fwd[0], fwd[2]) + Math.PI / 2;
    const car = this.createCar(id, x, z, yaw, { color: byId(id).colors[Math.floor(Math.random() * 6)] });
    car.vehicle.input.handbrake = 1;
    this.hud.toast(`${car.spec.short} estacionado delante`);
  }

  repair() {
    const v = this.player.vehicle;
    const b = v.body;
    const fwd = v.forward();
    const yaw = Math.atan2(fwd[0], fwd[2]);
    const pos = { x: b.pos[0], z: b.pos[2], yaw };
    this.spawnPlayer(this.player.spec.id, pos);
    this.hud.toast('Coche reparado');
  }

  resetCar() {
    const v = this.player.vehicle;
    const b = v.body;
    const fwd = v.forward();
    const yaw = Math.atan2(fwd[0], fwd[2]);
    const running = v.engine.running;
    v.place(b.pos[0], 0.4, b.pos[2], yaw);
    for (const u of v.units) {
      if (running) {
        u.engine.running = true;
        u.engine.omega = (u.engine.spec.idle || 0) / RPM;
      }
    }
    for (const f of this.player.entity.floats) f.flood = 0;
    this.camera.snap = true;
  }

  teleport(x, z, yaw) {
    const v = this.player.vehicle;
    const running = v.engine.running;
    v.place(x, 0.2, z, yaw);
    if (running) for (const u of v.units) u.engine.omega = (u.engine.spec.idle || 0) / RPM;
    this.camera.snap = true;
  }

  spawnProps() {
    for (const p of MAP.props) {
      const e = makeProp(p.type);
      const y = this.terrain.heightAt(p.x, p.z) + (p.y !== undefined ? p.y - 0.5 + e.comY : e.comY) + 0.005;
      e.body.pos = [p.x, y, p.z];
      e.body.updateDerived();
      e.body.sleeping = true;
      this.world.add(e);
      this.scene.add(e.visual);
      this.props.push(e);
    }
  }

  clearExtras() {
    for (const c of [...this.cars]) if (!c.player) this.removeCar(c);
    for (const d of this.debris) {
      this.world.remove(d);
      this.scene.remove(d.visual);
    }
    this.debris = [];
    for (const p of this.props) {
      this.world.remove(p);
      this.scene.remove(p.visual);
    }
    this.props = [];
    this.spawnProps();
    this.fx.marks.clear();
    this.hud.toast('Mapa limpio');
  }

  // ---------------- piezas sueltas → escombros ----------------
  spawnDebris(car, ev) {
    const group = ev.group;
    const world = ev.world;
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    world.decompose(pos, quat, scl);
    const centerW = ev.center.clone().applyQuaternion(quat).add(pos);
    group.parent?.remove(group);
    const d = makeDebris(group, ev.center, ev.size, ev.mass);
    d.body.pos = [centerW.x, centerW.y, centerW.z];
    d.body.quat = [quat.x, quat.y, quat.z, quat.w];
    d.body.updateDerived();
    const vb = car.vehicle.body;
    const pv = vb.pointVel(centerW.x, centerW.y, centerW.z, [0, 0, 0]);
    d.body.vel = [pv[0] + (Math.random() - 0.5) * 1.5, pv[1] + Math.random() * 1.5, pv[2] + (Math.random() - 0.5) * 1.5];
    d.body.angVel = [(Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4];
    d.noCollide = car.entity;
    d.noCollideTimer = 0.25;
    this.world.add(d);
    this.scene.add(d.visual);
    this.debris.push(d);
    if (this.debris.length > 50) {
      const old = this.debris.shift();
      this.world.remove(old);
      this.scene.remove(old.visual);
    }
  }

  spawnWheelDebris(car, w) {
    const vis = car.visual.wheelVis[w.index];
    const p = new THREE.Vector3();
    vis.getWorldPosition(p);
    const q = new THREE.Quaternion();
    vis.getWorldQuaternion(q);
    vis.visible = false;
    const wheel = buildWheel(car.spec, w.front, w.side);
    const size = new THREE.Vector3(w.width, w.radius * 1.6, w.radius * 1.6);
    const d = makeDebris(wheel, new THREE.Vector3(), size, 24);
    // esferas alrededor de la banda
    d.collider = new (d.collider.constructor)(
      Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return { x: 0, y: Math.cos(a) * w.radius * 0.8, z: Math.sin(a) * w.radius * 0.8, r: w.radius * 0.24 };
      }),
      { friction: 0.8, stiffness: 1.5e5 }
    );
    d.body.pos = [p.x, p.y, p.z];
    d.body.quat = [q.x, q.y, q.z, q.w];
    d.body.updateDerived();
    const pv = car.vehicle.body.pointVel(p.x, p.y, p.z, [0, 0, 0]);
    d.body.vel = [pv[0], pv[1] + 1, pv[2]];
    d.body.angVel = [w.omega * 0.5, 0, 0];
    d.noCollide = car.entity;
    this.world.add(d);
    this.scene.add(d.visual);
    this.debris.push(d);
  }

  // ---------------- bucle ----------------
  loop(t) {
    requestAnimationFrame((tt) => this.loop(tt));
    this.frames = (this.frames || 0) + 1;
    const rdt = Math.min(0.05, Math.max(0.001, (t - this.last) / 1000));
    this.last = t;
    this.time += rdt;
    const inp = this.input.update(rdt);
    const car = this.player;
    const v = car.vehicle;
    const free = this.camera.mode === 'free';
    const drive = this.started && !free && !this.menuOpen;
    v.input.throttle = drive ? inp.throttle : 0;
    v.input.brake = drive ? inp.brake : 0;
    v.input.steer = drive ? inp.steer : 0;
    v.input.handbrake = drive ? inp.handbrake : this.started ? 0 : 1;
    v.input.analogSteer = inp.analogSteer;
    v.steerAssist = this.settings.assist && !inp.analogSteer;
    const simDt = this.paused ? 0 : rdt * this.timeScale;
    for (const d of this.debris) {
      if (d.noCollideTimer !== undefined) {
        d.noCollideTimer -= simDt;
        if (d.noCollideTimer <= 0) d.noCollide = null;
      }
    }
    if (simDt > 0) this.world.update(simDt);
    this.handlePhysicsEvents(simDt);
    // visuales
    for (const c of this.cars) {
      c.visual.update(simDt, this.lightState(c));
      this.handleCarEvents(c);
      this.carEffects(c, simDt);
    }
    for (const e of [...this.props, ...this.debris]) {
      const b = e.body;
      e.visual.position.set(b.pos[0], b.pos[1], b.pos[2]);
      e.visual.quaternion.set(b.quat[0], b.quat[1], b.quat[2], b.quat[3]);
    }
    this.fx.update(simDt);
    this.fx.marks.update();
    this.camera.update(simDt, rdt, car, inp);
    const bp = v.body.pos;
    this.env.follow(new THREE.Vector3(bp[0], bp[1], bp[2]));
    this.worldVis.updateWater(this.time);
    this.underwater();
    // intermitentes (tic-tac)
    const blink = (car.visual.blink || 0) < 0.36;
    const anyInd = car.lights.indL || car.lights.indR;
    const tick = anyInd && blink !== this.lastBlink;
    this.lastBlink = blink;
    if (this.started) {
      this.hud.update(rdt, car, { ...this.lightState(car), timeScale: this.timeScale, paused: this.paused });
      const inside = this.camera.mode === 'driver';
      this.audio.update(rdt, {
        vehicle: v,
        timeScale: this.paused ? 0.05 : this.timeScale,
        paused: this.paused,
        inside,
        scrape: this.scrapeLevel || 0,
        scrapeSpeed: this.scrapeSpeed || 0,
        inWater: car.entity.inWater > 0,
        blinkTick: tick,
        horn: this.horn,
      });
      this.scrapeLevel = Math.max(0, (this.scrapeLevel || 0) - rdt * 6);
      if (this.audio.pops !== this.lastPops) {
        this.lastPops = this.audio.pops;
        this.exhaustFlame(car);
      }
    }
    const t1 = performance.now();
    if (!DEBUG.has('norender') && !this.noRender) this.env.render();
    this.cpuMs = (this.cpuMs || 0) * 0.9 + (t1 - t) * 0.1;
  }

  lightState(c) {
    const v = c.vehicle;
    const L = c.lights;
    const brake = v.brakePedal > 0.05 || (v.input.handbrake > 0.5 && c.player);
    return {
      head: L.head,
      fog: L.fog,
      indL: L.indL || L.hazard,
      indR: L.indR || L.hazard,
      brake: brake && (v.engine.running || v.engine.electric),
      reverse: v.gearbox.gear === -1 && (v.engine.running || v.engine.electric),
    };
  }

  handlePhysicsEvents(simDt) {
    const evs = this.world.collectEvents();
    const camPos = this.env.camera.position;
    for (const ev of evs) {
      const isCar = ev.e.kind === 'vehicle';
      const isPlayer = ev.e === this.player.entity;
      if (ev.type === 'impact') {
        const dist = camPos.distanceTo(new THREE.Vector3(ev.x, ev.y, ev.z));
        const I = clamp((ev.speed - 1.5) / 16, 0, 1);
        if (!isCar && ev.e.kind === 'prop') {
          if (ev.speed > 2) this.audio.thump(I * 0.6, this.timeScale);
          continue;
        }
        if (isCar) {
          const hard = ev.other || ev.e.crushed;
          if (hard && ev.speed > 2.5) this.audio.crash(I, dist, this.timeScale);
          else if (ev.speed > 3) this.audio.thump(I, this.timeScale);
          if (ev.speed > 4) {
            const n = Math.round(6 + I * 30);
            for (let i = 0; i < n; i++) this.fx.spark(ev.x, ev.y, ev.z, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6);
            for (let i = 0; i < I * 6; i++) this.fx.dust(ev.x, ev.y, ev.z, (Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2, [0.5, 0.5, 0.5], 0.4, 1.2);
          }
          if (isPlayer) this.camera.shake = Math.max(this.camera.shake, I * 1.5);
          ev.e.crushed = false;
        } else if (ev.speed > 3) this.audio.thump(I * 0.5, this.timeScale);
      } else if (ev.type === 'scrape') {
        const hard = ev.surface === -1 || ev.surface === S.ASPHALT || ev.surface === S.CONCRETE || ev.surface === S.COBBLE;
        if (isCar && hard) {
          const n = Math.ceil(ev.level * 6 * Math.min(1, simDt * 60));
          for (let i = 0; i < n; i++) this.fx.spark(ev.x, ev.y + 0.02, ev.z, (ev.vx || 0) * 0.4 + (Math.random() - 0.5) * 3, Math.random() * 2.5, (ev.vz || 0) * 0.4 + (Math.random() - 0.5) * 3);
          if (isPlayer || camPos.distanceTo(new THREE.Vector3(ev.x, ev.y, ev.z)) < 20) {
            this.scrapeLevel = Math.max(this.scrapeLevel || 0, ev.level);
            this.scrapeSpeed = Math.hypot(ev.vx || 0, ev.vz || 0);
          }
        } else if (isCar && ev.surface >= 0) {
          const s = SURFACES[ev.surface];
          if (s.dust) this.fx.dust(ev.x, ev.y, ev.z, 0, 0.5, 0, [0.5, 0.42, 0.33], 0.5, 1.5);
        }
      } else if (ev.type === 'splash') {
        const [x, y, z] = ev.pos;
        const I = clamp(ev.strength / 8, 0, 1);
        for (let i = 0; i < 20 + I * 120; i++) {
          const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 5 * I;
          this.fx.droplet(x, y, z, Math.cos(a) * s, 2 + Math.random() * 6 * I, Math.sin(a) * s, 0.08 + Math.random() * 0.15, 1.5);
        }
        this.audio.splash(I, camPos.distanceTo(new THREE.Vector3(x, y, z)));
      } else if (ev.type === 'spray') {
        const [x, y, z] = ev.pos;
        const n = Math.ceil(Math.min(ev.strength, 20) * 0.6 * Math.min(1, simDt * 60));
        for (let i = 0; i < n; i++) this.fx.droplet(x + (Math.random() - 0.5), y, z + (Math.random() - 0.5), (Math.random() - 0.5) * 3, 1.5 + Math.random() * ev.strength * 0.25, (Math.random() - 0.5) * 3, 0.07 + Math.random() * 0.1, 1.1);
      }
    }
  }

  handleCarEvents(c) {
    const vis = c.visual;
    const camPos = this.env.camera.position;
    while (vis.events.length) {
      const ev = vis.events.shift();
      if (ev.type === 'detach') {
        this.spawnDebris(c, ev);
        if (c.player) this.hud.toast(partName(ev.part) + ' desprendido');
        this.audio.crash(0.35, camPos.distanceTo(c.visual.root.position), this.timeScale);
      } else if (ev.type === 'glass') {
        const p = ev.pos;
        for (let i = 0; i < 70; i++) this.fx.shard(p.x + (Math.random() - 0.5) * ev.size.x, p.y + (Math.random() - 0.5) * ev.size.y, p.z + (Math.random() - 0.5) * ev.size.z, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4);
        this.audio.glass(1, camPos.distanceTo(p), this.timeScale);
      } else if (ev.type === 'light') {
        const p = ev.pos;
        for (let i = 0; i < 18; i++) this.fx.shard(p.x, p.y, p.z, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3);
        this.audio.glass(0.4, camPos.distanceTo(p), this.timeScale);
      } else if (ev.type === 'loose') {
        this.audio.thump(0.5, this.timeScale);
      } else if (ev.type === 'engineDamage' && c.player) {
        if (ev.level > 0.9) this.hud.toast('Motor destrozado');
        else if (ev.level > 0.4) this.hud.toast('Motor dañado: pierde potencia');
      }
    }
    for (const w of c.vehicle.wheels) {
      if (w.brokenEvent) {
        w.brokenEvent = false;
        this.spawnWheelDebris(c, w);
        if (c.player) this.hud.toast('¡Rueda arrancada!');
      }
    }
  }

  // polvo, barro, agua, humo, marcas, suciedad, humo de motor, agua en el motor
  carEffects(c, dt) {
    if (dt <= 0) return;
    const v = c.vehicle;
    const fx = this.fx;
    const vis = c.visual;
    const rate = dt * 60;
    if (!c.markKey) c.markKey = Math.random().toString(36).slice(2);
    for (const w of v.wheels) {
      if (!w.contact || w.broken) {
        fx.marks.cut(c.markKey + w.index);
        continue;
      }
      const sur = w.surface;
      const s = SURFACES[sur];
      const speed = Math.abs(w.vx || 0);
      const slip = w.slipSpeed || 0;
      const p = w.point;
      const key = c.markKey + w.index;
      const X = w.X || [0, 0, 1];
      if (w.inWater > 0.03) {
        if (speed > 2 && Math.random() < rate * 0.5) fx.droplet(p[0], p[1] + w.inWater, p[2], -X[0] * speed * 0.3 + (Math.random() - 0.5) * 2, 1 + Math.random() * speed * 0.25, -X[2] * speed * 0.3 + (Math.random() - 0.5) * 2, 0.08 + Math.random() * 0.12, 1);
        vis.wet = 1;
        vis.dirt = Math.max(0, vis.dirt - dt * 0.05 * w.inWater);
        fx.marks.cut(key);
        continue;
      }
      if (sur === S.ASPHALT || sur === S.CONCRETE || sur === S.COBBLE) {
        if (slip > 2.5) fx.marks.add(key, p[0], p[1], p[2], 0, 1, 0, X[0], X[2], w.width * 0.85, [0.02, 0.02, 0.02], clamp((slip - 2.5) / 8, 0.15, 0.75));
        else fx.marks.cut(key);
        if (slip > 5.5 && Math.random() < rate * clamp((slip - 5) / 10, 0, 1)) fx.smoke(p[0], p[1] + 0.2, p[2], (Math.random() - 0.5) * 1.5, 0.6 + Math.random(), (Math.random() - 0.5) * 1.5, 0.92, 0.6, 3, 0.4);
      } else {
        const col = sur === S.MUD ? [0.16, 0.12, 0.08] : sur === S.SAND ? [0.42, 0.36, 0.26] : sur === S.GRASS ? [0.14, 0.17, 0.08] : [0.3, 0.22, 0.15];
        if (speed > 0.3) fx.marks.add(key, p[0], p[1] - (sur === S.MUD || sur === S.SAND ? w.sink * 0.3 : 0), p[2], 0, 1, 0, X[0], X[2], w.width * 0.95, col, sur === S.GRASS ? 0.35 : 0.6);
        const kick = speed * 0.15 + slip * 0.35;
        const dustCol = sur === S.SAND ? [0.78, 0.7, 0.55] : sur === S.GRASS ? [0.5, 0.5, 0.38] : [0.6, 0.5, 0.38];
        if (s.dust && (speed > 5 || slip > 3) && Math.random() < rate * clamp(kick / 6, 0, 0.9) * s.dust)
          fx.dust(p[0] + (Math.random() - 0.5) * 0.4, p[1] + 0.15, p[2] + (Math.random() - 0.5) * 0.4, -X[0] * kick * 0.3 + (Math.random() - 0.5), 0.5 + Math.random() * 1.2, -X[2] * kick * 0.3 + (Math.random() - 0.5), dustCol, 0.5 + Math.random() * 0.5, 2 + Math.random() * 1.5);
        if ((sur === S.MUD || sur === S.SAND || sur === S.DIRT) && (slip > 2 || speed > 6)) {
          const n = Math.random() < rate * clamp(slip / 8 + speed / 40, 0, 1.5) ? 1 + Math.floor(slip / 6) : 0;
          const cc = sur === S.MUD ? [0.12, 0.09, 0.06] : sur === S.SAND ? [0.6, 0.52, 0.38] : [0.35, 0.26, 0.17];
          for (let i = 0; i < n; i++) {
            const sp = slip * 0.5 + speed * 0.15;
            fx.chunk(p[0], p[1] + 0.05, p[2], -X[0] * sp + (Math.random() - 0.5) * 2, 1 + Math.random() * sp * 0.5, -X[2] * sp + (Math.random() - 0.5) * 2, cc, 0.03 + Math.random() * 0.05, 1.2);
          }
        }
        // la carrocería se ensucia
        const gain = sur === S.MUD ? 0.05 : sur === S.SAND ? 0.012 : sur === S.DIRT ? 0.015 : 0.004;
        vis.dirt = Math.min(1, vis.dirt + dt * gain * clamp((speed + slip) / 10, 0, 2));
        if (sur === S.MUD) {
          vis.wet = Math.min(1, vis.wet + dt * 0.3);
          vis.paint.userData.uniforms.uDirtColor.value.setRGB(0.2, 0.15, 0.1);
        } else if (sur === S.SAND) vis.paint.userData.uniforms.uDirtColor.value.lerp(new THREE.Color(0.55, 0.48, 0.36), dt * 0.2);
        else if (sur === S.DIRT) vis.paint.userData.uniforms.uDirtColor.value.lerp(new THREE.Color(0.45, 0.34, 0.24), dt * 0.2);
      }
    }
    vis.wet = Math.max(0, vis.wet - dt * 0.02);
    // humo de motor dañado
    const dmg = v.engine.damage;
    if (!v.engine.electric && dmg > 0.25 && (v.engine.running || dmg > 0.9) && Math.random() < rate * dmg * 0.5) {
      const eb = c.spec.engineBay;
      const p = vis.toWorld(new THREE.Vector3((Math.random() - 0.5) * 0.6, eb.y + 0.3, eb.z));
      const shade = 0.75 - dmg * 0.6;
      fx.smoke(p.x, p.y, p.z, (Math.random() - 0.5) * 0.4, 0.8 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4, shade, 0.4, 3.5, 0.5);
    }
    // agua en la admisión → hidrobloqueo (combustión) / cortocircuito (eléctrico)
    const e = c.entity;
    if (e.inWater > 0) {
      e.floodBoost = 1 + (v.windowsBroken || 0) * 5;
      if (!v.engine.electric && v.engine.running && c.spec.intake) {
        const ip = vis.toWorld(new THREE.Vector3(c.spec.intake.x, c.spec.intake.y, c.spec.intake.z));
        const w = this.terrain.waterAt(ip.x, ip.z);
        if (w && ip.y < w.level + w.sim.heightAt(ip.x, ip.z)) {
          for (const u of v.units) {
            u.engine.hydrolocked = true;
            u.engine.stop();
          }
          if (c.player) this.hud.toast('¡Entró agua al motor! Hidrobloqueo', 3);
          this.audio.thump(0.6);
        }
      }
      if (v.engine.electric && v.engine.running) {
        const cabin = e.floats.filter((f) => f.group === 'cabin');
        const flood = cabin.reduce((a, f) => a + f.flood, 0) / Math.max(1, cabin.length);
        if (flood > 0.8) {
          for (const u of v.units) {
            u.engine.running = false;
            u.engine.damage = 1;
          }
          if (c.player) this.hud.toast('Cortocircuito: el agua llegó a la electrónica', 3);
        }
      }
    }
  }

  exhaustFlame(c) {
    for (const ex of c.spec.exhaust) {
      const p = c.visual.toWorld(new THREE.Vector3(ex.x, ex.y, ex.z - 0.05));
      for (let i = 0; i < 6; i++) this.fx.emit('add', { x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 1.5, vy: Math.random() * 0.5, vz: (Math.random() - 0.5) * 1.5, r: 1.8, g: 0.7, b: 0.2, a: 0.9, size: 0.09 + Math.random() * 0.08, grow: 2, life: 0.08 + Math.random() * 0.06, age: 0, drag: 2, grav: 0, rot: 0 });
    }
  }

  underwater() {
    const cam = this.env.camera.position;
    const w = this.terrain.waterAt(cam.x, cam.z);
    const under = w && cam.y < w.level + w.sim.heightAt(cam.x, cam.z) - 0.02;
    $('underwater').style.opacity = under ? 1 : 0;
  }

  // ---------------- interfaz ----------------
  bindUI() {
    const inp = this.input;
    inp.bindTouch($('hud'));
    inp.on('menu', () => this.toggleMenu());
    inp.on('camera', () => this.cycleCamera());
    inp.on('freecam', () => this.setCamera(this.camera.mode === 'free' ? 'chase' : 'free'));
    for (let i = 1; i <= 8; i++) inp.on('cam' + i, () => this.setCamera(CAMERAS[i - 1].id));
    inp.on('slowmo', () => this.setSlow(this.timeScale < 0.999 ? 1 : this.slowValue));
    inp.on('pause', () => this.setPause(!this.paused));
    inp.on('lights', () => this.setHead((this.player.lights.head + 1) % 3));
    inp.on('fog', () => this.setFog(!this.player.lights.fog));
    inp.on('indL', () => this.setInd('L'));
    inp.on('indR', () => this.setInd('R'));
    inp.on('hazard', () => this.setInd('H'));
    inp.on('horn', (d) => (this.horn = !!d));
    inp.on('reset', () => this.resetCar());
    inp.on('repair', () => this.repair());
    inp.on('ignition', () => this.toggleEngine());
    inp.on('hud', () => ($('dash').hidden = !$('dash').hidden));
    inp.on('telemetry', () => this.setTele($('telemetry').hidden));
    inp.on('look', ({ dx, dy }) => this.camera.drag(dx, dy));
    inp.on('gearUp', () => this.shift(1));
    inp.on('gearDown', () => this.shift(-1));
    inp.on('neutral', () => {
      const gb = this.player.vehicle.gearbox;
      gb.shift(gb.gear === 0 ? 1 : 0);
    });
    // arrastrar para girar la cámara
    // Android: el botón "atrás" abre/cierra el menú en vez de salir
    try {
      App.addListener('backButton', () => {
        if (this.started) this.toggleMenu();
      });
      App.addListener('pause', () => this.audio.ctx?.suspend());
      App.addListener('resume', () => this.audio.unlock());
    } catch {}
    // el audio sólo puede arrancar tras un gesto del usuario
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    const canvas = $('view');
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    });
    window.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      this.camera.drag(e.clientX - drag.x, e.clientY - drag.y);
      drag.x = e.clientX;
      drag.y = e.clientY;
    });
    window.addEventListener('pointerup', () => (drag = null));
    canvas.addEventListener('wheel', (e) => this.camera.zoom(e.deltaY), { passive: true });

    // ---- menú ----
    $('menu-close').onclick = () => this.toggleMenu(false);
    for (const b of document.querySelectorAll('#tabs button'))
      b.onclick = () => {
        for (const x of document.querySelectorAll('#tabs button')) x.classList.toggle('on', x === b);
        for (const p of document.querySelectorAll('.panes section')) p.classList.toggle('on', p.dataset.pane === b.dataset.tab);
      };
    const list = $('car-list');
    for (const spec of CARS) {
      const b = document.createElement('button');
      b.className = 'card';
      b.dataset.car = spec.id;
      b.innerHTML = `<b>${spec.name}</b><small>${spec.desc}</small>`;
      b.onclick = () => {
        this.spawnPlayer(spec.id, this.currentPos());
        this.refreshMenu();
      };
      list.appendChild(b);
      const o = document.createElement('option');
      o.value = spec.id;
      o.textContent = spec.short;
      $('parked-type').appendChild(o);
    }
    $('btn-repair').onclick = () => this.repair();
    $('btn-reset').onclick = () => this.resetCar();
    $('btn-parked').onclick = () => this.spawnParked($('parked-type').value);
    $('btn-clear').onclick = () => this.clearExtras();
    const cams = $('cam-list');
    for (const c of CAMERAS) {
      const b = document.createElement('button');
      b.textContent = c.label;
      b.dataset.cam = c.id;
      b.onclick = () => this.setCamera(c.id);
      cams.appendChild(b);
    }
    $('fov').oninput = (e) => {
      this.camera.fovBase = +e.target.value;
      $('fov-v').textContent = e.target.value + '°';
    };
    $('slowmo').oninput = (e) => this.setSlow(+e.target.value, true);
    for (const b of document.querySelectorAll('[data-slow]')) b.onclick = () => this.setSlow(+b.dataset.slow, true);
    $('pause').onchange = (e) => this.setPause(e.target.checked);
    const times = $('times');
    for (const [k, t] of Object.entries(TIMES)) {
      const b = document.createElement('button');
      b.textContent = t.label;
      b.dataset.time = k;
      b.onclick = () => this.setTime(k);
      times.appendChild(b);
    }
    for (const b of document.querySelectorAll('[data-head]')) b.onclick = () => this.setHead(+b.dataset.head);
    $('fog').onchange = (e) => this.setFog(e.target.checked);
    $('ind-l').onclick = () => this.setInd('L');
    $('ind-r').onclick = () => this.setInd('R');
    $('ind-h').onclick = () => this.setInd('H');
    for (const b of document.querySelectorAll('[data-trans]'))
      b.onclick = () => {
        const v = this.player.vehicle;
        if (v.spec.powertrain.electric) return this.hud.toast('El Tesla tiene una sola marcha');
        v.transmission = b.dataset.trans;
        store.set('trans', v.transmission);
        this.refreshMenu();
      };
    for (const id of ['abs', 'tcs', 'esc'])
      $(id).onchange = (e) => {
        this.player.vehicle.aids[id] = e.target.checked;
      };
    $('assist').onchange = (e) => {
      this.settings.assist = e.target.checked;
      store.set('assist', e.target.checked);
    };
    const tp = $('teleports');
    for (const [name, x, z, yaw] of TELEPORTS) {
      const b = document.createElement('button');
      b.textContent = name;
      b.onclick = () => {
        this.teleport(x, z, yaw);
        this.toggleMenu(false);
      };
      tp.appendChild(b);
    }
    for (const b of document.querySelectorAll('[data-q]'))
      b.onclick = () => {
        this.settings.quality = b.dataset.q;
        store.set('quality', b.dataset.q);
        this.env.applyQuality(b.dataset.q);
        this.fx.limit = b.dataset.q === 'baja' ? 0.4 : 1;
        this.refreshMenu();
      };
    $('volume').oninput = (e) => {
      this.settings.volume = +e.target.value;
      store.set('volume', this.settings.volume);
      this.audio.setVolume(this.settings.volume);
      $('volume-v').textContent = Math.round(this.settings.volume * 100) + '%';
    };
    $('volume').value = this.settings.volume;
    $('volume-v').textContent = Math.round(this.settings.volume * 100) + '%';
    $('show-tele').onchange = (e) => this.setTele(e.target.checked);
    $('show-touch').onchange = (e) => {
      this.settings.touch = e.target.checked;
      store.set('touch', e.target.checked);
      $('touch').hidden = !e.target.checked;
      document.body.classList.toggle('touch-mode', e.target.checked);
    };
    this.refreshMenu();
  }

  currentPos() {
    const v = this.player.vehicle;
    const f = v.forward();
    return { x: v.body.pos[0], z: v.body.pos[2], yaw: Math.atan2(f[0], f[2]) };
  }

  refreshMenu() {
    if (!this.player) return;
    const v = this.player.vehicle;
    for (const b of document.querySelectorAll('#car-list .card')) b.classList.toggle('on', b.dataset.car === this.player.spec.id);
    const sw = $('colors');
    sw.innerHTML = '';
    for (const col of this.player.spec.colors) {
      const b = document.createElement('button');
      b.style.background = col;
      b.classList.toggle('on', col === this.player.color);
      b.onclick = () => this.setColor(col);
      sw.appendChild(b);
    }
    const pick = document.createElement('input');
    pick.type = 'color';
    pick.value = this.player.color;
    pick.oninput = (e) => this.setColor(e.target.value);
    sw.appendChild(pick);
    for (const b of document.querySelectorAll('#cam-list button')) b.classList.toggle('on', b.dataset.cam === this.camera.mode);
    for (const b of document.querySelectorAll('[data-head]')) b.classList.toggle('on', +b.dataset.head === this.player.lights.head);
    $('fog').checked = this.player.lights.fog;
    $('ind-l').classList.toggle('on', this.player.lights.indL);
    $('ind-r').classList.toggle('on', this.player.lights.indR);
    $('ind-h').classList.toggle('on', this.player.lights.hazard);
    for (const b of document.querySelectorAll('[data-trans]')) b.classList.toggle('on', b.dataset.trans === v.transmission);
    for (const id of ['abs', 'tcs', 'esc']) $(id).checked = v.aids[id];
    $('assist').checked = this.settings.assist;
    $('aids-note').textContent = v.spec.id === 'eleanor' ? 'El Eleanor es un clásico: viene sin ayudas electrónicas. Con 650 CV y sin control de tracción, dosifica el acelerador.' : '';
    for (const b of document.querySelectorAll('#times button')) b.classList.toggle('on', b.dataset.time === this.settings.time);
    for (const b of document.querySelectorAll('[data-q]')) b.classList.toggle('on', b.dataset.q === this.settings.quality);
    $('slowmo').value = this.timeScale;
    $('slowmo-v').textContent = this.timeScale.toFixed(2) + '×';
    $('pause').checked = this.paused;
    $('show-tele').checked = !$('telemetry').hidden;
    $('show-touch').checked = this.settings.touch;
    $('b-cam').textContent = CAMERAS.find((c) => c.id === this.camera.mode)?.label || '';
  }

  toggleMenu(force) {
    const m = $('menu');
    const open = force === undefined ? m.hidden : force;
    m.hidden = !open;
    this.menuOpen = open;
    this.refreshMenu();
  }

  setCamera(id) {
    this.camera.set(id, this.player);
    this.refreshMenu();
    this.hud.toast('Cámara: ' + CAMERAS.find((c) => c.id === id).label, 1.2);
  }

  cycleCamera() {
    const list = CAMERAS.filter((c) => c.id !== 'free');
    const i = list.findIndex((c) => c.id === this.camera.mode);
    this.setCamera(list[(i + 1) % list.length].id);
  }

  setSlow(v, remember) {
    this.timeScale = clamp(v, 0.02, 1);
    if (remember && v < 0.999) this.slowValue = this.timeScale;
    this.refreshMenu();
  }

  setPause(p) {
    this.paused = p;
    this.refreshMenu();
  }

  setTime(k) {
    if (!this.env.skies[k]) {
      this.hud.toast('Cargando cielo…');
      this.env.loadSky(k, this.skyInfo).then(() => this.setTime(k));
      return;
    }
    this.settings.time = k;
    this.env.setTime(k);
    this.worldVis.setNight(k === 'night');
    if (k === 'night' && this.player.lights.head === 0) this.setHead(1);
    this.refreshMenu();
  }

  setHead(h) {
    this.player.lights.head = h;
    this.hud.toast(['Faros apagados', 'Luces cortas', 'Luces largas'][h], 1);
    this.refreshMenu();
  }

  setFog(on) {
    this.player.lights.fog = on;
    this.refreshMenu();
  }

  setInd(which) {
    const L = this.player.lights;
    if (which === 'H') L.hazard = !L.hazard;
    else if (which === 'L') {
      L.indL = !L.indL;
      L.indR = false;
    } else {
      L.indR = !L.indR;
      L.indL = false;
    }
    this.refreshMenu();
  }

  setTele(on) {
    $('telemetry').hidden = !on;
    this.refreshMenu();
  }

  setColor(col) {
    this.player.color = col;
    this.player.visual.setColor(col);
    this.settings.colors[this.player.spec.id] = col;
    store.set('colors', this.settings.colors);
    this.refreshMenu();
  }

  shift(dir) {
    const v = this.player.vehicle;
    const gb = v.gearbox;
    if (v.spec.powertrain.electric || v.transmission === 'auto') {
      // en automático: R ← N ← D
      const order = [-1, 0, 1];
      const cur = gb.gear > 0 ? 1 : gb.gear;
      const i = order.indexOf(cur);
      const next = order[clamp(i + dir, 0, 2)];
      if (next !== cur) gb.shift(next);
    } else gb.shift(gb.gear + dir);
  }
}

function partName(p) {
  return (
    {
      hood: 'Capó', trunk: 'Maletero', doorL: 'Puerta izquierda', doorR: 'Puerta derecha', door2L: 'Puerta trasera izq.', door2R: 'Puerta trasera der.',
      bumperF: 'Paragolpes delantero', bumperR: 'Paragolpes trasero', mirrorL: 'Retrovisor izq.', mirrorR: 'Retrovisor der.', wing: 'Alerón', fenderFL: 'Aleta izq.', fenderFR: 'Aleta der.',
    }[p] || p
  );
}

function frame() {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

const game = new Game();
window.game = game;
game.boot().catch((e) => {
  console.error(e);
  $('load-text').textContent = 'Error al cargar: ' + e.message;
});
