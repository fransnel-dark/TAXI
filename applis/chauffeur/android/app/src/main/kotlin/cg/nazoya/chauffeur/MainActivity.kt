package cg.nazoya.chauffeur

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val service = Intent(applicationContext, ServiceEnLigne::class.java)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "nazoya/en-ligne").setMethodCallHandler { appel, reponse ->
            when (appel.method) {
                // Sans accès à la position, Android fermerait l'appli au démarrage du service.
                "demarrer" -> if (!positionPermise()) reponse.success(false) else try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) applicationContext.startForegroundService(service) else applicationContext.startService(service)
                    reponse.success(true)
                } catch (e: RuntimeException) {
                    // Android refuse quand l'appli n'est pas à l'écran : elle redemandera en y revenant.
                    reponse.success(false)
                }
                "arreter" -> { applicationContext.stopService(service); reponse.success(true) }
                else -> reponse.notImplemented()
            }
        }
    }

    private fun positionPermise() = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION).any { checkCallingOrSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
}
