# kotlinx.serialization: conserva los serializadores generados de los perfiles.
-keepattributes *Annotation*, InnerClasses
-keepclassmembers @kotlinx.serialization.Serializable class com.timon.app.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keepclasseswithmembers class com.timon.app.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# MediaPipe usa JNI y protobuf por reflexión: no se puede ofuscar.
# Flogger (el registro interno de MediaPipe) busca su backend por nombre con Class.forName:
# si R8 lo renombra, MediaPipe falla al cargar y antes cerraba la app.
-keep class com.google.common.flogger.** { *; }
-keep class com.google.mediapipe.** { *; }
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.auto.value.**
-dontwarn javax.annotation.**
-dontwarn com.google.errorprone.annotations.**
