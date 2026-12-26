import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'formats.dart';
import 'session.dart';
import 'style.dart';

class Lieu {
  const Lieu(this.nom, this.lat, this.lon);
  Lieu.repere(Json r) : nom = r['nom'] as String, lat = (r['point']['lat'] as num).toDouble(), lon = (r['point']['lon'] as num).toDouble();
  final String nom;
  final double lat, lon;
  Json get json => {'nom': nom, 'lat': lat, 'lon': lon};
}

const _icones = {'marche': Icons.storefront, 'rond_point': Icons.radio_button_checked, 'sante': Icons.local_hospital, 'ecole': Icons.school, 'administration': Icons.account_balance, 'station': Icons.local_gas_station, 'gare': Icons.directions_bus, 'aeroport': Icons.flight, 'stade': Icons.stadium, 'eglise': Icons.church, 'commerce': Icons.shopping_bag};

/// Recherche plein écran d'un repère. Rend le lieu choisi.
class EcranLieu extends StatefulWidget {
  const EcranLieu({super.key, required this.titre, this.ici, this.surPosition});
  final String titre;
  final Lieu? ici;
  /// Donne le point GPS quand la personne choisit « Ma position ».
  final Future<Lieu> Function()? surPosition;
  @override
  State<EcranLieu> createState() => _EcranLieuState();
}

class _EcranLieuState extends State<EcranLieu> {
  final _q = TextEditingController();
  Timer? _t;
  List<dynamic>? _l;
  Refus? _panne;
  int _tour = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_l == null) _chercher();
  }
  @override
  void dispose() {
    _t?.cancel();
    _q.dispose();
    super.dispose();
  }

  Future<void> _chercher() async {
    final n = ++_tour, api = Portee.de(context).api, ici = widget.ici;
    try {
      final l = await api.lire('/reperes?q=${Uri.encodeQueryComponent(_q.text.trim())}${ici == null ? '' : '&lat=${ici.lat}&lon=${ici.lon}'}') as List;
      if (mounted && n == _tour) setState(() { _l = l; _panne = null; });
    } on Refus catch (e) {
      if (mounted && n == _tour) setState(() => _panne = e);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: Text(widget.titre)), body: Column(children: [
    Padding(padding: const EdgeInsets.fromLTRB(20, 4, 20, 10), child: TextField(controller: _q, autofocus: true, textInputAction: TextInputAction.search, decoration: const InputDecoration(labelText: 'Marché, rond-point, quartier…', prefixIcon: Icon(Icons.search)), onChanged: (_) { _t?.cancel(); _t = Timer(const Duration(milliseconds: 250), _chercher); })),
    Expanded(child: ListView(children: [
      if (widget.surPosition != null) _Choix(icone: Icons.my_location, nom: 'Ma position', detail: 'Le chauffeur vient où vous êtes', faire: () async { final n = Navigator.of(context); n.pop(await widget.surPosition!()); }),
      if (_panne != null) Padding(padding: const EdgeInsets.all(20), child: Text(_panne!.message, style: const TextStyle(color: Teintes.laterite))),
      if (_l != null && _l!.isEmpty) const Padding(padding: EdgeInsets.all(20), child: Text('Aucun lieu à ce nom. Essayez un marché, une école ou un rond-point tout proche : vous préciserez ensuite l’endroit exact au chauffeur.')),
      for (final r in _l ?? const []) _Choix(icone: _icones[r['categorie']] ?? Icons.place, nom: r['nom'] as String, detail: r['distance_m'] != null && _q.text.isEmpty ? 'à ${distance(r['distance_m'] as num)}' : (r['quartier'] == null ? null : 'vers ${r['quartier']}'), faire: () async => Navigator.pop(context, Lieu.repere(r as Json))),
    ])),
  ]));
}

class _Choix extends StatefulWidget {
  const _Choix({required this.icone, required this.nom, this.detail, required this.faire});
  final IconData icone;
  final String nom;
  final String? detail;
  final Future<void> Function() faire;
  @override
  State<_Choix> createState() => _ChoixState();
}

class _ChoixState extends State<_Choix> {
  bool _occupe = false;
  @override
  Widget build(BuildContext context) => ListTile(minTileHeight: 62, contentPadding: const EdgeInsets.symmetric(horizontal: 22), leading: _occupe ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 3)) : Icon(widget.icone, color: Teintes.encre), title: Text(widget.nom, style: textes(context).titleMedium), subtitle: widget.detail == null ? null : Text(widget.detail!, style: textes(context).bodySmall),
    onTap: _occupe ? null : () async {
      setState(() => _occupe = true);
      try { await widget.faire(); } on Refus catch (e) { if (context.mounted) dire(context, e.message, mal: true); } finally { if (mounted) setState(() => _occupe = false); }
    });
}
