import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

val localProps = Properties().apply {
    rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}
fun cfg(key: String, default: String) = (localProps.getProperty(key) ?: System.getenv(key) ?: default)

// Release signing: keystore.properties (git-ignored) or env vars. Without them `assembleRelease` yields an UNSIGNED apk.
val signingProps = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}
fun sign(key: String, env: String): String? = signingProps.getProperty(key) ?: System.getenv(env)
val keystorePath = sign("storeFile", "KEYSTORE_FILE")

// A release build must talk to the server over HTTPS (the release network config also forbids cleartext).
if (gradle.startParameter.taskNames.any { it.contains("Release", ignoreCase = true) } && !cfg("API_URL", "").startsWith("https://")) {
    throw GradleException("Release builds need API_URL=https://… (set it in local.properties or the environment).")
}

android {
    namespace = "com.myai.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.myai.app"
        minSdk = 26
        targetSdk = 35
        versionCode = cfg("VERSION_CODE", "1").toInt()
        versionName = cfg("VERSION_NAME", "0.1.0")
        buildConfigField("String", "SUPABASE_URL", "\"${cfg("SUPABASE_URL", "")}\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"${cfg("SUPABASE_ANON_KEY", "")}\"")
        buildConfigField("String", "API_URL", "\"${cfg("API_URL", "http://10.0.2.2:8787")}\"")
    }
    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = rootProject.file(keystorePath).takeIf { it.exists() } ?: file(keystorePath)
                storePassword = sign("storePassword", "KEYSTORE_PASSWORD")
                keyAlias = sign("keyAlias", "KEY_ALIAS")
                keyPassword = sign("keyPassword", "KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true; buildConfig = true }
}

dependencies {
    val bom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(bom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
}
