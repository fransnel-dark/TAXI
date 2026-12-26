import 'dart:async';

import 'package:commun/commun.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:geolocator/geolocator.dart';

import 'alerte.dart';

/// Tout ce que l'appli sait du chauffeur. Le serveur décide ; ici on affiche et on transmet.
class Poste extends ChangeNotifier with WidgetsBindingObserver {
  Poste(this.session, {required this.alerte}) {
    WidgetsBinding.instance.addObserver(this);
    _ecoute = session.direct.evenements.listen((e) {
      if (const {'reprise', 'offre', 'mission', 'solde', 'profil'}.contains(e['type'])) unawaited(charger());
    });
    _tic = Timer.periodic(const Duration(seconds: 20), (_) => _battre());
    session.addListener(_surSession);
    _surSession();
  }
  final Session session;
  final Alerte alerte;
  Api get api => session.api;
  late final StreamSubscription<Json> _ecoute;
  late final Timer _tic;
  StreamSubscription<Position>? _gps;
  Position? _point;
  bool _gpsEteint = false;
  DateTime _dernierPoint = DateTime(2000), _dernierFlux = DateTime(2000), _dernierEnvoi = DateTime(2000);

  Json? etat;
  /// Moment où l'offre affichée se termine, compté sur l'horloge de ce téléphone.
  DateTime? finOffre;
  /// Message à lire une fois : course annulée pendant que l'écran était éteint, par exemple.
  String? nouvelle;
  bool _connectee = false;
  int _tour = 0;

  Json? get offre => etat?['offre'] as Json?;
  Json? get mission => etat?['mission'] as Json?;
  bool get enLigne => etat?['en_ligne'] == true;

  void _surSession() {
    if (session.connectee == _connectee) return;
    _connectee = session.connectee;
    if (_connectee) {
      unawaited(charger());
    } else {
      etat = null;
      _garder(false).ignore();
      _arreterGps();
      alerte.taire();
      notifyListeners();
    }
  }

  Future<void> charger() async {
    if (!session.connectee) return;
    final n = ++_tour;
    try {
      final j = await api.lire('/chauffeur/etat') as Json;
      if (n == _tour) _poser(j);
    } on Refus catch (_) {/* le bandeau réseau le dit déjà */}
  }

  /// Envoie un geste ; la réponse contient l'état complet à jour.
  Future<void> agir(String chemin, [Json corps = const {}]) async {
    try {
      final j = await api.poster('/chauffeur/$chemin', corps) as Json;
      _tour++;
      _poser(j, voulu: true);
    } on Refus catch (e) {
      if (!e.reseau) unawaited(charger());
      rethrow;
    }
  }

  Future<void> remplacer(String chemin, Json corps) async => _poser(await api.remplacer('/chauffeur/$chemin', corps) as Json, voulu: true);
  Future<void> piece(String type, Uint8List octets, String? expire) async => _poser(await api.envoyerFichier('/chauffeur/pieces/$type${expire == null ? '' : '?expire_le=$expire'}', octets) as Json, voulu: true);

  void _poser(Json j, {bool voulu = false}) {
    final avant = etat, ancienne = mission?['id'], ancienneOffre = offre?['id'];
    etat = j;
    if (offre == null) {
      finOffre = null;
      if (ancienneOffre != null) alerte.taire();
    } else {
      finOffre = DateTime.now().add(Duration(milliseconds: ((offre!['reste_s'] as num) * 1000).round()));
      if (offre!['id'] != ancienneOffre) alerte.sonner('Course à ${francs(offre!['net'] as num)} pour vous', '${offre!['depart_nom']} vers ${offre!['arrivee_nom']}');
    }
    if (ancienne != null && mission == null && !voulu) unawaited(_expliquer(ancienne as String));
    if (avant != null && mission != null && ancienne == null && !voulu) alerte.prevenir('Course confiée par l’opérateur', '${mission!['depart_nom']} vers ${mission!['arrivee_nom']}');
    if (avant?['statut'] == 'a_verifier' && j['statut'] == 'valide') alerte.prevenir('Dossier validé', 'Vous pouvez recevoir des courses.');
    _garder(enLigne).ignore();
    enLigne ? _suivreGps() : _arreterGps();
    notifyListeners();
  }

  /// La course a disparu sans geste du chauffeur : on dit pourquoi.
  Future<void> _expliquer(String id) async {
    try {
      final m = (await api.lire('/chauffeur/missions') as List).cast<Json>().where((m) => m['id'] == id).firstOrNull;
      nouvelle = m == null ? 'Cette course a été confiée à un autre chauffeur.' : m['etat'] == 'payee' ? 'Course n° ${m['numero']} terminée.' : m['etat'] == 'litige' ? 'L’assistance vérifie la course n° ${m['numero']}. Elle va vous appeler.' : 'La course n° ${m['numero']} vient d’être annulée.';
      alerte.prevenir('Course n° ${m?['numero'] ?? ''}'.trim(), nouvelle!);
      notifyListeners();
    } on Refus catch (_) {}
  }

  Future<void> passerEnLigne() async {
    await alerte.preparer();
    final p = _point = await maPosition();
    await agir('ligne', {'en_ligne': true, 'position': _corps(p)});
  }
  Future<void> passerHorsLigne() => agir('ligne', {'en_ligne': false});

  // ------------------------------------------------------------ Position

  Json _corps(Position p) => {'lat': p.latitude, 'lon': p.longitude, 'cap': p.heading.isFinite && p.heading >= 0 ? p.heading : null};

  static const _android = MethodChannel('nazoya/en-ligne');
  bool _garde = false;

  /// Tant que le chauffeur est en ligne, un service visible garde l'appli en vie écran éteint. Il ne dépend pas du GPS,
  /// qui se tait souvent. Android le refuse hors de l'écran : on redemande alors en y revenant.
  Future<void> _garder(bool actif) async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android || actif == _garde) return;
    try {
      final fait = await _android.invokeMethod<bool>(actif ? 'demarrer' : 'arreter') ?? false;
      _garde = actif && fait;
    } on MissingPluginException catch (_) {}
  }

  void _suivreGps() {
    if (_gps != null) return;
    // L'appli a pu redémarrer alors que le chauffeur était en ligne : sans cela, elle ne sonnerait plus écran éteint.
    alerte.preparer().ignore();
    _dernierFlux = DateTime.now();
    final LocationSettings r = !kIsWeb && defaultTargetPlatform == TargetPlatform.android
      ? AndroidSettings(accuracy: LocationAccuracy.high, intervalDuration: const Duration(seconds: 5))
      : const LocationSettings(accuracy: LocationAccuracy.high);
    _gps = Geolocator.getPositionStream(locationSettings: r).listen((p) { _dernierFlux = DateTime.now(); _recevoir(p); }, onError: _surErreurGps, onDone: () => _gps = null);
    if (_point == null) maPosition().then(_recevoir).ignore();
  }
  void _arreterGps() {
    _gps?.cancel().ignore();
    _gps = null;
  }

  void _surErreurGps(Object e) {
    if (e is! LocationServiceDisabledException || _gpsEteint) return;
    _gpsEteint = true;
    alerte.prevenir('Localisation éteinte', 'Rallumez-la pour recevoir des courses.');
  }

  void _recevoir(Position p) {
    _point = p;
    _dernierPoint = DateTime.now();
    _gpsEteint = false;
    _transmettre(p);
  }

  void _transmettre(Position p) {
    final t = DateTime.now();
    if (t.difference(_dernierEnvoi).inSeconds < 4) return;
    _dernierEnvoi = t;
    if (!session.direct.envoyer({'type': 'position', ..._corps(p)})) api.poster('/chauffeur/position', _corps(p)).ignore();
  }

  /// Android éteint le GPS d'un téléphone immobile en veille, et le rallume dès qu'il bouge : le taxi garé redit donc
  /// sa dernière position pour continuer à recevoir des courses, puis en redemande une.
  Future<void> _battre() async {
    if (!session.connectee) return;
    if (!session.direct.connecte.value || etat == null) await charger();
    if (!enLigne) return;
    // Demandé trop tôt après un lancement, ou après une coupure du GPS, le suivi peut rester muet sans erreur : on le refait.
    if (DateTime.now().difference(_dernierFlux).inSeconds > 40) _arreterGps();
    _suivreGps();
    if (DateTime.now().difference(_dernierPoint).inSeconds < 18) return;
    if (_point != null && !_gpsEteint) _transmettre(_point!);
    if (kDebugMode) debugPrint('présence : liaison ${session.direct.connecte.value}, GPS muet depuis ${DateTime.now().difference(_dernierPoint).inSeconds} s');
    try {
      _recevoir(await maPosition());
    } catch (_) {/* sans nouvelles, le serveur cesse de proposer des courses à ce chauffeur */}
  }

  void lu() => nouvelle = null;

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.hidden) alerte.passerDerriere();
    if (state != AppLifecycleState.resumed || !session.connectee) return;
    session.direct.reveiller();
    unawaited(charger().then((_) => _battre()));
  }
  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    session.removeListener(_surSession);
    _ecoute.cancel();
    _tic.cancel();
    _arreterGps();
    super.dispose();
  }
}
