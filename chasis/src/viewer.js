// Visor de desarrollo: muestra los tres coches para revisar el modelado.
// Uso: www/viewer.html?car=eleanor&view=front
import * as THREE from 'three';
import { loadEnvPng } from './render/env.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CARS, byId } from './vehicles/specs.js';
import { Vehicle } from './physics/vehicle.js';
import { Terrain } from './physics/terrain.js';
import { MAP } from './world/map.js';
import { buildCollider } from './vehicles/collision.js';
import { CarVisual } from './render/car.js';

const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 500);
const controls = new OrbitControls(camera, renderer.domElement);
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(6, 10, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -8;
sun.shadow.camera.right = sun.shadow.camera.top = 8;
scene.add(sun);
const iconMode = params.get('icon');
const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: 0x6b6b6b, roughness: 0.9 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
fetch('sky/skies.json')
  .then((r) => r.json())
  .then((info) => loadEnvPng('sky/day-env.png', info.day.envMax))
  .then((t) => {
    scene.environment = t;
    scene.background = iconMode ? new THREE.Color(0x0d1014) : t;
    if (iconMode) ground.visible = false;
    window.__ready = true;
  });
const terrain = new Terrain(MAP);
const ids = params.get('car') ? [params.get('car')] : CARS.map((c) => c.id);
const visuals = [];
ids.forEach((id, i) => {
  const spec = byId(id);
  const v = new Vehicle(spec, terrain);
  v.place(0, 0, 0, 0);
  const col = buildCollider(spec);
  const vis = new CarVisual(spec, v, col, {});
  vis.root.position.set((i - (ids.length - 1) / 2) * 2.6, spec.comHeight, 0);
  scene.add(vis.root);
  visuals.push({ vis, v, col });
  if (params.get('crash')) {
    // golpe de prueba en el frontal izquierdo
    for (let k = 0; k < col.n; k++) if (col.rest[k * 3 + 2] > 1.6 && col.rest[k * 3] > 0.1) col.deform(k, 0, 0, -1, 0.25);
    for (let k = 0; k < col.n; k++) if (col.rest[k * 3] > 0.75 && Math.abs(col.rest[k * 3 + 2] - 0.0) < 0.6) col.deform(k, -1, 0, 0, 0.12);
  }
});
const view = params.get('view') || 'threeq';
const views = {
  threeq: [6.5, 2.2, 7.5],
  front: [0, 1.2, 9],
  rear: [0, 1.4, -9],
  side: [10, 1.0, 0],
  top: [0, 12, 0.01],
  rearq: [-6.5, 2.0, -7.5],
  low: [4.5, 0.6, 5.5],
};
camera.position.set(...(views[view] || views.threeq));
if (ids.length === 1) camera.position.multiplyScalar(0.55 * (+params.get('zoom') || 1));
controls.target.set(0, 0.6, 0);
controls.update();
function loop() {
  for (const { vis } of visuals) {
    const p = vis.root.position.clone();
    const q = vis.root.quaternion.clone();
    vis.update(0.016, { head: params.get('lights') ? 1 : 0, brake: !!params.get('lights'), indL: true });
    vis.root.position.copy(p);
    vis.root.quaternion.copy(q);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
loop();
