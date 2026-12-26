import 'package:commun/commun.dart';
import 'package:material_ui/material_ui.dart';

import 'commande.dart';
import 'compte.dart';
import 'course.dart';
import 'courses.dart';

class Accueil extends StatelessWidget {
  const Accueil({super.key, required this.courses});
  final Courses courses;
  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: courses, builder: (context, _) => Scaffold(
    appBar: AppBar(title: const Marque(), backgroundColor: Teintes.mangue, actions: [
      IconButton(tooltip: 'Mon compte et mes courses', iconSize: 28, icon: const Icon(Icons.person_outline), onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => EcranCompte(courses: courses)))), const SizedBox(width: 8),
    ]),
    body: Column(children: [
      BandeauReseau(courses.session.direct.connecte),
      Expanded(child: !courses.lue ? const Center(child: CircularProgressIndicator(color: Teintes.encre)) : courses.mission == null ? EcranCommande(courses: courses) : EcranCourse(courses: courses)),
    ]),
  ));
}
