#include "lienzo_engine.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <deque>
#include <mutex>

#include "ggml-backend.h"
#include "stable-diffusion.h"

#include <dirent.h>
#include <dlfcn.h>
#include <unistd.h>

#ifdef __ANDROID__
#include <android/log.h>
#endif

namespace lienzo {

namespace {

constexpr const char* kTag = "LienzoNative";
constexpr int kCancelled   = SD_STATUS_CANCELLED;

std::mutex g_log_mutex;
std::deque<std::string> g_log_lines;
std::atomic<Listener*> g_listener{nullptr};

void push_log(const char* level, const std::string& line) {
    std::lock_guard<std::mutex> lock(g_log_mutex);
    g_log_lines.emplace_back(std::string(level) + " " + line);
    while (g_log_lines.size() > 300) {
        g_log_lines.pop_front();
    }
}

void log_callback(enum sd_log_level_t level, const char* text, void*) {
    if (text == nullptr) {
        return;
    }
    std::string line(text);
    while (!line.empty() && (line.back() == '\n' || line.back() == '\r')) {
        line.pop_back();
    }
    if (line.empty()) {
        return;
    }
#ifdef __ANDROID__
    int prio = ANDROID_LOG_DEBUG;
    switch (level) {
        case SD_LOG_DEBUG: prio = ANDROID_LOG_DEBUG; break;
        case SD_LOG_VERBOSE: prio = ANDROID_LOG_VERBOSE; break;
        case SD_LOG_INFO: prio = ANDROID_LOG_INFO; break;
        case SD_LOG_WARN: prio = ANDROID_LOG_WARN; break;
        case SD_LOG_ERROR: prio = ANDROID_LOG_ERROR; break;
    }
    if (level >= SD_LOG_INFO) {
        __android_log_print(prio, kTag, "%s", line.c_str());
    }
#else
    if (level >= SD_LOG_INFO) {
        std::fprintf(stderr, "[%s] %s\n", kTag, line.c_str());
    }
#endif
    if (level >= SD_LOG_INFO) {
        const char* tag = level == SD_LOG_ERROR ? "E" : level == SD_LOG_WARN ? "W" : "I";
        push_log(tag, line);
    }
}

void step_callback(int step, int steps, float time, void*) {
    if (Listener* l = g_listener.load()) {
        l->on_step(step, steps, time);
    }
}

void generation_progress_callback(const sd_generation_progress_t* p, void*) {
    if (p == nullptr) {
        return;
    }
    if (Listener* l = g_listener.load()) {
        l->on_stage(p->stage ? p->stage : "", p->completed, p->total);
    }
}

void preview_callback(int, int frame_count, const sd_tensor_t* const* frames, bool, void*) {
    Listener* l = g_listener.load();
    if (l == nullptr || frame_count <= 0 || frames == nullptr || frames[0] == nullptr) {
        return;
    }
    const sd_tensor_t* t = frames[0];
    if (sd_tensor_type(t) != SD_TENSOR_U8 || sd_tensor_rank(t) < 3) {
        return;
    }
    const int c = static_cast<int>(sd_tensor_dim(t, 0));
    const int w = static_cast<int>(sd_tensor_dim(t, 1));
    const int h = static_cast<int>(sd_tensor_dim(t, 2));
    if (c <= 0 || w <= 0 || h <= 0) {
        return;
    }
    l->on_preview(static_cast<const uint8_t*>(sd_tensor_data(t)), w, h, c);
}

struct ListenerScope {
    explicit ListenerScope(Listener* l) { g_listener.store(l); }
    ~ListenerScope() { g_listener.store(nullptr); }
};

std::string last_error_or(const char* fallback) {
    const char* e = sd_get_last_error();
    if (e != nullptr && e[0] != '\0') {
        return e;
    }
    return fallback;
}

bool ok(sd_status_t s) { return s == SD_STATUS_OK; }

std::vector<int> tile_starts(int size, int tile, int overlap) {
    std::vector<int> starts;
    if (size <= tile) {
        starts.push_back(0);
        return starts;
    }
    const int step = std::max(1, tile - overlap);
    for (int p = 0;; p += step) {
        if (p + tile >= size) {
            starts.push_back(size - tile);
            break;
        }
        starts.push_back(p);
    }
    return starts;
}

void ensure_log_callback() {
    static std::once_flag once;
    std::call_once(once, [] { sd_set_log_callback(log_callback, nullptr); });
}

}  // namespace

namespace {

using score_fn_t = int (*)();
std::mutex g_backend_mutex;
std::string g_cpu_variant = "integrada";
std::string g_cpu_variant_path;
bool g_cpu_loaded = false;
bool g_gpu_loaded = false;

struct VariantInfo {
    std::string file;
    int score;
};

// Puntúa cada libggml-cpu-*.so según las instrucciones que soporta este procesador (0 = no soportada).
std::vector<VariantInfo> scan_cpu_variants(const std::string& dir) {
    std::vector<VariantInfo> out;
    DIR* d = opendir(dir.c_str());
    if (d == nullptr) {
        return out;
    }
    while (dirent* e = readdir(d)) {
        const std::string name = e->d_name;
        if (name.rfind("libggml-cpu", 0) != 0 || name.size() < 3 || name.substr(name.size() - 3) != ".so") {
            continue;
        }
        const std::string path = dir + "/" + name;
        void* h = dlopen(path.c_str(), RTLD_NOW | RTLD_LOCAL);
        if (h == nullptr) {
            continue;
        }
        auto score = reinterpret_cast<score_fn_t>(dlsym(h, "ggml_backend_score"));
        out.push_back({name, score ? score() : 0});
        dlclose(h);
    }
    closedir(d);
    return out;
}

bool load_cpu_variant(const std::string& dir, const std::string& file) {
    const std::string path = dir + "/" + file;
    if (ggml_backend_load(path.c_str()) == nullptr) {
        return false;
    }
    g_cpu_variant      = file;
    g_cpu_variant_path = path;
    push_log("I", "usando " + file);
    return true;
}

// Igual que ggml_backend_load_best("cpu"), pero sin tocar otros backends y respetando una preferencia.
void load_best_cpu_variant(const std::string& dir, const std::string& preferred) {
    const auto variants = scan_cpu_variants(dir);
    std::string best;
    int best_score = 0;
    for (const auto& v : variants) {
        push_log("I", "variante " + v.file + ": " + std::to_string(v.score));
        if (v.score > best_score) {
            best_score = v.score;
            best       = v.file;
        }
    }
    if (!preferred.empty()) {
        for (const auto& v : variants) {
            if (v.file == preferred && v.score > 0 && load_cpu_variant(dir, preferred)) {
                return;
            }
        }
    }
    if (!best.empty()) {
        load_cpu_variant(dir, best);
    }
}

}  // namespace

std::string cpu_variants(const std::string& dir) {
    std::string out;
    for (const auto& v : scan_cpu_variants(dir)) {
        out += v.file + "\t" + std::to_string(v.score) + "\n";
    }
    return out;
}

std::string current_cpu_variant() {
    std::lock_guard<std::mutex> lock(g_backend_mutex);
    return g_cpu_variant;
}

bool switch_cpu_variant(const std::string& dir, const std::string& file, std::string* error) {
    std::lock_guard<std::mutex> lock(g_backend_mutex);
    if (file == g_cpu_variant) {
        return true;
    }
    bool supported = false;
    for (const auto& v : scan_cpu_variants(dir)) {
        supported = supported || (v.file == file && v.score > 0);
    }
    if (!supported) {
        if (error) *error = "variante no soportada por este procesador: " + file;
        return false;
    }
    // Se deja la variante anterior cargada en memoria (referencia extra) para que ningún puntero
    // que alguien conserve hacia ella pueda quedar colgando al descargarla del registro.
    if (!g_cpu_variant_path.empty()) {
        dlopen(g_cpu_variant_path.c_str(), RTLD_NOW | RTLD_LOCAL);
    }
    const std::string previous = g_cpu_variant;
    if (ggml_backend_reg_t reg = ggml_backend_reg_by_name("CPU")) {
        ggml_backend_unload(reg);
    }
    if (!load_cpu_variant(dir, file)) {
        load_cpu_variant(dir, previous);
        if (error) *error = "no se pudo cargar " + file;
        return false;
    }
    return true;
}

std::string init_backends(const std::string& dir, bool gpu, const std::string& preferred_cpu) {
    ensure_log_callback();
    {
        std::lock_guard<std::mutex> lock(g_backend_mutex);
        if (!g_cpu_loaded) {
            g_cpu_loaded = true;
            if (!dir.empty()) {
                load_best_cpu_variant(dir, preferred_cpu);
            }
            if (ggml_backend_dev_count() == 0) {
                ggml_backend_load_all_from_path(dir.empty() ? nullptr : dir.c_str());
            }
        }
        if (gpu && !g_gpu_loaded && !dir.empty()) {
            g_gpu_loaded           = true;
            const std::string path = dir + "/libggml-vulkan.so";
            if (access(path.c_str(), R_OK) == 0) {
                push_log("I", "cargando backend Vulkan");
                ggml_backend_load(path.c_str());
            }
        }
    }
    std::string devices;
    size_t needed = sd_list_devices(nullptr, 0);
    devices.resize(needed + 1);
    sd_list_devices(devices.data(), devices.size());
    devices.resize(std::strlen(devices.c_str()));
    return devices;
}

std::string system_info() {
    std::string out = "Variante de CPU: " + g_cpu_variant;
    out += "\nstable-diffusion.cpp ";
    out += sd_version() ? sd_version() : "?";
    out += " (";
    out += sd_commit() ? sd_commit() : "?";
    out += ")";
    return out;
}

std::string recent_log() {
    std::lock_guard<std::mutex> lock(g_log_mutex);
    std::string out;
    for (const auto& line : g_log_lines) {
        out += line;
        out += '\n';
    }
    return out;
}

void clear_log() {
    std::lock_guard<std::mutex> lock(g_log_mutex);
    g_log_lines.clear();
}

Engine::~Engine() { destroy(); }

void Engine::destroy() {
    if (ctx_ != nullptr) {
        sd_set_generation_progress_callback(ctx_, nullptr, nullptr);
        sd_ctx_free(ctx_);
        ctx_ = nullptr;
    }
}

bool Engine::create(const ContextOptions& o, std::string* error) {
    ensure_log_callback();
    destroy();
    sd_ctx_opt_t* opt = sd_ctx_opt_create();
    if (opt == nullptr) {
        if (error) *error = "sin memoria para las opciones";
        return false;
    }
    bool good = ok(sd_opt_set_string(opt, "model_path", o.model_path.c_str())) &&
                ok(sd_opt_set_int(opt, "n_threads", std::max(1, o.threads))) &&
                ok(sd_opt_set_bool(opt, "enable_mmap", o.mmap)) &&
                ok(sd_opt_set_string(opt, "flash_attn_mode", o.flash_attn ? "on" : "off")) &&
                ok(sd_opt_set_bool(opt, "batched_cfg", o.batched_cfg)) &&
                ok(sd_opt_set_string(opt, "conv_direct_mode", o.conv_direct_mode.c_str())) &&
                // Sin auto-fit: los pesos se quedan en el backend elegido (CPU = mmap del archivo)
                // y nunca se mandan a "disco" por un cálculo de RAM libre pesimista.
                ok(sd_opt_set_bool(opt, "auto_fit", false)) &&
                ok(sd_opt_set_string(opt, "backend", o.backend.c_str()));
    if (!good) {
        if (error) *error = last_error_or("opción de contexto no válida");
        sd_opt_free(opt);
        return false;
    }
    sd_ctx_t* ctx     = nullptr;
    sd_status_t status = sd_ctx_create(opt, &ctx);
    sd_opt_free(opt);
    if (!ok(status) || ctx == nullptr) {
        if (error) *error = last_error_or("no se pudo crear el contexto");
        return false;
    }
    ctx_ = ctx;
    sd_set_generation_progress_callback(ctx_, generation_progress_callback, nullptr);
    return true;
}

void Engine::cancel() {
    if (ctx_ != nullptr) {
        sd_cancel_generation(ctx_, SD_CANCEL_ALL);
    }
}

int Engine::generate(const GenOptions& g, Listener* listener, Image* out, std::string* error) {
    if (ctx_ == nullptr) {
        if (error) *error = "el modelo no está cargado";
        return SD_STATUS_INVALID_ARGUMENT;
    }
    sd_img_gen_opt_t* opt = sd_img_gen_opt_create();
    if (opt == nullptr) {
        if (error) *error = "sin memoria para las opciones";
        return SD_STATUS_OUT_OF_MEMORY;
    }
    bool good = ok(sd_opt_set_string(opt, "prompt", g.prompt.c_str())) &&
                ok(sd_opt_set_string(opt, "negative_prompt", g.negative_prompt.c_str())) &&
                ok(sd_opt_set_int(opt, "width", g.width)) &&
                ok(sd_opt_set_int(opt, "height", g.height)) &&
                ok(sd_opt_set_int(opt, "seed", g.seed)) &&
                ok(sd_opt_set_int(opt, "batch_count", 1)) &&
                ok(sd_opt_set_int(opt, "sample.steps", std::max(1, g.steps))) &&
                ok(sd_opt_set_string(opt, "sample.method", g.sampler.empty() ? "auto" : g.sampler.c_str())) &&
                ok(sd_opt_set_string(opt, "sample.scheduler", g.scheduler.empty() ? "auto" : g.scheduler.c_str())) &&
                ok(sd_opt_set_float(opt, "sample.guidance.txt_cfg", g.cfg_scale)) &&
                ok(sd_opt_set_bool(opt, "vae_tiling.enabled", g.vae_tiling));
    if (good && g.clip_skip > 0) {
        good = ok(sd_opt_set_int(opt, "clip_skip", g.clip_skip));
    }
    if (good && g.vae_tiling && g.vae_tile_size > 0) {
        good = ok(sd_opt_set_int(opt, "vae_tiling.tile_size_w", g.vae_tile_size)) &&
               ok(sd_opt_set_int(opt, "vae_tiling.tile_size_h", g.vae_tile_size)) &&
               ok(sd_opt_set_float(opt, "vae_tiling.target_overlap", g.vae_tile_overlap));
    }
    if (!good) {
        if (error) *error = last_error_or("parámetro de generación no válido");
        sd_opt_free(opt);
        return SD_STATUS_INVALID_ARGUMENT;
    }

    ListenerScope scope(listener);
    sd_set_progress_callback(step_callback, nullptr);
    if (g.preview && listener != nullptr) {
        sd_set_preview_callback(preview_callback, "proj", 1, true, false, nullptr);
    }
    sd_cancel_generation(ctx_, SD_CANCEL_RESET);

    sd_result_t* result = nullptr;
    sd_status_t status  = sd_generate_image(ctx_, opt, &result);
    std::string failure = ok(status) ? std::string() : last_error_or("la generación falló");

    sd_set_preview_callback(nullptr, "none", 1, false, false, nullptr);
    sd_set_progress_callback(nullptr, nullptr);
    sd_opt_free(opt);

    if (!ok(status)) {
        sd_result_free(result);
        if (error) *error = failure;
        return status;
    }
    const sd_tensor_t* image = sd_result_get_image_count(result) > 0 ? sd_result_get_image(result, 0) : nullptr;
    if (image == nullptr || sd_tensor_type(image) != SD_TENSOR_U8 || sd_tensor_rank(image) < 3) {
        sd_result_free(result);
        if (error) *error = "la generación no devolvió ninguna imagen";
        return SD_STATUS_GENERATION_FAILED;
    }
    out->channels = static_cast<int>(sd_tensor_dim(image, 0));
    out->width    = static_cast<int>(sd_tensor_dim(image, 1));
    out->height   = static_cast<int>(sd_tensor_dim(image, 2));
    const auto* data = static_cast<const uint8_t*>(sd_tensor_data(image));
    out->pixels.assign(data, data + sd_tensor_byte_size(image));
    sd_result_free(result);
    return SD_STATUS_OK;
}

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
            bool conv_direct) {
    ensure_log_callback();
    if (input.channels != 3 || input.width <= 0 || input.height <= 0 ||
        input.pixels.size() != static_cast<size_t>(input.width) * input.height * 3) {
        if (error) *error = "imagen de entrada no válida";
        return SD_STATUS_INVALID_ARGUMENT;
    }
    tile    = std::max(32, tile);
    overlap = std::clamp(overlap, 0, tile / 2);

    sd_upscaler_opt_t* load = sd_upscaler_opt_create();
    if (load == nullptr) {
        if (error) *error = "sin memoria";
        return SD_STATUS_OUT_OF_MEMORY;
    }
    bool good = ok(sd_opt_set_string(load, "model_path", model_path.c_str())) &&
                ok(sd_opt_set_int(load, "n_threads", std::max(1, threads))) &&
                ok(sd_opt_set_int(load, "tile_size", tile)) &&
                ok(sd_opt_set_bool(load, "conv_direct", conv_direct)) &&
                ok(sd_opt_set_string(load, "backend", backend.c_str()));
    sd_upscaler_t* upscaler = nullptr;
    sd_status_t status      = good ? sd_upscaler_create(load, &upscaler) : SD_STATUS_INVALID_ARGUMENT;
    sd_opt_free(load);
    if (!ok(status) || upscaler == nullptr) {
        if (error) *error = last_error_or("no se pudo cargar el modelo de mejora");
        return status == SD_STATUS_OK ? SD_STATUS_LOAD_FAILED : status;
    }
    const int scale = sd_upscaler_get_scale(upscaler);
    if (scale <= 0) {
        sd_upscaler_free(upscaler);
        if (error) *error = "modelo de mejora no reconocido";
        return SD_STATUS_LOAD_FAILED;
    }
    if (scale_out) *scale_out = scale;

    const int W = input.width, H = input.height;
    const int OW = W * scale, OH = H * scale;
    std::vector<float> acc(static_cast<size_t>(OW) * OH * 3, 0.0f);
    std::vector<float> wsum(static_cast<size_t>(OW) * OH, 0.0f);

    const std::vector<int> xs = tile_starts(W, tile, overlap);
    const std::vector<int> ys = tile_starts(H, tile, overlap);
    const int total           = static_cast<int>(xs.size() * ys.size());
    const float ramp          = static_cast<float>(std::max(1, overlap * scale));
    const auto t0             = std::chrono::steady_clock::now();

    ListenerScope scope(listener);
    if (listener) {
        listener->on_stage("upscale", 0, total);
        listener->on_step(0, total, 0.0f);
    }

    int done   = 0;
    int result = SD_STATUS_OK;
    std::vector<uint8_t> tile_pixels;
    for (int y0 : ys) {
        for (int x0 : xs) {
            if (cancel != nullptr && cancel->load()) {
                result = kCancelled;
                break;
            }
            const int tw = std::min(tile, W);
            const int th = std::min(tile, H);
            tile_pixels.resize(static_cast<size_t>(tw) * th * 3);
            for (int r = 0; r < th; ++r) {
                std::memcpy(tile_pixels.data() + static_cast<size_t>(r) * tw * 3,
                            input.pixels.data() + (static_cast<size_t>(y0 + r) * W + x0) * 3,
                            static_cast<size_t>(tw) * 3);
            }
            int64_t shape[3]  = {3, tw, th};
            sd_tensor_t* in_t = sd_tensor_create(SD_TENSOR_U8, 3, shape, tile_pixels.data(), tile_pixels.size());
            sd_upscale_opt_t* opt = in_t ? sd_upscale_opt_create() : nullptr;
            sd_result_t* res      = nullptr;
            sd_status_t st        = SD_STATUS_OUT_OF_MEMORY;
            if (opt != nullptr && ok(sd_opt_set_tensor(opt, "image", in_t))) {
                st = sd_upscale(upscaler, opt, &res);
            }
            std::string failure = ok(st) ? std::string() : last_error_or("falló la mejora de un mosaico");
            sd_tensor_free(in_t);
            sd_opt_free(opt);
            const sd_tensor_t* img = ok(st) && sd_result_get_image_count(res) > 0 ? sd_result_get_image(res, 0) : nullptr;
            if (img == nullptr || sd_tensor_dim(img, 0) != 3 || sd_tensor_dim(img, 1) != tw * scale ||
                sd_tensor_dim(img, 2) != th * scale) {
                sd_result_free(res);
                if (error) *error = img == nullptr ? failure : "tamaño inesperado del mosaico mejorado";
                result = ok(st) ? SD_STATUS_GENERATION_FAILED : st;
                break;
            }
            const auto* src  = static_cast<const uint8_t*>(sd_tensor_data(img));
            const int otw    = tw * scale, oth = th * scale;
            const bool left  = x0 > 0, right = x0 + tw < W;
            const bool top   = y0 > 0, bottom = y0 + th < H;
            for (int oy = 0; oy < oth; ++oy) {
                float wy = 1.0f;
                if (top) wy = std::min(wy, (oy + 0.5f) / ramp);
                if (bottom) wy = std::min(wy, (oth - oy - 0.5f) / ramp);
                const size_t row = static_cast<size_t>(y0 * scale + oy) * OW + static_cast<size_t>(x0) * scale;
                for (int ox = 0; ox < otw; ++ox) {
                    float wx = 1.0f;
                    if (left) wx = std::min(wx, (ox + 0.5f) / ramp);
                    if (right) wx = std::min(wx, (otw - ox - 0.5f) / ramp);
                    const float w     = std::max(1e-4f, wx * wy);
                    const size_t p    = row + ox;
                    const uint8_t* s  = src + (static_cast<size_t>(oy) * otw + ox) * 3;
                    acc[p * 3 + 0] += w * s[0];
                    acc[p * 3 + 1] += w * s[1];
                    acc[p * 3 + 2] += w * s[2];
                    wsum[p] += w;
                }
            }
            sd_result_free(res);
            ++done;
            if (listener) {
                const float secs = std::chrono::duration<float>(std::chrono::steady_clock::now() - t0).count();
                listener->on_stage("upscale", done, total);
                listener->on_step(done, total, secs);
            }
        }
        if (result != SD_STATUS_OK) {
            break;
        }
    }
    sd_upscaler_free(upscaler);
    if (result != SD_STATUS_OK) {
        return result;
    }

    out->width    = OW;
    out->height   = OH;
    out->channels = 3;
    out->pixels.resize(static_cast<size_t>(OW) * OH * 3);
    for (size_t p = 0; p < wsum.size(); ++p) {
        const float inv = wsum[p] > 0.0f ? 1.0f / wsum[p] : 0.0f;
        for (int c = 0; c < 3; ++c) {
            const float v      = acc[p * 3 + c] * inv;
            out->pixels[p * 3 + c] = static_cast<uint8_t>(std::clamp(std::lround(v), 0L, 255L));
        }
    }
    return SD_STATUS_OK;
}

}  // namespace lienzo
