// Cliente simulado: hace con la entidad pixelpiel:cuerpo lo que haría el
// juego en cada cliente. Ejecuta el initialize y el pre_animation REALES del
// archivo generado (con el mini-intérprete de Molang), aplica las stop
// expressions que manda el script y, con las animaciones generadas, calcula
// dónde se dibuja cada racimo de píxeles en el mundo. Lo usan las pruebas y
// la vista previa.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLUSTERS } from '../../packs/PielDePixeles_BP/scripts/data/clusters.js';
import { ENTITY } from '../../packs/PielDePixeles_BP/scripts/data/entity.js';
import { evalChannel, compile } from '../../tools/lib/molang.mjs';

const K = 16 / 0.9375;
const D = Math.PI / 180;
const read = (p) => JSON.parse(readFileSync(new URL(`../../packs/PielDePixeles_RP/${p}`, import.meta.url), 'utf8'));
const playerAnims = read('animations/pixelpiel_player.animation.json').animations;
const setA = playerAnims['animation.pixelpiel.seta'].bones;
const setB = playerAnims['animation.pixelpiel.setb'].bones;
const frameBones = read('animations/pixelpiel_frame.animation.json').animations['animation.pixelpiel.frame'].bones;
const blockRoot = read('animations/pixelpiel_block.animation.json').animations['animation.pixelpiel.block'].bones.ppk_root;
const desc = read('entity/pixelpiel_cuerpo.entity.json')['minecraft:client_entity'].description;
const init = desc.scripts.initialize.map((s) => compile(s));
const pre = desc.scripts.pre_animation.map((s) => compile(s));
/** Fotogramas por tick del servidor (60 fps). */
const FPT = 3;
const STOP = /^v\.pp_[a-z]+\d*=(-?\d+(\.\d+)?|v\.pp_t([+-]\d+(\.\d+)?)?)$/;

/**
 * @param {any} player jugador de la imitación
 * @param {Record<string, number>} [extra] variables que se fuerzan tras el pre_animation (vista previa)
 * @param {{bodyYaw?:number, camera?:number, own?:boolean}} [opts]
 *   bodyYaw: giro que el juego le dé a la entidad (el modelo lo descuenta);
 *   camera: distancia de la cámara a la entidad; own: este cliente es el del dueño.
 */
export function client(player, extra = {}, opts = {}) {
  const { bodyYaw = 0, own = true } = opts;
  let camera = opts.camera ?? 4;
  /** @type {any} */
  let ent = null;
  let seen = 0;
  let time = 0;
  /** @type {Record<string, any>} */
  let V = {};
  const Q = () => ({
    property: (n) => {
      assert.ok(n in ent.props, `propiedad desconocida ${n}`);
      const v = ent.props[n];
      return typeof v === 'boolean' ? (v ? 1 : 0) : v;
    },
    position: (a) => [ent.location.x, ent.location.y, ent.location.z][a],
    life_time: time,
    delta_time: 1 / (20 * FPT),
    body_y_rotation: bodyYaw,
    distance_from_camera: camera,
  });
  const current = () => player.dimension.entities?.filter((e) => e.isValid && e.typeId === ENTITY).at(-1) ?? null;
  /** Punto del espacio de pp_yaw (px de modelo) → mundo. */
  function toWorld(m) {
    const q = Q();
    const th = evalChannel(frameBones.pp_yaw.rotation[1], V, q) * D;
    // Giro de un hueso sobre Y (el mismo sentido que el giro de las entidades).
    const r = [m[0] * Math.cos(th) + m[2] * Math.sin(th), m[1], -m[0] * Math.sin(th) + m[2] * Math.cos(th)];
    const mv = evalChannel(frameBones.pp_move.position, V, q);
    return modelToWorld(r.map((x, a) => x + mv[a]));
  }
  /** Espacio del modelo de la entidad (px) → mundo: el juego la gira bodyYaw y la espeja. */
  function modelToWorld(p) {
    const c = Math.cos(bodyYaw * D), s = Math.sin(bodyYaw * D);
    return { x: ent.location.x + (p[0] * c + p[2] * s) / K, y: ent.location.y + p[1] / K, z: ent.location.z + (p[0] * s - p[2] * c) / K };
  }
  return {
    get V() { return V; },
    get entity() { return ent; },
    set camera(d) { camera = d; },
    sync() {
      const e = current();
      if (e !== ent) {
        // Entidad nueva: el cliente empieza de cero.
        ent = e;
        seen = 0;
        time = 0;
        V = {};
        if (ent) for (const f of init) f(V, Q());
      }
      if (!ent) return;
      for (; seen < ent.anims.length; seen++) {
        const a = ent.anims[seen];
        assert.equal(a.name, 'animation.pixelpiel.data');
        assert.ok(a.stopExpression.length < 4000, 'trozo demasiado largo');
        assert.ok(a.stopExpression.endsWith('return 1;'));
        for (const part of a.stopExpression.slice(0, -'return 1;'.length).split(';').filter(Boolean)) {
          assert.match(part, STOP, 'asignación rara');
        }
        if (a.players && !(own && a.players.includes(player))) continue; // no llega a este cliente
        compile(a.stopExpression)(V, Q());
      }
      for (let f = 0; f < FPT; f++) {
        time += 1 / (20 * FPT);
        const q = Q();
        for (const s of pre) s(V, q);
        Object.assign(V, extra);
      }
    },
    /** Qué dibuja la entidad (render controllers). */
    shows() {
      if (!ent) return { body: false, block: false, mob: false };
      return { body: !!ent.props['pixelpiel:on'], block: ent.props['pixelpiel:blk'] > 0, mob: ent.props['pixelpiel:mob'] > 0 };
    },
    /** Dónde se dibuja el racimo i (mundo), si está suelto, y su desplazamiento en el modelo. */
    where(i) {
      const a = compile(setA[`ppa${i}`].scale)(V);
      const b = compile(setB[`ppb${i}`].scale)(V);
      const detached = a === 0;
      assert.equal(b, detached ? V.pp_bs : 0, `racimo ${i}: Set A y Set B no cuadran`);
      const off = evalChannel(setB[`ppb${i}`].position, V);
      const w = toWorld(CLUSTERS[i].r.map((r, k) => r + off[k]));
      return { detached, w, off };
    },
    /** Centro del bloque del disfraz en el mundo y su giro en el mundo. */
    block() {
      const q = Q();
      const p = evalChannel(blockRoot.position, V, q);
      const rot = evalChannel(blockRoot.rotation[1], V, q);
      return { center: modelToWorld([p[0], p[1] + 8 / 0.9375, p[2]]), worldYaw: bodyYaw + rot };
    },
  };
}
