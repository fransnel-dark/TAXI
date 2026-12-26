import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import 'api.dart';

/// Liaison permanente avec le serveur. Un message dit seulement « recharge » : en perdre un n'a pas de conséquence,
/// car l'état complet est redemandé à chaque reconnexion.
class Direct {
  Direct(this.api) {
    api.surCoupure = verifier;
  }
  final Api api;
  final connecte = ValueNotifier(false);
  final _evenements = StreamController<Json>.broadcast();
  Stream<Json> get evenements => _evenements.stream;

  WebSocketChannel? _canal;
  Timer? _reprise, _pouls, _attente;
  int _essais = 0;
  bool _voulu = false;

  void ouvrir() {
    _voulu = true;
    _reprise?.cancel();
    if (_canal != null || api.jeton == null) return;
    final c = _canal = WebSocketChannel.connect(Uri.parse('${api.base.replaceFirst('http', 'ws')}/temps-reel'));
    // Téléphone en veille ou réseau saturé : sans limite, une tentative peut rester en suspens plusieurs minutes.
    _attente = Timer(const Duration(seconds: 20), () => _abandonner(c));
    c.ready.then((_) { if (_canal == c) c.sink.add(jsonEncode({'type': 'bonjour', 'jeton': api.jeton})); }, onError: (_) => _perdu(c));
    c.stream.listen((m) {
      if (_canal != c) return;
      _attente?.cancel();
      _attente = null;
      final e = jsonDecode(m as String) as Json;
      if (e['type'] == 'pong') return;
      if (e['type'] == 'bienvenue') {
        _essais = 0;
        connecte.value = true;
        _pouls ??= Timer.periodic(const Duration(seconds: 20), (_) => verifier());
        _evenements.add(const {'type': 'reprise'});
      } else {
        _evenements.add(e);
      }
    }, onError: (_) => _perdu(c), onDone: () => _perdu(c));
  }

  /// Sur un réseau mobile, une liaison morte garde l'air ouverte : on demande une réponse, et sans elle on recommence.
  void verifier() {
    final c = _canal;
    if (c == null || !connecte.value || _attente != null) return;
    c.sink.add('{"type":"ping"}');
    _attente = Timer(const Duration(seconds: 5), () => _abandonner(c));
  }

  /// Quand l'appli revient à l'écran : vérifier la liaison, ou la refaire tout de suite au lieu d'attendre la prochaine tentative.
  void reveiller() {
    if (connecte.value) return verifier();
    if (!_voulu) return;
    if (_canal case final c?) _abandonner(c);
    _essais = 0;
    ouvrir();
  }

  void _abandonner(WebSocketChannel c) {
    _perdu(c);
    c.sink.close().ignore();
  }

  void _perdu(WebSocketChannel c) {
    if (_canal != c) return;
    _canal = null;
    _attente?.cancel();
    _attente = null;
    connecte.value = false;
    if (_voulu) _reprise = Timer(Duration(seconds: min(15, 1 << min(_essais++, 4))), ouvrir);
  }

  /// Rend faux si la liaison est coupée : l'appelant passe alors par une requête normale.
  bool envoyer(Json m) {
    if (!connecte.value || _canal == null) return false;
    _canal!.sink.add(jsonEncode(m));
    return true;
  }

  void fermer() {
    _voulu = false;
    _reprise?.cancel();
    _attente?.cancel();
    _attente = null;
    _pouls?.cancel();
    _pouls = null;
    final c = _canal;
    _canal = null;
    connecte.value = false;
    c?.sink.close();
  }
}
