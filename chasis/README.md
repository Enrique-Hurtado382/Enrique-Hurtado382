# Chasis

Simulador de conducción en 3D con físicas y daños realistas, al estilo de los juegos de "cuerpo blando": los coches se abollan donde chocan, pierden piezas, se les rompen los cristales y las luces, se desalinean las ruedas y el motor pierde potencia. Funciona en el navegador (PC y móvil) y está hecho con [three.js](https://threejs.org).

## Coches

| | Motor | Tracción | Caja | Ayudas |
| --- | --- | --- | --- | --- |
| **Mustang "Eleanor" 1967** | V8 5.0 sobrealimentado, 650 CV | Trasera, autoblocante | Manual de 6 (automática opcional) | Ninguna (clásico) |
| **Lamborghini Huracán STO** | V10 5.2 atmosférico, 640 CV | Trasera, autoblocante | Doble embrague de 7 | ABS, tracción, estabilidad |
| **Tesla Model S Plaid** | 3 motores eléctricos, 1020 CV | Total | Una marcha, frenada regenerativa | ABS, tracción, estabilidad |

Cifras medidas en el simulador (`node test/bench.mjs`): 0-100 km/h en ~2,7 s (Tesla) y ~3,8 s (Huracán); frenadas 100-0 de 30-43 m; aceleración lateral máxima de ~1,05 g (Eleanor), ~1,3 g (Huracán) y ~1,1 g (Tesla).

Cada coche tiene carrocería por piezas (capó, puertas, aletas, paragolpes, maletero, retrovisores, alerón), cristales, molduras, faros y pilotos con forma propia (Y en el Huracán, L en el Tesla, redondos en el Eleanor), llantas distintas con disco y pinza de freno, interior con asientos, salpicadero, volante que gira y relojes o pantallas que funcionan, y motor visible si se pierde el capó. Puedes cambiar el color.

## Mapa de pruebas

- **Plaza** de salida y **pista recta** de 500 m.
- **Saltos**: rampa pequeña, mediana y grande con rampas de aterrizaje; carril de tierra con mesa y *whoops*.
- **Suspensión**: rompemuelles (lomo suave, tope agresivo, mesa, bandas, baches a un lado, cojín), ondulaciones (tabla de lavar, olas largas, baches aleatorios, rodillos), articulación (lomos alternos izquierda/derecha y zanja diagonal), bordillos de 10, 15 y 20 cm, empedrado y vías de tren, y pendientes (30 %, 40 % y lateral).
- **Superficies**: carriles de **tierra**, **arena** (con dunas), **barro** (hundido y con charcos) y **agua**.
- **Agua**: canal con zona poco honda para vadear y una poza de 3 m. El agua tiene olas que reaccionan a los coches (estela, oleaje, salpicaduras), empuje de flotación y arrastre; el coche flota un rato, se le inunda por dentro (más rápido si tiene cristales rotos) y se hunde. Si entra agua por la admisión, el motor se ahoga (hidrobloqueo); al Tesla se le daña la electrónica.
- **Zona de choques**: muro rígido, poste, bloque de concreto, barreras, rampa de vuelco, conos, barriles y cajas.
- **Pista de derrape** con círculos pintados y conos.

## Físicas

- **Chasis**: cuerpo rígido con masa, centro de gravedad e inercias reales; 400 pasos de física por segundo.
- **Suspensión** independiente con masa no suspendida, muelle, amortiguador (compresión/extensión), topes y barras estabilizadoras. La rueda se apoya como un círculo sobre el relieve (sube bien bordillos y lomos).
- **Neumáticos**: modelo con deslizamiento combinado (círculo de adherencia), sensibilidad a la carga, distinta adherencia por superficie; en tierra, arena y barro las ruedas se hunden y excavan al patinar. Pinchazos y llantas dobladas por golpes.
- **Tren motriz**: motor con curva de par, inercia, freno motor y limitador; embrague automático, caja manual o automática, diferencial abierto o autoblocante; motores eléctricos con par instantáneo y regeneración.
- **Daños**: la carrocería tiene ~280 nodos de choque. Cuando la fuerza supera la resistencia de la estructura (zonas de deformación delantera/trasera blandas, habitáculo rígido), el nodo cede de forma plástica y arrastra a sus vecinos; la malla visual sigue a los nodos con arrugas de chapa y pintura raspada. Capó y maletero se sueltan y bailan con el viento, las puertas se abren, los paragolpes cuelgan y todo puede desprenderse como pieza física. Los cristales y luces se rompen, el motor pierde potencia y echa humo, las ruedas se desalinean o se arrancan.
- **Choques entre coches**: los dos se deforman según su resistencia. Puedes estacionar más coches desde el menú para chocarlos.

## Menú (Esc)

- **Vehículo**: elegir coche, color, reparar, recolocar, estacionar otros coches, limpiar el mapa.
- **Cámara**: persecución (cerca y lejos), órbita, conductor, capó, parachoques, rueda (para ver la suspensión), lateral, TV y libre; campo de visión.
- **Tiempo**: **cámara lenta** con deslizador (hasta 1/50) y atajos, pausa de la física, hora del día (día, atardecer, noche).
- **Luces**: faros apagados / cortas / largas (iluminan de verdad), luces auxiliares, intermitentes izquierdo y derecho, emergencia.
- **Conducción**: caja automática o manual, ABS, control de tracción, control de estabilidad, dirección limitada con la velocidad.
- **Mapa**: teletransporte a cada zona de pruebas.
- **Ajustes**: calidad gráfica, volumen, telemetría (suspensión, cargas, deslizamientos, fuerzas G) y controles táctiles.

## Controles

| Teclado | Acción |
| --- | --- |
| W / ↑ · S / ↓ | Acelerar · frenar (y marcha atrás parado) |
| A D / ← → | Dirección |
| Espacio | Freno de mano |
| E / Q | Subir / bajar marcha |
| N | Punto muerto (revolucionar el motor parado) |
| C · 1-8 · F | Cambiar cámara · cámara directa · cámara libre |
| T · P | Cámara lenta · pausar física |
| L · K | Faros · luces auxiliares |
| Z · X · V | Intermitente izquierdo · derecho · emergencia |
| H · I | Claxon · encender/apagar motor |
| R · Retroceso | Recolocar · reparar |
| J · G | Telemetría · ocultar indicadores |
| Esc / M | Menú |

También funciona con mando (gatillos, stick, A freno de mano, LB/RB marchas, Y cámara, B recolocar) y en pantallas táctiles (volante, gas, freno y freno de mano en pantalla).

## Sonido

El motor del Eleanor y del Huracán suena con **tus grabaciones**: `scripts/build-engine-audio.py` mide las RPM reales a lo largo de cada audio (por las armónicas del motor) y guarda los tramos de arranque, ralentí, aceleración y retención. En el juego se reproducen tramos largos de esas grabaciones (ralentí, con carga y sin carga, mezclados según el acelerador) y, mientras suenan, se ajusta la velocidad de reproducción para que las RPM grabadas en cada instante coincidan con las del motor simulado; cuando hace falta, salta con un fundido al punto de la grabación con RPM más parecidas. El sonido de arranque es el de la grabación. El Tesla, los neumáticos (chirrido, grava, arena, barro, agua), el viento, los golpes, la chapa, los cristales, las rozaduras, los intermitentes y el claxon se generan por código. En cámara lenta el sonido baja de tono.

Para regenerar los sonidos con otras grabaciones: pon los archivos en una carpeta y ejecuta

```bash
python3 scripts/build-engine-audio.py <carpeta>
```

(los nombres de archivo y tramos están al principio del script).

## Android (APK)

```bash
cd chasis
npm install
npm run android        # compila el juego y lo copia al proyecto Android
npx cap open android   # abre Android Studio para instalarlo en el móvil
```

O, desde la terminal, con el SDK de Android instalado: `npm run apk` genera `android/app/build/outputs/apk/debug/app-debug.apk`. La app va a pantalla completa en horizontal; el botón "atrás" abre el menú. En el móvil empieza con calidad gráfica baja y controles táctiles (se cambian en **Menú → Ajustes**).

## Probar y compilar

Necesitas [Node.js](https://nodejs.org/) 22 o superior.

```bash
cd chasis
npm install
npm run dev     # juego en http://localhost:5175
npm run build   # versión optimizada en www/
npm test        # pruebas de la física
node test/bench.mjs      # prestaciones de cada coche
node test/crash.mjs all 50   # choque frontal a 50 km/h
```

Si va lento, baja la calidad gráfica en **Menú → Ajustes**. `viewer.html` muestra los tres coches para revisar el modelado (`?car=huracan&view=side&crash=1`).

## Estructura

```
chasis/
├── src/
│   ├── main.js            # bucle del juego, coches, efectos, menú
│   ├── physics/           # física (sin dependencias gráficas)
│   │   ├── body.js        # cuerpo rígido
│   │   ├── vehicle.js     # suspensión, neumáticos, frenos, ayudas, aerodinámica
│   │   ├── powertrain.js  # motor, embrague, caja, diferenciales
│   │   ├── collider.js    # esferas de choque y deformación plástica
│   │   ├── world.js       # contactos, choques entre cuerpos, agua
│   │   ├── water.js       # olas del agua
│   │   └── terrain.js     # relieve, superficies, rampas y muros
│   ├── vehicles/          # fichas técnicas y forma de cada carrocería
│   ├── world/             # mapa de pruebas y objetos
│   ├── render/            # carrocería, detalles, ruedas, terreno, agua, partículas, cámaras
│   ├── audio/             # motor granular y sonidos sintetizados
│   └── ui/                # mandos y HUD
├── public/                # HTML, CSS, texturas, cielos y sonidos
├── scripts/               # compilación, texturas/cielos y sonidos de motor
├── android/               # proyecto Android (Capacitor)
└── test/                  # pruebas de la física
```

## Recursos y licencias

- Texturas de suelo y cielos HDR: **Poly Haven** (CC0), de [polyhaven.com](https://polyhaven.com) — `scripts/fetch-assets.py` las descarga y prepara.
- Sonidos de motor: grabaciones aportadas por el usuario (Lamborghini Huracán V10 y Mustang "Eleanor"), procesadas con `scripts/build-engine-audio.py`.
- Motor 3D: [three.js](https://threejs.org) (MIT). App Android: [Capacitor](https://capacitorjs.com) (MIT).
- Coches, mapa, físicas, efectos y el resto de sonidos: generados por código en este proyecto.

Uso personal: los nombres de los coches son marcas de sus fabricantes. Si algún día se publica, conviene cambiarlos por nombres inventados (como hacen otros simuladores).
