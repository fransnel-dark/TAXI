import 'package:geolocator/geolocator.dart';

import 'api.dart';

/// Demande l'accès à la position, avec un message clair si c'est refusé.
Future<void> autoriserPosition() async {
  if (!await Geolocator.isLocationServiceEnabled()) throw const Refus('position', 'La localisation est éteinte. Allumez-la dans les réglages du téléphone.');
  var p = await Geolocator.checkPermission();
  if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
  if (p == LocationPermission.deniedForever) throw const Refus('position', 'L’accès à la position est bloqué. Autorisez-le dans les réglages du téléphone, rubrique Applications.');
  if (p == LocationPermission.denied) throw const Refus('position', 'Sans votre position, choisissez un lieu dans la liste.');
}

Future<Position> maPosition() async {
  await autoriserPosition();
  try {
    return await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 15)));
  } catch (_) {
    final d = await Geolocator.getLastKnownPosition().catchError((_) => null);
    if (d != null && DateTime.now().difference(d.timestamp).inMinutes < 3) return d;
    throw const Refus('position', 'Position introuvable. Sortez à découvert ou choisissez un lieu dans la liste.');
  }
}
