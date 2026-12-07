// Cliente simulado: aplica las variables Molang que manda el script (las
// stop expressions) y calcula con las animaciones generadas dónde se dibuja
// cada racimo de píxeles. Lo usan las pruebas y la vista previa.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { system } from '@minecraft/server';
import { CLUSTERS } from '../../packs/PielDePixeles_BP/scripts/data/clusters.js';
import { evalChannel, compile } from '../../tools/lib/molang.mjs';

const K = 16 / 0.9375;
const anims = JSON.parse(readFileSync(new URL('../../packs/PielDePixeles_RP/animations/pixelpiel_player.animation.json', import.meta.url))).animations;
const setB = anims['animation.pixelpiel.setb'].bones;
const setA = anims['animation.pixelpiel.seta'].bones;

/** Cliente simulado: aplica las asignaciones de las stop expressions. */
export function client(player, extra = {}) {
  const V = {};
  let seen = 0;
  return {
    V,
    sync() {
      for (; seen < player.anims.length; seen++) {
        const a = player.anims[seen];
        assert.equal(a.name, 'animation.pixelpiel.data');
        assert.ok(a.stopExpression.length < 4000, 'trozo demasiado largo');
        assert.ok(a.stopExpression.endsWith('return 1;'));
        const now = system.currentTick / 20;
        for (const part of a.stopExpression.slice(0, -'return 1;'.length).split(';').filter(Boolean)) {
          const m = /^v\.(pp_[a-z]+\d*)=(.+)$/.exec(part);
          assert.ok(m, `asignación rara: ${part}`);
          const val = m[2].startsWith('q.life_time') ? now + Number(m[2].slice('q.life_time'.length) || 0) : Number(m[2]);
          assert.ok(Number.isFinite(val), `valor raro: ${part}`);
          V[m[1]] = val;
        }
      }
    },
    /** Dónde se dibuja el racimo i (mundo) y si está suelto. */
    where(i) {
      const now = system.currentTick / 20;
      const yaw = player.rot.y;
      const Vv = { ...extra, ...V, pp_t: now, pp_c: Math.cos((yaw * Math.PI) / 180), pp_s: Math.sin((yaw * Math.PI) / 180), pp_bs: 1 };
      // Variables que calcula el pre_animation del cliente.
      const sin = (d) => Math.sin((d * Math.PI) / 180), cos = (d) => Math.cos((d * Math.PI) / 180);
      Vv.pp_rs = sin(now * 220) * (V.pp_ramp ?? 0);
      Vv.pp_rc = Math.max(0, cos(now * 220)) * (V.pp_ramp ?? 0);
      Vv.pp_by = (V.pp_wy ?? 0) + sin(now * 90) * 0.6;
      Vv.pp_ox = ((V.pp_ax ?? 0) - player.location.x) * K;
      Vv.pp_oy = ((V.pp_ay ?? 0) - player.location.y) * K;
      Vv.pp_oz = ((V.pp_az ?? 0) - player.location.z) * K;
      const detached = compile(setB[`ppb${i}`].scale)(Vv) > 0;
      assert.equal(compile(setA[`ppa${i}`].scale)(Vv), detached ? 0 : 1);
      const off = evalChannel(setB[`ppb${i}`].position, Vv);
      const m = CLUSTERS[i].r.map((r, a) => r + off[a]);
      const r = (yaw * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
      const w = { x: player.location.x + (m[0] * c + m[2] * s) / K, y: player.location.y + m[1] / K, z: player.location.z + (m[0] * s - m[2] * c) / K };
      return { detached, w, off };
    },
  };
}

