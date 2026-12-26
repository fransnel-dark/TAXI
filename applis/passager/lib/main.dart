import 'package:commun/commun.dart';

import 'accueil.dart';
import 'courses.dart';

void main() {
  final session = Session('passager');
  lancer(session: session, titre: '', accroche: 'Un taxi officiel vient où vous êtes. Vous connaissez le prix avant de monter.', accueil: () => Accueil(courses: Courses(session)));
}
