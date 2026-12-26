import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'session.dart';
import 'style.dart';

/// Version d'essai : l'APK ne connaît pas son serveur. On demande l'adresse une fois, puis on la retient.
/// Un serveur gratuit s'endort : on lui laisse le temps de se réveiller. N'apparaît jamais si URL_SERVEUR est fixée.
class ServeurEssai extends StatefulWidget {
  const ServeurEssai({super.key, required this.session, required this.enfant, this.client});
  final Session session;
  final Widget enfant;
  final http.Client? client;

  /// « exemple.onrender.com », avec ou sans https:// et chemin. Nul si ce n'est pas une adresse.
  /// Un ordinateur du même Wi-Fi (192.168.1.20:8080) n'a pas de certificat : on lui parle en http.
  static String? lire(String saisie) {
    final u = Uri.tryParse('https://${saisie.trim().replaceFirst(RegExp(r'^https?://', caseSensitive: false), '')}');
    return u == null || !RegExp(r'^[a-z0-9-]+(\.[a-z0-9-]+)+$').hasMatch(u.host.toLowerCase()) ? null : '${RegExp(r'^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+$').hasMatch(u.host) ? 'http' : 'https'}://${u.host}${u.hasPort ? ':${u.port}' : ''}';
  }

  @override
  State<ServeurEssai> createState() => _ServeurEssaiState();
}

class _ServeurEssaiState extends State<ServeurEssai> {
  static const _cle = 'serveur-essai';
  final _adresse = TextEditingController();
  bool _pret = false, _attend = false;
  String? _faute;

  @override
  void initState() {
    super.initState();
    _reprendre();
  }
  @override
  void dispose() {
    _adresse.dispose();
    super.dispose();
  }

  Future<void> _reprendre() async {
    final connue = (await SharedPreferences.getInstance()).getString(_cle);
    if (!mounted || connue == null) return;
    _adresse.text = Uri.parse(connue).authority;
    await _joindre();
  }

  Future<void> _joindre() async {
    final u = ServeurEssai.lire(_adresse.text);
    if (u == null) return setState(() => _faute = 'Écrivez l’adresse reçue, par exemple essai.onrender.com');
    setState(() { _attend = true; _faute = null; });
    final client = widget.client ?? http.Client(), limite = DateTime.now().add(const Duration(seconds: 90));
    var trouve = false;
    while (!trouve && mounted && DateTime.now().isBefore(limite)) {
      try {
        trouve = (await client.get(Uri.parse('$u/api/sante')).timeout(const Duration(seconds: 60))).statusCode == 200;
      } catch (_) {/* endormi ou sans réseau : on insiste jusqu'à la limite */}
      if (!trouve) await Future<void>.delayed(const Duration(seconds: 3));
    }
    if (!mounted) return;
    if (!trouve) return setState(() { _attend = false; _faute = 'Ce serveur ne répond pas. Vérifiez l’adresse et votre connexion.'; });
    await (await SharedPreferences.getInstance()).setString(_cle, u);
    widget.session.api.base = u;
    if (!mounted) return;
    setState(() => _pret = true);
    await widget.session.demarrer();
  }

  @override
  Widget build(BuildContext context) => _pret ? widget.enfant : Scaffold(body: ListView(padding: EdgeInsets.zero, children: [
    ColoredBox(color: Teintes.mangue, child: Padding(padding: EdgeInsets.fromLTRB(24, 48 + MediaQuery.paddingOf(context).top, 24, 24), child: const Marque(taille: 36))),
    Padding(padding: const EdgeInsets.fromLTRB(24, 26, 24, 28), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Semantics(container: true, header: true, child: Text('Version d’essai', style: textes(context).titleLarge)), const SizedBox(height: 6),
      const Text('Écrivez l’adresse du serveur d’essai. L’appli la retient.'), const SizedBox(height: 16),
      TextField(controller: _adresse, enabled: !_attend, keyboardType: TextInputType.url, autocorrect: false, decoration: InputDecoration(labelText: 'Adresse du serveur', hintText: 'essai.onrender.com', errorText: _faute, errorMaxLines: 3), onSubmitted: (_) => _joindre()),
      const SizedBox(height: 18), Bouton('Continuer', faire: _attend ? null : _joindre),
      if (_attend) const Padding(padding: EdgeInsets.only(top: 14), child: Text('Le serveur d’essai se réveille. Cela peut prendre une minute.')),
    ])),
  ]));
}
