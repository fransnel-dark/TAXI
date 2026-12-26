import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

/// Nom affiché partout. Le changer ici suffit.
const nomMarque = 'Nazoya';

/// Adresse du serveur : `flutter build apk --dart-define=URL_SERVEUR=https://…`
/// Sur le web, c'est l'adresse de la page. En mise au point, celle de l'ordinateur vu de l'émulateur.
/// Vide dans un APK construit sans adresse : l'appli la demande alors (voir serveur_essai.dart).
String get urlServeur {
  const u = String.fromEnvironment('URL_SERVEUR');
  if (u.isNotEmpty) return u;
  return kIsWeb ? Uri.base.origin : kDebugMode ? 'http://10.0.2.2:3000' : '';
}

/// Vrai quand essais/android.py pilote l'APK optimisé : l'arbre d'accessibilité est construit d'office, et le journal parle.
const enEssai = kDebugMode || bool.fromEnvironment('ESSAI_AUTO');

/// Erreur prévue. Le message vient du serveur et s'affiche tel quel.
class Refus implements Exception {
  const Refus(this.code, this.message, [this.statut = 0]);
  final String code, message;
  final int statut;
  bool get reseau => code == 'reseau';
  @override
  String toString() => message;
}

typedef Json = Map<String, dynamic>;

class Api {
  Api({http.Client? client, String? base}) : _http = client ?? http.Client(), base = base ?? urlServeur;
  final http.Client _http;
  String base;
  String? jeton;
  void Function()? surExpiration, surCoupure;

  Map<String, String> get _entetes => {if (jeton != null) 'authorization': 'Bearer $jeton'};

  Future<http.Response> _envoyer(String methode, String chemin, {Object? corps, Uint8List? octets, int secondes = 15}) async {
    final r = http.Request(methode, Uri.parse('$base/api$chemin'))..headers.addAll(_entetes);
    if (octets != null) {
      r.headers['content-type'] = 'application/octet-stream';
      r.bodyBytes = octets;
    } else if (corps != null) {
      r.headers['content-type'] = 'application/json';
      r.body = jsonEncode(corps);
    }
    http.Response rep;
    try {
      rep = await http.Response.fromStream(await _http.send(r).timeout(Duration(seconds: secondes)));
    } catch (_) {
      surCoupure?.call();
      throw const Refus('reseau', 'Pas de réseau. Vérifiez votre connexion puis réessayez.');
    }
    if (rep.statusCode < 300) return rep;
    var code = 'interne', message = 'Un problème est survenu. Réessayez dans un instant.';
    try {
      final j = jsonDecode(utf8.decode(rep.bodyBytes)) as Json;
      code = j['code'] as String;
      message = j['message'] as String;
    } catch (_) {}
    if (rep.statusCode == 401 && jeton != null) surExpiration?.call();
    throw Refus(code, message, rep.statusCode);
  }

  Future<dynamic> _json(Future<http.Response> r) async => jsonDecode(utf8.decode((await r).bodyBytes));

  Future<dynamic> lire(String chemin) => _json(_envoyer('GET', chemin));
  Future<dynamic> poster(String chemin, [Object? corps]) => _json(_envoyer('POST', chemin, corps: corps ?? const <String, Object>{}));
  Future<dynamic> remplacer(String chemin, Object corps) => _json(_envoyer('PUT', chemin, corps: corps));
  Future<dynamic> modifier(String chemin, Object corps) => _json(_envoyer('PATCH', chemin, corps: corps));
  Future<dynamic> supprimer(String chemin) => _json(_envoyer('DELETE', chemin));
  Future<dynamic> envoyerFichier(String chemin, Uint8List octets) => _json(_envoyer('POST', chemin, octets: octets, secondes: 90));
  Future<Uint8List> fichier(String id) async => (await _envoyer('GET', '/fichiers/$id', secondes: 40)).bodyBytes;
}
