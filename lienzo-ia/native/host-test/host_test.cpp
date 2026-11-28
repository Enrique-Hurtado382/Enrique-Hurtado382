// Prueba en PC de la capa nativa (lienzo_engine) con los mismos ajustes que usa la app.
//   host_test gen  <modelo.gguf> <salida.ppm> <pasos> <ancho> <alto> "<prompt>" "<negativo>" [cancelar_en_paso]
//   host_test up   <esrgan.safetensors> <entrada.ppm> <salida.ppm> [tile] [overlap] [cancelar_en_mosaico]
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>
#include <thread>

#include "lienzo_engine.h"

using namespace lienzo;

static bool write_ppm(const std::string& path, const Image& img) {
    std::ofstream f(path, std::ios::binary);
    f << "P6\n" << img.width << " " << img.height << "\n255\n";
    f.write(reinterpret_cast<const char*>(img.pixels.data()), static_cast<std::streamsize>(img.pixels.size()));
    return f.good();
}

static bool read_ppm(const std::string& path, Image* img) {
    std::ifstream f(path, std::ios::binary);
    std::string magic;
    int maxv = 0;
    f >> magic >> img->width >> img->height >> maxv;
    f.get();
    if (magic != "P6" || maxv != 255) return false;
    img->channels = 3;
    img->pixels.resize(static_cast<size_t>(img->width) * img->height * 3);
    f.read(reinterpret_cast<char*>(img->pixels.data()), static_cast<std::streamsize>(img->pixels.size()));
    return f.good();
}

struct PrintListener : Listener {
    Engine* engine          = nullptr;
    std::atomic<bool>* flag = nullptr;
    int cancel_at           = -1;
    int previews            = 0;
    std::string stage;
    void on_stage(const char* s, int64_t c, int64_t t) override {
        if (stage != s) std::printf("STAGE %s\n", s);
        stage = s;
        if (cancel_at >= 0 && stage == "sampling" && c >= cancel_at && engine) {
            std::printf("-> cancelando en paso %lld\n", static_cast<long long>(c));
            // Igual que la app: se pide desde otro hilo.
            std::thread([e = engine] { e->cancel(); }).detach();
            cancel_at = -1;
        }
        if (cancel_at >= 0 && stage == "upscale" && c >= cancel_at && flag) {
            std::printf("-> cancelando en mosaico %lld\n", static_cast<long long>(c));
            flag->store(true);
            cancel_at = -1;
        }
    }
    void on_step(int step, int steps, float secs) override {
        std::printf("  [%s] %d/%d %.1fs\n", stage.c_str(), step, steps, secs);
        std::fflush(stdout);
    }
    void on_preview(const uint8_t*, int w, int h, int c) override {
        if (previews++ == 0) std::printf("PREVIEW %dx%dx%d\n", w, h, c);
    }
};

int main(int argc, char** argv) {
    if (argc < 2) return 2;
    std::string mode = argv[1];
    std::printf("devices:\n%s", init_backends("").c_str());
    const int threads = std::getenv("LIENZO_THREADS") ? std::atoi(std::getenv("LIENZO_THREADS"))
                                                      : static_cast<int>(std::thread::hardware_concurrency());
    std::printf("threads: %d\n", threads);
    if (mode == "gen" && argc >= 9) {
        Engine engine;
        ContextOptions co;
        co.model_path = argv[2];
        co.threads    = threads;
        std::string err;
        if (!engine.create(co, &err)) {
            std::printf("create failed: %s\n", err.c_str());
            return 1;
        }
        GenOptions g;
        g.steps           = std::atoi(argv[4]);
        g.width           = std::atoi(argv[5]);
        g.height          = std::atoi(argv[6]);
        g.prompt          = argv[7];
        g.negative_prompt = argv[8];
        // Mismos valores por defecto que la app (Tuning.kt): VAE sin mosaicos salvo en modo ahorro.
        g.seed            = std::getenv("LIENZO_SEED") ? std::atoll(std::getenv("LIENZO_SEED")) : 42;
        g.vae_tiling      = std::getenv("LIENZO_VAE_TILING") != nullptr;
        g.vae_tile_size   = 256;
        g.vae_tile_overlap = 0.25f;
        PrintListener l;
        l.engine    = &engine;
        l.cancel_at = argc >= 10 ? std::atoi(argv[9]) : -1;
        Image out;
        auto t0  = std::chrono::steady_clock::now();
        int rc   = engine.generate(g, &l, &out, &err);
        double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
        std::printf("generate rc=%d (%s) %.1fs %dx%dx%d previews=%d\n", rc, err.c_str(), s, out.width, out.height,
                    out.channels, l.previews);
        if (rc == 0) write_ppm(argv[3], out);
        // Segunda generación con el mismo contexto (el modelo ya está cargado).
        if (rc != 0 && l.previews >= 0 && argc >= 10) {
            g.steps = 2;
            rc      = engine.generate(g, &l, &out, &err);
            std::printf("after-cancel generate rc=%d (%s) %dx%d\n", rc, err.c_str(), out.width, out.height);
            if (rc == 0) write_ppm(argv[3], out);
        }
        std::printf("log tail:\n%s\n", recent_log().substr(recent_log().size() > 600 ? recent_log().size() - 600 : 0).c_str());
        return rc;
    }
    if (mode == "up" && argc >= 5) {
        Image in, out;
        if (!read_ppm(argv[3], &in)) {
            std::printf("bad input\n");
            return 1;
        }
        int tile    = argc >= 6 ? std::atoi(argv[5]) : 128;
        int overlap = argc >= 7 ? std::atoi(argv[6]) : 16;
        std::atomic<bool> cancel{false};
        PrintListener l;
        l.flag      = &cancel;
        l.cancel_at = argc >= 8 ? std::atoi(argv[7]) : -1;
        int scale   = 0;
        std::string err;
        auto t0  = std::chrono::steady_clock::now();
        const bool direct = std::getenv("LIENZO_CONV_DIRECT") != nullptr;
        int rc   = upscale(argv[2], threads, "CPU", in, tile, overlap, &l, &cancel, &out, &scale, &err, direct);
        double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
        std::printf("upscale rc=%d (%s) scale=%d %.1fs %dx%d\n", rc, err.c_str(), scale, s, out.width, out.height);
        if (rc == 0) write_ppm(argv[4], out);
        return rc;
    }
    return 2;
}
