import 'dart:io';

import 'package:commun/commun.dart';
import 'package:commun/essai.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('formats du Congo', () {
    expect(francs(1100), '1\u00a0100\u00a0F');
    expect(francs(-110), '−110\u00a0F');
    expect(francs(1250000), '1\u00a0250\u00a0000\u00a0F');
    expect(duree(20), 'moins d’une minute');
    expect(duree(3900), '1 h 05');
    expect(distance(5230), '5,2 km');
    expect(telephone('+242066110001'), '06 611 00 01');
    expect(heure('2026-12-26T23:30:00Z'), '00:30');
  });

  test('une liaison qui ne répond plus est refaite toute seule', () async {
    var muet = false, bonjours = 0;
    final s = await HttpServer.bind('127.0.0.1', 0);
    s.listen((r) async {
      final w = await WebSocketTransformer.upgrade(r);
      w.listen((m) {
        if ('$m'.contains('bonjour')) { bonjours++; muet = bonjours == 1; w.add('{"type":"bienvenue"}'); } else if (!muet) { w.add('{"type":"pong"}'); }
      });
    });
    final d = Direct(Api(base: 'http://127.0.0.1:${s.port}')..jeton = 'j');
    d.ouvrir();
    await d.evenements.first;
    expect(d.connecte.value, isTrue);
    d.verifier();
    await Future<void>.delayed(const Duration(seconds: 8));
    expect(bonjours, 2);
    expect(d.connecte.value, isTrue);
    d.verifier();
    await Future<void>.delayed(const Duration(seconds: 6));
    expect(bonjours, 2, reason: 'une liaison vivante n’est pas refaite');
    d.fermer();
    await s.close(force: true);
  });

  test('au réveil, une connexion restée en suspens est refaite tout de suite', () async {
    var demandes = 0;
    final s = await HttpServer.bind('127.0.0.1', 0);
    s.listen((r) async {
      if (++demandes == 1) return; // le réseau ne répond pas
      (await WebSocketTransformer.upgrade(r)).listen((m) {}).onData((_) {});
    });
    final d = Direct(Api(base: 'http://127.0.0.1:${s.port}')..jeton = 'j');
    d.ouvrir();
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(demandes, 1);
    d.reveiller();
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(demandes, 2);
    d.fermer();
    await s.close(force: true);
  });

  Future<Session> ouvrir(WidgetTester t, FauxServeur f) async {
    SharedPreferences.setMockInitialValues({});
    final s = f.session('passager');
    await t.pumpWidget(Application(session: s, titre: '', accroche: 'Bonjour', accueil: const Scaffold(body: Text('dedans'))));
    await t.runAsync(s.demarrer);
    await t.pump();
    addTearDown(s.direct.fermer);
    return s;
  }
  Future<void> toucher(WidgetTester t, String texte) async {
    await t.ensureVisible(find.text(texte));
    await t.tap(find.text(texte));
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 30)));
    await t.pump();
    await t.pump();
  }

  testWidgets('connexion par code, puis nom, puis session expirée', (t) async {
    var nom = '';
    final f = FauxServeur({'POST /auth/code': {'attente_s': 40, 'code_demo': '123456'}, 'GET /moi': (_) => {'id': 'u', 'nom': nom, 'telephone': '+242066000001', 'role': 'passager'},
      'POST /auth/verifier': (Object? c) => (c! as Json)['code'] == '123456' ? {'jeton': 'j'} : const Refus('code_faux', 'Ce code n’est pas bon ou a expiré.'), 'PATCH /moi': (Object? c) => {'id': 'u', 'nom': nom = (c! as Json)['nom'] as String, 'telephone': '+242066000001', 'role': 'passager'}});
    final s = await ouvrir(t, f), lecteur = t.ensureSemantics();
    expect(find.semantics.byLabel('Votre numéro'), findsOne);
    await t.enterText(find.byType(TextField), '06 600 00 01');
    await toucher(t, 'Recevoir le code');
    expect(find.semantics.byLabel('Démonstration : le code est 123456'), findsOne);
    lecteur.dispose();
    await t.enterText(find.byType(TextField), '000000');
    await toucher(t, 'Entrer');
    expect(find.text('Ce code n’est pas bon ou a expiré.'), findsOneWidget);
    await t.enterText(find.byType(TextField), '123456');
    await toucher(t, 'Entrer');
    expect(find.text('Comment vous appelez-vous ?'), findsOneWidget);
    await t.enterText(find.byType(TextField), 'Marie');
    await toucher(t, 'Continuer');
    expect(find.text('dedans'), findsOneWidget);
    f.reponses['GET /missions'] = const Refus('session', 'Reconnectez-vous.', 401);
    await t.runAsync(() async { try { await s.api.lire('/missions'); } on Refus catch (_) {} await Future<void>.delayed(const Duration(milliseconds: 20)); });
    await t.pump();
    expect(find.text('Votre numéro'), findsOneWidget);
    await t.pump(const Duration(seconds: 45));
  });

  testWidgets('sans réseau au lancement, on peut réessayer', (t) async {
    final f = FauxServeur({})..coupe = true;
    await ouvrir(t, f);
    expect(find.text('Impossible de joindre Nazoya'), findsOneWidget);
    f.coupe = false;
    await toucher(t, 'Réessayer');
    expect(find.text('Votre numéro'), findsOneWidget);
  });

  test('adresse d’essai : lue telle qu’on la tape', () {
    for (final a in ['nazoya-essai.onrender.com', ' https://nazoya-essai.onrender.com/passager/ ', 'HTTP://nazoya-essai.onrender.com']) {
      expect(ServeurEssai.lire(a), 'https://nazoya-essai.onrender.com');
    }
    expect(ServeurEssai.lire('192.168.1.20:8080'), 'http://192.168.1.20:8080');
    for (final a in ['', 'nazoya', 'deux mots.com', 'https://']) {
      expect(ServeurEssai.lire(a), isNull);
    }
  });

  testWidgets('APK d’essai : le serveur endormi se réveille, puis son adresse est retenue', (t) async {
    SharedPreferences.setMockInitialValues({});
    final f = FauxServeur({}), s = f.session('passager')..api.base = '';
    var demandes = 0;
    final sante = MockClient((r) async => http.Response('', r.url.toString() == 'https://essai.onrender.com/api/sante' && ++demandes > 1 ? 200 : 503));
    Widget appli() => Portee(session: s, child: MaterialApp(key: UniqueKey(), home: ServeurEssai(session: s, client: sante, enfant: const Text('dedans'))));
    await t.pumpWidget(appli());
    await t.enterText(find.byType(TextField), 'essai');
    await toucher(t, 'Continuer');
    expect(find.textContaining('Écrivez l’adresse reçue'), findsOneWidget);
    await t.enterText(find.byType(TextField), 'essai.onrender.com');
    await toucher(t, 'Continuer');
    expect(find.textContaining('se réveille'), findsOneWidget);
    await t.pump(const Duration(seconds: 3));
    await t.pumpAndSettle();
    expect(find.text('dedans'), findsOneWidget);
    expect((s.api.base, demandes), ('https://essai.onrender.com', 2));
    await t.pumpWidget(appli());
    await t.pumpAndSettle();
    expect(find.text('dedans'), findsOneWidget, reason: 'au lancement suivant, rien à retaper');
  });
}
