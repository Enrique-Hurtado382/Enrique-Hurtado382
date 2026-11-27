# Timón

Asistente de voz para Android que **controla la pantalla** con un servicio de accesibilidad. Tiene un **botón flotante de micrófono** encima de cualquier app, entiende **comandos básicos sin IA**, usa **Gemini (nivel gratis)** para órdenes complejas de varios pasos, tiene un **modo investigación** y un **control por gestos con la cámara frontal** (MediaPipe, sin internet).

<p>
  <img src="docs/capturas/0-burbuja.png" alt="Burbuja flotante encima de una app de vídeos" width="240">
  <img src="docs/capturas/1-inicio.png" alt="Pantalla de inicio" width="240">
  <img src="docs/capturas/2-guia-poco.png" alt="Guía de configuración para el Poco" width="240">
</p>
<p>
  <img src="docs/capturas/3-ajustes.png" alt="Ajustes con la clave de Gemini" width="240">
  <img src="docs/capturas/4-comandos.png" alt="Lista de comandos de voz" width="240">
  <img src="docs/capturas/5-investigacion.png" alt="Resultado de una investigación" width="240">
</p>

## Qué hace

| Función | Cómo funciona |
| --- | --- |
| **Burbuja flotante** | Micrófono 🎤 (tocar = hablar, mantener = abrir Timón, arrastrar = mover), botón ✋ de gestos y botón ⏹ para detener una tarea. Encima de un aviso de estado. |
| **Comandos básicos (sin IA)** | «siguiente» / «anterior» (desliza el vídeo en TikTok, Reels, Shorts), «buscar [texto]» (abre la lupa de la app que tienes abierta y lo escribe), «abrir [app]», «busca X en [app]», atrás, inicio, baja/sube, pausa, me gusta, volumen, captura, detener. |
| **Órdenes complejas (Gemini)** | Lo que no es un comando básico va a Gemini Flash-Lite. Timón lee la pantalla (árbol de accesibilidad), Gemini decide qué tocar, deslizar o escribir, y se repite paso a paso hasta terminar. Antes de pagar, comprar o borrar algo te pregunta. |
| **Límite diario** | Si se acaba el límite gratis de Gemini, Timón te avisa (voz + notificación) y sigue funcionando con los comandos básicos hasta que se reinicie (medianoche, hora del Pacífico). Los límites por minuto los espera solo. |
| **Pausa para desbloquear** | Si durante una tarea el teléfono está bloqueado, o una app pide PIN, contraseña, patrón o huella, la tarea se pausa, dice «Desbloquea para continuar» y muestra una notificación. Cuando desbloqueas (o tocas «Ya está, continuar») sigue donde se quedó. Si no desbloqueas en **2 minutos**, cancela y te avisa. |
| **Modo investigación** | «investiga [tema]»: abre el navegador, busca, entra a los resultados uno por uno, lee el texto de cada página, Gemini resume cada una y al final te da una **conclusión en pantalla y en voz alta**. Eliges cuántas páginas revisar (por defecto 5). |
| **Gestos con la cámara** | Mano hacia arriba = siguiente vídeo; hacia abajo = anterior (o pulgar arriba/abajo). Se activa con el botón ✋. MediaPipe corre en el teléfono, sin internet ni Gemini. Notificación visible mientras la cámara está encendida; con la pantalla apagada suelta la cámara. |
| **Guía para el Poco** | Al abrir la app te guía para activar accesibilidad, mostrar sobre otras apps, cámara, micrófono, notificaciones, inicio automático, batería sin restricciones y ventanas emergentes en segundo plano (HyperOS). |

### Privacidad y seguridad

- Timón **nunca guarda tus PIN ni contraseñas**: no los pide, no los escribe y se niega a escribir en campos de contraseña.
- El contenido de los **campos de contraseña no se lee ni se envía a Gemini** (solo aparece «campo de contraseña (contenido oculto)»). Hay pruebas automáticas que lo comprueban.
- La clave de Gemini se guarda **cifrada** con el almacén de claves de Android, solo en tu teléfono.
- A Gemini solo se envía el texto de la pantalla durante una orden compleja o una investigación.
- MediaPipe incluye un envío de estadísticas de uso a Google: **está desactivado** (se quita del manifiesto), así que los gestos no usan internet.

## Instalar en el Poco X8 Pro

1. Pasa el APK (`Timon-1.0.1.apk`, o el que generes con `./gradlew assembleRelease`) al teléfono y ábrelo. HyperOS te pedirá permitir instalar apps de origen desconocido desde el gestor de archivos o el navegador: acéptalo.
2. Abre **Timón**. Se abre la **guía**: sigue los pasos en orden. Cada botón te lleva a la pantalla de ajustes correcta.
3. **Accesibilidad**: Ajustes → Ajustes adicionales → Accesibilidad → Apps descargadas → Timón → activar.
   Si sale **«Ajuste restringido»** (pasa con las apps instaladas desde un APK): vuelve a Timón, pulsa **«Info de la app»**, toca **⋮** arriba a la derecha → **«Permitir ajustes restringidos»** y repite.
4. En HyperOS activa también **Inicio automático**, **Ahorro de batería → Sin restricciones** y en **Otros permisos**: «Mostrar ventanas emergentes mientras se ejecuta en segundo plano» y «Mostrar en la pantalla de bloqueo». Opcional: fija Timón en recientes con el candado 🔒.
5. (Opcional) En **Ajustes** pega tu clave de Gemini: créala gratis en [aistudio.google.com/apikey](https://aistudio.google.com/apikey) y pulsa **Probar**.

## Cómo está hecho

- **Kotlin + Jetpack Compose** (pantallas) y **Views** para la burbuja (overlay de accesibilidad, funciona también sobre los ajustes del sistema).
- `service/AssistantService.kt`: servicio de accesibilidad; une la burbuja, el reconocimiento de voz de Android (`SpeechRecognizer`), la voz (`TextToSpeech`) y las tareas.
- `logic/`: lógica pura y probada sin Android: `CommandParser` (comandos por palabras clave), `AppMatcher` («tik tok» → TikTok), `Screen` (pantalla → texto, sin contraseñas, y detector de PIN/huella), `AgentProtocol` (instrucciones y acciones JSON para Gemini), `Gemini` (cliente + límites diarios y por minuto), `SwipeDetector` (gestos), `Web` (resultados de búsqueda y texto de páginas).
- `service/Agent.kt`: bucle de tareas con Gemini · `service/UnlockGuard.kt`: pausa de desbloqueo · `service/ResearchRunner.kt`: modo investigación · `service/CommandRouter.kt`: comandos básicos.
- `gestures/GestureService.kt`: CameraX + MediaPipe Gesture Recognizer (modelo incluido en `assets/`), servicio en primer plano de tipo cámara. Corre en **su propio proceso** (`:gestos`): si la cámara o MediaPipe fallan, la burbuja y el asistente siguen funcionando (`GestureBridge` comunica ambos procesos).
- Modelo por defecto: `gemini-3.5-flash-lite` (se puede cambiar en Ajustes si Google lo retira).

## Compilar

Necesitas JDK 17+ y el SDK de Android (o Android Studio).

```bash
cd timon
./gradlew testDebugUnitTest      # 40 pruebas: comandos, Gemini, contraseñas, gestos, buscadores y capturas
./gradlew recordRoborazziDebug   # regenera las capturas de docs/capturas
./gradlew assembleRelease        # APK optimizado en app/build/outputs/apk/release/
```

Sin `keystore.properties`, el APK de *release* se firma con la clave de depuración (vale para instalarlo tú). Para publicarlo en Google Play crea una clave propia y un archivo `timon/keystore.properties` (no se sube a git):

```properties
storeFile=../mi-clave.jks
storePassword=...
keyAlias=timon
keyPassword=...
```

> ⚠️ Antes de publicar en Google Play: Google revisa a fondo las apps que usan el servicio de accesibilidad para controlar otras apps; hay que rellenar su declaración de accesibilidad y explicar el uso. Para uso personal (instalando el APK) no hace falta.

## Cambios

- **1.0.1**: arreglado el cierre de toda la app al activar los gestos. La optimización del APK (R8) renombraba el registro interno de MediaPipe (Flogger), que lo busca por nombre, y MediaPipe fallaba al cargar. Además, la cámara de gestos ahora va en un proceso separado y los errores se muestran como aviso en lugar de cerrar la app.

## Limitaciones conocidas

- Se ha comprobado con pruebas automáticas y capturas, no en un Poco X8 Pro real: los textos y botones de HyperOS pueden variar un poco según la versión.
- Algunas apps (bancos, Netflix…) bloquean la lectura de su pantalla; ahí Gemini no puede ayudar.
- El reconocimiento de voz usa el servicio del teléfono (normalmente el de Google). Si no funciona, instala o actualiza la app de Google.
- Si el sistema no deja usar el micrófono en segundo plano, Timón abre un instante una pantalla invisible para escuchar (el vídeo puede pausarse un momento).
