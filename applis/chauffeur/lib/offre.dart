import 'dart:async';

import 'package:commun/commun.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'poste.dart';

/// Une course proposée. Ce que le chauffeur gagne d'abord, puis où il va, puis deux boutons.
class EcranOffre extends StatefulWidget {
  const EcranOffre({super.key, required this.poste});
  final Poste poste;
  @override
  State<EcranOffre> createState() => _EcranOffreState();
}

class _EcranOffreState extends State<EcranOffre> {
  late final Timer _t = Timer.periodic(const Duration(milliseconds: 200), (_) => _avancer());
  late double _total;
  bool _fini = false;

  @override
  void initState() {
    super.initState();
    _total = _reste.clamp(1, 120).toDouble();
    _t.isActive;
  }
  @override
  void dispose() {
    _t.cancel();
    super.dispose();
  }
  double get _reste => widget.poste.finOffre == null ? 0 : widget.poste.finOffre!.difference(DateTime.now()).inMilliseconds / 1000;
  void _avancer() {
    if (widget.poste.offre == null) return;
    if (_reste <= 0 && !_fini) {
      _fini = true;
      widget.poste.alerte.taire();
      // Le serveur ferme l'offre de son côté : on relit juste après.
      Timer(const Duration(milliseconds: 600), widget.poste.charger);
    }
    setState(() {});
  }

  Future<void> _repondre(String quoi) async {
    widget.poste.alerte.taire();
    HapticFeedback.mediumImpact();
    await widget.poste.agir('offres/${widget.poste.offre!['id']}/$quoi');
  }

  @override
  Widget build(BuildContext context) {
    final o = widget.poste.offre;
    if (o == null) return const Scaffold(backgroundColor: Teintes.mangue);
    final t = textes(context), colis = o['type'] == 'colis', s = _reste.ceil().clamp(0, 99);
    return Scaffold(backgroundColor: Teintes.mangue, body: SafeArea(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      ExcludeSemantics(child: LinearProgressIndicator(value: (_reste / _total).clamp(0, 1), minHeight: 10, color: Teintes.encre, backgroundColor: Teintes.mangueFoncee)),
      Expanded(child: ListView(padding: const EdgeInsets.fromLTRB(20, 18, 20, 12), children: [
        Row(children: [Expanded(child: Text(colis ? 'Colis pour vous' : 'Course pour vous', style: t.titleLarge)), Text('$s s', style: t.titleLarge)]),
        const SizedBox(height: 4), Text(francs(o['net'] as num), style: t.headlineLarge!.copyWith(fontSize: 58, height: 1.1)),
        Text('pour vous, sur ${francs(o['prix'] as num)} payés en ${nomsPaiement[o['mode_paiement']]}', style: t.bodyLarge),
        const SizedBox(height: 20),
        Material(color: Colors.white, borderRadius: BorderRadius.circular(16), child: Padding(padding: const EdgeInsets.fromLTRB(18, 14, 18, 14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Prendre à ${duree(o['duree_s'] as num)} d’ici, ${distance(o['distance_m'] as num)}', style: t.bodySmall), Text(o['depart_nom'] as String, style: t.titleLarge), if ((o['depart_repere'] as String).isNotEmpty) Text(o['depart_repere'] as String),
          const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Divider()),
          Text('Déposer, course de ${distance(o['course_m'] as num)}', style: t.bodySmall), Text(o['arrivee_nom'] as String, style: t.titleLarge),
          if (colis) Padding(padding: const EdgeInsets.only(top: 8), child: Text('Colis : ${o['contenu']}')),
        ]))),
      ])),
      Padding(padding: const EdgeInsets.fromLTRB(20, 4, 20, 18), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SizedBox(height: 76, child: Bouton('Accepter', genre: Genre.noir, faire: _reste <= 0 ? null : () => _repondre('accepter'))), const SizedBox(height: 10),
        TextButton(style: TextButton.styleFrom(minimumSize: const Size(64, 56), foregroundColor: Teintes.encre, textStyle: t.labelLarge), onPressed: () async { try { await _repondre('refuser'); } on Refus catch (e) { if (context.mounted) dire(context, e.message, mal: true); } }, child: const Text('Refuser')),
      ])),
    ])));
  }
}
