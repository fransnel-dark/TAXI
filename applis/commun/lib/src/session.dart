import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'direct.dart';

/// Qui est connecté, et avec quels réglages du serveur.
class Session extends ChangeNotifier {
  Session(this.application, {Api? api}) : api = api ?? Api() {
    direct = Direct(this.api);
    this.api.surExpiration = () => _oublier();
  }
  final String application;
  final Api api;
  late final Direct direct;
  bool prete = false;
  Refus? panne;
  Json config = const {};
  Json? moi;

  bool get connectee => moi != null;
  String get _cle => 'jeton-$application';
  String? get assistance => config['assistance'] as String?;

  Future<void> demarrer() async {
    panne = null;
    notifyListeners();
    final memoire = await SharedPreferences.getInstance();
    api.jeton ??= memoire.getString(_cle);
    try {
      config = await api.lire('/config') as Json;
      if (api.jeton != null) {
        try {
          moi = await api.lire('/moi') as Json;
          direct.ouvrir();
        } on Refus catch (e) {
          if (e.statut != 401) rethrow;
        }
      }
      prete = true;
    } on Refus catch (e) {
      panne = e;
    }
    notifyListeners();
  }

  Future<void> entrer(String jeton) async {
    api.jeton = jeton;
    moi = await api.lire('/moi') as Json;
    await (await SharedPreferences.getInstance()).setString(_cle, jeton);
    direct.ouvrir();
    notifyListeners();
  }

  Future<void> nommer(String nom) async {
    moi = await api.modifier('/moi', {'nom': nom}) as Json;
    notifyListeners();
  }

  Future<void> sortir() async {
    try {
      await api.poster('/auth/sortir');
    } on Refus catch (_) {/* sans réseau, on oublie quand même le jeton sur ce téléphone */}
    await _oublier();
  }

  Future<void> supprimerCompte() async {
    await api.supprimer('/moi');
    await _oublier();
  }

  Future<void> _oublier() async {
    direct.fermer();
    api.jeton = null;
    moi = null;
    await (await SharedPreferences.getInstance()).remove(_cle);
    notifyListeners();
  }
}

class Portee extends InheritedNotifier<Session> {
  const Portee({super.key, required Session session, required super.child}) : super(notifier: session);
  static Session de(BuildContext c) => c.dependOnInheritedWidgetOfExactType<Portee>()!.notifier!;
}
