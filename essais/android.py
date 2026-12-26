"""Essai sur un vrai Android (émulateur ou téléphone branché en USB), contre le serveur de démonstration de cet ordinateur.

Question posée : la course sonne-t-elle quand l'écran est éteint et qu'Android est en veille profonde ?
Usage : python3 essais/android.py chauffeur.apk [passager.apk]     (APK construits avec ESSAI_AUTO=true, serveur sur le port 3000 ; voir .github/workflows/android.yml)
"""
import json, os, re, subprocess, sys, time, urllib.request, xml.etree.ElementTree as ET

APPLI, D, H = 'cg.nazoya.chauffeur', os.path.join(os.path.dirname(__file__), 'captures', ''), 'http://localhost:3000/api'
os.makedirs(D, exist_ok=True)
T0, bilan = time.time(), []
dire = lambda t: print(f'{time.time() - T0:6.1f} s  {t}', flush=True)

def adb(*a, brut=False, ms=40):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=ms)
    return r.stdout if brut else r.stdout.decode(errors='replace') + r.stderr.decode(errors='replace')
sh = lambda c: adb('shell', c)
def photo(n): open(f'{D}android-{n}.png', 'wb').write(adb('exec-out', 'screencap', '-p', brut=True))

def noeuds():
    sh('rm -f /sdcard/v.xml; uiautomator dump /sdcard/v.xml')
    try: return [n.attrib for n in ET.fromstring(adb('exec-out', 'cat', '/sdcard/v.xml', brut=True)).iter('node')]
    except ET.ParseError: return []
lire = lambda n: (n.get('text', '') + ' ' + n.get('content-desc', '') + ' ' + n.get('hint', '')).strip()
def voir(motif, duree=30, classe=None):
    fin = time.time() + duree
    while time.time() < fin:
        vus = noeuds()
        # Un émulateur lent affiche parfois « … ne répond pas » par-dessus l'appli : on attend, comme le ferait une personne.
        if any(re.search("isn't responding|ne répond pas", lire(n)) for n in vus):
            for n in vus:
                if re.fullmatch('Wait|Attendre', lire(n)): appuyer(n)
            continue
        for n in vus:
            if re.search(motif, lire(n)) and (not classe or classe in n['class']): return n
        time.sleep(.5)
    photo('introuvable'); raise SystemExit(f'ÉCHEC : « {motif} » introuvable. Écran : {[(n["class"].split(".")[-1], lire(n)) for n in noeuds() if lire(n) or "Edit" in n["class"]][:25]}\n' + sh('logcat -d -t 40 flutter:V *:E')[-2500:])
def appuyer(n):
    a, b, c, d = map(int, re.findall(r'\d+', n['bounds'])); sh(f'input tap {(a + c) // 2} {(b + d) // 2}'); time.sleep(.6)
def toucher(motif, **k): appuyer(voir(motif, **k))

def api(jeton, chemin, corps=None, m=None):
    q = urllib.request.Request(H + chemin, None if corps is None else json.dumps(corps).encode(), {'content-type': 'application/json', **({'authorization': 'Bearer ' + jeton} if jeton else {})}, method=m or ('GET' if corps is None else 'POST'))
    try: return json.load(urllib.request.urlopen(q, timeout=15))
    except urllib.error.HTTPError as e: raise SystemExit(f'ÉCHEC : {chemin} {e.code} {e.read().decode()}')
def jeton(tel, application):
    c = api(None, '/auth/code', {'telephone': tel, 'application': application})['code_demo']
    return api(None, '/auth/verifier', {'telephone': tel, 'application': application, 'code': c})['jeton']

def connecter(tel):
    voir('Votre numéro', 90); toucher('.*', classe='EditText'); sh(f'input text {tel}'); toucher('Recevoir le code')
    code = re.search(r'le code est (\d{6})', lire(voir(r'le code est \d{6}')))[1]
    toucher('.*', classe='EditText'); sh(f'input text {code}'); toucher('^Entrer$')

def position(): return next((x['position_le'] for x in api(CHEF, '/console/carte')['chauffeurs'] if x['plaque'] == '101 DEMO 5'), 'AUCUNE, hors ligne')
def service(): return 'isForeground=true' in sh(f'dumpsys activity services {APPLI}')
def coulisses():
    uid = re.search(r'userId=(\d+)', sh(f'dumpsys package {APPLI}')); etat = [l.strip() for l in sh('dumpsys netpolicy').split('\n') if uid and f'UID={uid[1]}' in l or uid and l.strip().startswith(f'{uid[1]}:')][:2]
    dire(f"   veille : {sh('dumpsys deviceidle get deep').strip()}, service actif : {'oui' if service() else 'NON'}, réseau : {etat}")
    print('      ' + '\n      '.join(l for l in sh('logcat -d -v time flutter:V *:S').strip().split('\n')[-6:]))
def dormir(profond):
    sh('input keyevent 223'); time.sleep(2)
    if profond: sh('dumpsys battery unplug'); dire('veille profonde : ' + sh('dumpsys deviceidle force-idle deep').strip())
    e = re.search(r'mWakefulness=(\w+)', sh('dumpsys power'))[1]; dire(f'écran : {e}'); assert e != 'Awake', 'l’écran est resté allumé'
def reveiller():
    sh('dumpsys deviceidle unforce'); sh('dumpsys battery reset'); sh('input keyevent 224'); sh('wm dismiss-keyguard'); time.sleep(1.5)

def sonne(): return f'|{APPLI}|1|' in sh('cmd notification list')
def attendre(f, duree):
    t = time.time()
    while time.time() - t < duree:
        if f(): return time.time() - t
        time.sleep(.4)
def commander_et_ecouter(nom, avant=lambda: None):
    """Commande une course et mesure le temps mis par le téléphone pour afficher une alerte sonore."""
    assert not sonne(), 'une ancienne alerte est encore affichée'
    depart, arrivee = {'nom': 'Rond-point Lumumba', 'lat': -4.7876967, 'lon': 11.8650165}, {'nom': 'Aéroport Agostinho-Neto', 'lat': -4.8157476, 'lon': 11.8853861}
    devis = api(CLIENT, '/devis', {'depart': depart, 'arrivee': arrivee})
    m = api(CLIENT, '/missions', {'devis_id': devis['id'], 'cle': f'essai-android-{time.time_ns()}'}); avant(); s = attendre(sonne, 40)
    bilan.append((nom, s is not None, s or 0))
    if s is not None:
        f = re.search(rf'NotificationRecord\([^\n]*pkg={re.escape(APPLI)}[^\n]*channel=offres[^\n]*', sh('dumpsys notification --noredact')); joue = re.findall(r'[^\n]*USAGE_NOTIFICATION[^\n]*state:started[^\n]*|[^\n]*state:started[^\n]*USAGE_NOTIFICATION[^\n]*', sh('dumpsys audio'))
        dire(f"{nom} : LE TÉLÉPHONE SONNE après {s:.1f} s ; importance {re.search(r'importance=(\d)', f[0])[1] if f else '?'} sur 5, son en cours : {'oui' if joue else 'non vu'}")
    else:
        photo('muet'); dire(f"{nom} : MUET. Course : {api(CLIENT, '/missions/' + m['id'])['etat']}, position : {position()}, sons en cours : {re.findall('[^,;]*state:started[^,;]*', sh('dumpsys audio'))}"); print(sh('logcat -d -t 80 flutter:V *:E')[-3000:])
    return m
def annuler(m):
    api(CLIENT, f"/missions/{m['id']}/annuler", {'motif': 'Essai'}); s = attendre(lambda: not sonne(), 20); bilan.append(('   se tait quand le client annule', s is not None, s or 0))

CHEF, CLIENT = jeton('06 000 00 01', 'console'), jeton('06 600 00 77', 'passager'); api(CLIENT, '/moi', {'nom': 'Essai'}, 'PATCH')
api(CHEF, '/console/reglages', {'delai_offre': 60, 'duree_recherche': 300}, 'PUT')
dire(f"Android {sh('getprop ro.build.version.release').strip()}, {sh('getprop ro.product.model').strip()}")
sh('settings put secure show_ime_with_hard_keyboard 0'); sh('settings put global hide_error_dialogs 1')
for f in sys.argv[1:]: dire(f'{os.path.basename(f)} : ' + adb('install', '-r', '-t', f, ms=180).strip().split('\n')[-1])
adb('emu', 'geo', 'fix', '11.8652', '-4.7880')

for p in ('ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS'): sh(f'pm grant {APPLI} android.permission.{p}')
sh(f'am start -n {APPLI}/.MainActivity'); connecter('050000011')
toucher('^Passer en ligne$'); voir('Vous êtes en ligne'); photo('en-ligne'); dire('chauffeur en ligne')
ok = service(); dire('service visible actif : ' + ('oui' if ok else 'NON')); bilan.append(('service en ligne', ok, 0))

def quitter_en_pleine_offre(): voir('Course pour vous'); photo('offre-devant'); sh('input keyevent 3')
m = commander_et_ecouter("0. l'offre est à l'écran, puis on quitte l'appli", quitter_en_pleine_offre); annuler(m)
m = commander_et_ecouter('1. appli derrière, écran allumé'); photo('notification'); annuler(m)
dormir(False); time.sleep(20); m = commander_et_ecouter('2. écran éteint'); annuler(m)
dormir(True); time.sleep(75); dire(f"après 75 s de veille profonde, il est {time.strftime('%H:%M:%S', time.gmtime())} UTC, dernière position reçue : {position()}"); coulisses()
m = commander_et_ecouter('3. écran éteint et veille profonde')
# Réveil : l'offre est à l'écran, et une course ratée pendant la veille doit arriver tout de suite.
reveiller(); sh(f'am start -n {APPLI}/.MainActivity'); voir('Course pour vous', 30); photo('offre'); toucher('^Accepter$'); voir('Allez chercher'); photo('acceptee'); dire('course acceptée au réveil')
e = api(CLIENT, f"/missions/{m['id']}")['etat']; bilan.append(('course acceptée au réveil', e == 'acceptee', 0)); annuler(m)
relances = 0
for _ in range(4):
    sh(f'am force-stop {APPLI}'); sh(f'am start -n {APPLI}/.MainActivity'); voir('Vous êtes en ligne', 60); time.sleep(3); relances += service()
dire(f'service actif après {relances} relances sur 4'); bilan.append(('service actif après chaque relance', relances == 4, 0))
dormir(True); time.sleep(45); coulisses(); m = commander_et_ecouter('4. appli relancée, puis écran éteint'); annuler(m); reveiller()

if len(sys.argv) > 2:
    P = 'cg.nazoya.passager'; sh(f'am force-stop {APPLI}'); sh(f'pm grant {P} android.permission.ACCESS_FINE_LOCATION'); sh(f'am start -n {P}/.MainActivity')
    # Comme l'APK d'essai distribué : il ne connaît pas son serveur et demande l'adresse.
    voir('Version d’essai', 90); toucher('.*', classe='EditText'); sh('input text 10.0.2.2:3000'); toucher('^Continuer$'); connecter('066000078'); voir('Comment vous appelez-vous|Où allez-vous'); photo('passager'); dire('appli passager : connexion faite'); bilan.append(('appli passager', True, 0))

print('\nBILAN'); [print(('  oui  ' if ok else '  NON  ') + n + (f'  ({s:.1f} s)' if s and ok else '')) for n, ok, s in bilan]
sys.exit(0 if all(ok for _, ok, _ in bilan) else 1)
