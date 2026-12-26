import 'dart:async';

import 'package:commun/commun.dart';
import 'package:material_ui/material_ui.dart';

import 'poste.dart';

const _natures = {'bienvenue': 'Crédit de bienvenue', 'recharge': 'Recharge', 'caisse': 'Dépôt au bureau', 'commission': 'Commission', 'bonus': 'Prime', 'correction': 'Correction'};

class EcranArgent extends StatefulWidget {
  const EcranArgent({super.key, required this.poste});
  final Poste poste;
  @override
  State<EcranArgent> createState() => _EcranArgentState();
}

class _EcranArgentState extends State<EcranArgent> {
  List<dynamic>? _l;
  num? _solde;
  Timer? _t;
  Poste get p => widget.poste;

  @override
  void initState() {
    super.initState();
    p.addListener(_suivre);
    _suivre();
  }
  @override
  void dispose() {
    p.removeListener(_suivre);
    _t?.cancel();
    super.dispose();
  }
  void _suivre() {
    final e = p.etat;
    if (e == null) return;
    if (e['solde'] != _solde) {
      _solde = e['solde'] as num;
      p.api.lire('/chauffeur/ecritures').then((l) { if (mounted) setState(() => _l = l as List); }).ignore();
    }
    final attend = e['recharge']?['etat'] == 'attente';
    if (attend) { _t ??= Timer.periodic(const Duration(seconds: 4), (_) => p.charger()); } else { _t?.cancel(); _t = null; }
  }

  @override
  Widget build(BuildContext context) {
    final e = p.etat!, r = e['recharge'] as Json?, t = textes(context), config = p.session.config, solde = e['solde'] as num;
    return ListView(padding: const EdgeInsets.fromLTRB(20, 10, 20, 28), children: [
      Text('Votre solde', style: t.titleLarge), Text(francs(solde), style: t.headlineLarge!.copyWith(fontSize: 46, height: 1.2, color: solde <= 0 ? Teintes.laterite : Teintes.encre)),
      const Text('À chaque course payée, la commission est prise ici. Les clients vous paient directement.'), const SizedBox(height: 18),
      if (r != null) _EtatRecharge(r),
      if (r?['etat'] != 'attente') config['mobile_money'] == true ? Bouton('Recharger', faire: () => showModalBottomSheet<void>(context: context, isScrollControlled: true, backgroundColor: Colors.white, showDragHandle: true, builder: (_) => _Recharge(poste: p)).then((_) {})) : const Text('La recharge se fait au bureau pour l’instant.', style: TextStyle(fontWeight: FontWeight.w600)),
      const SizedBox(height: 28), Text('Mouvements', style: t.titleLarge),
      if (_l == null) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator(color: Teintes.encre))),
      if (_l?.isEmpty == true) const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('Rien pour l’instant.')),
      for (final x in _l ?? const []) MergeSemantics(child: Container(padding: const EdgeInsets.symmetric(vertical: 11), decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Teintes.trait))), child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(_natures[x['type']] ?? x['type'] as String, style: const TextStyle(fontWeight: FontWeight.w600)), Text([jourHeure(x['cree_le'] as String), if ((x['motif'] as String? ?? '').isNotEmpty) x['motif']].join(', '), style: t.bodySmall)])),
        Text('${(x['montant'] as num) > 0 ? '+' : ''}${francs(x['montant'] as num)}', style: TextStyle(fontWeight: FontWeight.w600, color: (x['montant'] as num) > 0 ? Teintes.bon : Teintes.encre)),
      ]))),
    ]);
  }
}

class _EtatRecharge extends StatelessWidget {
  const _EtatRecharge(this.r);
  final Json r;
  @override
  Widget build(BuildContext context) {
    final montant = francs(r['montant'] as num), op = nomsPaiement[r['operateur']]!;
    final (fond, texte) = switch (r['etat']) {
      'attente' => (Teintes.pale, 'Validez $montant sur votre téléphone avec votre code secret $op. Le solde se met à jour tout seul.'),
      'reussie' => (const Color(0xffe3f3e8), 'Recharge de $montant reçue.'),
      _ => (const Color(0xfffbe6e0), 'La recharge de $montant n’a pas abouti. ${r['motif']}'.trim()),
    };
    return Semantics(liveRegion: true, child: Container(margin: const EdgeInsets.only(bottom: 14), padding: const EdgeInsets.all(16), decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(14)), child: Row(children: [
      if (r['etat'] == 'attente') const Padding(padding: EdgeInsets.only(right: 14), child: SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 3, color: Teintes.encre))), Expanded(child: Text(texte, style: const TextStyle(fontWeight: FontWeight.w600))),
    ])));
  }
}

class _Recharge extends StatefulWidget {
  const _Recharge({required this.poste});
  final Poste poste;
  @override
  State<_Recharge> createState() => _RechargeState();
}

class _RechargeState extends State<_Recharge> {
  late final _tel = TextEditingController(text: telephone(widget.poste.etat!['telephone'] as String));
  final _montant = TextEditingController(text: '2000');
  // Au Congo, le 06 est chez MTN, les 04 et 05 chez Airtel. Le chauffeur peut corriger.
  late String _op = _tel.text.startsWith('06') ? 'mtn' : 'airtel';
  String? _faute;

  @override
  void dispose() {
    _tel.dispose();
    _montant.dispose();
    super.dispose();
  }

  Future<void> _envoyer() async {
    setState(() => _faute = null);
    final montant = int.tryParse(_montant.text.replaceAll(RegExp(r'\s'), ''));
    if (montant == null) return setState(() => _faute = 'Entrez un montant en francs.');
    try {
      await widget.poste.api.poster('/chauffeur/recharges', {'operateur': _op, 'telephone': _tel.text, 'montant': montant});
      await widget.poste.charger();
      if (mounted) Navigator.pop(context);
    } on Refus catch (e) {
      // Sans réponse, la demande est peut-être partie : l'état du serveur le dira.
      if (e.reseau) await widget.poste.charger();
      if (mounted) setState(() => _faute = e.message);
    }
  }

  @override
  Widget build(BuildContext context) => SafeArea(child: SingleChildScrollView(padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
    Text('Recharger', style: textes(context).headlineMedium), const SizedBox(height: 14),
    SegmentedButton<String>(style: SegmentedButton.styleFrom(selectedBackgroundColor: Teintes.pale, selectedForegroundColor: Teintes.encre, minimumSize: const Size(48, 52), side: const BorderSide(color: Color(0xffcbc1ac), width: 1.5)), segments: const [ButtonSegment(value: 'mtn', label: Text('MTN MoMo')), ButtonSegment(value: 'airtel', label: Text('Airtel Money'))], selected: {_op}, onSelectionChanged: (s) => setState(() => _op = s.first)),
    const SizedBox(height: 14), TextField(controller: _tel, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Numéro à débiter')),
    const SizedBox(height: 14), TextField(controller: _montant, keyboardType: TextInputType.number, style: textes(context).titleLarge, decoration: InputDecoration(labelText: 'Montant en francs', helperText: 'Minimum ${francs(widget.poste.session.config['recharge_minimum'] as num? ?? 500)}', errorText: _faute)),
    const SizedBox(height: 8), Wrap(spacing: 8, children: [for (final n in const [1000, 2000, 5000, 10000]) ActionChip(label: Text(francs(n)), backgroundColor: Colors.white, side: const BorderSide(color: Color(0xffcbc1ac)), onPressed: () => setState(() => _montant.text = '$n'))]),
    const SizedBox(height: 18), Bouton('Envoyer la demande', faire: _envoyer),
  ])));
}

class EcranCourses extends StatefulWidget {
  const EcranCourses({super.key, required this.poste});
  final Poste poste;
  @override
  State<EcranCourses> createState() => _EcranCoursesState();
}

class _EcranCoursesState extends State<EcranCourses> {
  late Future<List<dynamic>> _l = _lire();
  Future<List<dynamic>> _lire() async => await widget.poste.api.lire('/chauffeur/missions') as List;
  @override
  Widget build(BuildContext context) => FutureBuilder(future: _l, builder: (context, r) {
    final t = textes(context);
    if (r.hasError) return Annonce(titre: 'Liste indisponible', texte: '${r.error}', bouton: 'Réessayer', faire: () async => setState(() => _l = _lire()));
    if (!r.hasData) return const Center(child: CircularProgressIndicator(color: Teintes.encre));
    return ListView(padding: const EdgeInsets.fromLTRB(20, 10, 20, 28), children: [
      Text('Mes courses', style: t.headlineMedium), const SizedBox(height: 6),
      if (r.data!.isEmpty) const Text('Vos courses s’afficheront ici après la première.'),
      for (final m in r.data!) MergeSemantics(child: Container(padding: const EdgeInsets.symmetric(vertical: 12), decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Teintes.trait))), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${m['depart_nom']} vers ${m['arrivee_nom']}', style: const TextStyle(fontWeight: FontWeight.w600)), Text('${jourHeure(m['cree_le'] as String)}, n° ${m['numero']}${m['note'] == null ? '' : ', noté ${m['note']} sur 5'}', style: t.bodySmall)])), const SizedBox(width: 12),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [Text(m['etat'] == 'payee' ? '+${francs((m['prix'] as num) - (m['commission'] as num))}' : nomsEtat[m['etat']]!, style: TextStyle(fontWeight: FontWeight.w600, color: m['etat'] == 'payee' ? Teintes.bon : Teintes.laterite)), if (m['etat'] == 'payee') Text('sur ${francs(m['prix'] as num)}', style: t.bodySmall)]),
      ]))),
    ]);
  });
}
