// Piel de Píxeles — add-on para Minecraft Bedrock 1.26.60.
// Tu cuerpo está hecho de píxeles: explosiones, caídas, golpes y formas.
// Lo que se ve lo dibuja una entidad propia (pixelpiel:cuerpo) que acompaña a
// cada jugador; el add-on no toca el modelo del jugador.

import {
  world, system, ItemStack, CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus, EntityDamageCause,
} from '@minecraft/server';
import { Piel } from './piel.js';
import { purgeStray, purgeAll } from './cuerpo.js';
import { MOBS } from './data/mobs.js';
import { openMenu } from './ui.js';

const CORE = 'pixelpiel:nucleo';
const GIVEN = 'pixelpiel:nucleo_dado';

/** @type {Map<string, Piel>} */
const pieles = new Map();

/** @param {import('@minecraft/server').Player} player */
function piel(player) {
  let p = pieles.get(player.id);
  if (!p || p.player !== player) {
    p?.cuerpo.remove();
    p = new Piel(player, (x) => {
      openMenu(x).catch(() => {});
    });
    pieles.set(player.id, p);
  }
  return p;
}

/** @param {import('@minecraft/server').Entity|undefined} e */
const asPlayer = (e) => (e && e.typeId === 'minecraft:player' ? /** @type {import('@minecraft/server').Player} */ (e) : undefined);

// ---------------------------------------------------------------- comandos
const FORMS = {
  cubo: (p) => p.changeForm('cube'),
  trepar: (p) => p.changeForm('climb'),
  enjambre: (p) => p.changeForm('swarm'),
  deshacerse: (p) => p.fallApart(),
};
const MOB_WORDS = { cerdo: 'pig', vaca: 'cow', gallina: 'chicken', creeper: 'creeper', zombi: 'zombie', esqueleto: 'skeleton', lobo: 'wolf' };

system.beforeEvents.startup.subscribe(({ customCommandRegistry: reg }) => {
  reg.registerEnum('pixelpiel:forma', [...Object.keys(FORMS), ...Object.keys(MOB_WORDS)]);
  reg.registerCommand(
    { name: 'pixelpiel:menu', description: 'Abre el menú de Piel de Píxeles', permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
    (origin) => {
      const player = asPlayer(origin.sourceEntity);
      if (!player) return { status: CustomCommandStatus.Failure, message: 'Solo para jugadores' };
      system.run(() => openMenu(piel(player)).catch(() => {}));
      return { status: CustomCommandStatus.Success };
    },
  );
  reg.registerCommand(
    {
      name: 'pixelpiel:forma',
      description: 'Cambia de forma en Piel de Píxeles',
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
      mandatoryParameters: [{ name: 'pixelpiel:forma', type: CustomCommandParamType.Enum }],
    },
    (origin, forma) => {
      const player = asPlayer(origin.sourceEntity);
      if (!player) return { status: CustomCommandStatus.Failure, message: 'Solo para jugadores' };
      system.run(() => {
        const p = piel(player);
        if (FORMS[forma]) FORMS[forma](p);
        else {
          const mob = MOBS.find((m) => m.key === MOB_WORDS[forma]);
          if (mob) p.changeForm('mob', mob);
        }
      });
      return { status: CustomCommandStatus.Success };
    },
  );
  reg.registerCommand(
    { name: 'pixelpiel:prueba', description: 'Comprueba que Piel de Píxeles se ve bien', permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
    (origin) => {
      const player = asPlayer(origin.sourceEntity);
      if (!player) return { status: CustomCommandStatus.Failure, message: 'Solo para jugadores' };
      system.run(() => piel(player).prueba());
      return { status: CustomCommandStatus.Success };
    },
  );
});

// ---------------------------------------------------------------- jugadores
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
  const p = piel(player);
  p.reset();
  if (initialSpawn) {
    if (!player.getDynamicProperty(GIVEN)) {
      try {
        player.getComponent('minecraft:inventory')?.container?.addItem(new ItemStack(CORE, 1));
        player.setDynamicProperty(GIVEN, true);
      } catch {
        // inventario lleno: se intentará la próxima vez
      }
    }
    player.sendMessage({ rawtext: [{ translate: 'pixelpiel.msg.welcome' }] });
  }
});

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
  pieles.get(playerId)?.cuerpo.remove();
  pieles.delete(playerId);
});

// Entidades pixelpiel:cuerpo que quedaron guardadas en el mundo (al salir o
// al recargar los scripts): no son de nadie y se quitan.
world.afterEvents.entityLoad.subscribe(({ entity }) => purgeStray(entity));
world.afterEvents.worldLoad.subscribe(() => purgeAll());

world.afterEvents.entityDie.subscribe(({ deadEntity }) => {
  const player = asPlayer(deadEntity);
  if (player) pieles.get(player.id)?.reset();
});

world.afterEvents.itemUse.subscribe(({ source, itemStack }) => {
  if (itemStack?.typeId !== CORE) return;
  piel(source).onCoreUse();
});

world.afterEvents.playerSwingStart.subscribe(({ player }) => {
  pieles.get(player.id)?.onSwing();
});

// ---------------------------------------------------------------- daño
world.beforeEvents.entityHurt.subscribe((ev) => {
  const player = asPlayer(ev.hurtEntity);
  if (!player) return;
  const p = pieles.get(player.id);
  if (!p) return;
  const { cause, damagingEntity, damagingProjectile } = ev.damageSource;
  const damage = ev.damage;

  if (cause === EntityDamageCause.fall) {
    if (p.form === 'climb' || !p.vulnerable) {
      ev.cancel = true;
    } else if (p.s.fall) {
      ev.cancel = true;
      system.run(() => p.onFall(damage));
    }
    return;
  }

  if ((cause === EntityDamageCause.entityExplosion || cause === EntityDamageCause.blockExplosion) && p.s.explode) {
    ev.cancel = true;
    const l = damagingEntity?.location;
    const origin = l ? { x: l.x, y: l.y + 0.5, z: l.z } : null;
    system.run(() => p.onExplosion(damage, origin));
    return;
  }

  if (cause === EntityDamageCause.projectile && p.s.arrows && damagingProjectile?.typeId === 'minecraft:arrow') {
    ev.cancel = true;
    return;
  }

  if (!p.vulnerable) ev.cancel = true;
});

world.afterEvents.entityHurt.subscribe(({ hurtEntity, damageSource }) => {
  const player = asPlayer(hurtEntity);
  if (!player || damageSource.cause !== EntityDamageCause.entityAttack || !damageSource.damagingEntity) return;
  pieles.get(player.id)?.onMelee(damageSource.damagingEntity);
});

world.afterEvents.projectileHitEntity.subscribe((ev) => {
  const player = asPlayer(ev.getEntityHit()?.entity);
  if (!player) return;
  const p = pieles.get(player.id);
  if (!p) return;
  const at = { ...ev.location };
  const hv = { ...ev.hitVector };
  if (ev.projectile?.typeId === 'minecraft:arrow' && p.s.arrows) p.onArrowPass(ev.projectile, at, hv);
  else p.onProjectileHole(at, hv);
});

// ---------------------------------------------------------------- bucle
let purged = false;
system.runInterval(() => {
  if (!purged) {
    purged = true;
    purgeAll();
  }
  for (const player of world.getAllPlayers()) {
    try {
      piel(player).tick();
    } catch (e) {
      console.warn(`[Piel de Píxeles] ${e}`);
    }
  }
}, 1);
