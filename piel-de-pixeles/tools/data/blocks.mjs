// Bloques de los que el jugador se puede disfrazar. Las texturas son rutas del
// resource pack vanilla (no se copian: el juego ya las tiene cargadas).
const B = 'textures/blocks/';
const same = (t) => ({ top: B + t, side: B + t, bottom: B + t });

export const DISGUISE_BLOCKS = [
  { key: 'grass_block', ids: ['minecraft:grass_block'], top: B + 'grass_carried', side: B + 'grass_side_carried', bottom: B + 'dirt' },
  { key: 'dirt', ids: ['minecraft:dirt', 'minecraft:farmland', 'minecraft:dirt_with_roots', 'minecraft:rooted_dirt'], ...same('dirt') },
  { key: 'coarse_dirt', ids: ['minecraft:coarse_dirt'], ...same('coarse_dirt') },
  { key: 'podzol', ids: ['minecraft:podzol'], top: B + 'dirt_podzol_top', side: B + 'dirt_podzol_side', bottom: B + 'dirt' },
  { key: 'mycelium', ids: ['minecraft:mycelium'], top: B + 'mycelium_top', side: B + 'mycelium_side', bottom: B + 'dirt' },
  { key: 'stone', ids: ['minecraft:stone'], ...same('stone') },
  { key: 'cobblestone', ids: ['minecraft:cobblestone'], ...same('cobblestone') },
  { key: 'mossy_cobblestone', ids: ['minecraft:mossy_cobblestone'], ...same('cobblestone_mossy') },
  { key: 'sand', ids: ['minecraft:sand'], ...same('sand') },
  { key: 'red_sand', ids: ['minecraft:red_sand'], ...same('red_sand') },
  { key: 'gravel', ids: ['minecraft:gravel'], ...same('gravel') },
  { key: 'oak_planks', ids: ['minecraft:oak_planks'], ...same('planks_oak') },
  { key: 'spruce_planks', ids: ['minecraft:spruce_planks'], ...same('planks_spruce') },
  { key: 'birch_planks', ids: ['minecraft:birch_planks'], ...same('planks_birch') },
  { key: 'oak_log', ids: ['minecraft:oak_log'], top: B + 'log_oak_top', side: B + 'log_oak', bottom: B + 'log_oak_top' },
  { key: 'deepslate', ids: ['minecraft:deepslate'], top: B + 'deepslate/deepslate_top', side: B + 'deepslate/deepslate', bottom: B + 'deepslate/deepslate_top' },
  { key: 'cobbled_deepslate', ids: ['minecraft:cobbled_deepslate'], ...same('deepslate/cobbled_deepslate') },
  { key: 'andesite', ids: ['minecraft:andesite'], ...same('stone_andesite') },
  { key: 'diorite', ids: ['minecraft:diorite'], ...same('stone_diorite') },
  { key: 'granite', ids: ['minecraft:granite'], ...same('stone_granite') },
  { key: 'sandstone', ids: ['minecraft:sandstone'], top: B + 'sandstone_top', side: B + 'sandstone_normal', bottom: B + 'sandstone_bottom' },
  { key: 'snow', ids: ['minecraft:snow'], ...same('snow') },
  { key: 'netherrack', ids: ['minecraft:netherrack'], ...same('netherrack') },
  { key: 'end_stone', ids: ['minecraft:end_stone'], ...same('end_stone') },
  { key: 'stone_bricks', ids: ['minecraft:stone_bricks'], ...same('stonebrick') },
  { key: 'clay', ids: ['minecraft:clay'], ...same('clay') },
  { key: 'mud', ids: ['minecraft:mud'], ...same('mud') },
  { key: 'moss_block', ids: ['minecraft:moss_block'], ...same('moss_block') },
  { key: 'tuff', ids: ['minecraft:tuff'], ...same('tuff') },
  { key: 'calcite', ids: ['minecraft:calcite'], ...same('calcite') },
  { key: 'terracotta', ids: ['minecraft:hardened_clay', 'minecraft:terracotta'], ...same('hardened_clay') },
  { key: 'soul_sand', ids: ['minecraft:soul_sand'], ...same('soul_sand') },
  { key: 'soul_soil', ids: ['minecraft:soul_soil'], ...same('soul_soil') },
  { key: 'obsidian', ids: ['minecraft:obsidian'], ...same('obsidian') },
  { key: 'packed_ice', ids: ['minecraft:packed_ice'], ...same('ice_packed') },
  { key: 'hay_block', ids: ['minecraft:hay_block'], top: B + 'hay_block_top', side: B + 'hay_block_side', bottom: B + 'hay_block_top' },
  { key: 'bricks', ids: ['minecraft:brick_block'], ...same('brick') },
  { key: 'oak_leaves', ids: ['minecraft:oak_leaves'], ...same('leaves_oak_carried') },
  { key: 'melon', ids: ['minecraft:melon_block'], top: B + 'melon_top', side: B + 'melon_side', bottom: B + 'melon_top' },
  { key: 'blackstone', ids: ['minecraft:blackstone'], top: B + 'blackstone_top', side: B + 'blackstone', bottom: B + 'blackstone_top' },
];

/** Si el bloque no está en la lista, se elige uno parecido por etiquetas. */
export const TAG_FALLBACKS = [
  ['grass', 'grass_block'],
  ['dirt', 'dirt'],
  ['sand', 'sand'],
  ['gravel', 'gravel'],
  ['log', 'oak_log'],
  ['wood', 'oak_planks'],
  ['stone', 'stone'],
  ['snow', 'snow'],
];
