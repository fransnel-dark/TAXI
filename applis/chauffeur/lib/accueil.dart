import 'package:commun/commun.dart';
import 'package:material_ui/material_ui.dart';

import 'argent.dart';
import 'dossier.dart';
import 'mission.dart';
import 'offre.dart';
import 'poste.dart';

class Accueil extends StatefulWidget {
  const Accueil({super.key, required this.poste});
  final Poste poste;
  @override
  State<Accueil> createState() => _AccueilState();
}

class _AccueilState extends State<Accueil> {
  int _onglet = 0;
  Poste get p => widget.poste;

  @override
  void initState() {
    super.initState();
    p.addListener(_annoncer);
  }
  @override
  void dispose() {
    p.removeListener(_annoncer);
    super.dispose();
  }
  void _annoncer() {
    final n = p.nouvelle;
    if (n == null || !mounted) return;
    p.lu();
    WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) dire(context, n, mal: true); });
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: p, builder: (context, _) {
    final e = p.etat;
    if (e == null) return const Scaffold(backgroundColor: Teintes.mangue, body: Center(child: Marque(taille: 38)));
    // Une demande prend tout l'écran : le chauffeur a quelques secondes et souvent le téléphone sur le tableau de bord.
    if (p.offre != null) return EcranOffre(key: ValueKey(p.offre!['id']), poste: p);
    final valide = e['statut'] == 'valide' || p.mission != null, mangue = _onglet == 0 && valide && (p.enLigne || p.mission != null);
    return Scaffold(
      appBar: AppBar(title: const Marque(), backgroundColor: mangue ? Teintes.mangue : Colors.white, actions: [IconButton(tooltip: 'Mon compte', iconSize: 28, icon: const Icon(Icons.person_outline), onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => EcranCompte(poste: p)))), const SizedBox(width: 8)]),
      body: Column(children: [
        BandeauReseau(p.session.direct.connecte),
        Expanded(child: !valide ? EcranDossier(poste: p) : switch (_onglet) { 0 => p.mission != null ? EcranMission(poste: p) : _Rouler(poste: p), 1 => EcranArgent(poste: p), _ => EcranCourses(poste: p) }),
      ]),
      bottomNavigationBar: !valide ? null : NavigationBar(selectedIndex: _onglet, onDestinationSelected: (i) => setState(() => _onglet = i), destinations: const [
        NavigationDestination(icon: Icon(Icons.local_taxi_outlined), selectedIcon: Icon(Icons.local_taxi), label: 'Rouler'), NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), selectedIcon: Icon(Icons.account_balance_wallet), label: 'Argent'), NavigationDestination(icon: Icon(Icons.receipt_long_outlined), selectedIcon: Icon(Icons.receipt_long), label: 'Courses'),
      ]),
    );
  });
}

class _Rouler extends StatelessWidget {
  const _Rouler({required this.poste});
  final Poste poste;
  @override
  Widget build(BuildContext context) {
    final e = poste.etat!, en = poste.enLigne, t = textes(context), solde = e['solde'] as num, jour = e['aujourdhui'] as Json, courses = jour['courses'] as num, note = e['note'] as num?;
    return ListView(padding: EdgeInsets.zero, children: [
      ColoredBox(color: en ? Teintes.mangue : Colors.white, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(20, 10, 20, 8), child: Semantics(liveRegion: true, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(en ? 'Vous êtes en ligne' : 'Vous êtes hors ligne', style: t.headlineLarge), const SizedBox(height: 6),
          Text(en ? 'Le téléphone klaxonne dès qu’une course est pour vous. Vous pouvez éteindre l’écran.' : 'Passez en ligne pour recevoir des courses près de vous.', style: t.bodyLarge),
        ]))),
        Voie(avance: en ? .5 : .05, roule: en),
      ])),
      Padding(padding: const EdgeInsets.fromLTRB(20, 20, 20, 28), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (en) Bouton('Passer hors ligne', genre: Genre.clair, faire: poste.passerHorsLigne) else Bouton('Passer en ligne', faire: poste.passerEnLigne),
        const SizedBox(height: 26), Text('Aujourd’hui', style: t.titleLarge),
        Text(francs(jour['gains'] as num), style: t.headlineLarge!.copyWith(fontSize: 42, height: 1.2)),
        Text('gagnés en $courses ${courses > 1 ? 'courses' : 'course'}, commission déjà retirée'),
        const SizedBox(height: 20), const Divider(),
        Ligne('Solde', francs(solde), detail: solde <= 0 ? 'Vide : rechargez pour recevoir des courses.' : solde < 500 ? 'Bientôt vide. Pensez à recharger.' : 'Les commissions sont prises ici.'),
        if (note != null) Ligne('Note', '${note.toString().replaceAll('.', ',')} sur 5'),
        Ligne('Voiture', '${e['modele']}, ${e['couleur']}', detail: e['plaque'] as String?),
      ])),
    ]);
  }
}

class EcranCompte extends StatelessWidget {
  const EcranCompte({super.key, required this.poste});
  final Poste poste;
  @override
  Widget build(BuildContext context) {
    final s = Portee.de(context), t = textes(context), e = poste.etat;
    if (e == null) return const Scaffold();
    return Scaffold(appBar: AppBar(title: const Text('Mon compte')), body: ListView(padding: const EdgeInsets.fromLTRB(20, 6, 20, 32), children: [
      Text((e['nom'] as String).isEmpty ? 'Chauffeur' : e['nom'] as String, style: t.headlineMedium), Text(telephone(e['telephone'] as String)), const SizedBox(height: 14),
      if (e['plaque'] != null) Align(alignment: Alignment.centerLeft, child: Plaque(e['plaque'] as String)),
      const SizedBox(height: 20), const Text('Pour changer de voiture ou de document, passez au bureau.'),
      if (s.assistance != null) Padding(padding: const EdgeInsets.only(top: 16), child: Bouton('Appeler l’assistance', genre: Genre.clair, icone: Icons.call, faire: () => appeler(context, s.assistance!))),
      const SizedBox(height: 28), Bouton('Se déconnecter', genre: Genre.clair, faire: () async {
        if (poste.mission != null) throw const Refus('mission', 'Terminez d’abord la course en cours.');
        if (poste.enLigne) await poste.passerHorsLigne();
        await s.sortir();
      }),
      const SizedBox(height: 8), TextButton(style: TextButton.styleFrom(foregroundColor: Teintes.laterite, minimumSize: const Size(48, 52)), onPressed: () async {
        if (await demander(context, titre: 'Supprimer votre compte ?', texte: 'Vous ne pourrez plus recevoir de courses. Passez au bureau avant, s’il reste de l’argent sur votre solde.', oui: 'Supprimer mon compte') == null) return;
        try { await s.supprimerCompte(); } on Refus catch (e) { if (context.mounted) dire(context, e.message, mal: true); }
      }, child: const Text('Supprimer mon compte')),
    ]));
  }
}
