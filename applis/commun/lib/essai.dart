/// Faux serveur pour les tests des deux applications.
library;

import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'commun.dart';

class FauxServeur {
  FauxServeur(this.reponses);
  /// `'GET /moi'` → un objet, un [Refus], ou une fonction qui reçoit le corps envoyé.
  final Map<String, Object?> reponses;
  final appels = <String>[];
  final corps = <String, dynamic>{};
  bool coupe = false;

  static const config = {'marque': 'Nazoya', 'demo': true, 'villes': [{'id': 'pnr', 'nom': 'Pointe-Noire', 'centre': {'lat': -4.78, 'lon': 11.86}}], 'carte_url': null, 'assistance': '+242060000000', 'mobile_money': true, 'recharge_minimum': 500, 'colis': false};

  Session session(String application) => Session(application, api: Api(base: 'http://essai', client: MockClient((r) async {
    if (coupe) throw http.ClientException('coupé');
    final cle = '${r.method} ${r.url.path.replaceFirst('/api', '')}';
    appels.add(cle);
    if (r.body.isNotEmpty) corps[cle] = jsonDecode(r.body);
    var v = reponses[cle] ?? (cle == 'GET /config' ? config : null);
    if (v is Function) v = v(corps[cle]);
    http.Response rendre(Object? o, int s) => http.Response.bytes(utf8.encode(jsonEncode(o)), s, headers: const {'content-type': 'application/json'});
    if (v is Refus) return rendre({'code': v.code, 'message': v.message}, v.statut == 0 ? 409 : v.statut);
    if (v == null) return rendre({'code': 'absent', 'message': 'Pas de réponse prévue pour $cle'}, 404);
    return rendre(v, 200);
  })));
}
