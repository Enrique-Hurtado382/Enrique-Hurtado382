// Menús del Núcleo de píxeles.
import { ActionFormData, ModalFormData } from '@minecraft/server-ui';
import { MOBS } from './data/mobs.js';

/** @typedef {import('./piel.js').Piel} Piel */

const T = (key) => ({ translate: key });

const MOB_ICONS = {
  pig: 'textures/items/porkchop_raw',
  cow: 'textures/items/beef_raw',
  chicken: 'textures/items/feather',
  creeper: 'textures/items/gunpowder',
  zombie: 'textures/items/rotten_flesh',
  skeleton: 'textures/items/bone',
  wolf: 'textures/items/bone',
};

/**
 * Un add-on no puede leer los colores de la skin de nadie: el cuerpo de
 * píxeles usa la textura de Steve o la de Alex. Se pregunta una vez (se puede
 * cambiar en Ajustes).
 * @param {Piel} piel
 */
async function askSkin(piel) {
  const res = await new ActionFormData()
    .title(T('pixelpiel.skin.title'))
    .body(T('pixelpiel.skin.body'))
    .button(T('pixelpiel.skin.wide'))
    .button(T('pixelpiel.skin.slim'))
    .show(piel.player);
  if (res.canceled || res.selection === undefined) return false;
  piel.s.slim = res.selection === 1;
  piel.s.asked = true;
  piel.saveSettings();
  return true;
}

/** @param {Piel} piel */
export async function openMenu(piel) {
  if (!piel.s.asked && !(await askSkin(piel))) return;
  const form = new ActionFormData()
    .title(T('pixelpiel.menu.title'))
    .body(T('pixelpiel.menu.body'))
    .button(T('pixelpiel.menu.cube'), 'textures/items/pixelpiel_nucleo')
    .button(T('pixelpiel.menu.climb'), 'textures/items/slimeball')
    .button(T('pixelpiel.menu.swarm'), 'textures/items/ender_pearl')
    .button(T('pixelpiel.menu.mobs'), 'textures/items/egg')
    .button(T('pixelpiel.menu.explode'), 'textures/items/gunpowder')
    .button(T('pixelpiel.menu.settings'), 'textures/items/redstone_dust')
    .button(T('pixelpiel.menu.help'), 'textures/items/book_normal');
  const res = await form.show(piel.player);
  if (res.canceled || res.selection === undefined) return;
  switch (res.selection) {
    case 0: piel.changeForm('cube'); break;
    case 1: piel.changeForm('climb'); break;
    case 2: piel.changeForm('swarm'); break;
    case 3: await openMobs(piel); break;
    case 4: piel.fallApart(); break;
    case 5: await openSettings(piel); break;
    case 6: await openHelp(piel); break;
    default: break;
  }
}

/** @param {Piel} piel */
async function openMobs(piel) {
  const form = new ActionFormData().title(T('pixelpiel.menu.mobs_title')).body(T('pixelpiel.menu.mobs_body'));
  for (const m of MOBS) form.button(T(m.name), MOB_ICONS[m.key]);
  form.button(T('pixelpiel.menu.back'));
  const res = await form.show(piel.player);
  if (res.canceled || res.selection === undefined) return;
  const mob = MOBS[res.selection];
  if (mob) piel.changeForm('mob', mob);
  else await openMenu(piel);
}

const SETTINGS = /** @type {const} */ (['slim', 'boat', 'disguise', 'fall', 'explode', 'arrows', 'hits', 'squeeze']);

/** @param {Piel} piel */
async function openSettings(piel) {
  const form = new ModalFormData().title(T('pixelpiel.settings.title'));
  for (const k of SETTINGS) form.toggle(T(`pixelpiel.settings.${k}`), { defaultValue: piel.s[k] });
  const res = await form.show(piel.player);
  if (res.canceled || !res.formValues) return;
  SETTINGS.forEach((k, i) => {
    piel.s[k] = !!res.formValues[i];
  });
  piel.saveSettings();
}

/** @param {Piel} piel */
async function openHelp(piel) {
  const rawtext = [];
  for (let i = 1; i <= 9; i++) {
    if (i > 1) rawtext.push({ text: '\n\n' });
    rawtext.push(T(`pixelpiel.help.${i}`));
  }
  const res = await new ActionFormData()
    .title(T('pixelpiel.help.title'))
    .body({ rawtext })
    .button(T('pixelpiel.menu.back'))
    .show(piel.player);
  if (!res.canceled) await openMenu(piel);
}
