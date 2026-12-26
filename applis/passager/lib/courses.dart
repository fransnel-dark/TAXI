import 'dart:async';

import 'package:commun/commun.dart';
import 'package:flutter/widgets.dart';

const _enCours = {'recherche', 'sans_chauffeur', 'acceptee', 'sur_place', 'en_route', 'arrivee'};

/// La course affichée à l'écran, tenue à jour par le temps réel et, à défaut, par une relecture régulière.
class Courses extends ChangeNotifier with WidgetsBindingObserver {
  Courses(this.session) {
    WidgetsBinding.instance.addObserver(this);
    _ecoute = session.direct.evenements.listen(_recevoir);
    _tic = Timer.periodic(const Duration(seconds: 20), (_) {
      if (session.connectee && (enCours || !lue)) unawaited(charger());
    });
    session.addListener(_surSession);
  }
  final Session session;
  Api get api => session.api;
  late final StreamSubscription<Json> _ecoute;
  late final Timer _tic;
  bool lue = false;
  Json? mission;
  bool _connectee = false;

  bool get enCours => mission != null && _enCours.contains(mission!['etat']);

  void _surSession() {
    if (session.connectee == _connectee) return;
    _connectee = session.connectee;
    mission = null;
    lue = false;
    if (_connectee) unawaited(charger());
    notifyListeners();
  }

  void _recevoir(Json e) {
    switch (e['type']) {
      case 'reprise' || 'mission': unawaited(charger());
      case 'position':
        final m = mission;
        if (m == null || m['id'] != e['mission_id'] || m['chauffeur'] == null) return;
        m['chauffeur']['point'] = {'lat': e['lat'], 'lon': e['lon']};
        notifyListeners();
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed || !session.connectee) return;
    session.direct.reveiller();
    unawaited(charger());
  }

  /// Relit la course. Celle qui vient de finir reste affichée, pour montrer le reçu ou le motif, jusqu'à [fermer].
  Future<void> charger() async {
    try {
      final suivie = mission?['id'] as String?;
      final j = suivie != null ? await api.lire('/missions/$suivie') as Json : (await api.lire('/missions/courante'))['mission'] as Json?;
      if (suivie != mission?['id']) return; // une autre réponse est passée devant
      mission = j;
      lue = true;
      notifyListeners();
    } on Refus catch (_) {/* le bandeau réseau le dit déjà, et la relecture reprendra */}
  }

  void suivre(Json m) {
    mission = m;
    lue = true;
    notifyListeners();
  }

  void fermer() {
    mission = null;
    notifyListeners();
  }

  Future<void> agir(String geste, [Json corps = const {}]) async => suivre(await api.poster('/missions/${mission!['id']}/$geste', corps) as Json);

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    session.removeListener(_surSession);
    _ecoute.cancel();
    _tic.cancel();
    super.dispose();
  }
}
