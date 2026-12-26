import 'dart:async';

import 'package:commun/commun.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'courses.dart';
import 'note_vocale.dart';

class EcranCommande extends StatefulWidget {
  const EcranCommande({super.key, required this.courses});
  final Courses courses;
  @override
  State<EcranCommande> createState() => _EcranCommandeState();
}

class _EcranCommandeState extends State<EcranCommande> {
  final _repere = TextEditingController(), _contenu = TextEditingController(), _qui = TextEditingController(), _tel = TextEditingController();
  Lieu? _depart, _arrivee;
  Json? _devis;
  Refus? _faute;
  bool _calcul = false, _colis = false;
  String _paiement = 'especes';
  String? _voix;
  Timer? _peremption;
  int _tour = 0;

  @override
  void dispose() {
    _peremption?.cancel();
    for (final c in [_repere, _contenu, _qui, _tel]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<Lieu> _ici() async {
    final p = await maPosition();
    // Le chauffeur lit ce nom : « Ma position » ne lui dirait rien, le repère le plus proche si.
    final l = await widget.courses.api.lire('/reperes?lat=${p.latitude}&lon=${p.longitude}') as List;
    final r = l.cast<Json>().where((r) => r['distance_m'] != null).firstOrNull, d = r?['distance_m'] as num? ?? double.infinity;
    return Lieu(d < 60 ? r!['nom'] as String : d < 1500 ? 'Près de ${r!['nom']}' : 'Position du client', p.latitude, p.longitude);
  }

  Future<void> _choisir({required bool depart}) async {
    final l = await Navigator.push<Lieu>(context, MaterialPageRoute(builder: (_) => EcranLieu(titre: depart ? 'D’où partez-vous ?' : _colis ? 'Où livrer ?' : 'Où allez-vous ?', ici: depart ? null : _depart, surPosition: depart ? _ici : null)));
    if (l == null || !mounted) return;
    setState(() => depart ? _depart = l : _arrivee = l);
    await _calculer();
  }

  /// Demande le prix, et le redemande avant qu'il ne périme.
  Future<void> _calculer() async {
    _peremption?.cancel();
    if (_depart == null || _arrivee == null) return;
    final n = ++_tour, ancien = _devis?['montant'];
    setState(() { _calcul = true; _faute = null; });
    try {
      final d = await widget.courses.api.poster('/devis', {'depart': _depart!.json, 'arrivee': _arrivee!.json}) as Json;
      if (!mounted || n != _tour) return;
      setState(() => _devis = d);
      _peremption = Timer(const Duration(minutes: 9), _calculer);
      if (ancien != null && ancien != d['montant']) dire(context, 'Nouveau prix : ${francs(d['montant'] as num)}');
    } on Refus catch (e) {
      if (mounted && n == _tour) setState(() { _devis = null; _faute = e; });
    } finally {
      if (mounted && n == _tour) setState(() => _calcul = false);
    }
  }

  Future<void> _commander() async {
    HapticFeedback.mediumImpact();
    final c = widget.courses;
    try {
      // La clé vient du devis : si le réseau coupe et qu'on rappuie, le serveur rend la même course.
      c.suivre(await c.api.poster('/missions', {'devis_id': _devis!['id'], 'cle': 'appli-${_devis!['id']}', 'mode_paiement': _paiement, 'depart_repere': _repere.text.trim(), 'voix_id': _voix,
        if (_colis) 'colis': {'contenu': _contenu.text, 'destinataire_nom': _qui.text, 'destinataire_telephone': _tel.text}}) as Json);
    } on Refus catch (e) {
      if (e.code == 'devis_expire') await _calculer();
      if (e.code == 'course_en_cours' || e.code == 'reseau') await c.charger();
      rethrow;
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = textes(context), d = _devis, proches = (d?['chauffeurs_proches'] as num?)?.toInt() ?? 0, colisOuvert = widget.courses.session.config['colis'] == true;
    return Column(children: [
      Expanded(child: ListView(padding: EdgeInsets.zero, children: [
        Container(color: Teintes.mangue, padding: const EdgeInsets.fromLTRB(20, 6, 20, 22), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Semantics(header: true, child: Text(_colis ? 'Que faut-il livrer ?' : 'Où allez-vous ?', style: t.headlineLarge)), const SizedBox(height: 14),
          if (colisOuvert) Padding(padding: const EdgeInsets.only(bottom: 14), child: _Choix(valeur: _colis ? 'colis' : 'taxi', options: const {'taxi': 'Un taxi', 'colis': 'Un colis'}, change: (v) => setState(() => _colis = v == 'colis'))),
          _Trajet(depart: _depart, arrivee: _arrivee, surDepart: () => _choisir(depart: true), surArrivee: () => _choisir(depart: false)),
        ])),
        Padding(padding: const EdgeInsets.fromLTRB(20, 20, 20, 24), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (_faute != null) Semantics(liveRegion: true, child: Text(_faute!.message, style: const TextStyle(color: Teintes.laterite, fontWeight: FontWeight.w600))),
          if (_faute != null && _faute!.reseau) Padding(padding: const EdgeInsets.only(top: 12), child: Bouton('Réessayer', genre: Genre.clair, faire: _calculer)),
          if (d == null && _faute == null) Text(_calcul ? 'Calcul du prix…' : 'Choisissez le départ et l’arrivée. Le prix s’affiche tout de suite et ne change plus.', style: t.bodyLarge),
          if (d != null) ...[
            Semantics(liveRegion: true, child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text(francs(d['montant'] as num), style: t.headlineLarge!.copyWith(fontSize: 44, height: 1.05)), const SizedBox(width: 14),
              Expanded(child: Padding(padding: const EdgeInsets.only(bottom: 3), child: Text('${distance(d['distance_m'] as num)}, environ ${duree(d['duree_s'] as num)}', style: t.bodySmall))),
            ])),
            const SizedBox(height: 4), Text(proches == 0 ? 'Aucun taxi libre tout près pour l’instant. Vous pouvez commander : on cherche plus loin.' : proches == 1 ? 'Un taxi libre près du départ.' : '$proches taxis libres près du départ.'),
            const SizedBox(height: 24),
            TextField(controller: _repere, maxLength: 200, maxLines: 2, minLines: 1, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(labelText: 'Où exactement au départ ?', hintText: 'Portail vert après la pharmacie', counterText: '')),
            const SizedBox(height: 12), NoteVocale(voix: _voix, change: (v) => setState(() => _voix = v)),
            if (_colis) ...[
              const SizedBox(height: 24), Text('Le colis', style: t.titleLarge), const SizedBox(height: 12),
              TextField(controller: _contenu, decoration: const InputDecoration(labelText: 'Contenu', hintText: 'Un carton de vêtements')), const SizedBox(height: 12),
              TextField(controller: _qui, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Qui le reçoit ?')), const SizedBox(height: 12),
              TextField(controller: _tel, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Son téléphone', helperText: 'Un code de remise lui est envoyé. Le chauffeur le demande à la livraison.')),
            ],
            const SizedBox(height: 24), Text('Vous payez le chauffeur à l’arrivée', style: t.titleLarge), const SizedBox(height: 10),
            _Choix(valeur: _paiement, options: nomsPaiement, change: (v) => setState(() => _paiement = v)),
          ],
        ])),
      ])),
      if (d != null) SafeArea(top: false, child: Container(width: double.infinity, padding: const EdgeInsets.fromLTRB(20, 12, 20, 14), decoration: const BoxDecoration(color: Colors.white, border: Border(top: BorderSide(color: Teintes.trait))), child: Bouton('Commander pour ${francs(d['montant'] as num)}', faire: _calcul ? null : _commander))),
    ]);
  }
}

/// Départ et arrivée, reliés par un bout de route.
class _Trajet extends StatelessWidget {
  const _Trajet({required this.depart, required this.arrivee, required this.surDepart, required this.surArrivee});
  final Lieu? depart, arrivee;
  final VoidCallback surDepart, surArrivee;
  @override
  Widget build(BuildContext context) => Material(color: Colors.white, borderRadius: BorderRadius.circular(16), clipBehavior: Clip.antiAlias, child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    const SizedBox(width: 34, child: CustomPaint(painter: _Chaussee())),
    Expanded(child: Column(children: [_bout(context, 'Départ', depart, 'Choisir le départ', surDepart), const Divider(height: 1), _bout(context, 'Arrivée', arrivee, 'Choisir l’arrivée', surArrivee)])),
  ])));

  Widget _bout(BuildContext c, String nom, Lieu? l, String vide, VoidCallback f) => Semantics(button: true, label: l == null ? vide : '$nom : ${l.nom}. Modifier', excludeSemantics: true, child: InkWell(onTap: f, child: Container(constraints: const BoxConstraints(minHeight: 68), padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10), alignment: Alignment.centerLeft, child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
    if (l != null) Text(nom, style: textes(c).bodySmall), Text(l?.nom ?? vide, style: textes(c).titleMedium!.copyWith(fontSize: 18, color: l == null ? Teintes.doux : Teintes.encre)),
  ]))));
}

class _Chaussee extends CustomPainter {
  const _Chaussee();
  @override
  void paint(Canvas c, Size s) {
    c.drawRect(Offset.zero & s, Paint()..color = Teintes.bitume);
    final bande = Paint()..color = Colors.white..strokeWidth = 3, x = s.width / 2;
    for (var y = 50.0; y < s.height - 52; y += 16) {
      c.drawLine(Offset(x, y), Offset(x, y + 9), bande);
    }
    c.drawCircle(Offset(x, 34), 7, Paint()..color = Teintes.mangue);
    c.drawRect(Rect.fromCenter(center: Offset(x, s.height - 34), width: 13, height: 13), Paint()..color = Colors.white);
  }
  @override
  bool shouldRepaint(_) => false;
}

/// Quelques choix côte à côte, un seul retenu.
class _Choix extends StatelessWidget {
  const _Choix({required this.valeur, required this.options, required this.change});
  final String valeur;
  final Map<String, String> options;
  final ValueChanged<String> change;
  @override
  Widget build(BuildContext context) => Row(children: [
    for (final (i, o) in options.entries.indexed) ...[if (i > 0) const SizedBox(width: 8), Expanded(child: Semantics(inMutuallyExclusiveGroup: true, selected: o.key == valeur, button: true, child: Material(
      color: o.key == valeur ? Teintes.pale : Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(width: o.key == valeur ? 2 : 1.5, color: o.key == valeur ? Teintes.encre : const Color(0xffcbc1ac))),
      child: InkWell(borderRadius: BorderRadius.circular(12), onTap: () => change(o.key), child: Container(constraints: const BoxConstraints(minHeight: 54), alignment: Alignment.center, padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8), child: Text(o.value, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15, height: 1.2)))))))],
  ]);
}
