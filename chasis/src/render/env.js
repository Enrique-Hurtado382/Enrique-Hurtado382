// Renderizador, cielo (HDR para reflejos + JPG de alta resolución de fondo),
// sol con sombras que siguen al coche, niebla, hora del día y postproceso.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export const TIMES = {
  day: { label: 'Día', sun: 2.7, sunColor: 0xfff4e6, env: 1.0, fog: 0xbfcad6, fogFar: 1800, exposure: 0.95, amb: 0.0 },
  sunset: { label: 'Atardecer', sun: 2.2, sunColor: 0xffb070, env: 0.85, fog: 0xc9a58c, fogFar: 1500, exposure: 1.05, amb: 0.0 },
  night: { label: 'Noche', sun: 0.18, sunColor: 0x9db4ff, env: 0.18, fog: 0x0a0d14, fogFar: 700, exposure: 1.15, amb: 0.03 },
};

// Cielo HDR guardado como PNG con codificación logarítmica:
// valor = 2^(byte/255 · log2(1 + máx)) − 1  (las páginas publicadas no sirven .hdr)
export async function loadEnvPng(url, vmax) {
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('No se pudo cargar ' + url));
    i.src = url;
  });
  const w = img.width, h = img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const src = ctx.getImageData(0, 0, w, h).data;
  const L = Math.log2(1 + vmax);
  const lut = new Uint16Array(256);
  for (let i = 0; i < 256; i++) lut[i] = THREE.DataUtils.toHalfFloat(Math.pow(2, (i / 255) * L) - 1);
  const data = new Uint16Array(w * h * 4);
  const one = THREE.DataUtils.toHalfFloat(1);
  for (let y = 0; y < h; y++) {
    const row = (h - 1 - y) * w; // la textura de datos va de abajo arriba
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, d = (row + x) * 4;
      data[d] = lut[src[s]];
      data[d + 1] = lut[src[s + 1]];
      data[d + 2] = lut[src[s + 2]];
      data[d + 3] = one;
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export class Env {
  constructor(canvas, quality) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.05, 4000);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x8899aa, 0x332211, 0);
    this.scene.add(this.hemi);
    this.skies = {};
    this.skyInfo = null;
    this.time = 'day';
    this.quality = quality;
    this.sunDir = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
    this.setupComposer();
    this.applyQuality(quality);
  }

  setupComposer() {
    const r = this.renderer;
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, target);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.35, 3.2);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  applyQuality(q) {
    this.quality = q;
    // en "baja" un poco más que 1 en pantallas muy densas (móviles), para que no se vea borroso
    const dpr = window.devicePixelRatio || 1;
    const ratio = Math.min(dpr, q === 'alta' ? 2 : q === 'media' ? 1.5 : dpr > 2 ? 1.25 : 1);
    this.renderer.setPixelRatio(ratio);
    const size = q === 'alta' ? 4096 : q === 'media' ? 2048 : 1024;
    this.sun.shadow.mapSize.set(size, size);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
    }
    const range = q === 'baja' ? 35 : 55;
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -range;
    c.right = c.top = range;
    c.near = 1;
    c.far = 400;
    c.updateProjectionMatrix();
    this.shadowRange = range;
    this.bloom.enabled = q !== 'baja';
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  async loadSky(name, info, onProgress) {
    if (this.skies[name]) return this.skies[name];
    const hdr = await loadEnvPng(`sky/${name}-env.png`, info[name].envMax);
    const env = this.pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    onProgress?.();
    const bg = await new THREE.TextureLoader().loadAsync(`sky/${name}.jpg`);
    bg.mapping = THREE.EquirectangularReflectionMapping;
    bg.colorSpace = THREE.SRGBColorSpace;
    bg.anisotropy = 4;
    onProgress?.();
    const i = info[name];
    // dirección del sol/luna a partir de su posición en la imagen equirectangular
    const elev = (0.5 - i.v) * Math.PI;
    const az = (i.u - 0.5) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
    this.skies[name] = { env, bg, dir };
    return this.skies[name];
  }

  setTime(name) {
    const sky = this.skies[name];
    if (!sky) return;
    this.time = name;
    const t = TIMES[name];
    this.scene.environment = sky.env;
    this.scene.background = sky.bg;
    this.scene.environmentIntensity = t.env;
    this.scene.backgroundIntensity = 1;
    this.sunDir.copy(sky.dir);
    if (this.sunDir.y < 0.12) this.sunDir.y = 0.12;
    this.sunDir.normalize();
    this.sun.color.set(t.sunColor);
    this.sun.intensity = t.sun;
    this.scene.fog = new THREE.Fog(t.fog, 120, t.fogFar);
    this.renderer.toneMappingExposure = t.exposure;
    this.hemi.intensity = t.amb;
    this.night = name === 'night';
    // sólo brillan las luces (emisivos intensos), no la carrocería al sol
    this.bloom.threshold = this.night ? 1.4 : 3.2;
    this.bloom.strength = this.night ? 0.75 : 0.5;
  }

  // el sol sigue al punto de interés (sombras nítidas cerca del coche)
  follow(p) {
    const texel = (this.shadowRange * 2) / this.sun.shadow.mapSize.x;
    const x = Math.round(p.x / texel) * texel;
    const z = Math.round(p.z / texel) * texel;
    this.sun.target.position.set(x, p.y, z);
    this.sun.position.set(x + this.sunDir.x * 150, p.y + this.sunDir.y * 150, z + this.sunDir.z * 150);
  }

  render() {
    if (this.quality === 'baja') this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }
}
