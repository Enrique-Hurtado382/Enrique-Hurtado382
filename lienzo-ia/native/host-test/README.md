# Pruebas de la capa nativa en un PC (Linux x86_64)

Sirven para comprobar `lienzo_engine` y el puente JNI con el modelo real, sin teléfono.

```bash
# 1) stable-diffusion.cpp para el PC (una vez, ~15 min)
../fetch-sources.sh
cmake -S ../stable-diffusion.cpp -B build-host -G Ninja -DCMAKE_BUILD_TYPE=Release -DSD_BUILD_EXAMPLES=OFF -DSD_WEBP=OFF -DSD_WEBM=OFF
cmake --build build-host -j

B=build-host; SD=../stable-diffusion.cpp; CPP=../../app/src/main/cpp
LIBS="$B/libstable-diffusion.a $B/ggml/src/libggml.a $B/ggml/src/libggml-cpu.a $B/ggml/src/libggml-base.a -ldl -lpthread -lm -fopenmp"

# 2) Prueba del motor: generación, cancelación y mejora x4 por mosaicos
c++ -O2 -std=c++17 -I$CPP -I$SD/include -I$SD/ggml/include $CPP/lienzo_engine.cpp host_test.cpp $LIBS -o host_test
./host_test gen modelo.gguf salida.ppm 12 512 512 "un gato" "dedos deformes"
./host_test up RealESRGAN_x4plus.safetensors entrada.ppm salida_x4.ppm 128 16

# 3) Prueba del puente JNI con la clase Kotlin real (tras ./gradlew testDebugUnitTest)
J=$(dirname $(dirname $(readlink -f $(which javac))))
KC=../../app/build/tmp/kotlin-classes/debug
KS=$(find ~/.gradle/caches -name "kotlin-stdlib-2.*.jar" | head -1)
javac -cp $KC -d . JniDriver.java
c++ -O2 -std=c++17 -I$J/include -I$J/include/linux -I$CPP -I$SD/include -I$SD/ggml/include \
  jni_launcher.cpp $CPP/lienzo_engine.cpp $CPP/sd_jni.cpp $LIBS -L$J/lib/server -ljvm -Wl,-rpath,$J/lib/server -o jni_launcher
./jni_launcher ".:$KC:$KS" modelo.gguf RealESRGAN_x4plus.safetensors .   # debe terminar con "TODO OK"
```
