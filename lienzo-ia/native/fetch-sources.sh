#!/usr/bin/env bash
# Descarga stable-diffusion.cpp (con su ggml) en la versión exacta probada con Lienzo IA.
# Gradle lo ejecuta solo antes de compilar la parte nativa; también puedes lanzarlo a mano.
set -euo pipefail

SD_REPO="https://github.com/leejet/stable-diffusion.cpp"
SD_COMMIT="e637c7bccd35aa8841d67fb942ba72918176826c"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="$HERE/stable-diffusion.cpp"
STAMP="$DEST/.lienzo-commit"

# Cabeceras para el backend Vulkan (GPU), solo si se compila con -Plienzo.vulkan=true.
VK_HEADERS_TAG="v1.4.369"
SPIRV_HEADERS_TAG="vulkan-sdk-1.4.335.0"
fetch_vulkan() {
  local vk="$HERE/vulkan"
  if [[ -f "$vk/.ok" && "$(cat "$vk/.ok")" == "$VK_HEADERS_TAG $SPIRV_HEADERS_TAG" ]]; then
    return 0
  fi
  echo "Descargando cabeceras de Vulkan y SPIR-V ..."
  rm -rf "$vk" && mkdir -p "$vk"
  git -c advice.detachedHead=false clone -q --depth 1 --branch "$VK_HEADERS_TAG" \
    https://github.com/KhronosGroup/Vulkan-Headers "$vk/Vulkan-Headers"
  git -c advice.detachedHead=false clone -q --depth 1 --branch "$SPIRV_HEADERS_TAG" \
    https://github.com/KhronosGroup/SPIRV-Headers "$vk/SPIRV-Headers"
  cmake -S "$vk/SPIRV-Headers" -B "$vk/SPIRV-Headers/build" -DCMAKE_INSTALL_PREFIX="$vk/spirv" \
    -DSPIRV_HEADERS_ENABLE_TESTS=OFF > /dev/null
  cmake --install "$vk/SPIRV-Headers/build" > /dev/null
  echo "$VK_HEADERS_TAG $SPIRV_HEADERS_TAG" > "$vk/.ok"
}
if [[ "${1:-}" == "--vulkan" ]]; then
  fetch_vulkan
fi

if [[ -f "$STAMP" && "$(cat "$STAMP")" == "$SD_COMMIT" && -f "$DEST/ggml/CMakeLists.txt" ]]; then
  exit 0
fi

echo "Descargando stable-diffusion.cpp $SD_COMMIT ..."
rm -rf "$DEST"
git init -q "$DEST"
git -C "$DEST" remote add origin "$SD_REPO"
git -C "$DEST" fetch -q --depth 1 origin "$SD_COMMIT"
git -C "$DEST" -c advice.detachedHead=false checkout -q FETCH_HEAD
# Solo hace falta ggml; el resto de submódulos (CUDA, WebP, WebM, interfaz web) no se usan.
git -C "$DEST" submodule update -q --init --depth 1 ggml

shopt -s nullglob
for patch in "$HERE"/patches/*.patch; do
  echo "Aplicando $(basename "$patch")"
  git -C "$DEST" apply "$patch"
done

echo "$SD_COMMIT" > "$STAMP"
echo "Listo: $DEST"
