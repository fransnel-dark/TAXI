import 'package:flutter/foundation.dart';
import 'package:flutter/semantics.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'connexion.dart';
import 'serveur_essai.dart';
import 'session.dart';
import 'style.dart';

/// Lance une application : thème, session, porte d'entrée. [accueil] est construit une fois Flutter prêt.
void lancer({required Session session, required String titre, required String accroche, required Widget Function() accueil, bool demanderNom = true}) {
  WidgetsFlutterBinding.ensureInitialized();
  // Dans un navigateur, les lecteurs d'écran ne voient que l'arbre d'accessibilité. Les essais sur Android s'en servent aussi.
  if (kIsWeb || enEssai) SemanticsBinding.instance.ensureSemantics();
  runApp(Application(session: session, titre: titre, accroche: accroche, accueil: accueil(), demanderNom: demanderNom));
  if (session.api.base.isNotEmpty) session.demarrer();
}

class Application extends StatefulWidget {
  const Application({super.key, required this.session, required this.titre, required this.accroche, required this.accueil, this.demanderNom = true});
  final Session session;
  final String titre, accroche;
  final Widget accueil;
  final bool demanderNom;
  @override
  State<Application> createState() => _ApplicationState();
}

class _ApplicationState extends State<Application> {
  final _nav = GlobalKey<NavigatorState>();
  late bool _connectee = widget.session.connectee;

  late final bool _sansServeur = widget.session.api.base.isEmpty;
  late final Widget _porte = Porte(accroche: widget.accroche, demanderNom: widget.demanderNom, enfant: widget.accueil);

  @override
  void initState() {
    super.initState();
    widget.session.addListener(_suivre);
  }
  @override
  void dispose() {
    widget.session.removeListener(_suivre);
    super.dispose();
  }
  /// Session finie : on referme tout ce qui est ouvert par-dessus l'écran de connexion.
  void _suivre() {
    if (_connectee && !widget.session.connectee) _nav.currentState?.popUntil((r) => r.isFirst);
    _connectee = widget.session.connectee;
  }

  @override
  Widget build(BuildContext context) => Portee(session: widget.session, child: MaterialApp(
    navigatorKey: _nav, title: '$nomMarque ${widget.titre}'.trim(), theme: themeNazoya(), locale: const Locale('fr'), supportedLocales: const [Locale('fr')], localizationsDelegates: GlobalMaterialLocalizations.delegates, debugShowCheckedModeBanner: false,
    home: _sansServeur ? ServeurEssai(session: widget.session, enfant: _porte) : _porte));
}
