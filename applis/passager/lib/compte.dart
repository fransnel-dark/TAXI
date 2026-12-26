import 'package:commun/commun.dart';
import 'package:material_ui/material_ui.dart';

import 'courses.dart';

class EcranCompte extends StatefulWidget {
  const EcranCompte({super.key, required this.courses});
  final Courses courses;
  @override
  State<EcranCompte> createState() => _EcranCompteState();
}

class _EcranCompteState extends State<EcranCompte> {
  late Future<List<dynamic>> _liste = _lire();
  Future<List<dynamic>> _lire() async => await widget.courses.api.lire('/missions') as List;

  Future<void> _renommer(Session s) async {
    final n = TextEditingController(text: s.moi!['nom'] as String);
    await showDialog<void>(context: context, builder: (c) => AlertDialog(backgroundColor: Colors.white, title: const Text('Votre nom'), content: TextField(controller: n, autofocus: true, textCapitalization: TextCapitalization.words), actionsPadding: const EdgeInsets.fromLTRB(20, 0, 20, 20), actions: [
      TextButton(style: TextButton.styleFrom(foregroundColor: Teintes.encre, minimumSize: const Size(48, 56)), onPressed: () => Navigator.pop(c), child: const Text('Retour')), Bouton('Enregistrer', faire: () async { await s.nommer(n.text); if (c.mounted) Navigator.pop(c); }),
    ]));
  }

  @override
  Widget build(BuildContext context) {
    final s = Portee.de(context), t = textes(context), moi = s.moi;
    if (moi == null) return const Scaffold();
    return Scaffold(appBar: AppBar(title: const Text('Mon compte')), body: ListView(padding: const EdgeInsets.fromLTRB(20, 6, 20, 32), children: [
      Row(children: [Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(moi['nom'] as String, style: t.headlineMedium), Text(telephone(moi['telephone'] as String))])), TextButton(style: TextButton.styleFrom(foregroundColor: Teintes.encre, minimumSize: const Size(48, 48)), onPressed: () => _renommer(s), child: const Text('Modifier'))]),
      if (s.assistance != null) Padding(padding: const EdgeInsets.only(top: 16), child: Bouton('Appeler l’assistance', genre: Genre.clair, icone: Icons.call, faire: () => appeler(context, s.assistance!))),
      const SizedBox(height: 28), Semantics(header: true, child: Text('Mes courses', style: t.titleLarge)), const SizedBox(height: 4),
      FutureBuilder(future: _liste, builder: (context, r) {
        if (r.hasError) return Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text('${r.error}'), const SizedBox(height: 12), Bouton('Réessayer', genre: Genre.clair, faire: () async => setState(() => _liste = _lire()))]));
        if (!r.hasData) return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator(color: Teintes.encre)));
        if (r.data!.isEmpty) return const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('Vos courses s’afficheront ici après la première.'));
        return Column(children: [for (final m in r.data!) MergeSemantics(child: Container(padding: const EdgeInsets.symmetric(vertical: 12), decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Teintes.trait))), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${m['depart_nom']} vers ${m['arrivee_nom']}', style: const TextStyle(fontWeight: FontWeight.w600)), Text('${jourHeure(m['cree_le'] as String)}, n° ${m['numero']}', style: t.bodySmall)])), const SizedBox(width: 12),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [Text(francs(m['prix'] as num), style: const TextStyle(fontWeight: FontWeight.w600)), Text(nomsEtat[m['etat']]!, style: t.bodySmall!.copyWith(color: m['etat'] == 'annulee' ? Teintes.laterite : Teintes.doux))]),
        ])))]);
      }),
      const SizedBox(height: 32), Bouton('Se déconnecter', genre: Genre.clair, faire: s.sortir), const SizedBox(height: 8),
      TextButton(style: TextButton.styleFrom(foregroundColor: Teintes.laterite, minimumSize: const Size(48, 52)), onPressed: () async {
        if (await demander(context, titre: 'Supprimer votre compte ?', texte: 'Votre nom et votre numéro sont effacés. Vous pourrez recréer un compte plus tard.', oui: 'Supprimer mon compte') == null) return;
        try { await s.supprimerCompte(); } on Refus catch (e) { if (context.mounted) dire(context, e.message, mal: true); }
      }, child: const Text('Supprimer mon compte')),
    ]));
  }
}
