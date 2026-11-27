cmake_minimum_required(VERSION 3.22.1)
project(lienzo LANGUAGES C CXX)

set(SD_SOURCE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../../native/stable-diffusion.cpp" CACHE PATH "stable-diffusion.cpp")
if(NOT EXISTS "${SD_SOURCE_DIR}/ggml/CMakeLists.txt")
    message(FATAL_ERROR "Faltan las fuentes de stable-diffusion.cpp. Ejecuta native/fetch-sources.sh")
endif()

# El código nativo siempre optimizado, también en compilaciones de depuración:
# sin -O3 la generación sería decenas de veces más lenta.
set(CMAKE_C_FLAGS_DEBUG "-O3 -g0")
set(CMAKE_CXX_FLAGS_DEBUG "-O3 -g0")
set(CMAKE_C_FLAGS_RELEASE "-O3 -DNDEBUG")
set(CMAKE_CXX_FLAGS_RELEASE "-O3 -DNDEBUG")
# Android Gradle usa RelWithDebInfo para las versiones release (los símbolos se quitan al empaquetar).
set(CMAKE_C_FLAGS_RELWITHDEBINFO "-O3 -g -DNDEBUG")
set(CMAKE_CXX_FLAGS_RELWITHDEBINFO "-O3 -g -DNDEBUG")

# ggml como bibliotecas compartidas con backends cargables en tiempo de ejecución:
# se compilan varias versiones del backend de CPU (ARMv8.0, v8.2+dotprod, v8.6+i8mm,
# v9+SVE2...) y al arrancar se elige la más rápida que soporte el procesador.
set(BUILD_SHARED_LIBS ON CACHE BOOL "" FORCE)
set(SD_BUILD_SHARED_GGML_LIB ON CACHE BOOL "" FORCE)
set(SD_BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(SD_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(SD_WEBP OFF CACHE BOOL "" FORCE)
set(SD_WEBM OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_BACKEND_DL ON CACHE BOOL "" FORCE)
set(GGML_CPU_ALL_VARIANTS ON CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)

option(LIENZO_VULKAN "Compilar el backend Vulkan (GPU) de ggml" OFF)
if(LIENZO_VULKAN)
    # Cabeceras C++ de Vulkan (vulkan.hpp) y SPIR-V: las descarga native/fetch-sources.sh --vulkan.
    # La biblioteca libvulkan.so y el compilador de shaders glslc vienen con el NDK.
    set(LIENZO_VK_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../../../native/vulkan")
    if(NOT EXISTS "${LIENZO_VK_DIR}/Vulkan-Headers/include/vulkan/vulkan.hpp")
        message(FATAL_ERROR "Faltan las cabeceras de Vulkan. Ejecuta native/fetch-sources.sh --vulkan")
    endif()
    set(Vulkan_INCLUDE_DIR "${LIENZO_VK_DIR}/Vulkan-Headers/include" CACHE PATH "" FORCE)
    set(Vulkan_GLSLC_EXECUTABLE "${ANDROID_NDK}/shader-tools/${ANDROID_NDK_HOST_SYSTEM_NAME}/glslc" CACHE FILEPATH "" FORCE)
    set(SPIRV-Headers_DIR "${LIENZO_VK_DIR}/spirv/share/cmake/SPIRV-Headers" CACHE PATH "" FORCE)
    set(SD_VULKAN ON CACHE BOOL "" FORCE)
endif()

add_subdirectory(${SD_SOURCE_DIR} sdcpp)

if(LIENZO_VULKAN)
    # ggml-vulkan busca SPIRV-Headers pero espera sus cabeceras junto a las del SDK de Vulkan.
    foreach(t ggml-vulkan stable-diffusion)
        if(TARGET ${t})
            target_include_directories(${t} PRIVATE "${LIENZO_VK_DIR}/spirv/include")
        endif()
    endforeach()
endif()

add_library(lienzo SHARED sd_jni.cpp lienzo_engine.cpp)
target_include_directories(lienzo PRIVATE ${SD_SOURCE_DIR}/include ${SD_SOURCE_DIR}/ggml/include)
target_link_libraries(lienzo PRIVATE stable-diffusion ggml ggml-base android log)
target_link_options(lienzo PRIVATE "-Wl,--gc-sections")
