// Ajustes de cada jugador, guardados en una propiedad dinámica.
const KEY = 'pixelpiel:ajustes';

export const DEFAULTS = {
  // false = en reposo se dibuja tu modelo de siempre (sirve con cualquier skin);
  // el cuerpo de píxeles aparece al deshacerte o cambiar de forma.
  voxel: false,
  slim: false,
  /** Ya se ha preguntado el tipo de brazos de la skin. */
  asked: false,
  boat: true,
  disguise: true,
  fall: true,
  explode: true,
  arrows: true,
  hits: true,
  squeeze: true,
};
/** @typedef {typeof DEFAULTS} Settings */

/** @param {import('@minecraft/server').Player} player @returns {Settings} */
export function loadSettings(player) {
  try {
    const raw = player.getDynamicProperty(KEY);
    return { ...DEFAULTS, ...(typeof raw === 'string' ? JSON.parse(raw) : {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

/** @param {import('@minecraft/server').Player} player @param {Settings} s */
export function saveSettings(player, s) {
  player.setDynamicProperty(KEY, JSON.stringify(s));
}
