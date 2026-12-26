import 'package:chauffeur/accueil.dart';
import 'package:chauffeur/alerte.dart';
import 'package:chauffeur/dossier.dart';
import 'package:chauffeur/poste.dart';
import 'package:commun/commun.dart';
import 'package:commun/essai.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

class AlerteEcrite implements Alerte {
  final l = <String>[];
  @override
  Future<void> preparer() async => l.add('prêt');
  @override
  void sonner(String titre, String texte) => l.add('sonne : $titre');
  @override
  void prevenir(String titre, String texte) => l.add('avis : $texte');
  @override
  void taire() => l.add('silence');
  @override
  void passerDerriere() => l.add('derrière');
}

Json etat([Json plus = const {}]) => {'statut': 'valide', 'motif': '', 'en_ligne': false, 'ville_id': 'pnr', 'nom': 'Serge', 'telephone': '+242050000011', 'solde': 5000, 'plaque': '101 DEMO 5', 'modele': 'Toyota Corolla', 'couleur': 'bleu', 'numero_municipal': '', 'pieces': <Object>[], 'note': 4.5, 'aujourdhui': {'courses': 3, 'gains': 2970}, 'offre': null, 'mission': null, 'recharge': null, ...plus};
Json offre([num reste = 20]) => {'id': 'o1', 'duree_s': 240, 'distance_m': 900, 'reste_s': reste, 'type': 'course', 'depart_nom': 'Grand Marché', 'depart_repere': 'Portail vert', 'arrivee_nom': 'Aéroport', 'course_m': 5200, 'prix': 1100, 'net': 990, 'mode_paiement': 'especes', 'contenu': null};
Json mission(String e, [Json plus = const {}]) => {'id': 'm1', 'numero': 7, 'type': 'course', 'etat': e, 'depart_nom': 'Grand Marché', 'depart_repere': 'Portail vert', 'depart_point': {'lat': -4.786, 'lon': 11.867}, 'arrivee_nom': 'Aéroport', 'arrivee_point': {'lat': -4.81, 'lon': 11.88}, 'distance_m': 5200, 'duree_s': 840, 'prix': 1100, 'commission': 110, 'mode_paiement': 'especes', 'voix_id': null, 'code_essais': 0, 'passager_nom': 'Marie', 'passager_telephone': '+242066000001', 'sur_place_le': null, ...plus};

Future<Poste> ouvrir(WidgetTester t, FauxServeur f, Alerte a) async {
  SharedPreferences.setMockInitialValues({'jeton-chauffeur': 'x'});
  t.view.physicalSize = const Size(780, 1688);
  t.view.devicePixelRatio = 2;
  addTearDown(t.view.reset);
  final s = f.session('chauffeur'), p = Poste(s, alerte: a);
  await t.pumpWidget(Application(session: s, titre: 'Chauffeur', accroche: 'Essai', demanderNom: false, accueil: Accueil(poste: p)));
  await t.runAsync(s.demarrer);
  await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
  await t.pump(const Duration(milliseconds: 300));
  addTearDown(() async { s.direct.fermer(); p.dispose(); });
  return p;
}

Future<void> relire(WidgetTester t, Poste p) async {
  await t.runAsync(p.charger);
  await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
  await t.pump(const Duration(milliseconds: 300));
}

Future<void> toucher(WidgetTester t, Finder f) async {
  await t.ensureVisible(f);
  await t.pump(const Duration(milliseconds: 400));
  await t.tap(f);
  for (var i = 0; i < 3; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await t.pump(const Duration(milliseconds: 350));
  }
}

void main() {
  FauxServeur serveur(Object? e, [Map<String, Object?> r = const {}]) => FauxServeur({'GET /moi': {'id': 'c', 'nom': 'Serge', 'telephone': '+242050000011', 'role': 'chauffeur'}, 'GET /chauffeur/etat': e, ...r});

  testWidgets('une offre sonne une seule fois, montre le gain net et s’accepte', (t) async {
    final a = AlerteEcrite(), f = serveur(etat(), {'POST /chauffeur/offres/o1/accepter': etat({'mission': mission('acceptee')})}), p = await ouvrir(t, f, a);
    expect(find.text('Vous êtes hors ligne'), findsOneWidget);
    f.reponses['GET /chauffeur/etat'] = etat({'offre': offre()});
    await relire(t, p);
    await relire(t, p);
    expect(a.l.where((x) => x.startsWith('sonne')).length, 1);
    expect(find.text('990\u00a0F'), findsOneWidget);
    for (final e in [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused, AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]) {
      t.binding.handleAppLifecycleStateChanged(e);
    }
    expect(a.l, contains('derrière'));
    await relire(t, p);
    await toucher(t, find.text('Accepter'));
    expect(a.l.last, 'silence');
    expect(find.text('Allez chercher Marie'), findsOneWidget);
  });

  testWidgets('appli relancée alors que le chauffeur est en ligne : elle se prépare à sonner sans rien toucher', (t) async {
    final a = AlerteEcrite();
    t.binding.defaultBinaryMessenger.setMockStreamHandler(const EventChannel('flutter.baseflow.com/geolocator_updates'), MockStreamHandler.inline(onListen: (_, _) {}));
    await ouvrir(t, serveur(etat({'en_ligne': true})), a);
    expect(find.text('Vous êtes en ligne'), findsOneWidget);
    expect(a.l, contains('prêt'));
  });

  testWidgets('le service Android suit l’état en ligne, et il est redemandé si Android l’a refusé', (t) async {
    final gestes = <String>[];
    var permis = false;
    t.binding.defaultBinaryMessenger.setMockStreamHandler(const EventChannel('flutter.baseflow.com/geolocator_updates'), MockStreamHandler.inline(onListen: (_, _) {}));
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('nazoya/en-ligne'), (m) async { gestes.add(m.method); return permis; });
    final f = serveur(etat({'en_ligne': true})), p = await ouvrir(t, f, AlerteEcrite());
    expect(gestes.toSet(), {'demarrer'});
    permis = true;
    await relire(t, p);
    gestes.clear();
    await relire(t, p);
    expect(gestes, isEmpty, reason: 'le service tourne déjà');
    f.reponses['GET /chauffeur/etat'] = etat();
    await relire(t, p);
    expect(gestes, ['arreter']);
  });

  testWidgets('taxi garé, GPS muet : le suivi continue et la dernière position est redite, sauf si la localisation est éteinte', (t) async {
    const gps = MethodChannel('flutter.baseflow.com/geolocator');
    var demandes = 0, arrets = 0;
    late MockStreamHandlerEventSink flux;
    t.binding.defaultBinaryMessenger.setMockMethodCallHandler(gps, (m) async => switch (m.method) {
      'isLocationServiceEnabled' => true,
      'checkPermission' => 3,
      'getCurrentPosition' when demandes++ == 0 => {'latitude': -4.788, 'longitude': 11.865, 'timestamp': DateTime.now().millisecondsSinceEpoch},
      'getCurrentPosition' => throw PlatformException(code: 'ERROR_WHILE_ACQUIRING_POSITION'),
      _ => null,
    });
    t.binding.defaultBinaryMessenger.setMockStreamHandler(const EventChannel('flutter.baseflow.com/geolocator_updates'), MockStreamHandler.inline(onListen: (_, e) { flux = e; }, onCancel: (_) { arrets++; }));
    final a = AlerteEcrite(), f = serveur(etat(), {'POST /chauffeur/ligne': etat({'en_ligne': true}), 'POST /chauffeur/position': {'ok': true}});
    await ouvrir(t, f, a);
    f.reponses['GET /chauffeur/etat'] = etat({'en_ligne': true});
    await toucher(t, find.text('Passer en ligne'));
    expect(find.text('Vous êtes en ligne'), findsOneWidget);
    Future<void> patienter() async {
      for (var i = 0; i < 4; i++) {
        await t.pump(const Duration(seconds: 6));
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      }
    }
    int positions() => f.appels.where((x) => x == 'POST /chauffeur/position').length;

    flux.error(code: 'ERROR_WHILE_ACQUIRING_POSITION');
    await patienter();
    expect(arrets, 0, reason: 'le service qui garde l’appli en vie ne doit pas s’arrêter');
    expect(positions(), 1);
    expect((f.corps['POST /chauffeur/position'] as Json)['lat'], -4.788);

    flux.error(code: 'LOCATION_SERVICES_DISABLED');
    await patienter();
    expect(a.l, contains('avis : Rallumez-la pour recevoir des courses.'));
    expect(positions(), 1);
    await t.pump(const Duration(seconds: 20));
  });

  testWidgets('une offre dépassée se tait et le bouton s’éteint', (t) async {
    final a = AlerteEcrite(), f = serveur(etat({'offre': offre(0)}), {});
    await ouvrir(t, f, a);
    await t.pump(const Duration(milliseconds: 300));
    expect(a.l.last, 'silence');
    expect(t.widget<FilledButton>(find.byType(FilledButton)).onPressed, isNull);
    await t.pump(const Duration(seconds: 1));
  });

  testWidgets('le code du client est demandé avant de démarrer', (t) async {
    final f = serveur(etat({'mission': mission('sur_place', {'sur_place_le': DateTime.now().toUtc().toIso8601String()})}), {'POST /chauffeur/missions/m1/demarrer': (Object? c) => (c! as Json)['code'] == '4821' ? etat({'mission': mission('en_route')}) : const Refus('code_faux', 'Code faux. Encore 4 essais.')});
    await ouvrir(t, f, AlerteEcrite());
    await t.enterText(find.byType(TextField), '1111');
    await t.pump();
    await toucher(t, find.text('Démarrer la course'));
    expect(find.text('Code faux. Encore 4 essais.'), findsOneWidget);
    await t.pump(const Duration(seconds: 7));
    await t.enterText(find.byType(TextField), '4821');
    // Le champ défile jusqu'à l'écran : on laisse le mouvement finir avant d'appuyer.
    for (var i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 200));
    }
    await toucher(t, find.text('Démarrer la course'));
    expect(find.text('Conduisez Marie'), findsOneWidget);
  });

  testWidgets('course annulée par le client : le chauffeur est prévenu', (t) async {
    final a = AlerteEcrite(), f = serveur(etat({'mission': mission('acceptee')}), {'GET /chauffeur/missions': [{'id': 'm1', 'numero': 7, 'etat': 'annulee'}]}), p = await ouvrir(t, f, a);
    f.reponses['GET /chauffeur/etat'] = etat();
    await relire(t, p);
    await t.pump(const Duration(milliseconds: 400));
    expect(a.l, contains('avis : La course n° 7 vient d’être annulée.'));
    expect(find.text('La course n° 7 vient d’être annulée.'), findsOneWidget);
    await t.pump(const Duration(seconds: 7));
  });

  testWidgets('nouveau chauffeur : voiture, puis documents, puis attente', (t) async {
    final neuf = etat({'statut': 'incomplet', 'nom': '', 'plaque': null, 'modele': null, 'couleur': null, 'numero_municipal': null});
    final f = serveur(neuf, {'PUT /chauffeur/dossier': etat({'statut': 'incomplet', 'pieces': [{'type': 'permis', 'statut': 'refusee', 'motif': 'Photo floue', 'expire_le': null}]})}), p = await ouvrir(t, f, AlerteEcrite());
    await t.enterText(find.widgetWithText(TextField, 'Nom et prénom'), 'Serge');
    await toucher(t, find.text('Continuer'));
    expect(f.corps['PUT /chauffeur/dossier']['ville_id'], 'pnr');
    expect(find.text('À refaire : Photo floue'), findsOneWidget);
    expect(find.textContaining('0 sur 5 envoyés'), findsOneWidget);
    f.reponses['GET /chauffeur/etat'] = etat({'statut': 'a_verifier'});
    await relire(t, p);
    expect(find.text('Dossier envoyé'), findsOneWidget);
  });

  testWidgets('les grands caractères ne cassent aucun écran', (t) async {
    t.platformDispatcher.textScaleFactorTestValue = 1.6;
    addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
    final f = serveur(etat(), {'GET /chauffeur/ecritures': [{'id': 1, 'type': 'commission', 'montant': -110, 'motif': 'Course n° 7', 'cree_le': '2026-12-26T10:00:00Z'}], 'GET /chauffeur/missions': [{'id': 'm1', 'numero': 7, 'type': 'course', 'etat': 'payee', 'depart_nom': 'Grand Marché', 'arrivee_nom': 'Aéroport', 'prix': 1100, 'commission': 110, 'note': 5, 'cree_le': '2026-12-26T10:00:00Z'}]}), p = await ouvrir(t, f, AlerteEcrite());
    for (final o in ['Argent', 'Courses', 'Rouler']) {
      await toucher(t, find.text(o).last);
      expect(t.takeException(), isNull, reason: o);
    }
    for (final e in ['acceptee', 'sur_place', 'en_route', 'arrivee']) {
      f.reponses['GET /chauffeur/etat'] = etat({'mission': mission(e)});
      await relire(t, p);
      expect(t.takeException(), isNull, reason: e);
    }
    f.reponses['GET /chauffeur/etat'] = etat({'offre': offre()});
    await relire(t, p);
    expect(t.takeException(), isNull);
  });

  test('les dates impossibles sont refusées', () {
    expect(lireDate('31/02/2027'), isNull);
    expect(lireDate('5/1/2027'), isNull);
    expect(lireDate('29/02/2028'), DateTime.utc(2028, 2, 29));
  });
}
