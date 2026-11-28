// Puente JNI entre Kotlin (engine/SdNative.kt) y lienzo_engine.
#include <jni.h>

#include <atomic>
#include <memory>
#include <mutex>
#include <string>
#include <thread>

#include "lienzo_engine.h"

namespace {

JavaVM* g_vm = nullptr;
std::mutex g_error_mutex;
std::string g_last_error;
std::atomic<bool> g_cancel_upscale{false};

void set_error(const std::string& e) {
    std::lock_guard<std::mutex> lock(g_error_mutex);
    g_last_error = e;
}

// jstring -> UTF-8 estándar (GetStringUTFChars devuelve UTF-8 "modificado", que rompe emojis).
std::string to_utf8(JNIEnv* env, jstring s) {
    std::string out;
    if (s == nullptr) return out;
    const jsize len     = env->GetStringLength(s);
    const jchar* chars  = env->GetStringChars(s, nullptr);
    if (chars == nullptr) return out;
    out.reserve(static_cast<size_t>(len) + 8);
    for (jsize i = 0; i < len; ++i) {
        uint32_t cp = chars[i];
        if (cp >= 0xD800 && cp <= 0xDBFF && i + 1 < len && chars[i + 1] >= 0xDC00 && chars[i + 1] <= 0xDFFF) {
            cp = 0x10000 + ((cp - 0xD800) << 10) + (chars[i + 1] - 0xDC00);
            ++i;
        } else if (cp >= 0xD800 && cp <= 0xDFFF) {
            cp = 0xFFFD;
        }
        if (cp < 0x80) {
            out += static_cast<char>(cp);
        } else if (cp < 0x800) {
            out += static_cast<char>(0xC0 | (cp >> 6));
            out += static_cast<char>(0x80 | (cp & 0x3F));
        } else if (cp < 0x10000) {
            out += static_cast<char>(0xE0 | (cp >> 12));
            out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
            out += static_cast<char>(0x80 | (cp & 0x3F));
        } else {
            out += static_cast<char>(0xF0 | (cp >> 18));
            out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
            out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
            out += static_cast<char>(0x80 | (cp & 0x3F));
        }
    }
    env->ReleaseStringChars(s, chars);
    return out;
}

// UTF-8 (posiblemente inválido) -> jstring, sin abortar nunca.
jstring to_jstring(JNIEnv* env, const std::string& s) {
    std::u16string u;
    u.reserve(s.size());
    size_t i = 0;
    while (i < s.size()) {
        const auto c = static_cast<unsigned char>(s[i]);
        uint32_t cp  = 0xFFFD;
        size_t n     = 1;
        if (c < 0x80) {
            cp = c;
        } else if ((c >> 5) == 0x6 && i + 1 < s.size()) {
            cp = ((c & 0x1F) << 6) | (static_cast<unsigned char>(s[i + 1]) & 0x3F);
            n  = 2;
        } else if ((c >> 4) == 0xE && i + 2 < s.size()) {
            cp = ((c & 0x0F) << 12) | ((static_cast<unsigned char>(s[i + 1]) & 0x3F) << 6) |
                 (static_cast<unsigned char>(s[i + 2]) & 0x3F);
            n = 3;
        } else if ((c >> 3) == 0x1E && i + 3 < s.size()) {
            cp = ((c & 0x07) << 18) | ((static_cast<unsigned char>(s[i + 1]) & 0x3F) << 12) |
                 ((static_cast<unsigned char>(s[i + 2]) & 0x3F) << 6) | (static_cast<unsigned char>(s[i + 3]) & 0x3F);
            n = 4;
        }
        bool valid = true;
        for (size_t k = 1; k < n; ++k) {
            if ((static_cast<unsigned char>(s[i + k]) & 0xC0) != 0x80) valid = false;
        }
        if (!valid) {
            cp = 0xFFFD;
            n  = 1;
        }
        if (cp >= 0x10000 && cp <= 0x10FFFF) {
            cp -= 0x10000;
            u += static_cast<char16_t>(0xD800 + (cp >> 10));
            u += static_cast<char16_t>(0xDC00 + (cp & 0x3FF));
        } else {
            u += static_cast<char16_t>(cp > 0x10FFFF ? 0xFFFD : cp);
        }
        i += n;
    }
    return env->NewString(reinterpret_cast<const jchar*>(u.data()), static_cast<jsize>(u.size()));
}

class JniListener : public lienzo::Listener {
public:
    JniListener(JNIEnv* env, jobject listener) : env_(env), listener_(listener), thread_(std::this_thread::get_id()) {
        if (listener_ != nullptr) {
            jclass cls = env->GetObjectClass(listener_);
            on_stage_   = env->GetMethodID(cls, "onStage", "(Ljava/lang/String;JJ)V");
            on_step_    = env->GetMethodID(cls, "onStep", "(IIF)V");
            on_preview_ = env->GetMethodID(cls, "onPreview", "([BIII)V");
            env->DeleteLocalRef(cls);
            if (env->ExceptionCheck()) {
                env->ExceptionClear();
                listener_ = nullptr;
            }
        }
    }

    void on_stage(const char* stage, int64_t completed, int64_t total) override {
        Call call(this);
        if (!call.env) return;
        jstring s = to_jstring(call.env, stage ? stage : "");
        call.env->CallVoidMethod(listener_, on_stage_, s, static_cast<jlong>(completed), static_cast<jlong>(total));
        call.env->DeleteLocalRef(s);
    }

    void on_step(int step, int steps, float seconds) override {
        Call call(this);
        if (!call.env) return;
        call.env->CallVoidMethod(listener_, on_step_, step, steps, seconds);
    }

    void on_preview(const uint8_t* rgb, int w, int h, int c) override {
        Call call(this);
        if (!call.env) return;
        const jsize n   = static_cast<jsize>(w) * h * c;
        jbyteArray arr  = call.env->NewByteArray(n);
        if (arr == nullptr) {
            call.env->ExceptionClear();
            return;
        }
        call.env->SetByteArrayRegion(arr, 0, n, reinterpret_cast<const jbyte*>(rgb));
        call.env->CallVoidMethod(listener_, on_preview_, arr, w, h, c);
        call.env->DeleteLocalRef(arr);
    }

private:
    // Obtiene un JNIEnv válido para el hilo actual (las retrollamadas pueden llegar desde otro hilo).
    struct Call {
        explicit Call(JniListener* l) {
            if (l->listener_ == nullptr) return;
            if (std::this_thread::get_id() == l->thread_) {
                env = l->env_;
            } else if (g_vm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK) {
#ifdef __ANDROID__
                const jint rc = g_vm->AttachCurrentThread(&env, nullptr);
#else
                const jint rc = g_vm->AttachCurrentThread(reinterpret_cast<void**>(&env), nullptr);
#endif
                if (rc == JNI_OK) {
                    attached = true;
                } else {
                    env = nullptr;
                }
            }
        }
        ~Call() {
            if (env != nullptr && env->ExceptionCheck()) {
                env->ExceptionDescribe();
                env->ExceptionClear();
            }
            if (attached) g_vm->DetachCurrentThread();
        }
        JNIEnv* env   = nullptr;
        bool attached = false;
    };

    JNIEnv* env_;
    jobject listener_;
    std::thread::id thread_;
    jmethodID on_stage_   = nullptr;
    jmethodID on_step_    = nullptr;
    jmethodID on_preview_ = nullptr;
};

void fill_info(JNIEnv* env, jintArray info, int a, int b, int c, int d) {
    if (info == nullptr || env->GetArrayLength(info) < 4) return;
    const jint v[4] = {a, b, c, d};
    env->SetIntArrayRegion(info, 0, 4, v);
}

jbyteArray to_byte_array(JNIEnv* env, const std::vector<uint8_t>& data) {
    jbyteArray arr = env->NewByteArray(static_cast<jsize>(data.size()));
    if (arr == nullptr) {
        env->ExceptionClear();
        return nullptr;
    }
    env->SetByteArrayRegion(arr, 0, static_cast<jsize>(data.size()), reinterpret_cast<const jbyte*>(data.data()));
    return arr;
}

lienzo::Engine* engine_of(jlong handle) { return reinterpret_cast<lienzo::Engine*>(handle); }

}  // namespace

#define JNI_FN(name) Java_com_enriquehurtado_lienzoia_engine_SdNative_##name

extern "C" {

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
    g_vm = vm;
    return JNI_VERSION_1_6;
}

JNIEXPORT jstring JNICALL JNI_FN(initBackends)(JNIEnv* env, jclass, jstring lib_dir, jboolean gpu, jstring preferred_cpu) {
    return to_jstring(env, lienzo::init_backends(to_utf8(env, lib_dir), gpu, to_utf8(env, preferred_cpu)));
}

JNIEXPORT jstring JNICALL JNI_FN(cpuVariants)(JNIEnv* env, jclass, jstring lib_dir) {
    return to_jstring(env, lienzo::cpu_variants(to_utf8(env, lib_dir)));
}

JNIEXPORT jstring JNICALL JNI_FN(currentCpuVariant)(JNIEnv* env, jclass) {
    return to_jstring(env, lienzo::current_cpu_variant());
}

JNIEXPORT jboolean JNICALL JNI_FN(switchCpuVariant)(JNIEnv* env, jclass, jstring lib_dir, jstring file) {
    std::string error;
    const bool ok = lienzo::switch_cpu_variant(to_utf8(env, lib_dir), to_utf8(env, file), &error);
    if (!ok) set_error(error);
    return ok;
}

JNIEXPORT jstring JNICALL JNI_FN(systemInfo)(JNIEnv* env, jclass) {
    return to_jstring(env, lienzo::system_info());
}

JNIEXPORT jstring JNICALL JNI_FN(recentLog)(JNIEnv* env, jclass) {
    return to_jstring(env, lienzo::recent_log());
}

JNIEXPORT jstring JNICALL JNI_FN(lastError)(JNIEnv* env, jclass) {
    std::lock_guard<std::mutex> lock(g_error_mutex);
    return to_jstring(env, g_last_error);
}

JNIEXPORT jlong JNICALL JNI_FN(createEngine)(JNIEnv* env,
                                             jclass,
                                             jstring model_path,
                                             jint threads,
                                             jstring backend,
                                             jboolean flash_attn,
                                             jboolean mmap,
                                             jboolean batched_cfg) {
    lienzo::ContextOptions o;
    o.model_path  = to_utf8(env, model_path);
    o.threads     = threads;
    o.backend     = to_utf8(env, backend);
    o.flash_attn  = flash_attn;
    o.mmap        = mmap;
    o.batched_cfg = batched_cfg;
    auto engine   = std::make_unique<lienzo::Engine>();
    std::string error;
    if (!engine->create(o, &error)) {
        set_error(error);
        return 0;
    }
    return reinterpret_cast<jlong>(engine.release());
}

JNIEXPORT void JNICALL JNI_FN(destroyEngine)(JNIEnv*, jclass, jlong handle) {
    delete engine_of(handle);
}

JNIEXPORT void JNICALL JNI_FN(cancel)(JNIEnv*, jclass, jlong handle) {
    if (handle != 0) engine_of(handle)->cancel();
}

JNIEXPORT jbyteArray JNICALL JNI_FN(generate)(JNIEnv* env,
                                              jclass,
                                              jlong handle,
                                              jstring prompt,
                                              jstring negative,
                                              jint width,
                                              jint height,
                                              jint steps,
                                              jfloat cfg,
                                              jlong seed,
                                              jstring sampler,
                                              jstring scheduler,
                                              jint clip_skip,
                                              jboolean vae_tiling,
                                              jint vae_tile_size,
                                              jfloat vae_tile_overlap,
                                              jboolean preview,
                                              jobject listener,
                                              jintArray info) {
    if (handle == 0) {
        set_error("el motor no está inicializado");
        fill_info(env, info, 0, 0, 0, 1);
        return nullptr;
    }
    lienzo::GenOptions g;
    g.prompt          = to_utf8(env, prompt);
    g.negative_prompt = to_utf8(env, negative);
    g.width           = width;
    g.height          = height;
    g.steps           = steps;
    g.cfg_scale       = cfg;
    g.seed            = seed;
    g.sampler         = to_utf8(env, sampler);
    g.scheduler       = to_utf8(env, scheduler);
    g.clip_skip       = clip_skip;
    g.vae_tiling      = vae_tiling;
    g.vae_tile_size   = vae_tile_size;
    g.vae_tile_overlap = vae_tile_overlap;
    g.preview         = preview;
    JniListener bridge(env, listener);
    lienzo::Image out;
    std::string error;
    const int status = engine_of(handle)->generate(g, listener ? &bridge : nullptr, &out, &error);
    if (status != 0) {
        set_error(error);
        fill_info(env, info, 0, 0, 0, status);
        return nullptr;
    }
    fill_info(env, info, out.width, out.height, out.channels, 0);
    return to_byte_array(env, out.pixels);
}

JNIEXPORT void JNICALL JNI_FN(cancelUpscale)(JNIEnv*, jclass) {
    g_cancel_upscale.store(true);
}

JNIEXPORT jbyteArray JNICALL JNI_FN(upscale)(JNIEnv* env,
                                             jclass,
                                             jstring model_path,
                                             jint threads,
                                             jstring backend,
                                             jbyteArray rgb,
                                             jint width,
                                             jint height,
                                             jint tile,
                                             jint overlap,
                                             jobject listener,
                                             jintArray info) {
    g_cancel_upscale.store(false);
    lienzo::Image in;
    in.width    = width;
    in.height   = height;
    in.channels = 3;
    const jsize n = env->GetArrayLength(rgb);
    if (n != width * height * 3) {
        set_error("tamaño de imagen incorrecto");
        fill_info(env, info, 0, 0, 0, 1);
        return nullptr;
    }
    in.pixels.resize(static_cast<size_t>(n));
    env->GetByteArrayRegion(rgb, 0, n, reinterpret_cast<jbyte*>(in.pixels.data()));
    JniListener bridge(env, listener);
    lienzo::Image out;
    int scale = 0;
    std::string error;
    const int status = lienzo::upscale(to_utf8(env, model_path), threads, to_utf8(env, backend), in, tile, overlap,
                                       listener ? &bridge : nullptr, &g_cancel_upscale, &out, &scale, &error);
    if (status != 0) {
        set_error(error);
        fill_info(env, info, 0, 0, 0, status);
        return nullptr;
    }
    fill_info(env, info, out.width, out.height, scale, 0);
    return to_byte_array(env, out.pixels);
}

}  // extern "C"
