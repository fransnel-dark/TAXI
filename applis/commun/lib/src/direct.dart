import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import 'api.dart';

/// Liaison permanente avec le serveur. Un message dit seulement « recharge » : en perdre un n'a pas de conséquence,
/// car l'état complet est redemandé à chaque reconnexion.
class Direct {
  Direct(this.api);
  final Api api;
  final connecte = ValueNotifier(false);
  final _evenements = StreamController<Json>.broadcast();
  Stream<Json> get evenements => _evenements.stream;

  WebSocketChannel? _canal;
  Timer? _reprise;
  int _essais = 0;
  bool _voulu = false;

  void ouvrir() {
    _voulu = true;
    _reprise?.cancel();
    if (_canal != null || api.jeton == null) return;
    final c = _canal = WebSocketChannel.connect(Uri.parse('${api.base.replaceFirst('http', 'ws')}/temps-reel'));
    c.ready.then((_) => c.sink.add(jsonEncode({'type': 'bonjour', 'jeton': api.jeton})), onError: (_) => _perdu(c));
    c.stream.listen((m) {
      final e = jsonDecode(m as String) as Json;
      if (e['type'] == 'bienvenue') {
        _essais = 0;
        connecte.value = true;
        _evenements.add(const {'type': 'reprise'});
      } else {
        _evenements.add(e);
      }
    }, onError: (_) => _perdu(c), onDone: () => _perdu(c));
  }

  void _perdu(WebSocketChannel c) {
    if (_canal != c) return;
    _canal = null;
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
    final c = _canal;
    _canal = null;
    connecte.value = false;
    c?.sink.close();
  }
}
