import 'package:commun/commun.dart';

import 'accueil.dart';
import 'alerte.dart';
import 'poste.dart';

void main() {
  final session = Session('chauffeur');
  lancer(session: session, titre: 'Chauffeur', accroche: 'L’application des chauffeurs de taxi. Vous voyez ce que vous gagnez avant d’accepter.', demanderNom: false, accueil: () => Accueil(poste: Poste(session, alerte: AlerteTelephone())));
}
