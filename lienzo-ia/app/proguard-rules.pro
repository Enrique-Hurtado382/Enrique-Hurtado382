# Métodos llamados desde C++ (sd_jni.cpp) por nombre: no se pueden renombrar ni eliminar.
-keep class com.enriquehurtado.lienzoia.engine.SdNative { *; }
-keep interface com.enriquehurtado.lienzoia.engine.NativeListener { *; }
-keep class * implements com.enriquehurtado.lienzoia.engine.NativeListener {
    public void onStage(java.lang.String, long, long);
    public void onStep(int, int, float);
    public void onPreview(byte[], int, int, int);
}
