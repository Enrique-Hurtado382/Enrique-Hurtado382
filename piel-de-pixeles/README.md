# Piel de Píxeles

Add-on para **Minecraft Bedrock 1.26.60**: tu cuerpo está hecho de los píxeles de tu skin. Se deshace con las explosiones, se espachurra en las caídas, se convierte en barca en el agua, se disfraza del bloque que pisas, se cuela entre rejas, trepa por las paredes como un blob, viaja como un enjambre y copia a los mobs.

Está inspirado en las mecánicas del mod de Java *Skin Deep* que salen en los vídeos, pero es una versión propia para Bedrock: el código, los modelos y los iconos se han hecho desde cero y las texturas de bloques y mobs son las del propio juego (no se copian).

![Vista previa](docs/vista-previa.png)

*Vista previa hecha fuera del juego con una skin de prueba ([docs/skin-de-prueba.png](docs/skin-de-prueba.png)): usa la misma geometría, las mismas animaciones y las mismas mecánicas que el add-on. Cada píxel sale del color de la skin.*

## Funciona con tu skin

- **En reposo te ves exactamente como siempre**: se dibuja tu modelo normal del juego, así que vale cualquier skin (clásica, tipo Alex, HD, de packs o del Creador de personajes).
- **Al deshacerte o cambiar de forma** aparece el cuerpo de píxeles, hecho píxel a píxel con tu skin. Con skins clásicas (64×64 o HD 128×128) cada trocito sale con su color exacto.
- La primera vez que usas el Núcleo te pregunta si tu skin tiene **brazos normales (Steve) o finos (Alex)**, porque el juego no se lo dice a los add-ons. Se cambia en Ajustes.
- Skins del **Creador de personajes**: en reposo se ven perfectas, pero el juego guarda su textura con otra distribución, así que mientras estás hecho pedazos o en otra forma algunos colores pueden salir mezclados. No hay forma de leer esa distribución desde un add-on.

## Instalar

1. Descarga [`dist/PielDePixeles.mcaddon`](dist/PielDePixeles.mcaddon) y ábrelo (doble clic en Windows, «Abrir con Minecraft» en móvil). Se importan los dos packs.
2. Crea un mundo (o edita una copia de uno tuyo) y activa **Piel de Píxeles (comportamiento)** en *Packs de comportamiento*. El de recursos se activa solo.
3. No hace falta activar ningún experimento: usa la API de scripts estable (`@minecraft/server` 2.11.0 y `@minecraft/server-ui` 2.3.0).
4. **No lo pongas en «Recursos globales».** Va dentro del mundo. Si lo activas como recurso global también cambia el modelo del jugador en el vestidor y en los menús.

Al entrar recibes el **Núcleo de píxeles**. Si lo pierdes, `/give @s pixelpiel:nucleo`.

## Cómo se juega

| Qué | Cómo |
| --- | --- |
| Abrir el menú | Usa el **Núcleo de píxeles** (clic derecho / mantener pulsado) o `/pixelpiel:menu` |
| **Cubo** (forma normal) | Tu cuerpo está hecho de los píxeles de tu skin y se mueve con todas las animaciones normales |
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

- Verte hecho de píxeles también en reposo (desactivado: en reposo se ve tu modelo normal; actívalo con skins clásicas si quieres el aspecto de píxeles sueltos siempre)
- Brazos finos (actívalo si tu skin es de tipo Alex)
- Barca automática en el agua
- Disfrazarte al agacharte quieto
- Absorber las caídas
- Las explosiones te desmontan en vez de herirte
- Las flechas te atraviesan
- Efectos de golpes (agujeros, cortes y ondas)
- Colarte por rejas, vallas, puertas y huecos

## Diferencias con el mod de Java (importante)

Bedrock no deja hacer todo lo que hace un mod de Java, así que algunas cosas funcionan de otra manera:

- **No hay teclas propias** (como la «J»): todo va con el Núcleo de píxeles, agacharse, el menú y los comandos.
- **La caja de colisión del jugador no cambia.** Colarse por huecos y el enjambre mueven los píxeles con una animación y luego te teletransportan; trepar y la barca empujan tu velocidad desde el script.
- **Skins del Creador de personajes:** ver «Funciona con tu skin» más arriba.
- El juego no dice si tu skin es de brazos finos: se pregunta una vez.
- El disfraz funciona con 40 bloques comunes (y los parecidos por etiqueta: tierra, piedra, arena, madera…). El nombre del jugador sigue viéndose encima del bloque.
- Las formas de mob son visuales: sigues teniendo tu vida, tu inventario y tu tamaño.
- **Choca con otros add-ons que cambien el modelo del jugador** (los que modifican `player.entity.json`): solo puede ganar uno.
- El cuerpo de píxeles tiene muchos huesos (unos 535). Solo se dibuja durante los efectos y las formas, pero en móviles poco potentes puede bajar los FPS en esos momentos.

### Si te ves invisible

- Usa la última versión de `dist/PielDePixeles.mcaddon`. Las primeras versiones dibujaban el cuerpo de píxeles cuando el script todavía no había mandado nada (por ejemplo en el vestidor), y ahí salía invisible. Ahora, sin datos del script, siempre se dibuja el modelo normal.
- Quita el pack de **Configuración → Recursos globales** y actívalo solo en el mundo.
- Si dentro del mundo te ves invisible al deshacerte o en otra forma, activa en **Configuración → Creador** el registro de contenido en pantalla (*Content Log*) y manda una captura de los errores.

### Estado de las pruebas

**No se ha podido probar dentro de Minecraft** desde aquí. Lo que sí se ha comprobado:

- Los scripts se validan con TypeScript contra las definiciones oficiales de `@minecraft/server` 2.11.0 y `@minecraft/server-ui` 2.3.0.
- 18 pruebas automáticas simulan el servidor tick a tick y un cliente que ejecuta las animaciones Molang generadas: explosiones (incluido caer sobre losas), caídas, disfraz, colarse por rejas, enjambre, trepar, barca, golpes, mobs y reaparecer.
- La vista previa de arriba sale de esas mismas animaciones y mecánicas.

Pruébalo primero en una copia de tu mundo. Si algo no se ve bien, apunta qué hacías y qué versión exacta del juego tienes.

## Para desarrolladores

Los modelos y animaciones del resource pack no se escriben a mano: los genera `tools/generate.mjs`.

```bash
npm install
npm run build     # genera modelos, animaciones, iconos y dist/PielDePixeles.mcaddon
npm test          # pruebas de las animaciones y de las mecánicas
npm run check     # comprobación de tipos de los scripts
npm run preview   # vuelve a dibujar docs/vista-previa.png (o: npm run preview -- mi-skin.png)
```

Cómo funciona por dentro:

- **Cuerpo de píxeles** (`tools/gen/player.mjs`): cada trozo de 2×2×2 píxeles de la skin existe dos veces. Una copia hecha de teselas de 1 píxel va pegada a los huesos normales, así que el cuerpo anda, ataca y nada con las animaciones de siempre. La otra copia está suelta y la mueve una animación Molang procedural (vuelos, formas, ondas).
- **Formas** (`tools/gen/layouts.mjs`): dónde va cada trozo en la barca, el blob (con patas que dan pasos), el enjambre y el cubo.
- **Canal de datos** (`scripts/net.js`): un script de Bedrock no puede escribir variables Molang. El add-on lanza con `playAnimation` una animación vacía cuya *stop expression* asigna las variables en cada cliente. Solo se mandan los valores que cambian.
- **Mecánicas** (`scripts/piel.js`, `scripts/body.js`): calculan a dónde vuela cada píxel (con rayos contra los bloques para caer a la altura exacta) y lo mandan al cliente.
- **Disfraz y mobs** (`tools/gen/block.mjs`, `tools/gen/mobs.mjs`): bloques y mobs vanilla rehechos con trozos que aparecen uno a uno.

`tools/data/mobs.json` y `tools/data/player.entity.vanilla.json` salen de los archivos de ejemplo oficiales de Bedrock 1.26.60 (repositorio `Mojang/bedrock-samples`).

Si quieres otro nombre para el add-on, cambia `name` en los dos `manifest.json` y vuelve a ejecutar `npm run build`.
