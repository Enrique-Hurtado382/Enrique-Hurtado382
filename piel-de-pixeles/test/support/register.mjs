// Hace que '@minecraft/server' y '@minecraft/server-ui' apunten a imitaciones
// para poder probar los scripts fuera del juego.
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
