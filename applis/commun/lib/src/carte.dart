import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';

import 'session.dart';
import 'style.dart';

/// Carte de la course, seulement si le serveur fournit un fond de carte. Sinon la route dessinée suffit.
class CarteCourse extends StatelessWidget {
  const CarteCourse({super.key, required this.depart, required this.arrivee, this.taxi, this.hauteur = 210});
  final Map<String, dynamic> depart, arrivee;
  final Map<String, dynamic>? taxi;
  final double hauteur;
  static LatLng _p(Map<String, dynamic> p) => LatLng((p['lat'] as num).toDouble(), (p['lon'] as num).toDouble());

  @override
  Widget build(BuildContext context) {
    final url = Portee.de(context).config['carte_url'] as String?;
    if (url == null) return const SizedBox.shrink();
    final points = [_p(depart), _p(arrivee), if (taxi != null) _p(taxi!)];
    return Semantics(label: 'Carte du trajet', child: ExcludeSemantics(child: SizedBox(height: hauteur, child: FlutterMap(options: MapOptions(initialCameraFit: CameraFit.coordinates(coordinates: points, padding: const EdgeInsets.all(44), maxZoom: 16), interactionOptions: const InteractionOptions(flags: InteractiveFlag.all & ~InteractiveFlag.rotate)), children: [
      TileLayer(urlTemplate: url, userAgentPackageName: 'cg.nazoya'),
      MarkerLayer(markers: [
        Marker(point: _p(depart), width: 20, height: 20, child: const _Rond(Teintes.bleu)), Marker(point: _p(arrivee), width: 20, height: 20, child: const _Rond(Teintes.encre)),
        if (taxi != null) Marker(point: _p(taxi!), width: 58, height: 34, child: CustomPaint(painter: _MiniTaxi())),
      ]),
      SimpleAttributionLayer(backgroundColor: const Color(0xddffffff), foregroundColor: Teintes.encre, builder: (_) => const Text('© OpenMapTiles © contributeurs OpenStreetMap', style: TextStyle(fontSize: 11))),
    ]))));
  }
}

class _Rond extends StatelessWidget {
  const _Rond(this.couleur);
  final Color couleur;
  @override
  Widget build(BuildContext context) => Container(decoration: BoxDecoration(color: couleur, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 3)));
}

class _MiniTaxi extends CustomPainter {
  @override
  void paint(Canvas c, Size s) => dessinerTaxi(c, Offset(0, s.height - 2), s.width);
  @override
  bool shouldRepaint(_) => false;
}
