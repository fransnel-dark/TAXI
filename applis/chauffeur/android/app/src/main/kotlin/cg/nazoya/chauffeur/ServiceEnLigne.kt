package cg.nazoya.chauffeur

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/**
 * Garde l'appli en vie tant que le chauffeur est en ligne : écran éteint, veille profonde, GPS muet.
 * Il ne dépend d'aucun module : c'est de lui que dépend la sonnerie d'une course.
 */
class ServiceEnLigne : Service() {
    private var verrou: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    @SuppressLint("WakelockTimeout") // rendu quand le chauffeur passe hors ligne
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val avis = notification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(NUMERO, avis, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        else startForeground(NUMERO, avis)
        if (verrou == null) {
            verrou = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nazoya:en-ligne").apply { acquire() }
        }
        // Relancé seul, sans l'appli, il ne servirait à rien : le chauffeur croirait être en ligne.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        verrou?.takeIf { it.isHeld }?.release()
        verrou = null
        super.onDestroy()
    }

    private fun notification(): Notification {
        val ouvrir = PendingIntent.getActivity(this, 0, packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE)
        val n = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CANAL, "En ligne", NotificationManager.IMPORTANCE_LOW))
            Notification.Builder(this, CANAL)
        } else {
            @Suppress("DEPRECATION") Notification.Builder(this)
        }
        return n.setSmallIcon(R.drawable.ic_avis).setColor(getColor(R.color.mangue)).setOngoing(true).setContentIntent(ouvrir)
            .setContentTitle("Vous êtes en ligne").setContentText("Le téléphone sonne dès qu’une course est pour vous.").build()
    }

    companion object {
        private const val NUMERO = 7
        private const val CANAL = "en_ligne"
    }
}
