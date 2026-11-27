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
-keep class com.google.mediapipe.** { *; }
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.auto.value.**
-dontwarn javax.annotation.**
-dontwarn com.google.errorprone.annotations.**
