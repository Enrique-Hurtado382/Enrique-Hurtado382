// Ajustes de cada jugador, guardados en una propiedad dinámica.
const KEY = 'pixelpiel:ajustes';

export const DEFAULTS = {
  /** Los píxeles usan la textura de Alex (brazos finos) en vez de la de Steve. */
  slim: false,
  /** Ya se ha preguntado qué textura usar. */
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
