// Arranca una JVM, registra las funciones JNI de sd_jni.cpp en la clase Kotlin real y ejecuta JniDriver.
#include <jni.h>
#include <cstdio>
#include <string>
extern "C" {
JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM*, void*);
#define D(n) void Java_com_enriquehurtado_lienzoia_engine_SdNative_##n();
D(initBackends) D(cpuVariants) D(currentCpuVariant) D(switchCpuVariant) D(systemInfo) D(recentLog) D(lastError) D(createEngine) D(destroyEngine) D(cancel) D(generate) D(cancelUpscale) D(upscale)
}
#define F(n) reinterpret_cast<void*>(&Java_com_enriquehurtado_lienzoia_engine_SdNative_##n)
int main(int argc, char** argv) {
    std::string cp = std::string("-Djava.class.path=") + argv[1];
    JavaVMOption opts[1]; opts[0].optionString = const_cast<char*>(cp.c_str());
    JavaVMInitArgs args{}; args.version = JNI_VERSION_1_8; args.nOptions = 1; args.options = opts;
    JavaVM* vm; JNIEnv* env;
    if (JNI_CreateJavaVM(&vm, reinterpret_cast<void**>(&env), &args) != JNI_OK) { std::puts("no JVM"); return 1; }
    JNI_OnLoad(vm, nullptr);
    jclass sd = env->FindClass("com/enriquehurtado/lienzoia/engine/SdNative");
    if (!sd) { env->ExceptionDescribe(); return 1; }
    const char* L = "Lcom/enriquehurtado/lienzoia/engine/NativeListener;";
    std::string gen = std::string("(JLjava/lang/String;Ljava/lang/String;IIIFJLjava/lang/String;Ljava/lang/String;IZIFZ") + L + "[I)[B";
    std::string up = std::string("(Ljava/lang/String;ILjava/lang/String;[BIIII") + L + "[I)[B";
    JNINativeMethod m[] = {
        {(char*)"initBackends", (char*)"(Ljava/lang/String;ZLjava/lang/String;)Ljava/lang/String;", F(initBackends)},
        {(char*)"cpuVariants", (char*)"(Ljava/lang/String;)Ljava/lang/String;", F(cpuVariants)},
        {(char*)"currentCpuVariant", (char*)"()Ljava/lang/String;", F(currentCpuVariant)},
        {(char*)"switchCpuVariant", (char*)"(Ljava/lang/String;Ljava/lang/String;)Z", F(switchCpuVariant)},
        {(char*)"systemInfo", (char*)"()Ljava/lang/String;", F(systemInfo)},
        {(char*)"recentLog", (char*)"()Ljava/lang/String;", F(recentLog)},
        {(char*)"lastError", (char*)"()Ljava/lang/String;", F(lastError)},
        {(char*)"createEngine", (char*)"(Ljava/lang/String;ILjava/lang/String;ZZZ)J", F(createEngine)},
        {(char*)"destroyEngine", (char*)"(J)V", F(destroyEngine)},
        {(char*)"cancel", (char*)"(J)V", F(cancel)},
        {(char*)"generate", (char*)gen.c_str(), F(generate)},
        {(char*)"cancelUpscale", (char*)"()V", F(cancelUpscale)},
        {(char*)"upscale", (char*)up.c_str(), F(upscale)},
    };
    if (env->RegisterNatives(sd, m, sizeof(m) / sizeof(m[0])) != 0) { env->ExceptionDescribe(); std::puts("RegisterNatives falló"); return 1; }
    jclass drv = env->FindClass("JniDriver");
    jmethodID mainId = env->GetStaticMethodID(drv, "main", "([Ljava/lang/String;)V");
    jobjectArray a = env->NewObjectArray(argc - 2, env->FindClass("java/lang/String"), nullptr);
    for (int i = 2; i < argc; ++i) env->SetObjectArrayElement(a, i - 2, env->NewStringUTF(argv[i]));
    env->CallStaticVoidMethod(drv, mainId, a);
    int rc = env->ExceptionCheck() ? 1 : 0;
    if (rc) env->ExceptionDescribe();
    vm->DestroyJavaVM();
    return rc;
}
