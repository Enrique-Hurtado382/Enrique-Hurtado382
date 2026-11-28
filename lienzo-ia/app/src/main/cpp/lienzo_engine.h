// Capa nativa de Lienzo IA sobre stable-diffusion.cpp.
// No depende de JNI para poder probarse también en un PC (ver native/host-test).
#pragma once

#include <atomic>
#include <cstdint>
#include <string>
#include <vector>

struct sd_ctx_t;

namespace lienzo {

// Recibe el progreso. Las llamadas llegan en el hilo que ejecuta la tarea.
class Listener {
public:
    virtual ~Listener() = default;
    // Etapas de stable-diffusion.cpp: preparing, loading, sampling, vae_decode...
    // y "upscale" para la mejora de resolución.
    virtual void on_stage(const char* stage, int64_t completed, int64_t total) {}
    // Paso de muestreo, mosaico de la VAE o mosaico del upscaler.
    virtual void on_step(int step, int steps, float seconds) {}
    // Vista previa aproximada (RGB empaquetado) durante el muestreo.
    virtual void on_preview(const uint8_t* rgb, int width, int height, int channels) {}
};

struct Image {
    int width    = 0;
    int height   = 0;
    int channels = 0;
    std::vector<uint8_t> pixels;  // HWC empaquetado
};

struct ContextOptions {
    std::string model_path;
    int threads         = 4;
    std::string backend = "CPU";  // "CPU" o "Vulkan0"
    bool flash_attn     = true;   // imprescindible para no disparar la RAM en la atención
    bool mmap           = true;   // pesos respaldados por el archivo: el sistema puede liberarlos
    bool batched_cfg    = true;   // cond + uncond en un solo lote (más rápido, algo más de RAM)
    // Convolución directa en la VAE: misma imagen (bit a bit) que sin mosaicos y menos de la
    // mitad de RAM (1 GB en vez de 2,5 GB a 512x768), casi igual de rápida.
    std::string conv_direct_mode = "auto,vae=on";
};

struct GenOptions {
    std::string prompt;
    std::string negative_prompt;
    int width             = 512;
    int height            = 512;
    int steps             = 20;
    float cfg_scale       = 6.0f;
    int64_t seed          = -1;
    std::string sampler   = "dpm++2m";
    std::string scheduler = "karras";
    int clip_skip         = 0;  // 0 = valor por defecto del modelo
    bool vae_tiling       = true;
    int vae_tile_size     = 256;  // en píxeles de imagen
    float vae_tile_overlap = 0.5f;  // fracción del mosaico
    bool preview          = true;
};

// Carga desde `dir` la variante del backend de CPU más rápida que soporte el procesador.
// El backend Vulkan (GPU) solo se carga si `gpu` es true: así un driver defectuoso nunca
// puede impedir que la app arranque. Devuelve la lista "nombre\tdescripción\n".
std::string init_backends(const std::string& dir, bool gpu = false, const std::string& preferred_cpu = "");
// Variantes de CPU disponibles: "archivo\tpuntuación\n" (0 = no soportada por este procesador).
std::string cpu_variants(const std::string& dir);
std::string current_cpu_variant();
// Cambia la variante de CPU en uso. No debe haber ningún Engine vivo.
bool switch_cpu_variant(const std::string& dir, const std::string& file, std::string* error);
std::string system_info();
std::string recent_log();
void clear_log();

class Engine {
public:
    Engine() = default;
    ~Engine();
    Engine(const Engine&)            = delete;
    Engine& operator=(const Engine&) = delete;

    bool create(const ContextOptions& options, std::string* error);
    void destroy();
    bool ready() const { return ctx_ != nullptr; }

    // Devuelve 0 si todo fue bien, 10 si se canceló u otro código de sd_status_t.
    int generate(const GenOptions& options, Listener* listener, Image* out, std::string* error);
    void cancel();

private:
    sd_ctx_t* ctx_ = nullptr;
};

// Real-ESRGAN por mosaicos con mezcla suave en los solapes.
// Devuelve 0 si todo fue bien, 10 si se canceló u otro código de error.
int upscale(const std::string& model_path,
            int threads,
            const std::string& backend,
            const Image& input,
            int tile,
            int overlap,
            Listener* listener,
            const std::atomic<bool>* cancel,
            Image* out,
            int* scale_out,
            std::string* error,
            bool conv_direct = false);

}  // namespace lienzo
