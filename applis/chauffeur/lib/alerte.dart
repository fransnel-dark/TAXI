import 'package:audioplayers/audioplayers.dart';
import 'package:commun/commun.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:vibration/vibration.dart';

/// Ce qui prévient le chauffeur quand une course arrive.
abstract class Alerte {
  Future<void> preparer();
  void sonner(String titre, String texte);
  void prevenir(String titre, String texte);
  void taire();
}

/// Écran allumé : klaxon en boucle et vibration. Appli derrière ou écran éteint : notification qui insiste.
class AlerteTelephone implements Alerte {
  final _son = AudioPlayer()..audioCache = AudioCache(prefix: ''), _avis = FlutterLocalNotificationsPlugin();
  bool _pret = false;
  static bool get _android => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
  bool get _devant => WidgetsBinding.instance.lifecycleState != AppLifecycleState.paused && WidgetsBinding.instance.lifecycleState != AppLifecycleState.hidden;

  @override
  Future<void> preparer() async {
    if (_pret || kIsWeb) return;
    _pret = true;
    await _avis.initialize(settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher'), iOS: DarwinInitializationSettings()));
    if (_android) await _avis.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()?.requestNotificationsPermission();
  }

  @override
  void sonner(String titre, String texte) {
    if (_devant || kIsWeb) {
      _son.setReleaseMode(ReleaseMode.loop).then((_) => _son.play(AssetSource('sons/klaxon.wav'))).ignore();
      if (!kIsWeb) Vibration.vibrate(pattern: const [0, 400, 200, 700, 600], repeat: 0).ignore();
    } else {
      _montrer(1, titre, texte, AndroidNotificationDetails('offres', 'Nouvelles courses', importance: Importance.max, priority: Priority.max, category: AndroidNotificationCategory.call, sound: const RawResourceAndroidNotificationSound('klaxon'), additionalFlags: Int32List.fromList(const [4]), color: Teintes.mangue, visibility: NotificationVisibility.public));
    }
  }

  @override
  void prevenir(String titre, String texte) => _montrer(2, titre, texte, const AndroidNotificationDetails('courses', 'Suivi des courses', importance: Importance.high, priority: Priority.high, color: Teintes.mangue));

  void _montrer(int id, String titre, String texte, AndroidNotificationDetails d) {
    if (!_pret) return;
    _avis.show(id: id, title: titre, body: texte, notificationDetails: NotificationDetails(android: d, iOS: const DarwinNotificationDetails())).ignore();
  }

  @override
  void taire() {
    _son.stop().ignore();
    if (kIsWeb) return;
    Vibration.cancel().ignore();
    if (_pret) _avis.cancel(id: 1).ignore();
  }
}
