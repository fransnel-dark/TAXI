import 'dart:async';

import 'package:commun/commun.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import 'poste.dart';

/// La course en cours, une étape à la fois, un seul gros bouton par étape.
class EcranMission extends StatefulWidget {
  const EcranMission({super.key, required this.poste});
  final Poste poste;
  @override
  State<EcranMission> createState() => _EcranMissionState();
}

class _EcranMissionState extends State<EcranMission> {
  final _code = TextEditingController();
  late final Timer _t = Timer.periodic(const Duration(seconds: 15), (_) => setState(() {}));
  Poste get p => widget.poste;
  Json get m => p.mission!;
  String get etat => m['etat'] as String;

  @override
  void initState() {
    super.initState();
    _t.isActive;
    WakelockPlus.enable().ignore();
  }
  @override
  void dispose() {
    _t.cancel();
    _code.dispose();
    WakelockPlus.disable().ignore();
    super.dispose();
  }

  Future<void> _geste(String g, [Json corps = const {}]) async {
    await p.agir('missions/${m['id']}/$g', corps);
    _code.clear();
    HapticFeedback.mediumImpact();
  }

  Future<void> _itineraire(Json point, String nom) async {
    final c = '${point['lat']},${point['lon']}';
    final carte = Uri.parse('geo:0,0?q=$c(${Uri.encodeComponent(nom)})'), web = Uri.parse('https://www.google.com/maps/dir/?api=1&destination=$c');
    final ok = !kIsWeb && await launchUrl(carte, mode: LaunchMode.externalApplication).catchError((_) => false);
    if (!ok) await launchUrl(web, mode: LaunchMode.externalApplication);
  }

  Future<void> _alerter() async {
    final assistance = p.session.assistance;
    if (await demander(context, titre: 'Vous êtes en danger ?', texte: 'L’assistance reçoit tout de suite votre position et le numéro du passager.', oui: 'Alerter maintenant', non: 'Non, tout va bien') == null) return;
    Position? pos;
    try {
      pos = await Geolocator.getLastKnownPosition();
    } catch (_) {/* sans position, l'alerte part quand même */}
    await p.api.poster('/chauffeur/missions/${m['id']}/sos', {'point': pos == null ? null : {'lat': pos.latitude, 'lon': pos.longitude}});
    if (!mounted) return;
    dire(context, 'Alerte envoyée.');
    if (assistance != null) await appeler(context, assistance);
  }

  Future<void> _rendre() async {
    final motif = await demander(context, titre: 'Rendre la course ?', texte: 'Nous cherchons un autre chauffeur pour ce client.', oui: '', non: 'Garder la course', motifs: const ['Panne de voiture', 'Trop de circulation', 'Client injoignable', 'Autre raison']);
    if (motif != null) await _geste('rendre', {'motif': motif});
  }

  Future<void> _nonPaye() async {
    final motif = await demander(context, titre: 'Le client n’a pas payé ?', texte: 'L’assistance reprend la course et vous rappelle. Votre commission n’est pas prise en attendant.', oui: '', motifs: const ['Il refuse de payer', 'Il n’a pas assez', 'Le Mobile Money n’est pas arrivé']);
    if (motif != null) await _geste('litige', {'motif': motif});
  }

  Widget _discret(String texte, Future<void> Function() f) => TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 52), foregroundColor: Teintes.laterite, textStyle: textes(context).labelLarge), onPressed: () async { try { await f(); } on Refus catch (e) { if (mounted) dire(context, e.message, mal: true); } }, child: Text(texte));

  Widget _champCode(String nom, String aide) => Padding(padding: const EdgeInsets.only(bottom: 14), child: TextField(controller: _code, keyboardType: TextInputType.number, maxLength: 4, textAlign: TextAlign.center, inputFormatters: [FilteringTextInputFormatter.digitsOnly], style: textes(context).headlineLarge!.copyWith(letterSpacing: 12), decoration: InputDecoration(labelText: nom, helperText: aide, counterText: ''), onChanged: (_) => setState(() {})));

  @override
  Widget build(BuildContext context) {
    if (p.mission == null) return const SizedBox.shrink();
    final t = textes(context), colis = m['type'] == 'colis', nom = (m['passager_nom'] as String).isEmpty ? 'le client' : m['passager_nom'] as String, prix = francs(m['prix'] as num);
    final attente = m['sur_place_le'] == null ? 0 : DateTime.now().toUtc().difference(DateTime.parse(m['sur_place_le'] as String)).inMinutes, bloque = (m['code_essais'] as num) >= 5;
    final versArrivee = etat == 'en_route', complet = _code.text.length == 4;
    final (titre, texte) = switch (etat) {
      'acceptee' => (colis ? 'Allez chercher le colis' : 'Allez chercher $nom', ''),
      'sur_place' => (colis ? 'Prenez le colis' : 'Attendez $nom', attente < 1 ? 'Le client est prévenu que vous êtes là.' : 'Le client est prévenu. Vous attendez depuis $attente min.'),
      'en_route' => (colis ? 'Livrez le colis' : 'Conduisez $nom', ''),
      _ => ('Encaissez $prix', '${m['mode_paiement'] == 'especes' ? 'En espèces' : 'Par ${nomsPaiement[m['mode_paiement']]}'}. Ni plus, ni moins.'),
    };
    return ListView(padding: EdgeInsets.zero, children: [
      ColoredBox(color: Teintes.mangue, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(20, 6, 20, 4), child: Semantics(liveRegion: true, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(titre, style: t.headlineLarge), if (texte.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(texte, style: t.bodyLarge))]))),
        Voie(avance: switch (etat) { 'acceptee' => .12, 'sur_place' => .36, 'en_route' => .66, _ => 1 }, roule: etat == 'acceptee' || etat == 'en_route'),
      ])),
      if (etat != 'arrivee') CarteCourse(depart: m['depart_point'] as Json, arrivee: m['arrivee_point'] as Json),
      Padding(padding: const EdgeInsets.fromLTRB(20, 18, 20, 28), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (etat != 'arrivee') ...[
          Text(versArrivee ? m['arrivee_nom'] as String : m['depart_nom'] as String, style: t.headlineMedium),
          if (!versArrivee && (m['depart_repere'] as String).isNotEmpty) Text(m['depart_repere'] as String, style: t.bodyLarge),
          if (!versArrivee && m['voix_id'] != null) Padding(padding: const EdgeInsets.only(top: 12), child: BoutonEcouter(m['voix_id'] as String)),
          const SizedBox(height: 16),
        ],
        if (etat == 'acceptee') Bouton('Je suis au point de départ', faire: () => _geste('sur-place')),
        if (etat == 'sur_place' && bloque) const Text('Trop de codes faux. L’opérateur est prévenu et va vous appeler.', style: TextStyle(color: Teintes.laterite, fontWeight: FontWeight.w600)),
        if (etat == 'sur_place' && !bloque) ...[_champCode('Code du client', colis ? 'Demandez les 4 chiffres à la personne qui remet le colis.' : 'Demandez les 4 chiffres quand le client est à bord.'), Bouton(colis ? 'Partir avec le colis' : 'Démarrer la course', faire: complet ? () => _geste('demarrer', {'code': _code.text}) : null)],
        if (etat == 'en_route' && colis) _champCode('Code de remise', '${m['destinataire_nom']} l’a reçu par message.'),
        if (etat == 'en_route') Bouton(colis ? 'Colis remis' : 'Nous y sommes', faire: colis && !complet ? null : () => _geste('arriver', {if (colis) 'code': _code.text})),
        if (etat == 'arrivee') ...[Bouton('J’ai reçu l’argent', faire: () async { final net = (m['prix'] as num) - (m['commission'] as num); await _geste('payee'); if (context.mounted) dire(context, 'Course terminée. ${francs(net)} pour vous.'); }), const SizedBox(height: 6), _discret('Le client n’a pas payé', _nonPaye)],
        if (etat == 'acceptee' || etat == 'en_route') ...[const SizedBox(height: 10), Bouton('Ouvrir l’itinéraire', genre: Genre.clair, icone: Icons.navigation_outlined, faire: () => _itineraire((versArrivee ? m['arrivee_point'] : m['depart_point']) as Json, (versArrivee ? m['arrivee_nom'] : m['depart_nom']) as String))],
        if (m['passager_telephone'] != null && etat != 'arrivee') ...[const SizedBox(height: 10), Bouton('Appeler $nom', genre: Genre.noir, icone: Icons.call, faire: () => appeler(context, m['passager_telephone'] as String))],
        if (colis && versArrivee) ...[const SizedBox(height: 10), Bouton('Appeler ${m['destinataire_nom']}', genre: Genre.clair, icone: Icons.call, faire: () => appeler(context, m['destinataire_telephone'] as String))],
        const SizedBox(height: 14), const Divider(),
        if (!versArrivee) Ligne('Arrivée', m['arrivee_nom'] as String),
        if (colis) Ligne('Colis', m['contenu'] as String, detail: 'Pour ${m['destinataire_nom']}'),
        Ligne('Prix', prix, detail: '${francs((m['prix'] as num) - (m['commission'] as num))} pour vous, payé ${enPaiement(m['mode_paiement'])}'), Ligne('Course', 'n° ${m['numero']}'),
        const SizedBox(height: 10), Bouton('SOS, je me sens en danger', genre: Genre.rouge, faire: _alerter), const SizedBox(height: 4),
        if (etat == 'sur_place') _discret('Le client ne vient pas', () => _geste('absent')),
        if (etat == 'acceptee' || etat == 'sur_place') _discret('Je ne peux plus faire cette course', _rendre),
      ])),
    ]);
  }
}
