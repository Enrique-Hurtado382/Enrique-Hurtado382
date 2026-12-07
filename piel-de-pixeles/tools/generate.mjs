#!/usr/bin/env node
// Genera los archivos del resource pack y las tablas de datos del script.
// Uso: node tools/generate.mjs
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJson, writeText, PX_PER_BLOCK } from './lib/util.mjs';
import { buildPlayer, PARTS } from './gen/player.mjs';
import { LAYOUT } from './gen/layouts.mjs';
import { buildBlock } from './gen/block.mjs';
import { buildMobs } from './gen/mobs.mjs';
import { DISGUISE_BLOCKS, TAG_FALLBACKS } from './data/blocks.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RP = join(ROOT, 'packs', 'PielDePixeles_RP');
const BP = join(ROOT, 'packs', 'PielDePixeles_BP');

const player = buildPlayer();
const block = buildBlock();
const mobs = buildMobs(join(ROOT, 'tools', 'data', 'mobs.json'));

writeJson(join(RP, 'models/entity/pixelpiel_player.geo.json'), player.geometry);
writeJson(join(RP, 'models/entity/pixelpiel_block.geo.json'), block.geometry);
writeJson(join(RP, 'models/entity/pixelpiel_mobs.geo.json'), mobs.geometry);
writeJson(join(RP, 'animations/pixelpiel_player.animation.json'), player.animations);
writeJson(join(RP, 'animations/pixelpiel_block.animation.json'), block.animations);
writeJson(join(RP, 'animations/pixelpiel_mobs.animation.json'), mobs.animations);

// ---------- player.entity.json: vanilla 1.26.60 + Piel de Píxeles ----------
const entity = JSON.parse(readFileSync(join(ROOT, 'tools/data/player.entity.vanilla.json'), 'utf8'));
const desc = entity['minecraft:client_entity'].description;

desc.geometry.pixel = 'geometry.pixelpiel.player';
desc.geometry.pp_block_top = 'geometry.pixelpiel.block_top';
desc.geometry.pp_block_side = 'geometry.pixelpiel.block_side';
desc.geometry.pp_block_bottom = 'geometry.pixelpiel.block_bottom';
for (const m of mobs.list) desc.geometry[`ppmg_${m.key}`] = `geometry.pixelpiel.mob.${m.key}`;

for (const b of DISGUISE_BLOCKS) {
  desc.textures[`ppbt_${b.key}`] = b.top;
  desc.textures[`ppbs_${b.key}`] = b.side;
  desc.textures[`ppbb_${b.key}`] = b.bottom;
}
for (const m of mobs.list) desc.textures[`ppmt_${m.key}`] = m.texture;

Object.assign(desc.animations, {
  pp_base: 'animation.pixelpiel.base',
  pp_seta: 'animation.pixelpiel.seta',
  pp_setb: 'animation.pixelpiel.setb',
  pp_block: 'animation.pixelpiel.block',
});
for (const m of mobs.list) desc.animations[`pp_mob_${m.key}`] = `animation.pixelpiel.mob.${m.key}`;

const K = PX_PER_BLOCK.toFixed(4);
desc.scripts.pre_animation.push(
  'variable.pp_t = query.life_time;',
  'variable.pp_c = math.cos(query.body_y_rotation);',
  'variable.pp_s = math.sin(query.body_y_rotation);',
  `variable.pp_ox = (variable.pp_ax - query.position(0)) * ${K};`,
  `variable.pp_oy = (variable.pp_ay - query.position(1)) * ${K};`,
  `variable.pp_oz = (variable.pp_az - query.position(2)) * ${K};`,
  'variable.pp_alt = variable.pp_blk > 0 || variable.pp_mob > 0;',
  'variable.pp_bs = variable.pp_alt ? (variable.pp_xdir > 0 ? 1 - math.clamp((variable.pp_t - variable.pp_xt0 - 0.15) / 0.35, 0, 1) : math.clamp((variable.pp_t - variable.pp_xt0 - 0.05) / 0.3, 0, 1)) : 1;',
  // Pared/techo en modo trepar, pasada al espacio del modelo.
  'variable.pp_wmx = variable.pp_wnx * variable.pp_c + variable.pp_wnz * variable.pp_s;',
  'variable.pp_wmz = variable.pp_wnx * variable.pp_s - variable.pp_wnz * variable.pp_c;',
  // Paso de las patas del blob (igual que el ciclo de andar vanilla).
  'variable.pp_gs = math.sin(query.modified_distance_moved * 38.17);',
  'variable.pp_gu = math.max(0, math.cos(query.modified_distance_moved * 38.17));',
  'variable.pp_gd = math.max(0, -math.cos(query.modified_distance_moved * 38.17));',
  // Remos y balanceo de la barca.
  'variable.pp_rs = math.sin(variable.pp_t * 220) * variable.pp_ramp;',
  'variable.pp_rc = math.max(0, math.cos(variable.pp_t * 220)) * variable.pp_ramp;',
  'variable.pp_by = variable.pp_wy + math.sin(variable.pp_t * 90) * 0.6;',
);
desc.scripts.animate = [
  'root',
  'pp_base',
  { pp_seta: 'variable.pp_on' },
  { pp_setb: 'variable.pp_on' },
  { pp_block: 'variable.pp_blk > 0' },
  ...mobs.list.map((m) => ({ [`pp_mob_${m.key}`]: `variable.pp_mob == ${m.id}` })),
];

const thirdPerson = '!variable.is_first_person && !variable.map_face_icon && !query.is_spectator';
desc.render_controllers = desc.render_controllers.flatMap((rc) => {
  if (rc['controller.render.player.third_person']) {
    return [
      // Sin datos del script (vestidor, menús, cargando) todas las variables
      // valen 0: entonces se dibuja SIEMPRE el modelo normal del juego.
      { 'controller.render.player.third_person': `${thirdPerson} && !variable.pp_vox && !variable.pp_on` },
      { 'controller.render.pixelpiel.body': `${thirdPerson} && (variable.pp_vox || variable.pp_on)` },
      { 'controller.render.pixelpiel.block_top': `${thirdPerson} && variable.pp_blk > 0` },
      { 'controller.render.pixelpiel.block_side': `${thirdPerson} && variable.pp_blk > 0` },
      { 'controller.render.pixelpiel.block_bottom': `${thirdPerson} && variable.pp_blk > 0` },
      { 'controller.render.pixelpiel.mob': `${thirdPerson} && variable.pp_mob > 0` },
    ];
  }
  return [rc];
});
writeJson(join(RP, 'entity/player.entity.json'), entity, 2);

// ---------- Render controllers ----------
const nB = DISGUISE_BLOCKS.length;
const blockRc = (part, prefix) => ({
  geometry: `Geometry.pp_block_${part}`,
  materials: [{ '*': 'Material.default' }],
  textures: [`Array.pp_${prefix}[math.clamp(variable.pp_blk - 1, 0, ${nB - 1})]`],
  arrays: { textures: { [`Array.pp_${prefix}`]: DISGUISE_BLOCKS.map((b) => `Texture.pp${prefix}_${b.key}`) } },
});
writeJson(join(RP, 'render_controllers/pixelpiel.render_controllers.json'), {
  format_version: '1.8.0',
  render_controllers: {
    'controller.render.pixelpiel.body': {
      geometry: 'Geometry.pixel',
      materials: [{ '*': 'Material.default' }],
      textures: ['Texture.default'],
      part_visibility: [
        { '*': true },
        { helmet: 'variable.helmet_layer_visible' },
        { leftLegging: 'variable.leg_layer_visible' },
        { rightLegging: 'variable.leg_layer_visible' },
        { leftBoot: 'variable.boot_layer_visible' },
        { rightBoot: 'variable.boot_layer_visible' },
        { leftSock: 'variable.boot_layer_visible && variable.leg_layer_visible' },
        { rightSock: 'variable.boot_layer_visible && variable.leg_layer_visible' },
        { bodyArmor: 'variable.chest_layer_visible' },
        { leftArmArmor: 'variable.chest_layer_visible' },
        { rightArmArmor: 'variable.chest_layer_visible' },
        { belt: 'variable.chest_layer_visible && variable.leg_layer_visible' },
      ],
    },
    'controller.render.pixelpiel.block_top': blockRc('top', 'bt'),
    'controller.render.pixelpiel.block_side': blockRc('side', 'bs'),
    'controller.render.pixelpiel.block_bottom': blockRc('bottom', 'bb'),
    'controller.render.pixelpiel.mob': {
      geometry: `Array.pp_mg[math.clamp(variable.pp_mob - 1, 0, ${mobs.list.length - 1})]`,
      materials: [{ '*': 'Material.default' }],
      textures: [`Array.pp_mt[math.clamp(variable.pp_mob - 1, 0, ${mobs.list.length - 1})]`],
      arrays: {
        geometries: { 'Array.pp_mg': mobs.list.map((m) => `Geometry.ppmg_${m.key}`) },
        textures: { 'Array.pp_mt': mobs.list.map((m) => `Texture.ppmt_${m.key}`) },
      },
    },
  },
}, 2);

// ---------- Tablas para el behavior pack ----------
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
  `/** Índice + 1 = valor de v.pp_blk en el cliente. */\n` +
  `export const BLOCKS = ${JSON.stringify(DISGUISE_BLOCKS.map((b) => ({ key: b.key, ids: b.ids })))};\n` +
  `export const TAG_FALLBACKS = ${JSON.stringify(TAG_FALLBACKS)};\n`);
writeText(join(BP, 'scripts/data/mobs.js'),
  banner +
  `/** id = valor de v.pp_mob en el cliente. */\n` +
  `export const MOBS = ${JSON.stringify(mobs.list.map(({ id, key, entity, name }) => ({ id, key, entity, name })))};\n`);

console.log(`Jugador: ${player.clusters.length} racimos, ${player.boneCount} huesos`);
console.log(`Bloque: ${block.chunks} trozos, ${DISGUISE_BLOCKS.length} bloques de disfraz`);
for (const m of mobs.list) console.log(`Mob ${m.key}: ${m.chunks} trozos, ${m.tiles} teselas`);
