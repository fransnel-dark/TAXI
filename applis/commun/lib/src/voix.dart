import 'package:audioplayers/audioplayers.dart';
import 'package:material_ui/material_ui.dart';

import 'session.dart';
import 'style.dart';

/// Écoute le message vocal laissé par le passager.
class BoutonEcouter extends StatefulWidget {
  const BoutonEcouter(this.fichier, {super.key});
  final String fichier;
  @override
  State<BoutonEcouter> createState() => _BoutonEcouterState();
}

class _BoutonEcouterState extends State<BoutonEcouter> {
  final _lecteur = AudioPlayer();
  @override
  void dispose() {
    _lecteur.dispose();
    super.dispose();
  }
  @override
  Widget build(BuildContext context) => Bouton('Écouter le message vocal', genre: Genre.clair, icone: Icons.volume_up, faire: () async => _lecteur.play(BytesSource(await Portee.de(context).api.fichier(widget.fichier))));
}
