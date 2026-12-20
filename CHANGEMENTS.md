# Changements (7 déc. 2026)

## À faire à la main
- **Supprimer `temp_server.py`** (dossier du projet) : il publiait le dossier courant sur
  `0.0.0.0:8080`, donc `.env` y compris. Plus aucune référence dans le code.

## Correctif 1 — fichier `temp_server.py`
Supprimé de cette livraison. Le serveur de MacGuard ne sert que `static/` (chemins `..` et `/` refusés).

## Correctif 2 — exposition réseau
- `config.py` : `WEB_HOST` vaut `127.0.0.1` par défaut (le README et `.env.example` le disaient déjà,
  le code mettait `0.0.0.0`). `WEB_HOST=0.0.0.0` reste disponible pour le téléphone.
- `web/server.py` : toute adresse cliente non locale reçoit `403` (utile en `0.0.0.0`).
- `cli.py` : avertissement clair au démarrage quand l'interface est ouverte au réseau.
- `tests/test_config.py` : 21 vérifications hors ligne.

## Carrosserie du PC
- `index.html` : deux conteneurs (`.col-main`, `.col-side`), aucun id modifié.
- `style.css` : bloc « Carrosserie v2 » ajouté en fin de fichier (palette, dégradés, verre dépoli,
  disposition 2 colonnes ≥ 1100 px, panneaux latéraux fixes). Mobile : structure inchangée.
- `ui.js` : sur grand écran, réglages / consommation / journal s'ouvrent d'emblée.

## Correctif — fins d'accès et mode découverte (8 déc. 2026)
- `web/static/v2/js/views.js` : les appareils dont la fin d'accès est atteinte
  restent affichés dans **Appareils autorisés** (badge « Fin d'accès » et
  bouton **Réautoriser**). Ils n'étaient visibles que dans **Programmations**,
  ce qui donnait l'impression qu'ils avaient été supprimés.
- `service.py` : après un redémarrage pendant une fenêtre de découverte, la
  fenêtre est reprise en mémoire puis refermée à l'heure prévue. Avant, le
  filtre MAC restait désactivé et l'interface affichait « inactif ».
- `service.py` : une déconnexion du routeur referme d'abord la découverte,
  pour ne jamais laisser le filtrage ouvert sans surveillance.
- `monitor.py` : les appareils sont détectés **avant** la réactivation du
  filtrage en fin de découverte, pour ne pas perdre ceux que le routeur
  retirerait de sa table.
- `tests/test_discovery_state.py` : tests hors ligne de ces deux régressions.

## Forfait — Wi-Fi « 24 h valable 48 h » (9 déc. 2026)
- **Backend** : `db.py` (colonnes `budget_seconds` / `used_seconds` + migration),
  `service.py` (`Expiration.is_valid` / `is_consumed` / `remaining_seconds`,
  `set_forfait`, `accumulate_usage`, reset du budget à la réactivation),
  `monitor.py` (tick → `accumulate_usage`), `web/server.py` (`POST /api/forfait`).
- **Frontend** : bouton **Forfait** (autorisé) / **Nouveau forfait** (fin d'accès)
  dans `views.js`, handler `startForfait` dans `main.js` (confirmation, toast,
  rafraîchissement).
- **Logique** : budget de connexion (24 h = 86400 s) consommé uniquement pendant
  que l'appareil est connecté ; fenêtre de validité de 48 h (172800 s) à partir
  de l'activation ; coupure quand le budget est épuisé ou la fenêtre expirée.
- **Correctifs** : `service.get_expirations` et `service.apply_expirations`
  reconstruisent désormais le `Expiration` avec son budget/temps de connexion
  (les forfaits étaient donc invisibles et jamais appliqués).
- **Tests** : `tests/test_forfait.py` (activation, accumulation, pause à la
  déconnexion, épuisement du budget, coupure, API).

## Renommage et application PC (8 déc. 2026)
- « Mode découverte » devient **« Connecter un appareil »** dans les deux
  interfaces (v2 et classique), les confirmations et les messages. Le
  fonctionnement interne est inchangé ; les boutons parlent maintenant
  d'**ouvrir/fermer le Wi-Fi**.
- Nouvelle application de bureau : `run_desktop.py`, `macguard/desktop.py`
  (fenêtre native WebView2, repli Edge, une seule instance, ouverture propre
  des ports et du journal à côté de l'exécutable).
- `config.py` : `MACGUARD_HOME` permet à l'exécutable de garder `.env`,
  `data/` et les journaux dans son propre dossier.
- `build_pc.py` : construit `dist/MacGuard/MacGuard.exe` avec PyInstaller,
  copie la base existante au premier lancement, conserve `.env` et `data/`
  lors des reconstructions, et met à jour le raccourci du Bureau.
- `desktop.py` : à la fermeture, la session du routeur est refermée **sans**
  suspendre la surveillance (sinon l'application serait « déconnectée » au
  démarrage suivant).

## Non traité
- Correctifs 3 et 4 (compteur par IP, contrôle Origin/Host).
- Application Android : voir la réponse (sources natives absentes).
