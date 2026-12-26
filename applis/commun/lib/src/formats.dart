String francs(num n) {
  final s = n.round().abs().toString(), b = StringBuffer(n < 0 ? '−' : '');
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write('\u00a0');
    b.write(s[i]);
  }
  return '$b\u00a0F';
}

String duree(num s) {
  final m = (s / 60).round();
  if (m < 1) return 'moins d’une minute';
  if (m < 60) return '$m min';
  return '${m ~/ 60} h ${(m % 60).toString().padLeft(2, '0')}';
}

String distance(num m) => m < 1000 ? '${m.round()} m' : '${(m / 1000).toStringAsFixed(1).replaceAll('.', ',')} km';

String telephone(String t) {
  final m = RegExp(r'^\+242(\d\d)(\d{3})(\d\d)(\d\d)$').firstMatch(t);
  return m == null ? t : '${m[1]} ${m[2]} ${m[3]} ${m[4]}';
}

/// Heure du Congo, UTC+1 toute l'année, même si le téléphone est mal réglé.
DateTime heureCongo(String iso) => DateTime.parse(iso).toUtc().add(const Duration(hours: 1));
String _deux(int n) => n.toString().padLeft(2, '0');
String heure(String iso) => '${_deux(heureCongo(iso).hour)}:${_deux(heureCongo(iso).minute)}';
String jourHeure(String iso) => '${_deux(heureCongo(iso).day)}/${_deux(heureCongo(iso).month)} à ${heure(iso)}';
String dateCourte(DateTime d) => '${_deux(d.day)}/${_deux(d.month)}/${d.year}';

const nomsPaiement = {'especes': 'Espèces', 'mtn': 'MTN MoMo', 'airtel': 'Airtel Money'};
/// Dans une phrase : « en espèces », « par MTN MoMo ».
String enPaiement(Object? mode) => mode == 'especes' ? 'en espèces' : 'par ${nomsPaiement[mode]}';
const nomsEtat = {
  'recherche': 'Recherche', 'sans_chauffeur': 'Sans chauffeur', 'acceptee': 'En approche', 'sur_place': 'Au départ', 'en_route': 'En route',
  'arrivee': 'À payer', 'payee': 'Payée', 'litige': 'Litige', 'annulee': 'Annulée',
};
