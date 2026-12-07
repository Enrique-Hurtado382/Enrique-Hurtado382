// Revisa los packs como lo haría el juego al cargarlos: que todo lo que se
// nombra exista, que las propiedades estén declaradas y que nada toque al
// jugador (cualquier player.entity.json pone a todos la skin de Steve).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../tools/lib/molang.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RP = join(ROOT, 'packs/PielDePixeles_RP');
const BP = join(ROOT, 'packs/PielDePixeles_BP');
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const files = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : [p];
});

const client = json(join(RP, 'entity/pixelpiel_cuerpo.entity.json'))['minecraft:client_entity'].description;
const server = json(join(BP, 'entities/cuerpo.json'))['minecraft:entity'];
const animations = Object.assign({}, ...files(join(RP, 'animations')).map((p) => json(p).animations));
const geometries = new Map(files(join(RP, 'models')).flatMap((p) => json(p)['minecraft:geometry'].map((g) => [g.description.identifier, g])));
const rcs = json(join(RP, 'render_controllers/pixelpiel.render_controllers.json')).render_controllers;

test('el resource pack no toca al jugador', () => {
  for (const p of files(RP)) {
    if (!p.endsWith('.json')) continue;
    const s = readFileSync(p, 'utf8');
    assert.ok(!s.includes('"minecraft:player"'), `${p} toca al jugador`);
  }
  assert.equal(existsSync(join(RP, 'entity/player.entity.json')), false);
  assert.equal(existsSync(join(BP, 'entities/player.json')), false);
});

test('la entidad del cliente y la del servidor son la misma y comparten propiedades', () => {
  assert.equal(client.identifier, server.description.identifier);
  const declared = server.description.properties;
  const used = new Set();
  const scan = (x) => {
    for (const m of JSON.stringify(x).matchAll(/query\.property\('([^']+)'\)/g)) used.add(m[1]);
  };
  scan(client);
  scan(rcs);
  assert.ok(used.size >= 6);
  for (const p of used) {
    assert.ok(declared[p], `propiedad sin declarar: ${p}`);
    assert.equal(declared[p].client_sync, true, `${p} no llega al cliente`);
  }
  // Sin caja: no se puede golpear ni estorba al picar bloques.
  assert.deepEqual(server.components['minecraft:collision_box'], { width: 0, height: 0 });
  assert.equal(server.description.is_spawnable, false);
  assert.equal(server.description.is_summonable, true);
});

test('todo lo que nombra la entidad existe', () => {
  for (const [k, id] of Object.entries(client.animations)) assert.ok(animations[id], `animación ${k} → ${id}`);
  for (const [k, id] of Object.entries(client.geometry)) assert.ok(geometries.has(id), `geometría ${k} → ${id}`);
  for (const entry of client.scripts.animate) {
    const k = typeof entry === 'string' ? entry : Object.keys(entry)[0];
    assert.ok(client.animations[k], `animate usa ${k}`);
  }
  for (const entry of client.render_controllers) {
    const k = Object.keys(entry)[0];
    const rc = rcs[k];
    assert.ok(rc, `render controller ${k}`);
    const refs = JSON.stringify(rc);
    for (const m of refs.matchAll(/Geometry\.([a-z_0-9]+)/g)) assert.ok(client.geometry[m[1]], `${k}: Geometry.${m[1]}`);
    for (const m of refs.matchAll(/Texture\.([a-z_0-9]+)/g)) assert.ok(client.textures[m[1]], `${k}: Texture.${m[1]}`);
    for (const m of refs.matchAll(/Material\.([a-z_0-9]+)/g)) assert.ok(client.materials[m[1]], `${k}: Material.${m[1]}`);
  }
  assert.equal(client.textures.steve, 'textures/entity/steve');
  assert.equal(client.textures.alex, 'textures/entity/alex');
});

test('cada hueso animado existe en alguna geometría de la entidad', () => {
  const bones = new Set();
  for (const id of Object.values(client.geometry)) for (const b of geometries.get(id).bones) bones.add(b.name);
  for (const id of Object.values(client.animations)) {
    for (const b of Object.keys(animations[id].bones ?? {})) assert.ok(bones.has(b), `${id}: hueso ${b} no existe`);
  }
  // Todo lo que se dibuja cuelga de pp_move → pp_yaw (sigue al jugador), menos el bloque, que va clavado al mundo.
  for (const [k, id] of Object.entries(client.geometry)) {
    const g = geometries.get(id);
    const top = g.bones.filter((b) => !b.parent).map((b) => b.name);
    assert.deepEqual(top, k.startsWith('pp_block') ? ['ppk_root'] : ['pp_move'], id);
  }
});

test('las geometrías son válidas: huesos únicos, padres que existen, UV dentro de la textura', () => {
  for (const [id, g] of geometries) {
    const names = new Map();
    for (const b of g.bones) {
      const low = b.name.toLowerCase();
      assert.ok(!names.has(low), `${id}: hueso repetido ${b.name}`);
      names.set(low, b);
      assert.equal(b.pivot.length, 3, `${id}: ${b.name} sin pivot`);
    }
    for (const b of g.bones) {
      if (!b.parent) continue;
      assert.ok(names.has(b.parent.toLowerCase()), `${id}: ${b.name} cuelga de ${b.parent}, que no existe`);
      // sin ciclos
      let p = b, steps = 0;
      while (p.parent && steps++ < 50) p = names.get(p.parent.toLowerCase());
      assert.ok(steps < 50, `${id}: ciclo en ${b.name}`);
    }
    const { texture_width: W, texture_height: H } = g.description;
    let cubes = 0;
    for (const b of g.bones) {
      for (const c of b.cubes ?? []) {
        cubes++;
        assert.ok(c.size.every((x) => x >= 0), `${id}: ${b.name} con tamaño negativo`);
        if (Array.isArray(c.uv)) continue;
        for (const [face, f] of Object.entries(c.uv)) {
          const u = [f.uv[0], f.uv[0] + f.uv_size[0]], v = [f.uv[1], f.uv[1] + f.uv_size[1]];
          assert.ok(Math.min(...u) >= 0 && Math.max(...u) <= W && Math.min(...v) >= 0 && Math.max(...v) <= H,
            `${id}: ${b.name} ${face} fuera de la textura`);
        }
      }
    }
    assert.ok(cubes > 0, `${id} vacía`);
  }
});

test('todo el Molang de la entidad y sus animaciones se puede leer', () => {
  const exprs = [...client.scripts.initialize, ...client.scripts.pre_animation];
  for (const e of client.scripts.animate) if (typeof e !== 'string') exprs.push(Object.values(e)[0]);
  for (const e of client.render_controllers) exprs.push(Object.values(e)[0]);
  for (const id of Object.values(client.animations)) {
    for (const ch of Object.values(animations[id].bones ?? {})) {
      for (const v of Object.values(ch)) for (const x of [v].flat()) if (typeof x === 'string') exprs.push(x);
    }
  }
  for (const e of exprs) assert.doesNotThrow(() => compile(e), e.slice(0, 120));
  // Variables de la entidad que se leen pero nadie escribe (ni el script, ni el pre_animation, ni initialize).
  const written = new Set();
  for (const e of [...client.scripts.initialize, ...client.scripts.pre_animation]) {
    for (const m of e.matchAll(/variable\.([a-z_0-9]+)\s*=(?!=)/g)) written.add(m[1]);
  }
  const fromScript = /^pp_(d|m|n|q|fx|fy|fz|tx|ty|tz)\d+$|^pp_(lf|lt|dur|stag|arc|tum|yo|ra|all|dmg|t0|xt0|xdir|ax|ay|az|wnx|wnz|ceil|wy|ramp|jit|spn|own)$/;
  for (const e of exprs) {
    for (const m of e.matchAll(/\b(?:v|variable)\.([a-z_0-9]+)/g)) {
      assert.ok(written.has(m[1]) || fromScript.test(m[1]), `nadie escribe v.${m[1]}`);
    }
  }
});

test('versiones y dependencias de los packs cuadran', () => {
  const bp = json(join(BP, 'manifest.json'));
  const rp = json(join(RP, 'manifest.json'));
  const dep = bp.dependencies.find((d) => d.uuid === rp.header.uuid);
  assert.ok(dep, 'el behavior pack depende del resource pack');
  assert.deepEqual(dep.version, rp.header.version);
  assert.deepEqual(bp.header.version, rp.header.version);
  for (const m of [...bp.modules, ...rp.modules]) assert.deepEqual(m.version, bp.header.version);
});

test('los textos que usan los scripts existen en todos los idiomas', () => {
  const keys = new Set();
  for (const p of files(join(BP, 'scripts'))) {
    for (const m of readFileSync(p, 'utf8').matchAll(/'(pixelpiel\.[a-z_.0-9]+)'/g)) keys.add(m[1]);
  }
  for (const k of ['slim', 'boat', 'disguise', 'fall', 'explode', 'arrows', 'hits', 'squeeze']) keys.add(`pixelpiel.settings.${k}`);
  for (let i = 1; i <= 9; i++) keys.add(`pixelpiel.help.${i}`);
  for (const lang of ['es_ES', 'es_MX', 'en_US']) {
    const have = new Set(readFileSync(join(RP, `texts/${lang}.lang`), 'utf8').split('\n').map((l) => l.split('=')[0]));
    for (const k of keys) assert.ok(have.has(k), `${lang}: falta ${k}`);
  }
});
