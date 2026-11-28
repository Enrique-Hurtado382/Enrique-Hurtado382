# Lienzo IA

App Android (Kotlin + Jetpack Compose) para **crear imágenes a partir de texto en el propio teléfono**:
gratis, sin internet, sin cuentas y sin límites. Ejecuta Stable Diffusion directamente en el móvil con
[stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) (C++/ggml) y está optimizada para un
**POCO X8 Pro (Dimensity 8500-Ultra, 8 GB de RAM)**, aunque funciona en cualquier Android 10+ de 64 bits.

Es una app independiente: no comparte nada con las demás apps de este repositorio.

## Qué hace

- **Texto a imagen** con **Realistic Vision V6.0 B1**, un modelo de la comunidad basado en SD 1.5 conocido por
  dibujar personas, manos y cuerpos mucho mejor que el SD 1.5 original. Versión **cuantizada Q8_0 (GGUF)**,
  prácticamente sin pérdida de calidad.
- **Descarga automática la primera vez** desde Hugging Face (~1,9 GB en total) con barra de progreso, velocidad
  y tiempo restante. La descarga se **reanuda** si se corta y se **verifica con SHA-256**. Después, todo funciona
  **sin conexión**.
- **Escribe en español**: el texto se traduce al inglés **en el teléfono** con ML Kit (sin internet) antes de
  generar. Debajo del campo se ve la traducción en tiempo real. Si ya escribes en inglés, no se toca.
- **Texto negativo por defecto** que evita manos y dedos deformes (dedos de más o de menos, dedos fusionados,
  manos mutadas, anatomía rara…). Se puede ver, desactivar o editar.
- Campo **«Lo que NO quieres en la imagen»** (también en español).
- **Formato** cuadrado (512×512), vertical (512×768) u horizontal (768×512).
- **Pasos** de 8 a 40 (rapidez ↔ calidad) con **estimación de tiempo** aprendida de tu propio teléfono.
- **Estilos** rápidos (foto, retrato, cine, ilustración, anime, óleo, acuarela, 3D, fantasía), CFG, muestreador
  y semilla (para repetir o variar una imagen).
- **Progreso en vivo**: etapa, paso actual, porcentaje, tiempo restante y una **vista previa** de cómo va quedando.
- **Sigue generando con la pantalla bloqueada**: servicio en primer plano + *wake lock*, con **notificación de
  progreso** (con botón Cancelar) y aviso con la imagen cuando termina.
- **Historial** de todas las imágenes (generadas, mejoradas y con texto) con sus ajustes; botón para
  **reutilizar ajustes**.
- **Guardar en la galería** (Imágenes › Lienzo IA) y **compartir**.
- **Mejorar resolución ×2 o ×4** con **Real-ESRGAN x4plus**, también en el teléfono.
- **Editor de texto** sobre la imagen: 16 fuentes (14 incluidas en la app + 2 del sistema), tamaño, color (paleta + cualquier tono),
  opacidad, borde (grosor y color), sombra (difuminado, distancia y color), rotación, varios textos a la vez.
  Se mueve con el dedo, se escala con dos dedos (pellizco) y se gira con dos dedos. La imagen final se guarda con
  el texto a resolución completa (en el historial y en la galería).

## Instalar

1. Copia `LienzoIA-1.1.apk` al teléfono y ábrelo (acepta «instalar apps de origen desconocido» si lo pide).
2. Abre la app con Wi-Fi: empezará a descargar los modelos sola. Puedes bloquear la pantalla mientras tanto.
3. Acepta las notificaciones (para ver el progreso con la pantalla bloqueada).
4. **Importante en Xiaomi/POCO (HyperOS)**: en *Ajustes › Apps › Lienzo IA* pon **Ahorro de batería: Sin
   restricciones** y activa **Inicio automático**. Desde la app: *Ajustes › Trabajar con la pantalla bloqueada ›
   Permitir*. Sin esto, HyperOS puede pausar la generación al apagar la pantalla.

> Si alguna vez instalas una versión compilada con otra firma, Android pedirá desinstalar la anterior y se
> perderían el historial y los modelos descargados. Para actualizar sin perder nada, compila siempre con la
> misma clave (ver «Compilar»).

## Rendimiento y memoria

El objetivo es que **nunca se cierre por falta de memoria** en un teléfono de 8 GB:

| Medida | Efecto |
| --- | --- |
| **mmap** del modelo | Los 1,7 GB de pesos se leen directamente del archivo. Son páginas que el sistema puede liberar y volver a leer, en vez de memoria «propia» de la app que el sistema tendría que matar. |
| **Flash attention** | La atención del UNet usa ~250 MB en lugar de 1–2 GB. |
| **Convolución directa en la VAE** | Decodificar 512×768 pide ~1 GB en vez de 2,5 GB, con **la misma imagen bit a bit** y casi la misma velocidad (medido). |
| **Modo ahorro de memoria** (Ajustes) | VAE por mosaicos de 256 px (~180 MB) y sin CFG por lotes. Se activa solo si una generación falla por memoria. |
| Upscaler por **mosaicos de 128 px** con mezcla suave | ~500 MB como máximo, sin costuras visibles, cancelable entre mosaicos. |
| Liberar el modelo al salir | Si la app pasa a segundo plano sin trabajo pendiente, suelta el modelo (recargarlo tarda segundos). |

**Núcleos**: por defecto (*automático*) se usan solo los núcleos rápidos y nunca más de los que el sistema
deja usar en ese momento. Usar los 8 núcleos puede ser **muchísimo más lento**: el motor sincroniza todos sus
hilos tras cada operación (miles por paso) y basta con que uno caiga en un núcleo lento o que el sistema le
quite núcleos a la app (p. ej. al bloquear la pantalla) para que todos esperen. En *Ajustes* hay una
**Prueba de velocidad** que mide 2, 3, 4, 6 y 8 núcleos en tu teléfono, compara además el motor ARMv9 (SVE2)
con el ARMv8.6 (NEON + i8mm) y aplica lo más rápido, y el
*registro técnico* (con botón **Copiar**) apunta lo que tarda cada paso junto con el estado de la pantalla,
los núcleos permitidos, la temperatura y la RAM libre.

**CPU optimizada para tu procesador**: el motor se compila en 7 variantes (ARMv8.0, v8.2 + dotprod,
v8.6 + i8mm, v9 + SVE2, v9.2 + SME…) y al arrancar se carga la más rápida que soporte el chip. En el
Dimensity 8500 (Cortex-A725, Armv9.2) usa las instrucciones de multiplicación de enteros de 8 bits (i8mm), que
aceleran mucho el modelo cuantizado Q8_0.

**GPU / NPU**: la NPU de MediaTek no es accesible para apps normales (NNAPI está obsoleto y NeuroPilot no es
público), y el backend OpenCL de ggml solo soporta GPU Adreno (Qualcomm) e Intel. Para la GPU Mali la única
vía es **Vulkan**, que viene incluido como opción **experimental** (*Ajustes › Usar la GPU*):

- Está **desactivado por defecto**: la CPU optimizada es lo más estable. El módulo Vulkan ni siquiera se carga
  hasta que lo activas, así que un driver con fallos nunca puede impedir que la app arranque.
- Al activarlo se comprueba la GPU. Si la app se cerrase mientras usa la GPU, al volver a abrirla **vuelve
  sola a la CPU** y te avisa.
- No se ha podido probar en un Mali real: compara el tiempo con la CPU (la app muestra cuánto tarda cada
  imagen) y quédate con lo que vaya mejor en tu teléfono.

Tiempos orientativos: dependen de la temperatura del teléfono. La app aprende cuánto tarda tu móvil y te lo
muestra antes de generar. La primera imagen tarda un poco más porque carga el modelo.

## Cómo usarla

- **Crear**: escribe lo que quieres (en español), elige formato, estilo y pasos, y pulsa *Generar imagen*.
  Puedes poner varias en cola.
- **Imagen**: guardar en la galería, compartir, *Mejorar ×2 / ×4*, *Añadir texto*, *Reutilizar ajustes*.
- **Historial**: todas tus imágenes con sus datos (texto original, traducción, semilla, pasos, tiempo…).
- **Ajustes**: núcleos de CPU (automático por defecto) y prueba de velocidad, GPU experimental, modo ahorro de
  memoria, mantener la pantalla encendida mientras trabaja, vista previa, tamaño de bloques del upscaler,
  traducción, texto negativo por defecto, batería, almacenamiento y registro técnico.

## Compilar

Requisitos: JDK 17+, Android SDK (plataforma 36), NDK 28.2.13676358 y CMake 3.31.6 (Gradle los descarga si
faltan), `git` y conexión a internet para la primera compilación.

```bash
cd lienzo-ia
./gradlew assembleRelease
# APK: app/build/outputs/apk/release/app-release.apk
```

- `native/fetch-sources.sh` descarga stable-diffusion.cpp en la versión exacta probada (Gradle lo ejecuta solo).
- **Firma**: crea `lienzo-ia/keystore.properties` (excluido de Git) con
  `storeFile`, `storePassword`, `keyAlias` y `keyPassword`. Sin él, se firma con la clave de depuración.
- El backend **GPU (Vulkan)** se compila por defecto (el script descarga las cabeceras de Khronos y usa el
  `glslc` del NDK). Para una versión solo CPU: `./gradlew assembleRelease -Plienzo.vulkan=false`.

### Pruebas

```bash
./gradlew testDebugUnitTest   # Robolectric: dibuja cada pantalla y comprueba el editor de texto
```

`native/host-test/` prueba la capa nativa en un PC con el modelo real (ver su README): generación, cancelación
desde otro hilo, segunda generación con el mismo contexto, mejora ×4 por mosaicos sin costuras y el puente JNI
llamado desde la clase Kotlin real.

## Estructura

```
app/src/main/cpp/            Capa nativa: lienzo_engine (C++) + puente JNI
app/src/main/java/.../engine EngineManager y SdNative (JNI)
app/src/main/java/.../work   Servicio en primer plano, descargas, cola de trabajos, notificaciones
app/src/main/java/.../data   Modelos, historial, ajustes, galería, presets
app/src/main/java/.../ui     Pantallas (Compose) y editor de texto
native/                      Script de fuentes nativas y prueba en PC
```

## Créditos y licencias

- **Realistic Vision V6.0 B1** — SG161222 (licencia CreativeML Open RAIL-M); GGUF de
  [Second State](https://huggingface.co/second-state/Realistic_Vision_V6.0_B1-GGUF).
- **Real-ESRGAN x4plus** — Xintao Wang et al. (BSD-3-Clause); safetensors de
  [Comfy-Org](https://huggingface.co/Comfy-Org/Real-ESRGAN).
- **stable-diffusion.cpp** y **ggml** — licencia MIT.
- **ML Kit Translation / Language ID** — Google.
- **Fuentes** — Google Fonts (SIL Open Font License 1.1 y Apache 2.0); textos completos en
  `app/src/main/assets/licenses/`.

Uso personal. Respeta la licencia del modelo (Open RAIL-M): no lo uses para contenido ilegal o dañino.
