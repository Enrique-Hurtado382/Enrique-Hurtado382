# Piel de Píxeles

Add-on para **Minecraft Bedrock 1.26.60**: tu cuerpo está hecho de píxeles. Se deshace con las explosiones, se espachurra en las caídas, se convierte en barca en el agua, se disfraza del bloque que pisas, se cuela entre rejas, trepa por las paredes como un blob, viaja como un enjambre y copia a los mobs.

Está inspirado en las mecánicas del mod de Java *Skin Deep* que salen en los vídeos, pero es una versión propia para Bedrock: el código, los modelos y los iconos se han hecho desde cero y las texturas de bloques, mobs y de Steve/Alex son las del propio juego (no se copian).

![Vista previa](docs/vista-previa.png)

*Vista previa hecha fuera del juego con la textura de Steve del juego base: usa la misma geometría, el mismo Molang de la entidad, las mismas animaciones y las mismas mecánicas que el add-on.*

## Novedades de la 1.1.0 (arreglo de «no pasa nada, solo se ve la cabeza»)

Las versiones 1.0.x cambiaban el modelo del jugador (`player.entity.json`). Eso tenía dos problemas que no se veían fuera del juego:

1. Cualquier pack que toque ese archivo hace que el juego dibuje a **todos los jugadores como Steve y sin capa** (es un fallo conocido de Bedrock, [MCPE-74493](https://bugs.mojang.com/browse/MCPE-74493)). De ahí la cabeza de Steve flotando.
2. El juego no llegaba a dibujar los modelos propios del add-on sobre el jugador: ni el cuerpo de píxeles, ni el bloque, ni los mobs. El script funcionaba (salía «Disfrazado: Bloque de pasto») pero no se veía nada.

Desde la 1.1.0 **el add-on no toca al jugador**. Todo lo que se ve lo dibuja una entidad propia e invisible para el juego (`pixelpiel:cuerpo`, sin caja: no se puede golpear ni estorba) que va pegada a cada jugador. Mientras enseña algo, el jugador lleva el efecto de invisibilidad; el resto del tiempo se ve tu personaje de siempre.

## Cómo se ve

- **Cuando no pasa nada te ves exactamente como siempre**, con tu skin (también las del Creador de personajes y las de packs).
- **Al deshacerte o cambiar de forma** te vuelves invisible y aparece el **cuerpo de píxeles**. Un add-on no puede leer los colores de tu skin, así que los píxeles usan la textura de **Steve** o la de **Alex** (la primera vez que usas el Núcleo te pregunta cuál; se cambia en Ajustes).
- El **disfraz de bloque** y las **formas de mob** se ven igual que el bloque o el mob de verdad.

## Instalar

1. Descarga [`dist/PielDePixeles.mcaddon`](dist/PielDePixeles.mcaddon) y ábrelo (doble clic en Windows, «Abrir con Minecraft» en móvil). Se importan los dos packs.
2. **Si tenías la 1.0.x**: en el mundo, quita los dos packs viejos de Piel de Píxeles y, si lo pusiste, quítalo también de *Configuración → Recursos globales*. Después activa los de la 1.1.0.
3. Crea un mundo (o edita una copia de uno tuyo) y activa **Piel de Píxeles (comportamiento)** en *Packs de comportamiento*. El de recursos se activa solo; comprueba en *Packs de recursos* que está activo y que es la versión 1.1.0.
4. No hace falta activar ningún experimento: usa la API de scripts estable (`@minecraft/server` 2.11.0 y `@minecraft/server-ui` 2.3.0).

Al entrar recibes el **Núcleo de píxeles**. Si lo pierdes, `/give @s pixelpiel:nucleo`.

## Comprobar que funciona: `/pixelpiel:prueba`

Escribe `/pixelpiel:prueba` en el chat (no hacen falta trucos) y ponte en tercera persona (F5). En unos 20 segundos verás, con un mensaje en el chat para cada paso:

1. Un cuerpo de píxeles (Steve o Alex) que te sigue y mira hacia donde miras.
2. Cómo te deshaces en píxeles y te vuelves a montar.
3. Un bloque de piedra.
4. Un cerdo.

Al final te vuelves a ver normal. Si no ves nada en algún paso:

- Si el chat dice **«No se pudo crear la entidad que dibuja los píxeles»**, el pack de comportamiento no está bien cargado: el mensaje incluye el error del juego.
- Si los mensajes salen pero no ves nada, el **pack de recursos** no está activo (o tienes la versión vieja). Revisa el paso 2 de «Instalar».
- Para más detalles activa en *Configuración → Creador* el registro de contenido (*Content Log*) y haz una captura de los errores.

## Cómo se juega

| Qué | Cómo |
| --- | --- |
| Abrir el menú | Usa el **Núcleo de píxeles** (clic derecho / mantener pulsado) o `/pixelpiel:menu` |
| **Cubo** (forma normal) | Te ves como siempre. Cuando algo te deshace, se ve que estás hecho de píxeles |
| **Barca** | Entra en el agua (sin estar de pie en el fondo): te conviertes en una barca con remos y el borde hecho con los píxeles de tu cabeza. Avanzas remando. Agáchate para sumergirte |
| **Disfraz** | Agáchate sin moverte un segundo: te conviertes en el bloque que tienes debajo («Disfrazado: Bloque de hierba»). Muévete o deja de agacharte para volver |
| **Colarte** | Camina contra unas rejas, una valla, un panel de cristal, una puerta, una trampilla, una cadena o un hueco de un bloque de alto: tus píxeles pasan uno a uno al otro lado |
| **Blob trepador** | Agáchate y usa el Núcleo (o elígelo en el menú). Muévete contra una pared para subir; mira hacia abajo para bajar; quieto te quedas pegado. Salta debajo de un techo para pegarte a él y agáchate para soltarte |
| **Enjambre** | Elígelo en el menú, apunta a dónde quieres ir (sale una marca en el suelo) y usa el Núcleo: tus píxeles vuelan hasta allí y te recompones. Golpea (clic izquierdo) para cancelar |
| **Mobs** | Menú → «Transformarte en un mob»: cerdo, vaca, gallina, creeper, zombi, esqueleto o lobo («Forma: Cerdo»). Tus píxeles se juntan en un cubo y aparece el mob trozo a trozo. Como gallina caes despacio |
| **Caídas** | No te haces daño: te espachurras contra el suelo y te recompones. Si la caída es grande quedas hecho pedazos un momento |
| **Explosiones** | Te desmontan en vez de herirte. Los píxeles salen volando según de dónde venga la explosión y caen justo encima del suelo (también sobre losas y escaleras). Si quedas entero a medias puedes andar mientras vuelven; si te destrozan del todo esperas a recomponerte |
| **Golpes** | Las flechas te atraviesan (y siguen volando); otros proyectiles te dejan un agujero; las espadas y hachas te cortan en diagonal; los puñetazos y golpes de mobs hacen una onda |
| Deshacerte a voluntad | Menú → «Deshacerte en píxeles» |

Comando para cambiar de forma: `/pixelpiel:forma <cubo|trepar|enjambre|deshacerse|cerdo|vaca|gallina|creeper|zombi|esqueleto|lobo>`.

### Ajustes

Menú → **Ajustes** (se guardan por jugador):

- Píxeles de Alex (brazos finos) en vez de Steve
- Barca automática en el agua
- Disfrazarte al agacharte quieto
- Absorber las caídas
- Las explosiones te desmontan en vez de herirte
- Las flechas te atraviesan
- Efectos de golpes (agujeros, cortes y ondas)
- Colarte por rejas, vallas, puertas y huecos

## Diferencias con el mod de Java y límites (importante)

Bedrock no deja hacer todo lo que hace un mod de Java, así que algunas cosas funcionan de otra manera:

- **Los píxeles son de Steve o de Alex, no de tu skin.** Un add-on de Bedrock no puede leer la textura de la skin de un jugador ni usarla en otro modelo.
- **Mientras se ven los píxeles eres invisible de verdad** (efecto de invisibilidad, sin partículas): verás su icono, y los mobs te detectan peor durante ese rato. Si ya eras invisible por una poción, el add-on no te la quita.
- **La armadura y el objeto de la mano siguen viéndose** durante los efectos y los disfraces: el juego siempre los dibuja en los jugadores invisibles. Para disfrazarte bien, quítate la armadura y vacía la mano.
- El cuerpo de píxeles lo mueve el servidor 20 veces por segundo (suavizado en tu pantalla): al correr puede quedarse un poquito por detrás.
- **No hay teclas propias** (como la «J»): todo va con el Núcleo de píxeles, agacharse, el menú y los comandos.
- **La caja de colisión del jugador no cambia.** Colarse por huecos y el enjambre mueven los píxeles con una animación y luego te teletransportan; trepar y la barca empujan tu velocidad desde el script.
- El disfraz funciona con 40 bloques comunes (y los parecidos por etiqueta: tierra, piedra, arena, madera…).
- Las formas de mob son visuales: sigues teniendo tu vida, tu inventario y tu tamaño.
- Ya **no choca con otros add-ons** que cambien el modelo del jugador: este no lo toca.
- El cuerpo de píxeles tiene muchos huesos (unos 520). Solo se dibuja durante los efectos y las formas, pero en móviles poco potentes puede bajar los FPS en esos momentos.

### Estado de las pruebas

**No se ha podido probar dentro de Minecraft** desde aquí (por eso existe `/pixelpiel:prueba`). Lo que sí se ha comprobado:

- Los scripts se validan con TypeScript contra las definiciones oficiales de `@minecraft/server` 2.11.0 y `@minecraft/server-ui` 2.3.0.
- 36 pruebas automáticas. Simulan el servidor tick a tick y un cliente que ejecuta **el Molang real** de la entidad (su `initialize`, su `pre_animation` y todas las animaciones generadas) con lo que le manda el script: explosiones (incluido caer sobre losas), caídas, disfraz, colarse por rejas, enjambre, trepar, barca, golpes, mobs, reaparecer, `/pixelpiel:prueba`, la invisibilidad (sin quitar la de una poción), que la entidad siga al jugador, que los píxeles queden en su sitio aunque el juego gire la entidad, y qué pasa si la entidad desaparece o no se puede crear.
- Otras pruebas revisan los packs como el juego al cargarlos: que nada toque al jugador, que existan todas las animaciones, geometrías, texturas y propiedades que se nombran, que las geometrías sean válidas y que las versiones cuadren.
- La vista previa de arriba sale de esas mismas animaciones y mecánicas.

Pruébalo primero en una copia de tu mundo. Si algo no se ve bien, haz `/pixelpiel:prueba`, apunta en qué paso falla y qué versión exacta del juego tienes.

## Para desarrolladores

Los modelos y animaciones del resource pack no se escriben a mano: los genera `tools/generate.mjs`.

```bash
npm install
npm run build     # genera modelos, animaciones, iconos y dist/PielDePixeles.mcaddon
npm test          # pruebas de las animaciones y de las mecánicas
npm run check     # comprobación de tipos de los scripts
npm run preview   # vuelve a dibujar docs/vista-previa.png (npm run preview -- steve.png para verlo como en el juego)
```

Cómo funciona por dentro:

- **Entidad acompañante** (`scripts/cuerpo.js`, `entities/cuerpo.json`, `entity/pixelpiel_cuerpo.entity.json`): una por jugador. El script la teletransporta a sus pies cada tick, sin girarla; su modelo se coloca con una posición suavizada y gira con la propiedad `pixelpiel:yaw` (descontando el giro que tenga la entidad). No tiene caja, gravedad ni daño, y las que quedan guardadas en el mundo se borran al cargar.
- **Cuerpo de píxeles** (`tools/gen/player.mjs`): cada trozo de 2×2×2 píxeles existe dos veces. Una copia hecha de teselas de 1 píxel va pegada a un esqueleto que anda y mira como el jugador. La otra copia está suelta y la mueve una animación Molang procedural (vuelos, formas, ondas).
- **Formas** (`tools/gen/layouts.mjs`): dónde va cada trozo en la barca, el blob (con patas que dan pasos), el enjambre y el cubo.
- **Canal de datos** (`scripts/net.js`): qué se dibuja va en propiedades de la entidad (llegan solas a todos los clientes). El resto son variables Molang: un script no puede escribirlas, así que se lanza con `playAnimation` una animación vacía cuya *stop expression* las asigna en cada cliente. Los instantes usan el reloj de la propia entidad, y al reenviar el estado se descuenta el tiempo pasado.
- **Mecánicas** (`scripts/piel.js`, `scripts/body.js`): calculan a dónde vuela cada píxel (con rayos contra los bloques para caer a la altura exacta), lo mandan a la entidad y ponen o quitan la invisibilidad del jugador.
- **Disfraz y mobs** (`tools/gen/block.mjs`, `tools/gen/mobs.mjs`): bloques y mobs vanilla rehechos con trozos que aparecen uno a uno.

`tools/data/mobs.json` sale de los archivos de ejemplo oficiales de Bedrock 1.26.60 (repositorio `Mojang/bedrock-samples`).

Si quieres otro nombre para el add-on, cambia `name` en los dos `manifest.json` y vuelve a ejecutar `npm run build`.
