import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import 'api.dart';
import 'session.dart';
import 'style.dart';

/// Attend la configuration, puis la connexion, puis le nom ; montre enfin l'application.
class Porte extends StatelessWidget {
  const Porte({super.key, required this.accroche, required this.enfant, this.demanderNom = true});
  final String accroche;
  final Widget enfant;
  final bool demanderNom;
  @override
  Widget build(BuildContext context) {
    final s = Portee.de(context);
    if (s.panne != null) return Scaffold(body: Annonce(titre: 'Impossible de joindre $nomMarque', texte: s.panne!.message, bouton: 'Réessayer', faire: s.demarrer));
    if (!s.prete) return const Scaffold(backgroundColor: Teintes.mangue, body: Center(child: Marque(taille: 38)));
    if (!s.connectee) return EcranConnexion(accroche: accroche);
    if (demanderNom && (s.moi!['nom'] as String).isEmpty) return const _EcranNom();
    return enfant;
  }
}

class EcranConnexion extends StatefulWidget {
  const EcranConnexion({super.key, required this.accroche});
  final String accroche;
  @override
  State<EcranConnexion> createState() => _EcranConnexionState();
}

class _EcranConnexionState extends State<EcranConnexion> {
  final _tel = TextEditingController(), _code = TextEditingController();
  bool _envoye = false;
  String? _demo, _faute;
  int _attente = 0;
  Timer? _t;

  @override
  void dispose() {
    _t?.cancel();
    _tel.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _tenter(Future<void> Function() f) async {
    setState(() => _faute = null);
    try {
      await f();
    } on Refus catch (e) {
      if (mounted) setState(() => _faute = e.message);
    }
  }

  Future<void> _demander() => _tenter(() async {
    final s = Portee.de(context), r = await s.api.poster('/auth/code', {'telephone': _tel.text, 'application': s.application}) as Json;
    if (!mounted) return;
    setState(() {
      _envoye = true;
      _demo = r['code_demo'] as String?;
      _attente = r['attente_s'] as int;
      _code.clear();
    });
    _t?.cancel();
    _t = Timer.periodic(const Duration(seconds: 1), (t) {
      if (_attente <= 1) t.cancel();
      setState(() => _attente--);
    });
  });

  Future<void> _verifier() => _tenter(() async {
    final s = Portee.de(context), r = await s.api.poster('/auth/verifier', {'telephone': _tel.text, 'application': s.application, 'code': _code.text}) as Json;
    await s.entrer(r['jeton'] as String);
  });

  @override
  Widget build(BuildContext context) => Scaffold(body: ListView(padding: EdgeInsets.zero, children: [
    ColoredBox(color: Teintes.mangue, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(padding: EdgeInsets.fromLTRB(24, 48 + MediaQuery.paddingOf(context).top, 24, 24), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [const Marque(taille: 36), const SizedBox(height: 10), Text(widget.accroche, style: textes(context).bodyLarge)])),
      const Voie(avance: .28),
    ])),
    Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 488), child: Padding(padding: const EdgeInsets.fromLTRB(24, 26, 24, 28), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: _envoye ? _partieCode(context) : _partieNumero(context))))),
  ]));

  /// Un élément à part pour les lecteurs d'écran : sinon le titre est fondu dans l'étiquette du champ qui suit.
  Widget _titre(BuildContext c, String t) => Semantics(container: true, header: true, child: Text(t, style: textes(c).titleLarge));

  List<Widget> _partieNumero(BuildContext c) => [
    _titre(c, 'Votre numéro'), const SizedBox(height: 14),
    TextField(controller: _tel, keyboardType: TextInputType.phone, autofillHints: const [AutofillHints.telephoneNumber], style: textes(c).titleLarge, decoration: InputDecoration(labelText: 'Téléphone', hintText: '06 400 00 00', helperText: 'Vous recevrez un code par WhatsApp ou par SMS.', errorText: _faute), onSubmitted: (_) => _demander()),
    const SizedBox(height: 18), Bouton('Recevoir le code', faire: _demander),
  ];

  List<Widget> _partieCode(BuildContext c) => [
    _titre(c, 'Entrez le code reçu'), const SizedBox(height: 4), Semantics(container: true, child: Text('Envoyé au ${_tel.text}')),
    if (_demo != null) Padding(padding: const EdgeInsets.only(top: 6), child: Semantics(container: true, child: Text('Démonstration : le code est $_demo', style: const TextStyle(color: Teintes.bleu, fontWeight: FontWeight.w600)))),
    const SizedBox(height: 14),
    TextField(controller: _code, autofocus: true, keyboardType: TextInputType.number, autofillHints: const [AutofillHints.oneTimeCode], maxLength: 6, inputFormatters: [FilteringTextInputFormatter.digitsOnly], style: textes(c).headlineMedium!.copyWith(letterSpacing: 6), decoration: InputDecoration(labelText: 'Code à 6 chiffres', counterText: '', errorText: _faute), onSubmitted: (_) => _verifier()),
    const SizedBox(height: 18), Bouton('Entrer', faire: _verifier), const SizedBox(height: 6),
    TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 50), foregroundColor: Teintes.encre), onPressed: _attente > 0 ? null : _demander, child: Text(_attente > 0 ? 'Renvoyer le code dans $_attente s' : 'Renvoyer le code')),
    TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 50), foregroundColor: Teintes.encre), onPressed: () => setState(() { _envoye = false; _faute = null; }), child: const Text('Changer de numéro')),
  ];
}

class _EcranNom extends StatefulWidget {
  const _EcranNom();
  @override
  State<_EcranNom> createState() => _EcranNomState();
}

class _EcranNomState extends State<_EcranNom> {
  final _nom = TextEditingController();
  @override
  void dispose() {
    _nom.dispose();
    super.dispose();
  }
  @override
  Widget build(BuildContext context) => Scaffold(body: SafeArea(child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(24, 48, 24, 24), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Text('Comment vous appelez-vous ?', style: textes(context).headlineMedium), const SizedBox(height: 8), const Text('Le chauffeur demandera ce nom en arrivant.'), const SizedBox(height: 20),
    TextField(controller: _nom, autofocus: true, textCapitalization: TextCapitalization.words, autofillHints: const [AutofillHints.name], style: textes(context).titleLarge, decoration: const InputDecoration(labelText: 'Votre nom')),
    const SizedBox(height: 18), Bouton('Continuer', faire: () => Portee.de(context).nommer(_nom.text)),
  ]))));
}
