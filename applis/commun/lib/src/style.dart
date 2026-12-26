import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
import 'formats.dart';

abstract final class Teintes {
  static const mangue = Color(0xffffb814), mangueFoncee = Color(0xffe79c00), pale = Color(0xfffff1cf), bitume = Color(0xff26231e), encre = Color(0xff1c1a16);
  static const doux = Color(0xff5d564a), trait = Color(0xffe6dfd0), creux = Color(0xfff7f4ec), laterite = Color(0xffc23a1a), bleu = Color(0xff1c5bb8), bon = Color(0xff1f7a45);
}

const _texte = 'packages/commun/Lexend', _titre = 'packages/commun/Anybody';

ThemeData themeNazoya() {
  final couleurs = ColorScheme.fromSeed(seedColor: Teintes.mangue).copyWith(
    primary: Teintes.encre, onPrimary: Colors.white, secondary: Teintes.mangue, onSecondary: Teintes.encre, surface: Colors.white, onSurface: Teintes.encre, onSurfaceVariant: Teintes.doux, error: Teintes.laterite, outline: Color(0xffb9ae97), outlineVariant: Teintes.trait);
  final bord = OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xffcbc1ac), width: 1.5));
  return ThemeData(
    useMaterial3: true, colorScheme: couleurs, scaffoldBackgroundColor: Colors.white, fontFamily: _texte, visualDensity: VisualDensity.standard,
    textTheme: const TextTheme(
      headlineLarge: TextStyle(letterSpacing: 0, fontSize: 30, height: 1.15, fontWeight: FontWeight.w700), headlineMedium: TextStyle(letterSpacing: 0, fontSize: 25, height: 1.2, fontWeight: FontWeight.w700), titleLarge: TextStyle(letterSpacing: 0, fontSize: 20, height: 1.3, fontWeight: FontWeight.w600),
      titleMedium: TextStyle(letterSpacing: 0, fontSize: 17, height: 1.35, fontWeight: FontWeight.w600), bodyLarge: TextStyle(letterSpacing: 0, fontSize: 17, height: 1.45), bodyMedium: TextStyle(letterSpacing: 0, fontSize: 16, height: 1.45), bodySmall: TextStyle(letterSpacing: 0, fontSize: 14, height: 1.4, color: Teintes.doux), labelLarge: TextStyle(letterSpacing: 0, fontSize: 17, fontWeight: FontWeight.w600),
    ).apply(fontFamily: _texte, bodyColor: Teintes.encre, displayColor: Teintes.encre),
    appBarTheme: const AppBarTheme(backgroundColor: Colors.white, foregroundColor: Teintes.encre, elevation: 0, scrolledUnderElevation: 0, centerTitle: false, titleTextStyle: TextStyle(fontFamily: _texte, fontSize: 20, fontWeight: FontWeight.w600, color: Teintes.encre)),
    inputDecorationTheme: InputDecorationTheme(border: bord, enabledBorder: bord, focusedBorder: bord.copyWith(borderSide: const BorderSide(color: Teintes.encre, width: 2)), errorBorder: bord.copyWith(borderSide: const BorderSide(color: Teintes.laterite, width: 1.5)), contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15), helperMaxLines: 3, errorMaxLines: 3, helperStyle: const TextStyle(fontSize: 14, color: Teintes.doux)),
    dividerTheme: const DividerThemeData(color: Teintes.trait, space: 1), snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, backgroundColor: Teintes.encre, contentTextStyle: const TextStyle(fontFamily: _texte, fontSize: 16, color: Colors.white), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
    navigationBarTheme: NavigationBarThemeData(backgroundColor: Colors.white, indicatorColor: Teintes.mangue, labelTextStyle: WidgetStateProperty.all(const TextStyle(fontFamily: _texte, fontSize: 13, fontWeight: FontWeight.w600, color: Teintes.encre))),
  );
}

TextTheme textes(BuildContext c) => Theme.of(c).textTheme;

/// Le nom de la marque, écrit large comme sur une portière.
class Marque extends StatelessWidget {
  const Marque({super.key, this.taille = 24});
  final double taille;
  @override
  Widget build(BuildContext context) => Text(nomMarque, style: TextStyle(fontFamily: _titre, fontWeight: FontWeight.w800, fontSize: taille, height: 1.1, color: Teintes.encre));
}

enum Genre { mangue, noir, clair, rouge }

/// Grand bouton. S'éteint pendant l'action, pour qu'un réseau lent ne fasse pas appuyer deux fois ; affiche l'erreur s'il y en a une.
class Bouton extends StatefulWidget {
  const Bouton(this.texte, {super.key, required this.faire, this.genre = Genre.mangue, this.icone});
  final String texte;
  final Future<void> Function()? faire;
  final Genre genre;
  final IconData? icone;
  @override
  State<Bouton> createState() => _BoutonState();
}

class _BoutonState extends State<Bouton> {
  bool _occupe = false;
  Future<void> _appuyer() async {
    setState(() => _occupe = true);
    try {
      await widget.faire!();
    } on Refus catch (e) {
      if (mounted) dire(context, e.message, mal: true);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final (fond, texte) = switch (widget.genre) { Genre.mangue => (Teintes.mangue, Teintes.encre), Genre.noir => (Teintes.encre, Colors.white), Genre.clair => (Colors.white, Teintes.encre), Genre.rouge => (Teintes.laterite, Colors.white) };
    final style = FilledButton.styleFrom(backgroundColor: fond, foregroundColor: texte, disabledBackgroundColor: _occupe ? fond.withValues(alpha: .6) : const Color(0xffddd6c7), disabledForegroundColor: _occupe ? texte : Teintes.doux, minimumSize: const Size(64, 56), padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
      textStyle: textes(context).labelLarge, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(15), side: widget.genre == Genre.clair ? const BorderSide(color: Teintes.encre, width: 1.8) : BorderSide.none));
    final contenu = Text(widget.texte, textAlign: TextAlign.center);
    final agir = widget.faire == null || _occupe ? null : _appuyer;
    return widget.icone == null ? FilledButton(style: style, onPressed: agir, child: contenu) : FilledButton.icon(style: style, onPressed: agir, icon: Icon(widget.icone, size: 23), label: contenu);
  }
}

void dire(BuildContext c, String t, {bool mal = false}) => ScaffoldMessenger.of(c)
  ..hideCurrentSnackBar()
  ..showSnackBar(SnackBar(content: Text(t), backgroundColor: mal ? Teintes.laterite : Teintes.encre, duration: Duration(seconds: mal ? 6 : 3)));

/// Question avant une action qu'on ne peut pas reprendre. Rend le motif choisi, ou null si la personne renonce.
Future<String?> demander(BuildContext c, {required String titre, String? texte, required String oui, String non = 'Retour', List<String> motifs = const []}) => showModalBottomSheet<String>(
  context: c, isScrollControlled: true, backgroundColor: Colors.white, showDragHandle: true,
  builder: (c) => SafeArea(child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(20, 0, 20, 20), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
    Semantics(header: true, child: Text(titre, style: textes(c).headlineMedium)),
    if (texte != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(texte)),
    const SizedBox(height: 18),
    if (motifs.isEmpty) Bouton(oui, genre: Genre.noir, faire: () async => Navigator.pop(c, '')) else for (final m in motifs) Padding(padding: const EdgeInsets.only(bottom: 10), child: Bouton(m, genre: Genre.clair, faire: () async => Navigator.pop(c, m))),
    TextButton(style: TextButton.styleFrom(minimumSize: const Size(64, 50), foregroundColor: Teintes.encre), onPressed: () => Navigator.pop(c), child: Text(non)),
  ]))));

Future<void> appeler(BuildContext c, String numero) async {
  final ok = await launchUrl(Uri(scheme: 'tel', path: numero)).catchError((_) => false);
  if (!ok && c.mounted) {
    await Clipboard.setData(ClipboardData(text: numero));
    if (c.mounted) dire(c, 'Numéro copié : ${telephone(numero)}');
  }
}

/// La plaque, à comparer avec la voiture avant de monter.
class Plaque extends StatelessWidget {
  const Plaque(this.texte, {super.key, this.taille = 24});
  final String texte;
  final double taille;
  @override
  Widget build(BuildContext context) => Semantics(label: 'Plaque $texte', excludeSemantics: true, child: Container(padding: EdgeInsets.symmetric(horizontal: taille * .5, vertical: taille * .16), decoration: BoxDecoration(border: Border.all(width: 2.5, color: Teintes.encre), borderRadius: BorderRadius.circular(7)), child: Text(texte, style: TextStyle(fontSize: taille, fontWeight: FontWeight.w700, letterSpacing: .6))));
}

/// La route : fond de bitume, bande blanche, taxi. Dit où en est la course sans carte et sans données mobiles.
class Voie extends StatefulWidget {
  const Voie({super.key, required this.avance, this.roule = false});
  /// 0 au départ, 1 à l'arrivée.
  final double avance;
  final bool roule;
  @override
  State<Voie> createState() => _VoieState();
}

class _VoieState extends State<Voie> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400));
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _regler();
  }
  @override
  void didUpdateWidget(Voie o) {
    super.didUpdateWidget(o);
    _regler();
  }
  void _regler() {
    if (widget.roule && !MediaQuery.of(context).disableAnimations) {
      if (!_c.isAnimating) _c.repeat();
    } else {
      _c.stop();
    }
  }
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ExcludeSemantics(child: TweenAnimationBuilder<double>(tween: Tween(end: widget.avance.clamp(0, 1)), duration: const Duration(milliseconds: 900), curve: Curves.easeInOutCubic,
    builder: (_, a, _) => AnimatedBuilder(animation: _c, builder: (_, _) => CustomPaint(size: const Size(double.infinity, 96), painter: _PeintreRoute(a, _c.value)))));
}

class _PeintreRoute extends CustomPainter {
  _PeintreRoute(this.avance, this.t);
  final double avance, t;
  @override
  void paint(Canvas c, Size s) {
    final sol = s.height - 26;
    c.drawRect(Rect.fromLTRB(0, sol, s.width, s.height), Paint()..color = Teintes.bitume);
    final bande = Paint()..color = Colors.white..strokeWidth = 4;
    for (var x = -46.0 - t * 46; x < s.width; x += 46) {
      c.drawLine(Offset(x + 46, sol + 13), Offset(x + 70, sol + 13), bande);
    }
    dessinerTaxi(c, Offset(8 + (s.width - 130) * avance, sol + 7 - (t > 0 ? math.sin(t * math.pi * 4).abs() * 1.2 : 0)), 114);
  }
  @override
  bool shouldRepaint(_PeintreRoute o) => o.avance != avance || o.t != t;
}

/// Berline jaune de profil, roues posées sur `pied`.
void dessinerTaxi(Canvas c, Offset pied, double largeur) {
  final e = largeur / 120;
  c.save();
  c.translate(pied.dx, pied.dy - 50 * e);
  c.scale(e);
  final encre = Paint()..color = Teintes.encre, jaune = Paint()..color = Teintes.mangue, vitre = Paint()..color = const Color(0xffdcebf5), trait = Paint()..color = Teintes.encre..style = PaintingStyle.stroke..strokeWidth = 3..strokeJoin = StrokeJoin.round;
  final caisse = Path()..moveTo(4, 40)..lineTo(5, 27)..quadraticBezierTo(6, 23, 12, 22)..lineTo(30, 20)..lineTo(44, 7)..quadraticBezierTo(46, 5, 50, 5)..lineTo(76, 5)..quadraticBezierTo(80, 5, 83, 8)..lineTo(95, 20)..lineTo(109, 23)..quadraticBezierTo(115, 25, 116, 31)..lineTo(116, 40)..close();
  c.drawPath(caisse, jaune);
  c.drawPath(Path()..moveTo(37, 20)..lineTo(47, 10)..lineTo(60, 10)..lineTo(60, 20)..close(), vitre);
  c.drawPath(Path()..moveTo(65, 10)..lineTo(77, 10)..lineTo(87, 20)..lineTo(65, 20)..close(), vitre);
  c.drawPath(caisse, trait);
  c.drawRRect(RRect.fromLTRBR(52, -3, 74, 5, const Radius.circular(2)), Paint()..color = Colors.white);
  c.drawRRect(RRect.fromLTRBR(52, -3, 74, 5, const Radius.circular(2)), trait..strokeWidth = 2.4);
  c.drawRect(const Rect.fromLTRB(110, 27, 116, 32), Paint()..color = Colors.white);
  for (final x in [28.0, 92.0]) {
    c.drawCircle(Offset(x, 40), 10, encre);
    c.drawCircle(Offset(x, 40), 4, Paint()..color = const Color(0xffcfc7b8));
  }
  c.restore();
}

/// Écran de message : panne, vide, première ouverture.
class Annonce extends StatelessWidget {
  const Annonce({super.key, required this.titre, this.texte, this.bouton, this.faire});
  final String titre;
  final String? texte, bouton;
  final Future<void> Function()? faire;
  @override
  Widget build(BuildContext context) => Center(child: SingleChildScrollView(padding: const EdgeInsets.all(24), child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 420), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
    Text(titre, style: textes(context).headlineMedium), if (texte != null) ...[const SizedBox(height: 8), Text(texte!)], if (bouton != null) ...[const SizedBox(height: 20), Bouton(bouton!, faire: faire)],
  ]))));
}

/// Une ligne « intitulé, valeur » dans un récapitulatif.
class Ligne extends StatelessWidget {
  const Ligne(this.nom, this.valeur, {super.key, this.detail, this.fin});
  final String nom, valeur;
  final String? detail;
  final Widget? fin;
  @override
  Widget build(BuildContext context) => MergeSemantics(child: Padding(padding: const EdgeInsets.symmetric(vertical: 9), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
    SizedBox(width: 92, child: Text(nom, style: textes(context).bodySmall!.copyWith(height: 1.6))),
    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(valeur, style: const TextStyle(fontWeight: FontWeight.w600)), if (detail != null && detail!.isNotEmpty) Text(detail!)])),
    ?fin,
  ])));
}

/// Bandeau quand la liaison est coupée. On continue d'afficher le dernier état connu.
class BandeauReseau extends StatelessWidget {
  const BandeauReseau(this.connecte, {super.key});
  final ValueNotifier<bool> connecte;
  @override
  Widget build(BuildContext context) => ValueListenableBuilder(valueListenable: connecte, builder: (_, ok, _) => ok ? const SizedBox.shrink() : Semantics(liveRegion: true, child: Container(width: double.infinity, color: Teintes.pale, padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8), child: const Text('Réseau coupé. On réessaie tout seul…', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)))));
}
