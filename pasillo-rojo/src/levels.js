// Level themes and the campaign. A level is a long corridor along +X with
// rooms behind doors on both sides. Rooms, props, lights, zombies and events
// are laid out by `layoutLevel` from a seed and the level's settings, then
// hand-placed details from the definition are added on top.

export const THEMES = {
  hospital: {
    W: 3.2, H: 3.0,
    floor: { tex: 'linoleum', color: '#b6bfb2' },
    wall: { tex: 'plaster', color: '#c4cbbf', grime: 0.65 },
    wainscot: { tex: 'hospitalTiles', color: '#ffffff', h: 1.35 },
    ceiling: { tex: 'ceiling', color: '#a9a79d' },
    roomFloor: { tex: 'linoleumBlue', color: '#c2c8cc' },
    roomWall: { tex: 'plaster', color: '#b9c4c6', grime: 0.7 },
    door: { style: 'hospital', color: '#7f97a1', frame: '#d7ddd6' },
    light: { kind: 'panel', color: '#e4fff0', intensity: 7, spacing: 4.6, broken: 0.2, flicker: 0.25 },
    fog: '#040605', fogDensity: 0.085, ambient: '#1b2620', ambientI: 0.25,
    props: ['gurney', 'wheelchair', 'ivstand', 'medcart', 'chairs', 'bin', 'gurney', 'bodybag'],
    rooms: ['ward', 'ward', 'office', 'storage', 'bath'],
    roomLabel: (n) => `${300 + n}`,
    signs: ['MEDICINA INTERNA', 'UCI →', 'NO PASAR', 'SILENCIO'],
  },
  metro: {
    W: 4.4, H: 3.4,
    floor: { tex: 'terrazzo', color: '#9b958a' },
    wall: { tex: 'metroTiles', color: '#ffffff', grime: 0.75 },
    wainscot: { tex: 'metroTiles', color: '#7da0b8', h: 0.9 },
    ceiling: { tex: 'concrete', color: '#6e6e6a' },
    roomFloor: { tex: 'concrete', color: '#77756f' },
    roomWall: { tex: 'block', color: '#9a9a90', grime: 0.8 },
    door: { style: 'metal', color: '#5d6a70', frame: '#3b3f42' },
    light: { kind: 'tube', color: '#fff4d8', intensity: 7, spacing: 5.2, broken: 0.3, flicker: 0.3 },
    fog: '#050505', fogDensity: 0.07, ambient: '#20201c', ambientI: 0.25,
    props: ['bench', 'bin', 'vending', 'bench', 'pillar', 'debris', 'bodybag'],
    rooms: ['maintenance', 'storage', 'toilets', 'office'],
    roomLabel: (n) => `S-${n}`,
    signs: ['LÍNEA 2 →', 'SALIDA C/ MAYOR', 'ANDÉN 1', 'PROHIBIDO FUMAR'],
  },
  office: {
    W: 3.0, H: 2.8,
    floor: { tex: 'officeCarpet', color: '#ffffff' },
    wall: { tex: 'plaster', color: '#b9b2a6', grime: 0.5 },
    wainscot: null,
    ceiling: { tex: 'ceiling', color: '#b3b1a8' },
    roomFloor: { tex: 'officeCarpet', color: '#c8c4bb' },
    roomWall: { tex: 'plaster', color: '#bdb6aa', grime: 0.5 },
    door: { style: 'wood', color: '#8a6a4a', frame: '#d0cbc0' },
    light: { kind: 'panel', color: '#fffaf0', intensity: 6, spacing: 4.2, broken: 0.25, flicker: 0.2 },
    fog: '#050505', fogDensity: 0.08, ambient: '#24211c', ambientI: 0.25,
    props: ['plant', 'cabinet', 'watercooler', 'bin', 'chairs', 'copier', 'debris'],
    rooms: ['office', 'office', 'meeting', 'storage'],
    roomLabel: (n) => `${1200 + n}`,
    signs: ['RECURSOS HUMANOS', 'CONTABILIDAD', 'SALA B', 'ASEOS →'],
  },
  school: {
    W: 3.6, H: 3.1,
    floor: { tex: 'checker', color: '#ffffff' },
    wall: { tex: 'block', color: '#c9c2a8', grime: 0.55 },
    wainscot: { tex: 'lockers', color: '#ffffff', h: 1.85, depth: 0.28 },
    ceiling: { tex: 'ceiling', color: '#a8a69c' },
    roomFloor: { tex: 'wood', color: '#b79470' },
    roomWall: { tex: 'block', color: '#d2c8a6', grime: 0.5 },
    door: { style: 'wood', color: '#6d4a2c', frame: '#4d5a68' },
    light: { kind: 'tube', color: '#f4f8ff', intensity: 6.5, spacing: 4.8, broken: 0.3, flicker: 0.3 },
    fog: '#040404', fogDensity: 0.08, ambient: '#1e1e1e', ambientI: 0.25,
    props: ['bin', 'debris', 'bench', 'trophy', 'bodybag'],
    rooms: ['classroom', 'classroom', 'lab', 'toilets'],
    roomLabel: (n) => `AULA ${n}`,
    signs: ['BIBLIOTECA', 'GIMNASIO →', '2º BACHILLERATO', 'NO CORRER'],
  },
  hotel: {
    W: 2.6, H: 2.7,
    floor: { tex: 'hotelCarpet', color: '#ffffff' },
    wall: { tex: 'wallpaper', color: '#ffffff', grime: 0.5 },
    wainscot: { tex: 'wood', color: '#5a3c26', h: 0.95 },
    ceiling: { tex: 'plaster', color: '#c9bfae' },
    roomFloor: { tex: 'hotelCarpet', color: '#c6b5a2' },
    roomWall: { tex: 'wallpaperGreen', color: '#ffffff', grime: 0.45 },
    door: { style: 'wood', color: '#4e2f1c', frame: '#2e1d12' },
    light: { kind: 'sconce', color: '#ffc98a', intensity: 3.8, spacing: 3.6, broken: 0.25, flicker: 0.35 },
    fog: '#060403', fogDensity: 0.09, ambient: '#2a1d14', ambientI: 0.25,
    props: ['sideTable', 'luggage', 'serviceCart', 'plant', 'debris', 'bodybag'],
    rooms: ['hotelroom', 'hotelroom', 'hotelroom', 'storage'],
    roomLabel: (n) => `${700 + n}`,
    signs: ['701 – 720 →', 'ASCENSORES', 'SALIDA DE EMERGENCIA', 'NO MOLESTAR'],
  },
  prison: {
    W: 3.4, H: 3.2,
    floor: { tex: 'concrete', color: '#8e8c84' },
    wall: { tex: 'blockGreen', color: '#ffffff', grime: 0.8 },
    wainscot: { tex: 'block', color: '#4a4f48', h: 1.0, depth: 0.03 },
    ceiling: { tex: 'concrete', color: '#5c5c58' },
    roomFloor: { tex: 'concrete', color: '#7a7870' },
    roomWall: { tex: 'block', color: '#9a9888', grime: 0.85 },
    door: { style: 'bars', color: '#5a5d60', frame: '#3a3c3e' },
    light: { kind: 'cage', color: '#fff0c8', intensity: 6, spacing: 4.4, broken: 0.3, flicker: 0.35 },
    fog: '#050504', fogDensity: 0.08, ambient: '#1d1e18', ambientI: 0.25,
    props: ['bench', 'bin', 'debris', 'bodybag', 'barricade'],
    rooms: ['cell', 'cell', 'cell', 'guard'],
    roomLabel: (n) => `C-${n}`,
    signs: ['MÓDULO C', 'ZONA RESTRINGIDA', 'ENFERMERÍA →', 'LOCUTORIOS'],
  },
  lab: {
    W: 3.4, H: 3.0,
    floor: { tex: 'labTiles', color: '#c8cdd0' },
    wall: { tex: 'labMetal', color: '#ffffff', grime: 0.45 },
    wainscot: null,
    ceiling: { tex: 'metal', color: '#777d80' },
    roomFloor: { tex: 'labTiles', color: '#b9c0c3' },
    roomWall: { tex: 'labMetal', color: '#d8dde0', grime: 0.4 },
    door: { style: 'lab', color: '#a8b0b4', frame: '#555d61' },
    light: { kind: 'panel', color: '#e8f4ff', intensity: 6, spacing: 4.6, broken: 0.35, flicker: 0.35, emergency: true },
    fog: '#050506', fogDensity: 0.08, ambient: '#1a1d22', ambientI: 0.25,
    props: ['labBench', 'tank', 'barrel', 'cart', 'bodybag', 'debris'],
    rooms: ['lab', 'lab', 'containment', 'storage'],
    roomLabel: (n) => `B2-${n}`,
    signs: ['RIESGO BIOLÓGICO', 'NIVEL -2', 'CONTENCIÓN', 'DESCONTAMINACIÓN'],
  },
  tunnel: {
    W: 3.2, H: 3.0,
    floor: { tex: 'asphalt', color: '#5f5d58' },
    wall: { tex: 'concrete', color: '#7a786f', grime: 0.95 },
    wainscot: { tex: 'rust', color: '#6c6c6c', h: 0.5, depth: 0.03 },
    ceiling: { tex: 'concrete', color: '#4c4b47' },
    roomFloor: { tex: 'concrete', color: '#5d5b55' },
    roomWall: { tex: 'brick', color: '#8a7a6c', grime: 0.9 },
    door: { style: 'metal', color: '#4a4f45', frame: '#2d2f2b' },
    light: { kind: 'cage', color: '#ffd9a0', intensity: 5.5, spacing: 6, broken: 0.4, flicker: 0.45 },
    fog: '#030303', fogDensity: 0.1, ambient: '#141412', ambientI: 0.22,
    props: ['barrel', 'crate', 'debris', 'bodybag', 'pipes', 'crate'],
    rooms: ['maintenance', 'storage', 'pump'],
    roomLabel: (n) => `T-${n}`,
    signs: ['PELIGRO ALTA TENSIÓN', 'GALERÍA 4', 'BOMBEO →', 'SOLO PERSONAL'],
  },
  bunker: {
    W: 3.8, H: 3.2,
    floor: { tex: 'plate', color: '#7e8280' },
    wall: { tex: 'bunkerMetal', color: '#ffffff', grime: 0.6 },
    wainscot: { tex: 'concrete', color: '#6b6d66', h: 0.6, depth: 0.05 },
    ceiling: { tex: 'concrete', color: '#53544f' },
    roomFloor: { tex: 'concrete', color: '#6c6c64' },
    roomWall: { tex: 'concrete', color: '#80817a', grime: 0.7 },
    door: { style: 'lab', color: '#5c6650', frame: '#30352b' },
    light: { kind: 'cage', color: '#ffe8c0', intensity: 6, spacing: 4.6, broken: 0.25, flicker: 0.3, emergency: true },
    fog: '#040404', fogDensity: 0.075, ambient: '#1a1c16', ambientI: 0.25,
    props: ['crate', 'barrel', 'crate', 'bodybag', 'barricade', 'debris'],
    rooms: ['armory', 'storage', 'guard', 'maintenance'],
    roomLabel: (n) => `B-${n}`,
    signs: ['ACCESO RESTRINGIDO', 'ARMERÍA', 'PUESTO DE MANDO', 'SECTOR 7'],
  },
};

// Zombie mixes: [type, weight]
const MIX = {
  intro: [['walker', 6], ['patient', 3]],
  hospital: [['walker', 4], ['patient', 5], ['runner', 1]],
  metro: [['walker', 5], ['runner', 3], ['crawler', 1]],
  office: [['walker', 5], ['runner', 2], ['bloater', 1.2], ['crawler', 1]],
  school: [['walker', 4], ['runner', 2], ['crawler', 2], ['screamer', 1]],
  hotel: [['walker', 4], ['runner', 2.5], ['screamer', 1.5], ['bloater', 1]],
  prison: [['walker', 3], ['riot', 3], ['runner', 2], ['prisoner', 3]],
  lab: [['hazmat', 4], ['burnt', 3], ['runner', 2], ['bloater', 1.2], ['crawler', 1]],
  tunnel: [['walker', 3], ['crawler', 3], ['burnt', 2], ['runner', 2], ['bloater', 1]],
  bunker: [['soldier', 4], ['riot', 2], ['runner', 2], ['bloater', 1], ['burnt', 1]],
};

/**
 * Campaign. objective: escape (reach the exit), keycard (find the card, then exit),
 * survive (hold out `waves`), clear (kill everyone), boss.
 */
export const LEVELS = [
  {
    id: 'hospital-1', name: 'Hospital Santa Clara', sub: 'Planta 3 · Medicina interna', theme: 'hospital', seed: 11,
    length: 58, objective: { type: 'escape' }, mix: MIX.intro, density: 0.9, roomChance: 0.6, reward: 350,
    brief: 'Los pacientes de la tercera planta ya no son pacientes. Cruza el pasillo y llega a la escalera de emergencia.',
  },
  {
    id: 'hospital-2', name: 'Hospital Santa Clara', sub: 'Urgencias', theme: 'hospital', seed: 23,
    length: 44, objective: { type: 'survive', waves: 3 }, mix: MIX.hospital, density: 1.1, roomChance: 0.7, reward: 500,
    brief: 'Las puertas de urgencias no aguantarán. Resiste tres oleadas hasta que se abra la salida.',
  },
  {
    id: 'metro', name: 'Metro Central', sub: 'Pasaje de transbordo · Línea 2', theme: 'metro', seed: 37,
    length: 82, objective: { type: 'escape' }, mix: MIX.metro, density: 1.2, roomChance: 0.45, reward: 600,
    brief: 'El último tren nunca llegó. Atraviesa el pasaje hasta la salida de la calle Mayor. Cuidado con los corredores.',
  },
  {
    id: 'office', name: 'Torre Norte', sub: 'Planta 12 · Oficinas', theme: 'office', seed: 41,
    length: 66, objective: { type: 'keycard' }, mix: MIX.office, density: 1.2, roomChance: 0.75, reward: 700,
    brief: 'La salida de emergencia está bloqueada. Busca la tarjeta de seguridad en algún despacho.',
  },
  {
    id: 'school', name: 'Instituto San Marcos', sub: 'Ala este', theme: 'school', seed: 53,
    length: 64, objective: { type: 'clear' }, mix: MIX.school, density: 1.25, roomChance: 0.7, reward: 800,
    brief: 'Hay supervivientes atrincherados en el gimnasio. Limpia el ala este para que puedan salir.',
  },
  {
    id: 'hotel', name: 'Hotel Imperial', sub: 'Planta 7', theme: 'hotel', seed: 67,
    length: 72, objective: { type: 'keycard' }, mix: MIX.hotel, density: 1.3, roomChance: 0.85, reward: 900,
    brief: 'La llave maestra del personal abre la escalera de servicio. Alguien la dejó en una habitación.',
  },
  {
    id: 'prison', name: 'Prisión Estatal', sub: 'Módulo C', theme: 'prison', seed: 79,
    length: 58, objective: { type: 'survive', waves: 4 }, mix: MIX.prison, density: 1.35, roomChance: 0.9, reward: 1100,
    brief: 'Las celdas se han abierto. Aguanta cuatro oleadas hasta que el guardia abra la reja.',
  },
  {
    id: 'lab', name: 'Laboratorio Hydra', sub: 'Nivel -2 · Contención', theme: 'lab', seed: 83,
    length: 80, objective: { type: 'keycard' }, mix: MIX.lab, density: 1.4, roomChance: 0.75, reward: 1300,
    brief: 'Aquí empezó todo. Encuentra la tarjeta del director y sal antes de que se agote el aire.',
  },
  {
    id: 'tunnel', name: 'Túneles de servicio', sub: 'Galería 4', theme: 'tunnel', seed: 97,
    length: 90, objective: { type: 'escape' }, mix: MIX.tunnel, density: 1.5, roomChance: 0.4, reward: 1500,
    brief: 'Bajo la ciudad no hay luz. Avanza por la galería hasta la estación de bombeo.',
  },
  {
    id: 'bunker', name: 'Búnker Sector 7', sub: 'La última puerta', theme: 'bunker', seed: 101,
    length: 60, objective: { type: 'boss' }, mix: MIX.bunker, density: 1.4, roomChance: 0.6, reward: 2500,
    brief: 'Algo enorme custodia la salida del búnker. Es la única forma de salir de la ciudad.',
  },
];

function rand(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function pickWeighted(r, list) {
  const total = list.reduce((a, [, w]) => a + w, 0);
  let v = r() * total;
  for (const [k, w] of list) { v -= w; if (v <= 0) return k; }
  return list[0][0];
}

/**
 * Turns a level definition into a concrete layout:
 * { theme, W, H, L, rooms[], props[], lights[], zombies[], events[], loot[], vents[], exit }
 */
export function layoutLevel(def) {
  const theme = THEMES[def.theme];
  const r = rand(def.seed);
  const L = def.length;
  const W = theme.W;
  const H = theme.H;
  const rooms = [];
  let roomN = 1;
  // rooms on both sides, independent rhythm per side
  for (const side of [-1, 1]) {
    let x = 4 + r() * 3;
    while (x < L - 7) {
      const w = 3.8 + r() * 2.4;
      if (x + w > L - 3) break;
      if (r() < def.roomChance) {
        const kind = theme.rooms[Math.floor(r() * theme.rooms.length)];
        const d = 3.4 + r() * 1.6;
        const doorW = theme.door.style === 'bars' ? 1.2 : 1.05;
        const doorX = x + 0.6 + doorW / 2 + r() * (w - doorW - 1.2);
        const light = r() < 0.35 ? 'off' : r() < 0.5 ? 'flicker' : 'on';
        rooms.push({ id: rooms.length, x0: x, x1: x + w, side, d, kind, doorX, doorW, label: theme.roomLabel(roomN++), light, open: r() < 0.18 });
      }
      x += w + 0.4 + r() * 2.2;
    }
  }

  // ceiling lights along the corridor
  const lights = [];
  const sp = theme.light.spacing;
  let darkFrom = -1;
  let darkTo = -1;
  if (L > 50) { darkFrom = L * (0.45 + r() * 0.2); darkTo = darkFrom + 6 + r() * 6; }
  for (let x = sp * 0.6; x < L - 1; x += sp) {
    const inDark = x > darkFrom && x < darkTo;
    const broken = inDark || r() < theme.light.broken;
    const flicker = !broken && r() < theme.light.flicker;
    lights.push({ x, z: theme.light.kind === 'sconce' ? (lights.length % 2 ? -1 : 1) * (W / 2 - 0.08) : 0, broken, flicker, emergency: theme.light.emergency && broken && r() < 0.6 });
  }

  // props along the walls, away from doors
  const props = [];
  const doorBlock = (x, side) => rooms.some((rm) => rm.side === side && Math.abs(rm.doorX - x) < rm.doorW / 2 + 0.9);
  for (let x = 5; x < L - 4; x += 1.6 + r() * 3.4) {
    const side = r() < 0.5 ? -1 : 1;
    if (doorBlock(x, side)) continue;
    const type = theme.props[Math.floor(r() * theme.props.length)];
    props.push({ type, x, side, rot: (r() - 0.5) * 0.3, seed: r() });
  }

  // vents in the ceiling where zombies can drop from
  const vents = [];
  for (let x = 14; x < L - 6; x += 14 + r() * 10) vents.push({ x: x + r() * 3, z: (r() - 0.5) * (W - 1.2) });

  // zombies standing in the corridor and in rooms
  const zombies = [];
  const n = Math.round((L / 10) * def.density);
  for (let i = 0; i < n; i++) {
    const x = 12 + r() * (L - 16);
    zombies.push({ type: pickWeighted(r, def.mix), x, z: (r() - 0.5) * (W - 1.0), state: r() < 0.5 ? 'idle' : 'wander' });
  }
  for (const rm of rooms) {
    if (rm.x0 < 8) continue;
    const count = r() < 0.55 ? 1 + Math.floor(r() * (def.density > 1.2 ? 3 : 2)) : 0;
    for (let i = 0; i < count; i++) {
      const z = rm.side * (W / 2 + 0.2 + 0.6 + r() * (rm.d - 1.2));
      zombies.push({ type: pickWeighted(r, def.mix), x: rm.x0 + 0.7 + r() * (rm.x1 - rm.x0 - 1.4), z, state: r() < 0.6 ? 'idle' : 'feeding', room: rm.id });
    }
  }

  // loot: mostly in rooms
  const loot = [];
  for (const rm of rooms) {
    const roll = r();
    const kind = roll < 0.42 ? 'ammo' : roll < 0.62 ? 'medkit' : roll < 0.74 ? 'armor' : roll < 0.9 ? 'cash' : null;
    if (!kind) continue;
    loot.push({ kind, x: rm.x0 + 0.6 + r() * (rm.x1 - rm.x0 - 1.2), z: rm.side * (W / 2 + 0.2 + rm.d - 0.6), room: rm.id });
  }
  for (let x = 18; x < L - 8; x += 22 + r() * 10) loot.push({ kind: r() < 0.6 ? 'ammo' : 'medkit', x, z: (r() < 0.5 ? -1 : 1) * (W / 2 - 0.45) });
  if (def.objective.type === 'keycard') {
    const far = rooms.filter((rm) => rm.x0 > L * 0.45);
    const rm = far[Math.floor(r() * far.length)] ?? rooms[rooms.length - 1];
    rm.light = 'flicker';
    rm.keycard = true;
    loot.push({ kind: 'keycard', x: (rm.x0 + rm.x1) / 2, z: rm.side * (W / 2 + 0.2 + rm.d - 0.7), room: rm.id });
    // the card room is never empty
    for (let i = 0; i < 2; i++) zombies.push({ type: pickWeighted(r, def.mix), x: rm.x0 + 1 + r() * (rm.x1 - rm.x0 - 2), z: rm.side * (W / 2 + 1 + r() * (rm.d - 1.6)), state: 'idle', room: rm.id });
  }

  // scripted pressure: hordes from the dark ahead, behind, vents and rooms
  const events = [];
  const obj = def.objective.type;
  if (obj === 'escape' || obj === 'keycard' || obj === 'clear') {
    for (const f of [0.22, 0.42, 0.62, 0.8]) {
      const from = r() < 0.55 ? 'ahead' : r() < 0.5 ? 'behind' : 'vent';
      const count = Math.round((2 + r() * 3) * def.density);
      events.push({ x: L * f, from, count, mix: def.mix, msg: from === 'behind' ? 'Ruidos detrás de ti…' : from === 'vent' ? 'Algo se arrastra por el techo…' : null });
    }
  }
  if (obj === 'survive') {
    for (let w = 0; w < def.objective.waves; w++) events.push({ wave: w + 1, count: Math.round((6 + w * 4) * def.density), mix: def.mix });
  }
  if (obj === 'boss') {
    events.push({ x: L * 0.3, from: 'ahead', count: 5, mix: def.mix });
    events.push({ x: L * 0.55, from: 'behind', count: 5, mix: def.mix, msg: 'Te están rodeando…' });
    zombies.push({ type: 'brute', x: L - 7, z: 0, state: 'idle', boss: true });
  }

  return { def, theme, W, H, L, rooms, props, lights, vents, zombies, loot, events, darkFrom, darkTo };
}
