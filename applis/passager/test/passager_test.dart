import 'package:commun/commun.dart';
import 'package:commun/essai.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:passager/accueil.dart';
import 'package:passager/courses.dart';
import 'package:shared_preferences/shared_preferences.dart';

const marche = {'id': 'a', 'nom': 'Grand Marché', 'categorie': 'marche', 'verifie': true, 'point': {'lat': -4.786, 'lon': 11.867}, 'quartier': 'Centre-ville'};
const aeroport = {'id': 'b', 'nom': 'Aéroport', 'categorie': 'aeroport', 'verifie': true, 'point': {'lat': -4.81, 'lon': 11.88}};

Json mission(String etat, {bool taxi = false, Json plus = const {}}) => {
  'id': 'm1', 'numero': 7, 'type': 'course', 'etat': etat, 'depart_nom': 'Grand Marché', 'depart_repere': 'Portail vert', 'depart_point': {'lat': -4.786, 'lon': 11.867}, 'arrivee_nom': 'Aéroport', 'arrivee_point': {'lat': -4.81, 'lon': 11.88},
  'distance_m': 5200, 'duree_s': 840, 'prix': 1100, 'mode_paiement': 'especes', 'note': null, 'motif': '', 'annulee_par': null, 'code_depart': taxi && const {'acceptee', 'sur_place'}.contains(etat) ? '4821' : null, 'code_remise': null, 'suivi_url': 'http://essai/suivi/x',
  'chauffeur': taxi ? {'nom': 'Serge Mabiala', 'telephone': '+242050000011', 'modele': 'Toyota Corolla', 'couleur': 'bleu et blanc', 'plaque': '101 DEMO 5', 'numero_municipal': '', 'point': {'lat': -4.79, 'lon': 11.86}, 'note': 4.5, 'courses': 12, 'trajet': {'distance_m': 900, 'duree_s': 240}} : null, ...plus,
};

Future<Courses> ouvrir(WidgetTester t, FauxServeur f) async {
  SharedPreferences.setMockInitialValues({'jeton-passager': 'x'});
  t.view.physicalSize = const Size(780, 1688);
  t.view.devicePixelRatio = 2;
  addTearDown(t.view.reset);
  final s = f.session('passager'), c = Courses(s);
  await t.pumpWidget(Application(session: s, titre: '', accroche: 'Essai', accueil: Accueil(courses: c)));
  await t.runAsync(s.demarrer);
  await t.pump(const Duration(milliseconds: 300));
  await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
  await t.pump();
  addTearDown(() async { s.direct.fermer(); c.dispose(); });
  return c;
}

Future<void> toucher(WidgetTester t, Finder f) async {
  await t.ensureVisible(f);
  await t.pump(const Duration(milliseconds: 400));
  await t.tap(f);
  for (var i = 0; i < 4; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await t.pump(const Duration(milliseconds: 350));
  }
}

void main() {
  FauxServeur serveur(Map<String, Object?> r) => FauxServeur({'GET /moi': {'id': 'u', 'nom': 'Marie', 'telephone': '+242066000001', 'role': 'passager'}, 'GET /missions/courante': {'mission': null}, 'GET /reperes': [marche, aeroport],
    'POST /devis': {'id': 'devis-1', 'montant': 1100, 'regle': 'distance', 'distance_m': 5200, 'duree_s': 840, 'expire_le': '2030-01-01T00:00:00Z', 'chauffeurs_proches': 2}, ...r});

  testWidgets('choisir deux lieux donne le prix, puis commande une seule fois', (t) async {
    final f = serveur({'POST /missions': mission('recherche')});
    await ouvrir(t, f);
    expect(find.text('Où allez-vous ?'), findsOneWidget);
    await toucher(t, find.text('Choisir le départ'));
    await toucher(t, find.text('Grand Marché'));
    await toucher(t, find.text('Choisir l’arrivée'));
    await toucher(t, find.text('Aéroport'));
    expect(find.text('1\u00a0100\u00a0F'), findsOneWidget);
    expect(find.text('2 taxis libres près du départ.'), findsOneWidget);
    await toucher(t, find.text('Commander pour 1\u00a0100\u00a0F'));
    expect(f.corps['POST /missions']['cle'], 'appli-devis-1');
    expect(find.text('On cherche votre taxi'), findsOneWidget);
  });

  testWidgets('réseau coupé à la commande : on garde l’écran et le message est clair', (t) async {
    final f = serveur({});
    await ouvrir(t, f);
    await toucher(t, find.text('Choisir le départ'));
    await toucher(t, find.text('Grand Marché'));
    await toucher(t, find.text('Choisir l’arrivée'));
    await toucher(t, find.text('Aéroport'));
    f.coupe = true;
    await toucher(t, find.text('Commander pour 1\u00a0100\u00a0F'));
    expect(find.textContaining('Pas de réseau'), findsOneWidget);
    expect(find.text('Commander pour 1\u00a0100\u00a0F'), findsOneWidget);
    await t.pump(const Duration(seconds: 7));
  });

  testWidgets('chaque étape montre ce qu’il faut faire', (t) async {
    final f = serveur({'GET /missions/courante': {'mission': mission('acceptee', taxi: true)}});
    final c = await ouvrir(t, f);
    expect(find.text('Votre taxi arrive dans 4 min'), findsOneWidget);
    expect(find.text('101 DEMO 5'), findsOneWidget);
    expect(find.text('4821'), findsOneWidget);
    expect(find.text('Appeler Serge'), findsOneWidget);
    for (final (etat, titre) in [('sur_place', 'Votre taxi est là'), ('en_route', 'En route'), ('arrivee', 'Vous êtes arrivé'), ('litige', 'Nous vérifions cette course')]) {
      c.suivre(mission(etat, taxi: true));
      await t.pump(const Duration(seconds: 1));
      expect(find.text(titre), findsOneWidget);
    }
    c.suivre(mission('sans_chauffeur'));
    await t.pump(const Duration(seconds: 1));
    expect(find.text('Relancer la recherche'), findsOneWidget);
    c.suivre(mission('annulee', plus: {'annulee_par': 'chauffeur', 'motif': 'Passager absent'}));
    await t.pump(const Duration(seconds: 1));
    expect(find.textContaining('Le chauffeur a annulé : Passager absent'), findsOneWidget);
  });

  testWidgets('noter la course ramène à la commande', (t) async {
    final f = serveur({'POST /missions/m1/noter': mission('payee', taxi: true, plus: {'note': 5})});
    final c = await ouvrir(t, f);
    c.suivre(mission('payee', taxi: true));
    await t.pump(const Duration(seconds: 1));
    await toucher(t, find.byTooltip('5 étoiles'));
    await toucher(t, find.text('Envoyer la note'));
    expect(f.corps['POST /missions/m1/noter']['note'], 5);
    expect(find.text('Où allez-vous ?'), findsOneWidget);
    await t.pump(const Duration(seconds: 5));
  });

  testWidgets('les grands caractères ne cassent aucun écran', (t) async {
    t.platformDispatcher.textScaleFactorTestValue = 1.6;
    addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
    final c = await ouvrir(t, serveur({}));
    for (final e in ['recherche', 'sans_chauffeur', 'acceptee', 'sur_place', 'en_route', 'arrivee', 'payee', 'annulee']) {
      c.suivre(mission(e, taxi: !const {'recherche', 'sans_chauffeur'}.contains(e), plus: {'annulee_par': 'passager'}));
      await t.pump(const Duration(seconds: 1));
      expect(t.takeException(), isNull, reason: e);
    }
  });
}
