import 'dart:math';

import 'package:commun/commun.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';

import 'courses.dart';

/// Tout le suivi d'une course, de la recherche au reçu.
class EcranCourse extends StatefulWidget {
  const EcranCourse({super.key, required this.courses});
  final Courses courses;
  @override
  State<EcranCourse> createState() => _EcranCourseState();
}

class _EcranCourseState extends State<EcranCourse> {
  /// Plus grande distance vue pendant l'approche : sert à placer le taxi sur la route dessinée.
  double _loin = 1;
  String _vu = '';

  Courses get c => widget.courses;
  Json get m => c.mission!;
  Json? get ch => m['chauffeur'] as Json?;
  String get etat => m['etat'] as String;
  bool get colis => m['type'] == 'colis';

  @override
  void initState() {
    super.initState();
    c.addListener(_vibrer);
  }
  @override
  void dispose() {
    c.removeListener(_vibrer);
    super.dispose();
  }
  void _vibrer() {
    if (c.mission == null || _vu == etat) return;
    if (_vu.isNotEmpty) HapticFeedback.vibrate();
    _vu = etat;
    _loin = 1;
  }

  double get _avance {
    final d = (ch?['trajet']?['distance_m'] as num?)?.toDouble();
    switch (etat) {
      case 'recherche' || 'sans_chauffeur': return 0;
      case 'acceptee':
        if (d == null) return .1;
        _loin = max(_loin, d);
        return (.08 + .84 * (1 - d / _loin)).clamp(0, 1);
      case 'en_route': return d == null ? .5 : (1 - d / max(m['distance_m'] as num, d)).clamp(.04, .96).toDouble();
      default: return 1;
    }
  }

  (String, String) get _titre {
    final t = ch?['trajet']?['duree_s'] as num?, prix = francs(m['prix'] as num), paiement = nomsPaiement[m['mode_paiement']]!;
    return switch (etat) {
      'recherche' => ('On cherche votre taxi', 'Dès qu’un chauffeur accepte, son nom et sa plaque s’affichent ici. Vous pouvez quitter l’écran.'),
      'sans_chauffeur' => ('Aucun taxi libre pour l’instant', 'Personne n’a pu prendre votre course. Relancez la recherche, ou appelez-nous.'),
      'acceptee' => (t == null ? 'Votre taxi arrive' : 'Votre taxi arrive dans ${duree(t)}', 'Préparez-vous. Vérifiez la plaque avant de monter.'),
      'sur_place' => ('Votre taxi est là', colis ? 'Remettez le colis et donnez le code au chauffeur.' : 'Vérifiez la plaque, montez, puis donnez le code au chauffeur.'),
      'en_route' => (colis ? 'Votre colis est en route' : 'En route', t == null ? 'Vers ${m['arrivee_nom']}.' : '${m['arrivee_nom']}, dans ${duree(t)} environ.'),
      'arrivee' => (colis ? 'Colis livré' : 'Vous êtes arrivé', 'Payez $prix au chauffeur, $paiement. Rien de plus.'),
      'payee' => ('Merci, bonne journée', 'Vous avez payé $prix au chauffeur, $paiement.'),
      'litige' => ('Nous vérifions cette course', 'L’assistance a été prévenue et va vous rappeler.'),
      _ => ('Course annulée', switch (m['annulee_par']) { 'passager' => 'Vous avez annulé cette course. Vous n’avez rien à payer.', 'chauffeur' => 'Le chauffeur a annulé : ${m['motif']}. Vous n’avez rien à payer.', _ => '${(m['motif'] as String).isEmpty ? 'Elle a été annulée par l’assistance' : m['motif']}. Vous n’avez rien à payer.' }),
    };
  }

  Future<void> _annuler() async {
    final avecTaxi = ch != null;
    final motif = await demander(context, titre: 'Annuler la course ?', texte: avecTaxi ? 'Le chauffeur est déjà en chemin. Dites-lui pourquoi.' : null, oui: 'Oui, annuler', non: 'Garder la course', motifs: avecTaxi ? const ['J’attends depuis trop longtemps', 'J’ai changé d’avis', 'Le chauffeur me l’a demandé', 'Autre raison'] : const []);
    if (motif != null) await c.agir('annuler', {'motif': motif});
  }

  Future<void> _partager() async {
    final texte = 'Je suis en taxi avec $nomMarque, plaque ${ch!['plaque']}, vers ${m['arrivee_nom']}. Suivez mon trajet : ${m['suivi_url']}';
    try {
      final r = await SharePlus.instance.share(ShareParams(text: texte, mailToFallbackEnabled: false, downloadFallbackEnabled: false));
      if (r.status != ShareResultStatus.unavailable) return;
    } catch (_) {/* pas de partage sur cet appareil : on copie */}
    await Clipboard.setData(ClipboardData(text: texte));
    if (mounted) dire(context, 'Lien copié. Collez-le dans WhatsApp ou un SMS.');
  }

  Future<void> _alerter() async {
    final assistance = c.session.assistance;
    if (await demander(context, titre: 'Vous êtes en danger ?', texte: 'L’assistance reçoit tout de suite votre position, la plaque et le numéro du chauffeur.', oui: 'Alerter maintenant', non: 'Non, tout va bien') == null) return;
    Position? p;
    try {
      p = await Geolocator.getLastKnownPosition();
    } catch (_) {/* sans position, l'alerte part quand même */}
    await c.api.poster('/missions/${m['id']}/sos', {'point': p == null ? null : {'lat': p.latitude, 'lon': p.longitude}});
    if (!mounted) return;
    dire(context, 'Alerte envoyée.');
    if (assistance != null) await appeler(context, assistance);
  }

  @override
  Widget build(BuildContext context) {
    final (titre, texte) = _titre;
    final t = textes(context), assistance = c.session.assistance, suivi = const {'acceptee', 'sur_place', 'en_route'}.contains(etat);
    final code = (m['code_depart'] ?? m['code_remise']) as String?;
    return ListView(padding: EdgeInsets.zero, children: [
      ColoredBox(color: Teintes.mangue, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(20, 6, 20, 6), child: Semantics(liveRegion: true, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(titre, style: t.headlineLarge), const SizedBox(height: 6), Text(texte, style: t.bodyLarge)]))),
        if (!const {'annulee', 'litige'}.contains(etat)) Voie(avance: _avance, roule: const {'recherche', 'acceptee', 'en_route'}.contains(etat)) else const SizedBox(height: 18),
      ])),
      if (suivi) CarteCourse(depart: m['depart_point'] as Json, arrivee: m['arrivee_point'] as Json, taxi: ch?['point'] as Json?),
      Padding(padding: const EdgeInsets.fromLTRB(20, 18, 20, 28), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (etat == 'payee') _Note(courses: c) else if (etat == 'annulee' || etat == 'litige') Bouton('Commander un autre taxi', faire: () async => c.fermer()),
        if (etat == 'sans_chauffeur') ...[Bouton('Relancer la recherche', faire: () => c.agir('relancer')), if (assistance != null) ...[const SizedBox(height: 10), Bouton('Appeler l’assistance', genre: Genre.clair, icone: Icons.call, faire: () => appeler(context, assistance))]],
        if (ch != null && !const {'payee', 'annulee'}.contains(etat)) _Taxi(ch!),
        if (code != null) _Code(code, remise: m['code_remise'] != null),
        if (ch?['telephone'] != null) ...[
          const SizedBox(height: 16), Bouton('Appeler ${(ch!['nom'] as String).split(' ').first}', genre: Genre.noir, icone: Icons.call, faire: () => appeler(context, ch!['telephone'] as String)),
          if (m['suivi_url'] != null) ...[const SizedBox(height: 10), Bouton('Partager mon trajet', genre: Genre.clair, icone: Icons.share, faire: _partager)],
        ],
        const SizedBox(height: 14), const Divider(),
        Ligne('Départ', m['depart_nom'] as String, detail: m['depart_repere'] as String), Ligne('Arrivée', m['arrivee_nom'] as String),
        if (colis) Ligne('Colis', m['contenu'] as String, detail: 'Pour ${m['destinataire_nom']}'),
        Ligne('Prix', francs(m['prix'] as num), detail: '${nomsPaiement[m['mode_paiement']]}, à l’arrivée'), Ligne('Course', 'n° ${m['numero']}'),
        if (c.enCours && ch != null) Padding(padding: const EdgeInsets.only(top: 10), child: Bouton('SOS, je me sens en danger', genre: Genre.rouge, faire: _alerter)),
        if (const {'recherche', 'sans_chauffeur', 'acceptee', 'sur_place'}.contains(etat)) Padding(padding: const EdgeInsets.only(top: 6), child: TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 52), foregroundColor: Teintes.laterite, textStyle: t.labelLarge), onPressed: () async { try { await _annuler(); } on Refus catch (e) { if (context.mounted) dire(context, e.message, mal: true); } }, child: const Text('Annuler la course'))),
      ])),
    ]);
  }
}

class _Taxi extends StatelessWidget {
  const _Taxi(this.ch);
  final Json ch;
  @override
  Widget build(BuildContext context) {
    final note = ch['note'] as num?, n = ch['courses'] as num, municipal = ch['numero_municipal'] as String? ?? '';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Wrap(spacing: 14, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [Plaque(ch['plaque'] as String), Text('${ch['modele']}, ${ch['couleur']}', style: textes(context).titleMedium)]),
      const SizedBox(height: 10), Text(ch['nom'] as String, style: textes(context).titleLarge),
      Text([if (note != null) 'Noté ${note.toString().replaceAll('.', ',')} sur 5', n == 0 ? 'Première course' : n == 1 ? '1 course' : '$n courses', if (municipal.isNotEmpty) 'taxi n° $municipal'].join(', ')),
    ]);
  }
}

class _Code extends StatelessWidget {
  const _Code(this.code, {required this.remise});
  final String code;
  final bool remise;
  @override
  Widget build(BuildContext context) => Semantics(label: 'Code ${code.split('').join(' ')}', child: Container(margin: const EdgeInsets.only(top: 16), padding: const EdgeInsets.fromLTRB(18, 14, 18, 14), decoration: BoxDecoration(color: Teintes.pale, borderRadius: BorderRadius.circular(16)), child: Row(children: [
    Expanded(child: Text(remise ? 'Code de remise, envoyé au destinataire' : 'Votre code, à dire au chauffeur une fois à bord', style: const TextStyle(fontWeight: FontWeight.w600))), const SizedBox(width: 14),
    ExcludeSemantics(child: Text(code, style: const TextStyle(fontSize: 36, height: 1.1, fontWeight: FontWeight.w700, letterSpacing: 4))),
  ])));
}

class _Note extends StatefulWidget {
  const _Note({required this.courses});
  final Courses courses;
  @override
  State<_Note> createState() => _NoteState();
}

class _NoteState extends State<_Note> {
  final _mot = TextEditingController();
  int _n = 0;
  @override
  void dispose() {
    _mot.dispose();
    super.dispose();
  }
  @override
  Widget build(BuildContext context) {
    final c = widget.courses, m = c.mission!;
    if (m['note'] != null) return Bouton('Terminer', faire: () async => c.fermer());
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Comment était la course avec ${(m['chauffeur']['nom'] as String).split(' ').first} ?', style: textes(context).titleLarge),
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [for (var i = 1; i <= 5; i++) IconButton(tooltip: i == 1 ? '1 étoile' : '$i étoiles', iconSize: 44, isSelected: i <= _n, color: i <= _n ? Teintes.mangueFoncee : const Color(0xffb9ae97), icon: Icon(i <= _n ? Icons.star : Icons.star_border), onPressed: () => setState(() => _n = i))]),
      if (_n > 0) ...[
        if (_n < 4) Padding(padding: const EdgeInsets.only(top: 8), child: TextField(controller: _mot, maxLength: 500, maxLines: 3, minLines: 1, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(labelText: 'Que s’est-il passé ?', counterText: ''))),
        const SizedBox(height: 12), Bouton('Envoyer la note', faire: () async { await c.agir('noter', {'note': _n, 'commentaire': _mot.text}); c.fermer(); if (context.mounted) dire(context, 'Merci pour votre note.'); }),
      ],
      const SizedBox(height: 6), TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 48), foregroundColor: Teintes.encre), onPressed: c.fermer, child: const Text('Plus tard')),
    ]);
  }
}
