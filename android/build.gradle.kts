// ParcelKit for Android: carriers, shops and shipping platforms with their tiles, how to
// recognise them in a mail and how to follow a parcel. Built from index.json by scripts/package.mjs.
plugins {
    id("com.android.library") version "8.5.2"
    id("org.jetbrains.kotlin.android") version "2.0.20"
}

android {
    namespace = "app.parcelkit"
    compileSdk = 34
    defaultConfig { minSdk = 23 }
    sourceSets["main"].java.srcDirs("src/main/kotlin")
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { jvmToolchain(17) }

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
}
