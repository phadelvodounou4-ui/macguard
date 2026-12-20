# MacGuard

Gestion automatisée du filtrage MAC d'un routeur Wi-Fi — **Huawei HG8145V6**
(firmware ZTE), interface web locale + CLI, **sans aucune dépendance externe**.

> MacGuard ne modifie **jamais** la liste blanche sans votre confirmation.
> Chaque nouvel appareil doit être explicitement autorisé ou refusé.

---

## 1. Ce que fait MacGuard

| Fonctionnalité | État | Détail |
|---|---|---|
| Détection des nouveaux appareils | ⚠️ partiel | Voir §6 — le routeur bloque **avant** l'association Wi-Fi |
| Validation manuelle (Autoriser / Refuser) | ✅ | Rien n'est écrit sur le routeur sans accord |
| Nom personnalisé par appareil | ✅ | « Téléphone de Koffi », etc. |
| Ajout automatique dans la liste blanche | ✅ | Via l'API interne du routeur (CGI `add.cgi`) |
| Limite d'appareils autorisés | ✅ | Contrôlée côté outil **et** côté routeur (8 entrées / SSID) |
| Liste des appareils autorisés (connecté / déconnecté) | ✅ | IP, SSID, fabricant, dernière vue |
| Retirer / bloquer / renommer / changer la limite | ✅ | Via l'interface web ou la CLI |
| Fin d'accès programmée par appareil | ✅ | Coupure automatique du Wi-Fi à une date/heure choisie |
| Forfait de connexion (Wi-Fi « 24 h valable 48 h ») | ✅ | Temps de connexion cumulé (24 h) valable 48 h |
| Journal SQLite (autorisations / refus) | ✅ | `data/macguard.db` |
| Adresse MAC aléatoire (téléphones) | ✅ | Détection + avertissement + aide au bon MAC |
| Normalisation des MAC (`AA:BB:CC:DD:EE:FF`) | ✅ | Majuscules, séparateur `:` |
| Gestion des erreurs et doublons | ✅ | Erreurs explicites, doublons détectés |
| Interface web locale protégée par mot de passe | ✅ | Accessible depuis le PC **et** le téléphone |

---

## 2. Diagnostic du routeur (réalisé)

| Élément | Résultat |
|---|---|
| Passerelle / routeur | `192.168.100.1` |
| Modèle | **Huawei HG8145V6** (`ProductName`), firmware **ZTE** `V5R023C00S422` (HWVer `3629.A`) |
| Mode de déploiement | `CfgMode = BJSBIN` (opérateur Orange/MTN) |
| Ports ouverts | **80** (HTTP), **53** (DNS). *Pas de* 443, 8728, 8729, 22, 23 |
| API | **Aucune API REST ni RouterOS.** Pilotage de l'interface web historique |
| SSID | `SSID-1` = « Dieu voit tous » (2,4 GHz), `SSID-5` = « HUAWEI-5G-naY3 » (5 GHz) |
| Filtrage utilisé | **Wi-Fi MAC Filtering** (`X_HW_Security.WLANMacFilter`), politique globale = *liste blanche* |
| Sessions d'administration | **Une seule à la fois** : une nouvelle connexion chasse la précédente (voir §9) |

### Pourquoi pas MikroTik / SSH / Playwright ?

Le routeur n'expose **aucun** des ports d'administration usuels :

- **8728 / 8729 (API RouterOS)** → fermés : ce n'est pas un MikroTik.
- **22 (SSH) / 23 (Telnet)** → fermés : pas d'accès shell possible.
- **443 (HTTPS)** → fermé, et **toute la gestion est en HTTP clair sur le LAN**.

Il ne restait donc qu'une seule voie : **l'interface web du routeur**, exploitée
directement (pas de pilotage « à l'aveugle » par Playwright, mais de vrais
appels HTTP sur la même API que le navigateur).

### L'API interne découverte

Le firmware est un TR-069 classique : les pages `.asp` embarquent du JavaScript
contenant l'état, et les écritures passent par trois CGI.

**Connexion**

```
POST /asp/GetRandInfo.asp → jeton        (la vraie API est GetRandCount.asp)
POST /asp/GetRandCount.asp              → jeton anti-CSRF (préfixé d'un BOM UTF-8)
POST /login.cgi
     UserName    = <utilisateur>
     PassWord    = base64(mot de passe)   ← en base64, pas en PBKDF2 sur ce firmware
     Language    = english
     x.X_HW_Token= <jeton>
→ Set-Cookie : Cookie=sid=<hex>:Language:english:id=1
```

**Lecture**

| Donnée | Source |
|---|---|
| Liste blanche Wi-Fi | `GET /html/bbsp/wlanmacfilter/wlanmacfilter.asp` → `var MacFilterSrc = new Array(new stMacFilter(domaine, SSID, nom, MAC), …)` |
| Filtrage actif / politique | même page → `var enableFilter`, `var Mode` (1 = liste blanche) |
| Appareils connus | `POST /html/bbsp/common/GetLanUserDevInfo.asp` → `UserDevinfo` (IP, SSID, Online/Offline, hostname) |
| SSID | `GET /html/amp/common/wlan_list.asp` → `WlanInfo` |
| Journal de débogage (DHCP…) | `GET /html/ssmp/debuglog/debuglogview.asp` |
| Journal utilisateur | `GET /html/ssmp/userlog/logview.asp` |

**Écriture**

```
POST /add.cgi?x=InternetGatewayDevice.X_HW_Security.WLANMacFilter&RequestFile=…
     x.SourceMACAddress=<mac>&x.SSIDName=SSID-5&x.DeviceName=<nom>&x.Enable=1&x.X_HW_Token=…
POST /set.cgi?x=<domaine d’une entrée>&RequestFile=…      (renommage)
POST /del.cgi?RequestFile=…     <domaine d’une entrée>=    (suppression)
POST /set.cgi?x=InternetGatewayDevice.X_HW_Security&RequestFile=…
     x.WlanMacFilterRight=1|0        (activer / désactiver le filtrage)
     x.WlanMacFilterPolicy=1|0       (1 = liste blanche, 0 = liste noire)
```

Chaque écriture exige le jeton `onttoken` présent dans la page courante ;
MacGuard le récupère à chaque opération.

---

## 3. Installation

Prérequis : **Python 3.10+**. Aucune dépendance à installer (bibliothèque
standard uniquement : `urllib`, `sqlite3`, `http.server`).

```bash
cd macguard
python --version          # 3.10 ou plus
```

## 4. Configuration

```bash
copy .env.example .env    # Windows
# cp .env.example .env    # Linux / macOS
```

Puis complétez `.env` :

```ini
ROUTER_URL=http://192.168.100.1
ROUTER_USERNAME=telecomadmin
ROUTER_PASSWORD=VotreMotDePasseAdmin

WEB_HOST=0.0.0.0          # 0.0.0.0 = accessible depuis le téléphone
WEB_PORT=8080
WEB_PASSWORD=UnMotDePassePourLInterface

MAX_DEVICES=10
```

> Le fichier `.env` est **ignoré par git** (`.gitignore`). Ne committez jamais
> vos identifiants. Les variables d'environnement système priment sur `.env`.

Vérifiez la configuration :

```bash
python run.py doctor
```

```
── Diagnostic MacGuard ───────────────────
  Session         : ✓ ouverte
  Filtrage MAC    : actif (whitelist)
  Liste blanche   : 7 entrée(s)
  SSID            : SSID-1=Dieu voit tous, SSID-5=HUAWEI-5G-naY3
  Appareils connus: 5
  Journal debug   : 233 ligne(s)
  Base OUI        : 40478 préfixe(s)
```

---

## 5. Utilisation

### Interface web

```bash
python run.py web
```

- Sur le PC : <http://127.0.0.1:8080/>
- Depuis le téléphone : `http://192.168.100.9:8080/` (l'IP de votre PC sur le LAN)

L'interface est organisée en quatre zones, de haut en bas :

1. **Bandeau d'état** — six indicateurs : filtrage actif/inactif, politique
   (liste blanche/noire), nombre d'appareils sur la limite, **occupation de
   chaque bande** (2,4 GHz / 5 GHz) et état de la surveillance.
2. **Nouveaux appareils** — les appareils détectés en attente de décision,
   regroupés par bande, avec les boutons **Autoriser** / **Refuser** et un
   champ pour nommer l'appareil.
3. **Appareils autorisés** — regroupés par bande Wi-Fi, chaque groupe portant
   son nom de réseau, sa bande et son occupation (`2 / 8 entrées`) :

   ```
   ● Dieu voit tous   [2,4 GHz]          2 / 8 entrées
       alexis techno · DESKTOP-AMDUFRG

   ● HUAWEI-5G-naY3  [5 GHz]            5 / 8 entrées
       DESKTOP-AMDUFRG · Ezéchiel · iphone 5g alexis · lionel · phadel
   ```

   Un appareil présent sur les deux bandes apparaît dans les deux groupes :
   c'est la réalité du routeur, où une autorisation vaut pour un couple
   « MAC + bande ».
4. **Réglages** et **Journal**.

La palette est un thème sombre moderne (ardoise profonde, accents
indigo/violet) avec une couleur dédiée par bande : **turquoise pour 2,4 GHz**,
**violet pour 5 GHz**. L'interface s'adapte au téléphone.

### Fin d'accès programmée par appareil

Chaque appareil autorisé dispose d'un bouton **Fin d'accès**. Il ouvre une fenêtre
où l'on choisit une **date et une heure de fin**. À cet instant précis,
MacGuard retire automatiquement l'autorisation de l'appareil de la liste blanche
du routeur (vérification à chaque cycle de surveillance, 15 s par défaut).
L'appareil apparaît alors avec le statut **Fin d'accès** et reste visible dans la
page **Appareils autorisés** (ainsi que dans **Programmations**) : il peut être
réautorisé avec le bouton **Réautoriser** ou reprogrammé à tout moment, sans
devoir le recréer.

La date et l'heure utilisées sont celles du **PC qui fait tourner MacGuard**.
Le bouton permet aussi de **modifier** la date (l'appareil est immédiatement
rétabli si nécessaire) ou de **supprimer** la programmation, ce qui rend
l'accès permanent.

> Le retrait d'un appareil, son blocage ou son refus supprime sa fin d'accès :
> ces décisions restent prioritaires. La coupure ne fonctionne que si le filtrage
> du routeur est en **liste blanche** (c'est le mode utilisé par MacGuard).

### Forfait de connexion (Wi-Fi « 24 h valable 48 h »)

Pour vendre du Wi-Fi dont l'accès est **valable 48 h mais consommable en 24 h de
connexion**, MacGuard propose un forfait par appareil :

- bouton **Forfait** sur un appareil **autorisé**, ou **Nouveau forfait** sur un
  appareil en **fin d'accès** ;
- le forfait propose le format standard : **24 h de connexion valable 48 h**
  (budget de 86400 s, fenêtre de validité de 172800 s) — personnalisable via
  `POST /api/forfait` ;
- **le temps de connexion n'accumule que pendant que l'appareil est connecté** :
  si le téléphone se déconnecte, l'accumulation est suspendue ; elle reprend au
  retour de connexion ;
- la coupure intervient **dès que le budget est épuisé** (24 h de connexion
  consommées) **ou** que la fenêtre de validité (48 h) arrive, selon le plus tôt ;
- le **Réautoriser** repart du **temps de connexion à zéro** (nouveau forfait).

Exemple concret : vous offrez un forfait « 24 h valable 48 h » à un client. Sa
connexion est coupée après 24 h de connexion effective, alors qu'elle aurait pu
être utilisée jusqu'à 48 h si l'appareil n'avait pas été déconnecté.

### Retrouver les mots de passe

Deux boutons facilitateurs ont été ajoutés :

- sur l'écran de connexion, un **œil** affiche/masque ce que vous tapez
  (utile pour se relire sur un téléphone) ;
- dans **Réglages → Mots de passe configurés**, un bouton **👁 Afficher les mots
  de passe** révèle le mot de passe de MacGuard et celui du routeur, lus
  depuis `.env`. Les valeurs se remasquent **automatiquement après 30
  secondes**.

> ⚠️ Ce bouton affiche le mot de passe d'administration du routeur **en clair**.
> Il n'est accessible qu'à une session authentifiée, mais toute personne
> ayant le mot de passe de l'interface voit celui du routeur. À n'utiliser
> que sur un réseau de confiance — ou changez `ROUTER_PASSWORD` dans `.env`
> si vous préférez ne pas l'exposer.

### Ligne de commande

```bash
python run.py status                     # état complet du routeur
python run.py list                       # appareils autorisés
python run.py pending                    # appareils en attente de décision
python run.py allow AA:BB:CC:DD:EE:FF --ssid SSID-5 --name "Téléphone de Koffi"
python run.py deny  AA:BB:CC:DD:EE:FF --ssid SSID-5
python run.py remove AA:BB:CC:DD:EE:FF --ssid SSID-5
python run.py block  AA:BB:CC:DD:EE:FF --ssid SSID-5
python run.py limit 10                   # limite d'appareils autorisés
python run.py discover --seconds 90      # fenêtre de découverte
python run.py oui AA:BB:CC:DD:EE:FF      # fabricant d'une MAC
python run.py json                       # état au format JSON
python run.py doctor                     # diagnostic complet
python run.py logout                     # ferme la session d'administration du routeur
```

> `logout` est utile après un diagnostic ou un script : le routeur conserve la
> session ouverte jusqu'à expiration. MacGuard ferme aussi la session
> automatiquement à l'arrêt du serveur web, et l'interface dispose d'un bouton
> **« Déconnecter du routeur »** (Réglages › Session du routeur).

`--ssid` est optionnel : à défaut, le SSID de la première entrée autorisée est
utilisé.

### Sur le téléphone (Android)

> ⚠️ **Par défaut, l'interface n'écoute que sur `127.0.0.1`** : elle n'est donc
> **pas** joignable depuis le téléphone. C'est le choix le plus sûr (le mot de
> passe d'administration du routeur ne peut pas être lu depuis le Wi-Fi).
>
> Pour retrouver l'accès depuis le téléphone, deux options :
>
> **a) Ouvrir le port sur le réseau local** — dans `.env` :
> ```ini
> WEB_HOST=0.0.0.0
> ```
> puis redémarrer. L'interface redevient accessible depuis le LAN
> (<http://192.168.100.9:8080/>), y compris par n'importe quel appareil
> connecté à votre Wi-Fi.
>
> **b) Passer par un tunnel SSH** (recommandé si vous tenez à l'accès
> téléphone **sans** exposer le port) : le serveur reste sur `127.0.0.1`, et le
> téléphone ouvre un tunnel chiffré vers le PC.
> Sur le téléphone (Termius par exemple) :
> ```
> ssh -L 8080:127.0.0.1:8080 <votre-pc>@192.168.100.9
> ```
> puis ouvrez <http://127.0.0.1:8080/> dans le navigateur du téléphone.
> Prérequis : le « Serveur OpenSSH » de Windows activé sur le PC
> (`Paramètres › Système › Optionalfeatures`, ou `Add-WindowsCapability
> -Online -Name OpenSSH.Server~~~~0.0.1.0` en administrateur).

#### 1. Raccourci d'application (PWA) — aucune installation

Ouvrez l'adresse de MacGuard sur le téléphone, puis menu **⋮** →
**Ajouter à l'écran d'accueil**. MacGuard obtient son icône (cadenas violet)
et s'ouvre **en plein écran, sans barre de navigateur**, comme une vraie
application.

Le manifeste (`/manifest.webmanifest`) et les icônes sont servis par le
serveur ; les icônes sont générées sans aucune dépendance par
`python tools/make_icons.py`.

> Le *service worker* (mode hors-ligne) n'est enregistré que dans un contexte
> sécurisé (HTTPS ou localhost) : en HTTP sur le LAN, Chrome refuse
> l'enregistrement. Cela n'empêche **pas** l'installation du raccourci.

#### 2. Débogage sans fil (ADB) — installer l'application sur le téléphone

`adb` est fourni dans `tools/android/` (platform-tools, sans installation
d'Android Studio). **Procédure vérifiée sur un Galaxy A07 / Android 17.**

Sur le téléphone :
1. Paramètres › À propos du téléphone › toucher 7 fois « Numéro de build » ;
2. Paramètres › Options pour les développeurs › **Débogage sans fil** → ON ;
3. toucher **« Associer un appareil à l'aide d'un code d'association »** →
   noter l'IP:port et le code à 6 chiffres.

Sur le PC :

```bash
python tools/phone.py pair      # IP:port d'association + code à 6 chiffres
python tools/phone.py connect   # IP:port de DÉBOGAGE (port différent !)
python tools/phone.py open      # ouvre MacGuard dans le navigateur du téléphone
python tools/phone.py install   # installe le raccourci sur l'écran d'accueil
```

> ⚠️ **Le port d'association et le port de débogage sont différents.** Le
> téléphone affiche les deux dans « Débogage sans fil » : utilisez le premier
> pour `pair`, le second pour `connect`. En pratique, `adb mdns services`
> donne le port de débogage automatiquement.

Le raccourci est installé avec l'icône MacGuard et s'ouvre **en plein écran,
sans barre de navigateur**. Si l'installation automatique rate sa cible,
faites-la à la main : menu **⋮** → « Installer et créer un raccourci » →
« Ajouter ».

> ⚠️ Le raccourci pointe vers l'adresse **du PC sur le réseau local**
> (`http://<ip-pc>:8080/`). Le serveur doit donc écouter sur le réseau
> (`WEB_HOST=0.0.0.0`). Dans ce mode, **le mot de passe d'administration du
> routeur n'est plus jamais affiché** par l'interface : c'est une règle
> automatique, le serveur ne le divulgue que s'il n'écoute que sur `127.0.0.1`.

#### 3. `adb reverse` : pourquoi ça ne marche pas en Wi-Fi

Le tunnel `adb reverse tcp:8080 tcp:8080` (qui ferait pointer le
`localhost` du téléphone vers votre PC) **ne fonctionne pas en ADB sans fil** :
la connexion est acceptée, mais aucune donnée ne transite — vérifié avec un
serveur témoin et un test HTTP brut depuis le téléphone. Le tunnel classique
exige une connexion USB. En Wi-Fi, le téléphone joint le PC directement en
TCP (vérifié : `nc` vers le PC répond), c'est donc la voie utilisée.

```bash
python tools/phone.py pair       # saisit l'IP:port puis le code d'association
python tools/phone.py connect    # saisit l'IP:port de débogage (autre port !)
python tools/phone.py open       # ouvre MacGuard dans le navigateur du téléphone
python tools/phone.py status     # liste les appareils connectés
```

### Application de bureau (Windows)

**Exécutable autonome (recommandé)** — aucun Python à installer :

1. double-cliquez sur `dist/MacGuard/MacGuard.exe` ;
2. MacGuard s'ouvre dans une **fenêtre native** (WebView2), sans navigateur
   ni terminal ;
3. le raccourci **MacGuard - filtrage MAC** du Bureau lance le même exécutable.

Tout est rangé dans le dossier `dist/MacGuard/` : `.env` (routeur et mot de
passe de l'interface), `data/` (base, journaux, cache). Pour déplacer
l'application, copiez le dossier entier. Une mise à jour conserve `.env` et
`data/`.

Pour reconstruire l'exécutable après une modification du code :

```bash
python build_pc.py
```

**Variante historique** (nécessite Python) : `python tools/install_desktop.py
--startup` crée un raccourci qui démarre le serveur puis ouvre l'interface
dans une fenêtre Edge/Chrome en mode application (`--app=`).

---

## 6. ⚠️ Limite réelle : la détection automatique des appareils refusés

**C'est le point le plus important de ce projet, et il faut être honnête.**

Sur ce routeur, le filtrage MAC Wi-Fi est appliqué **par le pilote Wi-Fi, au
moment de l'association** (le couple MAC + SSID est un ACL de type
`macaddr_acl`). Conséquence mesurée sur votre routeur :

> Un appareil dont la MAC n'est pas dans la liste **ne s'associe jamais**. Il
> n'obtient pas d'adresse IP, n'apparaît dans aucune table du routeur, et
> **n'apparaît dans aucun journal**.

Vérifications effectuées :

- **Journal utilisateur** : uniquement `Config-Log` (changements de
  configuration), `Alarm-Log`, `Run-Log`, `Shell-Log`. *Aucun* journal de refus MAC.
- **Journal de débogage** : `dhcpd`, `pppoe`, `WAN_MNGT`, `L2M`, `OMCI`. *Aucun* log d'association Wi-Fi.
- **Test grandeur nature** : en retirant temporairement l'autorisation d'un
  téléphone connecté, celui-ci est resté dans la table des appareils mais est
  passé en `Offline`. La table du routeur est donc indépendante de la liste
  blanche — mais elle ne contient que les appareils **déjà associés une fois**.

### Ce que MacGuard détecte malgré tout

La surveillance continue compare en permanence la table des appareils du
routeur et la liste blanche. Sont remontés comme « en attente » :

- un appareil connu du routeur mais **absent** de la liste blanche ;
- un appareil autorisé **sur un autre SSID uniquement** ;
- un appareil dont **l'adresse MAC a changé** (adresse privée rotative) ;
- un appareil **retiré** de la liste blanche.

### « Connecter un appareil » : la seule détection vraiment automatique

Pour couvrir le cas d'un appareil **jamais associé**, MacGuard propose la
fonction **Connecter un appareil** (anciennement « mode découverte ») :

1. le filtrage MAC du routeur est **désactivé** pendant N secondes (90 s par
   défaut) ;
2. les nouveaux appareils peuvent s'associer et alimentent la table du routeur ;
3. MacGuard les capture (MAC, hostname, fabricant, IP) ;
4. le filtrage est **rétabli automatiquement** à la fin de la fenêtre — y compris
   après un arrêt brutal de l'outil (l'état est persisté en base) ;
5. l'appareil repéré apparaît dans **Appareils en attente** : cliquez sur
   **Autoriser** pour l'ajouter à la liste blanche (rien n'est autorisé
   automatiquement, par sécurité).

> **Compromis assumé** : pendant la fenêtre, le réseau Wi-Fi est ouvert à tous
> les appareils présents à portée. L'interface web demande une confirmation
> explicite avant de l'activer.

### Et si un appareil est vraiment bloqué ?

Deux solutions complémentaires :

1. **Lire la MAC sur l'appareil** et l'ajouter manuellement
   (`Autoriser` avec saisie manuelle, ou `python run.py allow …`).
2. Utiliser **Connecter un appareil**.

---

## 7. Adresses MAC privées (Android / iPhone)

Android et iPhone utilisent par défaut une **« adresse privée »** (Wi-Fi
*Private/Randomized MAC*) : au lieu de la MAC du fabricant, l'appareil génère
une MAC **différente par réseau Wi-Fi**, et qui change si la « rotation » est
activée.

Dans votre liste actuelle, une seule adresse est de ce type :

| MAC | Appareil | Nature |
|---|---|---|
| `B6:98:81:24:56:9D` | iPhone 5G | **Adresse privée** (bit U/L positionné, préfixe non enregistré → fabricant indécidable) |
| `A0:1B:9E:6C:20:C6` | Samsung (`A07-de-Phadel`) | **MAC constructeur réelle** (OUI `A0:1B:9E` enregistré à Samsung) |
| `3C:CA:61:…`, `5C:5F:67:…` | TECNO / Intel | MAC constructeur réelles |

MacGuard **signale** les adresses privées (badge « adresse privée / aléatoire »
et message « fabricant non déductible »), et laisse les MAC constructeur
afficher leur vrai fabricant.

### Quelle MAC autoriser ?

Il faut autoriser **exactement la MAC que l'appareil utilise sur le Wi-Fi
concerné** :

| Système | Chemin |
|---|---|
| Android 10+ | Réglages › Wi-Fi › (réseau) › *Adresse MAC* / « Utiliser une adresse MAC privée » |
| iOS 14+ | Réglages › Wi-Fi › (i) › *Adresse Wi-Fi privée* |
| PC Windows | `ipconfig /all` → *Adresse physique* |

Points d'attention :

- **Une MAC par SSID.** Si le téléphone est autorisé sur `SSID-5` (5 GHz) mais
  pas sur `SSID-1` (2,4 GHz), il n'aura pas accès sur `SSID-1`. C'est le cas de
  votre PC (`5C:5F:67:E8:33:4D` apparaît deux fois dans la liste : une entrée
  par bande).
- **Rotation.** Si l'option « Adresse Wi-Fi privée » est sur *Rotation*, la MAC
  change régulièrement : l'autorisation devient caduque. Choisissez *Désactivé*
  sur ce réseau, ou réautorisez la nouvelle MAC.
- **iPhone, mode « Adresse privée » activée** : l'appareil apparaît sur le
  réseau mais n'a pas accès à Internet tant qu'il n'est pas autorisé.

L'interface affiche la MAC **observée** par le routeur pour chaque SSID : c'est
celle-là qu'il faut utiliser.

---

## 8. Limites imposées par le routeur

| Limite | Valeur | Origine |
|---|---|---|
| Entrées de liste blanche **par SSID** | **8** | `getMaxRuleCount()` du firmware |
| SSID gérés | 8 (dont 2 activés) | `SsidPerBand = 4` × 2 bandes |
| Longueur du nom d'appareil | 32 caractères | `MaxLength='32'` |
| Format de la MAC | 17 caractères (`AA:BB:CC:DD:EE:FF`) | `MaxLength='17'` |

Avec vos deux bandes, la capacité totale est donc de **8 entrées sur 2,4 GHz**
(`SSID-1`) **+ 8 entrées sur 5 GHz** (`SSID-5`) = **16 couples (MAC, bande)**.

MacGuard applique **deux plafonds** :

- votre limite personnelle (`MAX_DEVICES`, en nombre d'**appareils distincts**) ;
- la limite du routeur (8 **entrées** par bande).

Exemple : votre PC (`5C:5F:67:E8:33:4D`) est autorisé sur les deux bandes →
2 entrées (1 sur chaque bande), mais **1 seul** appareil pour votre limite.
C'est pourquoi votre liste de 7 entrées ne représente que 6 appareils distincts
(`6 / 10` dans le compteur). Ces deux compteurs sont affichés séparément dans
l'interface, avec le détail par bande :

```
Dieu voit tous (2.4GHz) : 2/8 entrées
HUAWEI-5G-naY3 (5GHz)   : 5/8 entrées
```

---

## 9. Sécurité

### Une seule session à la fois

Le routeur n'accepte qu'**une session d'administration active** : lorsqu'un
second client se connecte, la session précédente est chassée. MacGuard
sérialise donc l'accès au routeur avec un **verrou de session**
(`data/router.lock`, libéré automatiquement si le processus s'arrête) :

- le serveur web détient le verrou pendant toute sa durée de vie ;
- une commande CLI refusée affiche un message explicite :

```
✗ Un autre processus MacGuard utilise déjà la session du routeur.
  Le routeur n'accepte qu'une seule session d'administration à la fois :
  arrêtez le serveur web (Ctrl+C) avant d'utiliser la CLI, ou utilisez l'interface web.
```

En plus, le client se reconnecte tout seul et réessaie lorsqu'une requête
tombe en `403` (expiration de session).

### Mesures appliquées

- **Écoute locale par défaut.** Sans `WEB_HOST`, le serveur n'écoute que sur `127.0.0.1`.
  `WEB_HOST=0.0.0.0` l'ouvre au LAN (utile depuis le téléphone) ; un avertissement
  s'affiche alors au démarrage (HTTP non chiffré).
- **Clients publics refusés.** Même ouvert au réseau, le serveur répond `403` à toute
  adresse qui n'est pas locale (boucle locale, réseaux privés, lien local).
- **Mot de passe obligatoire.** Le serveur refuse de démarrer sans `WEB_PASSWORD`.
  Comparaison à temps constant (`hmac.compare_digest`).
- **Session par cookie** `HttpOnly` + `SameSite=Strict`, stockée en mémoire
  (invalidée au redémarrage), expiration `WEB_SESSION_HOURS`.
- **Limitation des tentatives** de connexion (8 par 5 minutes).
- **En-têtes de sécurité** : `Content-Security-Policy`, `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- **Aucune origine externe autorisée** (pas de CORS) : l'interface ne peut être
  pilotée que depuis la page servie par MacGuard.
- **Identifiants hors du code** : tout passe par `.env`, ignoré par git.
- Les identifiants ne sont écrits **nulle part** : ni dans la base, ni dans le
  journal, ni dans les logs.

> ⚠️ Le port 80 du routeur reste en HTTP clair sur le LAN : c'est une
> limitation du firmware, pas de MacGuard. Restez sur un réseau de confiance.

---

## 10. Architecture

```
macguard/
├── run.py                      point d'entrée pratique
├── .env.example                modèle de configuration
├── data/                       macguard.db (SQLite) + oui.csv (cache OUI)  [ignoré par git]
└── macguard/
    ├── config.py               lecture du .env, validation
    ├── db.py                   SQLite : devices / events / settings / expirations
    ├── oui.py                  base OUI IEEE (téléchargée une fois, mise en cache)
    ├── service.py              logique métier (autoriser, refuser, limites, découverte)
    ├── monitor.py              thread de surveillance (scrutation périodique)
    ├── cli.py                  commandes en ligne de commande
    ├── router/
    │   ├── client.py           session HTTP, login, lecture/écriture
    │   ├── parsing.py          extraction des données des pages .asp
    │   └── exceptions.py
    └── web/
        ├── server.py           serveur HTTP + API JSON + authentification
        └── static/             index.html, app.js, style.css
```

### Base de données

```sql
devices (mac, ssid, name, vendor, status, first_seen, last_seen,
         last_connected, authorized_at, source, router_domain)  -- UNIQUE(mac, ssid)
events  (ts, action, mac, ssid, name, detail)     -- journal
settings (key, value)                             -- limite, SSID par défaut…
expirations (mac, ssid, authorized_at, expires_at, budget_seconds, used_seconds)  -- UNIQUE(mac, ssid)
```

### Fins d'accès programmées

Le thread de surveillance applique les fins d'accès à chaque cycle
(`Monitor.tick` → `MacGuardService.apply_expirations`) :

- il lit la liste blanche **une seule fois par cycle** (la même lecture sert à
  synchroniser les appareils autorisés) ;
- il ne sollicite l'état du filtrage que lorsqu'un retrait ou un rétablissement
  est réellement nécessaire ;
- à la date/heure de fin, l'entrée `(MAC, SSID)` est supprimée de la liste
  blanche et le statut en base devient `expired` (exclu des « nouveaux
  appareils ») ;
- modifier la date rétablit immédiatement l'entrée, dans la limite des 8 entrées
  par SSID et de la limite d'appareils configurée.

Les fins d'accès sont stockées en base et restent donc visibles même quand la
box est injoignable. La gestion se fait depuis l'interface web, APIs
`POST /api/expiration` et `POST /api/expiration/delete`.

### Forfaits (Wi-Fi « 24 h valable 48 h »)

Les fins d'accès peuvent être remplacées par un **forfait de connexion** :
`expirations.budget_seconds` (0 = mode classique, sans limite) et
`expirations.used_seconds` (temps de connexion déjà consommé) conditionnent
l'accès.

- activation : `POST /api/forfait` (`mac`, `ssid`, `budget_seconds`, `valid_seconds`) ;
- accumulation : `MacGuardService.accumulate_usage` (tick de surveillance) —
  le temps n'est compté que pour les couples `(MAC, SSID)` présents dans
  `connected_keys` (appareil connecté) ;
- coupure : l'accès fonctionne tant que la fenêtre de validité n'est pas passée
  **et** que le budget de connexion n'est pas épuisé.

### Surveillance du trafic (compteurs par appareil)

MacGuard observe désormais le **trafic réseau par appareil** via les compteurs
du routeur :

- **Source** : page de statistiques du routeur (`TRAFFIC_STATS_URL` dans `.env`,
  valeur par défaut `/html/bbsp/statistics/statistics.asp`) ;
- **Collecte** : le thread de surveillance (`Monitor._sync_traffic`) interroge
  cette source à chaque cycle de scrutation (intervalle configurable via
  `POLL_INTERVAL`) ;
- **Compteurs** : octets reçus (`rx_bytes`) / octets envoyés (`tx_bytes`) / total ;
- **Accès** : `GET /api/traffic` (interface web) et `python run.py traffic`
  (ligne de commande).

> ⚠️ Le chemin exact de la page de statistiques dépend du firmware ; à ajuster
> via `TRAFFIC_STATS_URL` si nécessaire. Le parsing est tolérant (aucun compteur
> exploitable → dict vide, la surveillance continue sans plantage).

---

## 11. Tests

```bash
python tests/test_units.py       # tests unitaires (hors ligne)
python tests/test_expirations.py # fins d'accès (hors ligne, routeur simulé)
python tests/test_forfait.py      # forfait « 24 h valable 48 h » (hors ligne, routeur simulé)
python tests/test_router.py      # test d'intégration réel (réversible)
python tests/test_discovery.py   # mode découverte : désactivation + rétablissement
python tests/test_logout.py      # déconnexion de la session du routeur
python tests/test_sessions.py    # comportement du routeur face aux sessions multiples
```

`tests/test_router.py` ajoute une entrée temporaire sur le routeur
(`02:00:00:00:00:01`), vérifie sa présence, la supprime et vérifie qu'elle a
disparu. L'état du routeur est inchangé au terme du test.

> Les tests se connectent au routeur : **arrêtez le serveur web** avant de les
> lancer (le verrou de session, §9, refusera la connexion).

### Installation optionnelle en paquet

```bash
pip install -e .
macguard doctor
macguard web
```

---

## 12. Dépannage

| Symptôme | Cause probable | Solution |
|---|---|---|
| `Routeur injoignable` | IP changée / réseau différent | `ipconfig` pour trouver la passerelle, corriger `ROUTER_URL` |
| `Identifiants du routeur refusés` | mauvais mot de passe | vérifier `ROUTER_USERNAME` / `ROUTER_PASSWORD` |
| `Un autre processus MacGuard utilise déjà la session` | serveur web en cours d'exécution | arrêter le serveur web (Ctrl+C), ou utiliser l'interface web |
| `Jeton 'onttoken' introuvable` | session expirée | relancer la commande (reconnexion automatique) |
| `Limite atteinte` | plafond atteint | `python run.py limit 12` ou retirer un appareil |
| `Le routeur accepte au maximum 8 entrées par SSID` | limite matérielle | retirer une entrée ou utiliser l'autre bande |
| Interface web inaccessible depuis le téléphone | pare-feu Windows | autoriser Python sur le réseau privé |
| Un téléphone connecté n'a pas Internet | MAC non autorisée / MAC rotative | vérifier la MAC réelle (§7) et l'ajouter |

---

## 13. Licence

Usage personnel. Écrivez vos propres identifiants dans `.env` — ne committez
jamais le fichier.
