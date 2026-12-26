import 'dart:async';

import 'package:commun/commun.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:share_plus/share_plus.dart' show XFile;

/// Enregistre une explication de 45 secondes au plus : souvent plus simple que d'écrire l'endroit.
class NoteVocale extends StatefulWidget {
  const NoteVocale({super.key, required this.voix, required this.change});
  final String? voix;
  final ValueChanged<String?> change;
  @override
  State<NoteVocale> createState() => _NoteVocaleState();
}

class _NoteVocaleState extends State<NoteVocale> {
  static const _limite = 45;
  AudioRecorder? _micro;
  Timer? _t;
  int? _s;

  @override
  void dispose() {
    _t?.cancel();
    _micro?.dispose();
    super.dispose();
  }

  Future<void> _commencer() async {
    try {
      final micro = _micro ??= AudioRecorder();
      if (!await micro.hasPermission()) throw const Refus('micro', 'Autorisez le micro dans les réglages du téléphone, ou écrivez l’endroit.');
      final chemin = kIsWeb ? '' : '${(await getTemporaryDirectory()).path}/note.m4a';
      await micro.start(RecordConfig(encoder: kIsWeb ? AudioEncoder.opus : AudioEncoder.aacLc, bitRate: 32000, sampleRate: kIsWeb ? 48000 : 22050, numChannels: 1), path: chemin);
    } on Refus {
      rethrow;
    } catch (_) {
      throw const Refus('micro', 'Le micro ne répond pas. Écrivez l’endroit à la place.');
    }
    setState(() => _s = 0);
    _t = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_s! + 1 >= _limite) {
        _finir().catchError((Object e) {
          if (mounted) dire(context, '$e', mal: true);
        });
      } else {
        setState(() => _s = _s! + 1);
      }
    });
  }

  Future<void> _finir() async {
    _t?.cancel();
    final api = Portee.de(context).api, chemin = await _micro!.stop();
    if (mounted) setState(() => _s = null);
    if (chemin == null) throw const Refus('micro', 'Rien n’a été enregistré. Réessayez.');
    final r = await api.envoyerFichier('/fichiers/voix', await XFile(chemin).readAsBytes()) as Json;
    if (mounted) widget.change(r['id'] as String);
  }

  @override
  Widget build(BuildContext context) {
    if (widget.voix != null) {
      return Row(children: [
        const Icon(Icons.check_circle, color: Teintes.bon), const SizedBox(width: 10), const Expanded(child: Text('Message vocal joint', style: TextStyle(fontWeight: FontWeight.w600))),
        TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 48), foregroundColor: Teintes.encre), onPressed: () => widget.change(null), child: const Text('Retirer')),
      ]);
    }
    return _s == null
      ? Bouton('Expliquer avec ma voix', genre: Genre.clair, icone: Icons.mic, faire: _commencer)
      : Bouton('Terminer (${_limite - _s!} s)', genre: Genre.rouge, icone: Icons.stop, faire: _finir);
  }
}
