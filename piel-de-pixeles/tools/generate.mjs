#!/usr/bin/env node
// Genera los archivos de los packs y las tablas de datos del script.
// Uso: node tools/generate.mjs
//
// Todo lo que se ve (cuerpo de píxeles, disfraz de bloque, mobs) lo dibuja una
// entidad propia, pixelpiel:cuerpo, que el script mantiene pegada al jugador.
// El resource pack NO toca player.entity.json: cualquier pack que lo cambie
// hace que el juego dibuje a todos con la skin de Steve y sin capa (fallo
// MCPE-74493), y además el juego no llega a dibujar modelos propios en el
// jugador. Por eso el jugador se queda como siempre y, mientras la entidad
// muestra algo, el script le pone el efecto de invisibilidad.
import { existsSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJson, writeText, PX_PER_BLOCK, PLAYER_SCALE } from './lib/util.mjs';
import { buildPlayer, PARTS } from './gen/player.mjs';
import { LAYOUT } from './gen/layouts.mjs';
import { buildBlock } from './gen/block.mjs';
import { buildMobs } from './gen/mobs.mjs';
import { DISGUISE_BLOCKS, TAG_FALLBACKS } from './data/blocks.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RP = join(ROOT, 'packs', 'PielDePixeles_RP');
const BP = join(ROOT, 'packs', 'PielDePixeles_BP');

const ENTITY = 'pixelpiel:cuerpo';
/** Propiedades de la entidad (las manda el script y llegan solas a cada cliente). */
const PROPS = {
  on: 'pixelpiel:on', // se ve el cuerpo de píxeles
  blk: 'pixelpiel:blk', // bloque de disfraz (índice + 1)
  mob: 'pixelpiel:mob', // mob (id)
  alex: 'pixelpiel:alex', // textura y brazos de Alex
  yaw: 'pixelpiel:yaw', // hacia dónde mira el jugador
  pitch: 'pixelpiel:pitch', // arriba/abajo
};

const player = buildPlayer();
const block = buildBlock();
const mobs = buildMobs(join(ROOT, 'tools', 'data', 'mobs.json'));

writeJson(join(RP, 'models/entity/pixelpiel_player.geo.json'), player.geometry);
writeJson(join(RP, 'models/entity/pixelpiel_block.geo.json'), block.geometry);
writeJson(join(RP, 'models/entity/pixelpiel_mobs.geo.json'), mobs.geometry);
writeJson(join(RP, 'animations/pixelpiel_player.animation.json'), player.animations);
writeJson(join(RP, 'animations/pixelpiel_block.animation.json'), block.animations);
writeJson(join(RP, 'animations/pixelpiel_mobs.animation.json'), mobs.animations);

// Versiones anteriores tocaban el jugador: ese archivo no debe volver a existir.
const oldPlayerEntity = join(RP, 'entity/player.entity.json');
if (existsSync(oldPlayerEntity)) unlinkSync(oldPlayerEntity);

const K = PX_PER_BLOCK.toFixed(4);
const prop = (k) => `query.property('${PROPS[k]}')`;
const wrap = (x) => `(${x} > 180 ? ${x} - 360 : (${x} < -180 ? ${x} + 360 : ${x}))`;

// ---------- Colocación: pp_move → pp_yaw ----------
// La entidad está donde el jugador (el script la teletransporta cada tick) y
// no gira (siempre mira a 0°). Su modelo:
//   * se desliza suavemente hasta v.pp_px..pz (posición suavizada: el servidor
//     solo la manda 20 veces por segundo), y
//   * gira hasta v.pp_yaw (el giro del jugador, suavizado) descontando el giro
//     que tenga la propia entidad, por si el juego le pone alguno.
// El modelo de Bedrock está espejado respecto al mundo: un desplazamiento del
// mundo (dx, dz) es (dx·c + dz·s, dx·s − dz·c) en el modelo.
const FRAME_BONES = {
  pp_move: { position: ['v.pp_mx*v.pp_bc+v.pp_mz*v.pp_bn', 'v.pp_my', 'v.pp_mx*v.pp_bn-v.pp_mz*v.pp_bc'] },
  pp_yaw: { rotation: [0, 'v.pp_yaw-q.body_y_rotation', 0] },
};
writeJson(join(RP, 'animations/pixelpiel_frame.animation.json'), {
  format_version: '1.10.0',
  animations: { 'animation.pixelpiel.frame': { loop: true, bones: FRAME_BONES } },
});

const preAnimation = [
  // Reloj de la entidad. El script escribe los instantes como v.pp_t (+ retardo).
  'variable.pp_t = query.life_time;',
  `variable.pp_on = ${prop('on')};`,
  `variable.pp_blk = ${prop('blk')};`,
  `variable.pp_mob = ${prop('mob')};`,
  `variable.pp_slim = ${prop('alex')};`,
  'variable.pp_alt = variable.pp_blk > 0 || variable.pp_mob > 0;',
  // Sentido de la transformación (aparecer/desaparecer). Sin datos: aparecer.
  'variable.pp_xd = variable.pp_xdir < 0 ? -1 : 1;',
  'variable.pp_hide = variable.pp_alt && variable.pp_xd > 0;',
  // Posición suavizada (con salto directo si se ha ido lejos: teletransporte).
  'variable.pp_dt = math.clamp(query.delta_time, 0.001, 0.25);',
  'variable.pp_k = math.min(1, variable.pp_dt * 20);',
  'variable.pp_far = math.abs(query.position(0) - variable.pp_px) + math.abs(query.position(1) - variable.pp_py) + math.abs(query.position(2) - variable.pp_pz) > 4;',
  'variable.pp_lx = variable.pp_px;',
  'variable.pp_ly = variable.pp_py;',
  'variable.pp_lz = variable.pp_pz;',
  ...[0, 1, 2].map((a) => {
    const v = `variable.pp_p${'xyz'[a]}`;
    return `${v} = variable.pp_far ? query.position(${a}) : ${v} + (query.position(${a}) - ${v}) * variable.pp_k;`;
  }),
  'variable.pp_dx = variable.pp_far ? 0 : variable.pp_px - variable.pp_lx;',
  'variable.pp_dy = variable.pp_far ? 0 : variable.pp_py - variable.pp_ly;',
  'variable.pp_dz = variable.pp_far ? 0 : variable.pp_pz - variable.pp_lz;',
  // Paso de andar, como el del jugador (distancia ×4 y velocidad / 5 m/s).
  'variable.pp_hd = math.sqrt(variable.pp_dx * variable.pp_dx + variable.pp_dz * variable.pp_dz);',
  'variable.pp_dist = variable.pp_dist + math.min(4 * variable.pp_hd, 20 * variable.pp_dt);',
  'variable.pp_amp = variable.pp_amp + (math.clamp(variable.pp_hd / variable.pp_dt / 5, 0, 1) - variable.pp_amp) * math.min(1, variable.pp_dt * 10);',
  'variable.pp_vy = variable.pp_vy + (variable.pp_dy / variable.pp_dt - variable.pp_vy) * math.min(1, variable.pp_dt * 10);',
  'variable.pp_air = math.abs(variable.pp_vy) > 1;',
  'variable.pp_tcos = math.cos(variable.pp_dist * 38.17) * variable.pp_amp * 57.3;',
  // Giro suavizado por el camino corto.
  `variable.pp_ya = ${prop('yaw')} - variable.pp_yaw;`,
  `variable.pp_ya = ${wrap('variable.pp_ya')};`,
  'variable.pp_yaw = variable.pp_yaw + variable.pp_ya * variable.pp_k;',
  `variable.pp_yaw = ${wrap('variable.pp_yaw')};`,
  `variable.pp_pitch = variable.pp_pitch + (${prop('pitch')} - variable.pp_pitch) * variable.pp_k;`,
  'variable.pp_c = math.cos(variable.pp_yaw);',
  'variable.pp_s = math.sin(variable.pp_yaw);',
  'variable.pp_bc = math.cos(query.body_y_rotation);',
  'variable.pp_bn = math.sin(query.body_y_rotation);',
  // Del sitio real de la entidad al suavizado (px de modelo, ejes del mundo).
  ...[0, 1, 2].map((a) => `variable.pp_m${'xyz'[a]} = (variable.pp_p${'xyz'[a]} - query.position(${a})) * ${K};`),
  // Ancla (v.pp_ax..az) vista desde el cuerpo suavizado (Set B)…
  ...[0, 1, 2].map((a) => `variable.pp_o${'xyz'[a]} = (variable.pp_a${'xyz'[a]} - variable.pp_p${'xyz'[a]}) * ${K};`),
  // …y desde la entidad (bloque, que no cuelga de pp_move).
  ...[0, 1, 2].map((a) => `variable.pp_k${'xyz'[a]} = (variable.pp_a${'xyz'[a]} - query.position(${a})) * ${K};`),
  // Los trozos del Set B encogen mientras aparece el bloque o el mob.
  'variable.pp_bs = variable.pp_alt ? (variable.pp_xd > 0 ? 1 - math.clamp((variable.pp_t - variable.pp_xt0 - 0.15) / 0.35, 0, 1) : math.clamp((variable.pp_t - variable.pp_xt0 - 0.05) / 0.3, 0, 1)) : 1;',
  // Pared/techo en modo trepar, pasada al espacio del modelo.
  'variable.pp_wmx = variable.pp_wnx * variable.pp_c + variable.pp_wnz * variable.pp_s;',
  'variable.pp_wmz = variable.pp_wnx * variable.pp_s - variable.pp_wnz * variable.pp_c;',
  // Paso de las patas del blob.
  'variable.pp_gs = math.sin(variable.pp_dist * 38.17);',
  'variable.pp_gu = math.max(0, math.cos(variable.pp_dist * 38.17));',
  'variable.pp_gd = math.max(0, -math.cos(variable.pp_dist * 38.17));',
  // Remos y balanceo de la barca.
  'variable.pp_rs = math.sin(variable.pp_t * 220) * variable.pp_ramp;',
  'variable.pp_rc = math.max(0, math.cos(variable.pp_t * 220)) * variable.pp_ramp;',
  'variable.pp_by = variable.pp_wy + math.sin(variable.pp_t * 90) * 0.6;',
  // Primera persona del dueño (solo su cliente recibe v.pp_own = 1): la
  // cámara está a la altura de los ojos, a menos de 2,2 bloques de los pies.
  'variable.pp_fp = variable.pp_own && query.distance_from_camera < 2.2;',
];

// ---------- Entidad del resource pack ----------
const textures = { steve: 'textures/entity/steve', alex: 'textures/entity/alex' };
for (const b of DISGUISE_BLOCKS) {
  textures[`ppbt_${b.key}`] = b.top;
  textures[`ppbs_${b.key}`] = b.side;
  textures[`ppbb_${b.key}`] = b.bottom;
}
for (const m of mobs.list) textures[`ppmt_${m.key}`] = m.texture;

const geometry = {
  pixel: 'geometry.pixelpiel.player',
  pp_block_top: 'geometry.pixelpiel.block_top',
  pp_block_side: 'geometry.pixelpiel.block_side',
  pp_block_bottom: 'geometry.pixelpiel.block_bottom',
};
for (const m of mobs.list) geometry[`ppmg_${m.key}`] = `geometry.pixelpiel.mob.${m.key}`;

const animations = {
  pp_frame: 'animation.pixelpiel.frame',
  pp_base: 'animation.pixelpiel.base',
  pp_pose: 'animation.pixelpiel.pose',
  pp_seta: 'animation.pixelpiel.seta',
  pp_setb: 'animation.pixelpiel.setb',
  pp_block: 'animation.pixelpiel.block',
};
for (const m of mobs.list) animations[`pp_mob_${m.key}`] = `animation.pixelpiel.mob.${m.key}`;

const initVars = ['pp_px', 'pp_py', 'pp_pz', 'pp_yaw', 'pp_pitch', 'pp_dist', 'pp_amp', 'pp_vy', 'pp_own', 'pp_xdir', 'pp_xt0',
  'pp_ax', 'pp_ay', 'pp_az', 'pp_wnx', 'pp_wnz', 'pp_ceil', 'pp_wy', 'pp_ramp', 'pp_all', 'pp_dmg', 'pp_jit', 'pp_spn'];

writeJson(join(RP, 'entity/pixelpiel_cuerpo.entity.json'), {
  format_version: '1.10.0',
  'minecraft:client_entity': {
    description: {
      identifier: ENTITY,
      materials: { default: 'entity_alphatest' },
      textures,
      geometry,
      animations,
      scripts: {
        scale: String(PLAYER_SCALE),
        should_update_bones_and_effects_offscreen: '1.0',
        initialize: [
          ...initVars.map((v) => `variable.${v} = 0;`),
          'variable.pp_lf = 1;',
          'variable.pp_lt = 1;',
          'variable.pp_dur = 0.5;',
        ],
        pre_animation: preAnimation,
        animate: [
          'pp_frame',
          'pp_base',
          { pp_pose: 'variable.pp_on' },
          { pp_seta: 'variable.pp_on' },
          { pp_setb: 'variable.pp_on' },
          { pp_block: 'variable.pp_blk > 0' },
          ...mobs.list.map((m) => ({ [`pp_mob_${m.key}`]: `variable.pp_mob == ${m.id}` })),
        ],
      },
      render_controllers: [
        { 'controller.render.pixelpiel.body': `${prop('on')}` },
        { 'controller.render.pixelpiel.block_top': `${prop('blk')} > 0` },
        { 'controller.render.pixelpiel.block_side': `${prop('blk')} > 0` },
        { 'controller.render.pixelpiel.block_bottom': `${prop('blk')} > 0` },
        { 'controller.render.pixelpiel.mob': `${prop('mob')} > 0` },
      ],
    },
  },
}, 2);

// ---------- Render controllers ----------
const nB = DISGUISE_BLOCKS.length;
const blockRc = (part, prefix) => ({
  geometry: `Geometry.pp_block_${part}`,
  materials: [{ '*': 'Material.default' }],
  textures: [`Array.pp_${prefix}[math.clamp(${prop('blk')} - 1, 0, ${nB - 1})]`],
  arrays: { textures: { [`Array.pp_${prefix}`]: DISGUISE_BLOCKS.map((b) => `Texture.pp${prefix}_${b.key}`) } },
});
writeJson(join(RP, 'render_controllers/pixelpiel.render_controllers.json'), {
  format_version: '1.8.0',
  render_controllers: {
    'controller.render.pixelpiel.body': {
      geometry: 'Geometry.pixel',
      materials: [{ '*': 'Material.default' }],
      textures: [`Array.pp_skin[${prop('alex')} ? 1 : 0]`],
      arrays: { textures: { 'Array.pp_skin': ['Texture.steve', 'Texture.alex'] } },
    },
    'controller.render.pixelpiel.block_top': blockRc('top', 'bt'),
    'controller.render.pixelpiel.block_side': blockRc('side', 'bs'),
    'controller.render.pixelpiel.block_bottom': blockRc('bottom', 'bb'),
    'controller.render.pixelpiel.mob': {
      geometry: `Array.pp_mg[math.clamp(${prop('mob')} - 1, 0, ${mobs.list.length - 1})]`,
      materials: [{ '*': 'Material.default' }],
      textures: [`Array.pp_mt[math.clamp(${prop('mob')} - 1, 0, ${mobs.list.length - 1})]`],
      arrays: {
        geometries: { 'Array.pp_mg': mobs.list.map((m) => `Geometry.ppmg_${m.key}`) },
        textures: { 'Array.pp_mt': mobs.list.map((m) => `Texture.ppmt_${m.key}`) },
      },
    },
  },
}, 2);

// ---------- Entidad del behavior pack ----------
// Invisible para el juego: sin caja (no se puede golpear ni estorba al picar),
// sin gravedad ni choques, no recibe daño ni empujones, y manda su posición
// en cada tick.
writeJson(join(BP, 'entities/cuerpo.json'), {
  // El mismo formato que las entidades del juego base de 1.26 (armadillo).
  format_version: '1.26.10',
  'minecraft:entity': {
    description: {
      identifier: ENTITY,
      is_spawnable: false,
      is_summonable: true,
      is_experimental: false,
      properties: {
        [PROPS.on]: { type: 'bool', default: false, client_sync: true },
        [PROPS.blk]: { type: 'int', range: [0, 64], default: 0, client_sync: true },
        [PROPS.mob]: { type: 'int', range: [0, 16], default: 0, client_sync: true },
        [PROPS.alex]: { type: 'bool', default: false, client_sync: true },
        [PROPS.yaw]: { type: 'float', range: [-180, 180], default: 0, client_sync: true },
        [PROPS.pitch]: { type: 'float', range: [-90, 90], default: 0, client_sync: true },
      },
    },
    components: {
      'minecraft:type_family': { family: ['pixelpiel', 'inanimate'] },
      'minecraft:collision_box': { width: 0, height: 0 },
      'minecraft:physics': { has_gravity: false, has_collision: false },
      'minecraft:pushable': { is_pushable: false, is_pushable_by_piston: false },
      'minecraft:damage_sensor': { triggers: [{ cause: 'all', deals_damage: 'no' }] },
      'minecraft:health': { value: 20, max: 20 },
      'minecraft:knockback_resistance': { value: 1 },
      'minecraft:fire_immune': {},
      'minecraft:conditional_bandwidth_optimization': {
        default_values: { max_optimized_distance: 0, max_dropped_ticks: 0, use_motion_prediction_hints: false },
      },
    },
  },
}, 2);

// ---------- Tablas para el behavior pack ----------
if (DISGUISE_BLOCKS.length > 64 || mobs.list.length > 16) throw new Error('ampliar los rangos de las propiedades');
const banner = '// Archivo generado por tools/generate.mjs: no editar a mano.\n';
writeText(join(BP, 'scripts/data/clusters.js'),
  banner +
  `export const PART_KEYS = ${JSON.stringify(PARTS.map((p) => p.key))};\n` +
  `/** Formas fijas del Set B (valor de v.pp_lf / v.pp_lt). */\n` +
  `export const LAYOUT = ${JSON.stringify(LAYOUT)};\n` +
  `/** Racimos de píxeles: p = parte, r = centro en reposo (px de modelo), rs = centro con brazos finos, n = normal, dl = retardo 0..1 */\n` +
  `export const CLUSTERS = ${JSON.stringify(player.clusters)};\n`);
writeText(join(BP, 'scripts/data/blocks.js'),
  banner +
  `/** Índice + 1 = valor de la propiedad pixelpiel:blk. */\n` +
  `export const BLOCKS = ${JSON.stringify(DISGUISE_BLOCKS.map((b) => ({ key: b.key, ids: b.ids })))};\n` +
  `export const TAG_FALLBACKS = ${JSON.stringify(TAG_FALLBACKS)};\n`);
writeText(join(BP, 'scripts/data/mobs.js'),
  banner +
  `/** id = valor de la propiedad pixelpiel:mob. */\n` +
  `export const MOBS = ${JSON.stringify(mobs.list.map(({ id, key, entity, name }) => ({ id, key, entity, name })))};\n`);
writeText(join(BP, 'scripts/data/entity.js'),
  banner +
  `export const ENTITY = ${JSON.stringify(ENTITY)};\n` +
  `/** Propiedades de la entidad: variable del cliente → propiedad. */\n` +
  `export const PROPS = ${JSON.stringify({ pp_on: PROPS.on, pp_blk: PROPS.blk, pp_mob: PROPS.mob, pp_slim: PROPS.alex })};\n` +
  `export const PROP_YAW = ${JSON.stringify(PROPS.yaw)};\n` +
  `export const PROP_PITCH = ${JSON.stringify(PROPS.pitch)};\n`);

console.log(`Cuerpo: ${player.clusters.length} racimos, ${player.boneCount} huesos`);
console.log(`Bloque: ${block.chunks} trozos, ${DISGUISE_BLOCKS.length} bloques de disfraz`);
for (const m of mobs.list) console.log(`Mob ${m.key}: ${m.chunks} trozos, ${m.tiles} teselas`);
