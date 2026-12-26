import 'package:commun/commun.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import 'poste.dart';

const _pieces = {'permis': 'Permis de conduire', 'carte_grise': 'Carte grise', 'assurance': 'Assurance', 'identite': 'Pièce d’identité', 'photo_vehicule': 'Photo de la voiture'};
const _datees = {'permis', 'assurance'};

/// Inscription : la voiture d'abord, puis les photos des documents, puis l'attente du bureau.
class EcranDossier extends StatefulWidget {
  const EcranDossier({super.key, required this.poste});
  final Poste poste;
  @override
  State<EcranDossier> createState() => _EcranDossierState();
}

class _EcranDossierState extends State<EcranDossier> {
  late final Json _e = widget.poste.etat!;
  late final _nom = TextEditingController(text: _e['nom'] as String?), _plaque = TextEditingController(text: _e['plaque'] as String?), _modele = TextEditingController(text: _e['modele'] as String?);
  late final _couleur = TextEditingController(text: _e['couleur'] as String?), _municipal = TextEditingController(text: _e['numero_municipal'] as String?);
  bool _modifier = false;

  @override
  void dispose() {
    for (final c in [_nom, _plaque, _modele, _couleur, _municipal]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _enregistrer() async {
    final villes = widget.poste.session.config['villes'] as List;
    await widget.poste.remplacer('dossier', {'nom': _nom.text, 'ville_id': villes.any((v) => v['id'] == widget.poste.etat!['ville_id']) ? widget.poste.etat!['ville_id'] : villes.first['id'], 'plaque': _plaque.text, 'modele': _modele.text, 'couleur': _couleur.text, 'numero_municipal': _municipal.text});
    if (mounted) setState(() => _modifier = false);
  }

  Widget _champ(TextEditingController c, String nom, {String? aide, String? exemple, TextCapitalization maj = TextCapitalization.sentences}) => Padding(padding: const EdgeInsets.only(bottom: 14), child: TextField(controller: c, textCapitalization: maj, decoration: InputDecoration(labelText: nom, helperText: aide, hintText: exemple)));

  @override
  Widget build(BuildContext context) {
    final e = widget.poste.etat!, t = textes(context), pieces = {for (final p in e['pieces'] as List) p['type'] as String: p as Json}, recues = pieces.values.where((p) => p['statut'] != 'refusee').length, assistance = widget.poste.session.assistance;
    if (e['statut'] == 'suspendu') {
      return Annonce(titre: 'Votre compte est suspendu', texte: (e['motif'] as String? ?? '').isEmpty ? 'Contactez le bureau pour en parler.' : e['motif'] as String, bouton: assistance == null ? null : 'Appeler le bureau', faire: assistance == null ? null : () => appeler(context, assistance));
    }
    if (e['plaque'] == null || _modifier) {
      return ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 28), children: [
        Text('Vous et votre taxi', style: t.headlineLarge), const SizedBox(height: 6), const Text('Le client verra votre nom, la voiture et la plaque.'), const SizedBox(height: 20),
        _champ(_nom, 'Nom et prénom', maj: TextCapitalization.words), _champ(_plaque, 'Plaque', exemple: '123 AB 5', maj: TextCapitalization.characters), _champ(_modele, 'Modèle', exemple: 'Toyota Corolla', maj: TextCapitalization.words), _champ(_couleur, 'Couleur', exemple: 'Bleu et blanc'), _champ(_municipal, 'Numéro de taxi', aide: 'Celui donné par la mairie, s’il existe.'),
        const SizedBox(height: 4), Bouton('Continuer', faire: _enregistrer),
      ]);
    }
    final envoye = e['statut'] == 'a_verifier';
    return ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 28), children: [
      Text(envoye ? 'Dossier envoyé' : 'Vos documents', style: t.headlineLarge), const SizedBox(height: 6),
      Text(envoye ? 'Le bureau vérifie vos documents. Cette page se met à jour toute seule dès que c’est fait.' : 'Prenez chaque document en photo, bien à plat et bien éclairé. $recues sur ${_pieces.length} envoyés.', style: t.bodyLarge), const SizedBox(height: 12),
      for (final p in _pieces.entries) _Piece(poste: widget.poste, type: p.key, nom: p.value, etat: pieces[p.key]),
      const SizedBox(height: 16), Wrap(spacing: 12, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [Plaque(e['plaque'] as String, taille: 18), Text('${e['modele']}, ${e['couleur']}'), TextButton(style: TextButton.styleFrom(foregroundColor: Teintes.encre, minimumSize: const Size(48, 48)), onPressed: () => setState(() => _modifier = true), child: const Text('Modifier'))]),
    ]);
  }
}

class _Piece extends StatelessWidget {
  const _Piece({required this.poste, required this.type, required this.nom, required this.etat});
  final Poste poste;
  final String type, nom;
  final Json? etat;

  Future<void> _prendre(BuildContext context) async {
    String? expire;
    if (_datees.contains(type)) {
      expire = await showModalBottomSheet<String>(context: context, isScrollControlled: true, backgroundColor: Colors.white, showDragHandle: true, builder: (_) => _Expiration(nom: nom));
      if (expire == null || !context.mounted) return;
    }
    final choix = await demander(context, titre: nom, oui: '', motifs: const ['Prendre une photo', 'Choisir une image déjà prise']);
    if (choix == null) return;
    final XFile? f;
    try {
      f = await ImagePicker().pickImage(source: choix == 'Prendre une photo' ? ImageSource.camera : ImageSource.gallery, maxWidth: 1800, maxHeight: 1800, imageQuality: 78);
    } on PlatformException {
      throw const Refus('photo', 'L’appareil photo n’est pas autorisé. Choisissez une image déjà prise ou changez les réglages du téléphone.');
    }
    if (f != null) await poste.piece(type, await f.readAsBytes(), expire);
  }

  @override
  Widget build(BuildContext context) {
    final statut = etat?['statut'];
    final (icone, couleur, texte) = switch (statut) { 'acceptee' => (Icons.check_circle, Teintes.bon, 'Accepté'), 'recue' => (Icons.schedule, Teintes.doux, 'Envoyé, en vérification'), 'refusee' => (Icons.error, Teintes.laterite, 'À refaire : ${etat!['motif']}'), _ => (Icons.radio_button_unchecked, Teintes.doux, 'À envoyer') };
    return Container(padding: const EdgeInsets.symmetric(vertical: 12), decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Teintes.trait))), child: Row(children: [
      Icon(icone, color: couleur), const SizedBox(width: 14), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(nom, style: const TextStyle(fontWeight: FontWeight.w600)), Text(texte, style: textes(context).bodySmall!.copyWith(color: couleur))])), const SizedBox(width: 10),
      if (statut != 'acceptee') SizedBox(width: 118, child: MergeSemantics(child: Semantics(label: nom, child: Bouton(statut == null ? 'Ajouter' : 'Refaire', genre: statut == 'recue' ? Genre.clair : Genre.mangue, faire: () => _prendre(context))))),
    ]));
  }
}

/// Date tapée en JJ/MM/AAAA : plus rapide qu'un calendrier pour une date dans plusieurs années.
class _Expiration extends StatefulWidget {
  const _Expiration({required this.nom});
  final String nom;
  @override
  State<_Expiration> createState() => _ExpirationState();
}

class _ExpirationState extends State<_Expiration> {
  final _c = TextEditingController();
  String? _faute;
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }
  void _valider() {
    final d = lireDate(_c.text);
    if (d == null) return setState(() => _faute = 'Écrivez la date comme sur le document, par exemple 31/12/2027.');
    if (d.isBefore(DateTime.now().subtract(const Duration(days: 1)))) return setState(() => _faute = 'Ce document est déjà expiré.');
    Navigator.pop(context, d.toIso8601String().substring(0, 10));
  }
  @override
  Widget build(BuildContext context) => SafeArea(child: Padding(padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Text('Jusqu’à quand est-il valable ?', style: textes(context).headlineMedium), const SizedBox(height: 14),
    TextField(controller: _c, autofocus: true, keyboardType: TextInputType.number, inputFormatters: [_Barres()], style: textes(context).titleLarge, decoration: InputDecoration(labelText: 'Date d’expiration', hintText: 'JJ/MM/AAAA', errorText: _faute), onSubmitted: (_) => _valider()),
    const SizedBox(height: 16), Bouton('Continuer', faire: () async => _valider()),
  ])));
}

/// Rend la date, ou null si elle n'existe pas (31/02, texte incomplet…).
DateTime? lireDate(String s) {
  final m = RegExp(r'^(\d\d)/(\d\d)/(\d{4})$').firstMatch(s);
  if (m == null) return null;
  final j = int.parse(m[1]!), mo = int.parse(m[2]!), a = int.parse(m[3]!), d = DateTime.utc(a, mo, j);
  return d.day == j && d.month == mo ? d : null;
}

class _Barres extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue a, TextEditingValue b) {
    var c = b.text.replaceAll(RegExp(r'\D'), '');
    if (c.length > 8) c = c.substring(0, 8);
    final s = [c.substring(0, c.length.clamp(0, 2)), if (c.length > 2) c.substring(2, c.length.clamp(2, 4)), if (c.length > 4) c.substring(4)].join('/');
    return TextEditingValue(text: s, selection: TextSelection.collapsed(offset: s.length));
  }
}
