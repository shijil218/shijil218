-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keep,includedescriptorclasses class com.myai.app.**$$serializer { *; }
-keepclassmembers class com.myai.app.** { *** Companion; }
-keepclasseswithmembers class com.myai.app.** { kotlinx.serialization.KSerializer serializer(...); }

# Tink (via EncryptedSharedPreferences) references compile-time-only annotations.
-dontwarn com.google.errorprone.annotations.**
