import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Clé de signature : android/cle.properties, jamais dans le dépôt (voir docs/mise-en-service.md).
val cle = Properties().apply { rootProject.file("cle.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) } }

android {
    namespace = "cg.nazoya.chauffeur"
    // Les bibliothèques AndroidX récentes l’exigent. Cela ne change pas les téléphones acceptés (minSdk).
    compileSdk = maxOf(37, flutter.compileSdkVersion)
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    defaultConfig {
        applicationId = "cg.nazoya.chauffeur"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (cle.containsKey("storeFile")) create("magasin") {
            storeFile = rootProject.file(cle.getProperty("storeFile"))
            storePassword = cle.getProperty("storePassword")
            keyAlias = cle.getProperty("keyAlias")
            keyPassword = cle.getProperty("keyPassword")
        }
    }

    buildTypes {
        release {
            // Sans la clé, l'APK est signé avec la clé d'essai : installable à la main, refusé par le Play Store.
            signingConfig = signingConfigs.findByName("magasin") ?: signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}
