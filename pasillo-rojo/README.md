# Pasillo Rojo

Shooter de zombis en pasillos oscuros, para Android y navegador. Avanzas por hospitales, metros, oficinas y búnkeres llenos de muertos vivientes, abriendo las puertas de los lados y disparando a todo lo que se mueva.

Se juega con dos cámaras que puedes cambiar en cualquier momento:

- **3ª persona**: la cámara va detrás del hombro del personaje. Pasillos oscuros, linterna y sombras.
- **2D lateral**: vista de lado, con las habitaciones cortadas como una casa de muñecas para ver lo que pasa dentro.

## Qué tiene

- **10 niveles** con objetivos distintos:
  - llegar a la salida
  - encontrar la tarjeta de seguridad
  - resistir oleadas
  - limpiar la zona
  - jefe final

  Escenarios: hospital (2), metro, torre de oficinas, instituto, hotel, prisión, laboratorio, túneles y búnker.
- **Puertas interactivas** a ambos lados del pasillo. Puedes abrirlas, cerrarlas para frenar a los zombis o encontrarlas reventadas. Dentro de las habitaciones hay botín, y a veces algo peor. Los zombis también caen por los conductos de ventilación.
- **11 tipos de zombi**:
  - Errante
  - Paciente
  - Rabioso: corre
  - Rastrero: se arrastra
  - Hinchado: explota
  - Chillona: grita y atrae a otros
  - Antidisturbios: casco y chaleco
  - Recluso
  - Contaminado
  - Calcinado
  - Soldado
  - **El Coloso**: el jefe final

  Hay hombres y mujeres, con ropa, piel podrida, venas, ojos brillantes, manos en garra y movimientos irregulares. Cojean, tienen espasmos, la cabeza les cuelga y estiran los brazos hacia ti.
- **14 armas** de pistolas a ametralladora:
  - Pistolas: Pistola P9, Compacta .45, Revólver .357, Halcón .50
  - Subfusil SF-9
  - Fusiles: FA-556, FK-762
  - Escopetas: E-12, Recortada, A-12
  - Rifle de cerrojo .308 (con mira)
  - Ametralladora AL-249
  - Cuerpo a cuerpo: Machete, Motosierra

  Cada arma tiene su retroceso, su sonido, su forma de recargar (cargador, cartucho a cartucho, cerrojo…) y su poder de destrozo.
- **Daño realista según el arma**:
  - Cada impacto hunde la carne, abre una herida con sangre que gotea y, si es grande, deja un agujero.
  - La pistola deja agujeros pequeños. La escopeta y los calibres grandes deforman mucho más, arrancan brazos y piernas y revientan cabezas.
  - Los calibres potentes atraviesan a varios zombis seguidos.
  - El machete y la motosierra cortan miembros.
- **Sangre**: salpicaduras, charcos, manchas en paredes y suelo, muñones que sangran y trozos que salen volando. La intensidad se ajusta en *Ajustes → Sangre y desmembramiento*.
- **Arsenal**: compra armas, munición, botiquines y chaleco con el dinero que ganas. Tienes 4 ranuras: secundaria, dos principales y cuerpo a cuerpo.
- **Personaje**: hombre o mujer, con 4 equipaciones.
- **Sonido generado por código**: disparos con eco, voces de zombi, pasos, puertas y ambiente.
- Guardado automático y ajustes de calidad gráfica, sensibilidad y volumen.

## Controles

| Acción | Teclado y ratón | Móvil |
| --- | --- | --- |
| Moverse | W A S D | Joystick (pulgar izquierdo, aparece donde tocas) |
| Mirar / apuntar | Ratón (clic para capturarlo en 3ª persona) | Arrastrar en la mitad derecha |
| Disparar | Clic izquierdo | FUEGO (en 2D: toca donde quieras disparar) |
| Apuntar con precisión | Clic derecho | APUNTAR |
| Recargar | R | ⟳ |
| Abrir o cerrar puerta | E | USAR |
| Empujar | F o Espacio | ✋ |
| Correr | Mayúsculas | » |
| Cambiar de arma | 1 2 3 4, rueda, Q (anterior) | ⇄ y la lista de armas |
| Botiquín | H | ✚ |
| Linterna | L | ☼ |
| Cámara 3ª persona / 2D | C | Botón 2D/3D arriba |
| Pausa | Esc o P | ❚❚ |

Si el móvil va lento, pon la calidad en **Baja** (*Ajustes*).

## Instalar en Android

Cada cambio en el juego se compila solo en GitHub (`.github/workflows/pasillo-rojo-apk.yml`). El APK queda en la versión **pasillo-rojo-apk** de la sección *Releases* del repositorio.

Para instalarlo:

1. Descarga `PasilloRojo.apk` desde el móvil y ábrelo.
2. Si Android lo pide, permite instalar apps de esa fuente.

## Probar y compilar

Necesitas [Node.js](https://nodejs.org/) 22 o superior.

```bash
cd pasillo-rojo
npm install
npm run dev            # jugar en el navegador: http://localhost:5175
npm run android        # compila y copia el juego al proyecto Android
npx cap open android   # abre Android Studio para instalarlo en tu móvil
```

Para generar el APK desde la terminal hace falta el SDK de Android instalado:

```bash
cd android && ./gradlew assembleDebug
```

El APK queda en `app/build/outputs/apk/debug/app-debug.apk`.

## Recursos y licencias

- Personajes y animaciones: **Quaternius**, *Universal Base Characters* y *Universal Animation Library* (CC0, dominio público), de [quaternius.com](https://quaternius.com).
- Texturas de paredes y suelos: **Poly Haven** (CC0), de [polyhaven.com](https://polyhaven.com).
- Motor 3D: [three.js](https://threejs.org) (MIT). App Android: [Capacitor](https://capacitorjs.com) (MIT).
- Generado por código en este proyecto:
  - aspecto de zombis y supervivientes (ropa, piel, heridas)
  - armas, escenarios y objetos
  - sonidos y efectos

## Estructura

```
pasillo-rojo/
├── src/
│   ├── main.js       # pantallas, bucle de juego, armas, objetivos, tienda, guardado
│   ├── zombies.js    # tipos de zombi, sentidos, movimiento natural, daño por zonas
│   ├── bodies.js     # cuerpos pintados por shader: piel, ropa, heridas, amputaciones
│   ├── player.js     # superviviente: animaciones, apuntado, arma en las manos
│   ├── weapons.js    # las 14 armas: daño, cadencia, retroceso, destrozo, modelos
│   ├── world.js      # pasillos, habitaciones, puertas, luces, colisiones, vista 2D
│   ├── levels.js     # los 10 niveles y su generación
│   ├── props.js      # mobiliario (camillas, taquillas, barriles…)
│   ├── textures.js   # carga de texturas y texturas generadas
│   ├── controls.js   # táctil, teclado y ratón; cámaras 3ª persona y 2D
│   ├── fx.js         # fogonazos, trazas, sangre, casquillos, trozos
│   ├── audio.js      # sonido generado por código
│   └── ik.js         # cinemática inversa de brazos y utilidades de huesos
├── public/           # HTML, CSS, modelos (.glb) y texturas
├── scripts/          # compilación
└── android/          # proyecto Android (Capacitor)
```
