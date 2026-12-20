# MacGuard — Frontend React (Vite + Tailwind CSS v4)

Interface React de MacGuard, reliée à l'API réelle du serveur MacGuard
(`/api/state`, `/api/login`, `/api/authorize`, etc.). Le build est copié dans
`macguard/web/static/app/` et servi à la racine (`http://127.0.0.1:8080/`)
par `MacGuard.exe` / `python run.py web`.

## Structure

```
macguard-frontend-react/
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── manifest.json
├── public/
│   └── src/assets/images/        ← visuels de l'interface (placeholders à remplacer)
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css
│   ├── types.ts
│   ├── vite-env.d.ts
│   ├── api/macguard.ts            ← client HTTP + adaptation de /api/state
│   ├── data/initialState.ts       ← types/constantes partagés (plus d'état simulé)
│   ├── utils/format.ts
│   ├── components/
│   │   ├── ActionHelpers.tsx
│   │   ├── Modals.tsx
│   │   ├── LoginScreen.tsx
│   │   └── ui.tsx
│   └── views/
│       ├── OverviewViews.tsx
│       ├── ControlViews.tsx
│       ├── SystemViews.tsx
│       └── GuideView.tsx
└── README.md
```

## Fonctionnement

- Au chargement, l'application interroge `GET /api/state`. Si le serveur
  répond `401`, l'écran de connexion s'affiche ; le mot de passe est vérifié
  par `POST /api/login` (cookie de session MacGuard).
- Toutes les actions (autoriser, refuser, bloquer, retirer, renommer,
  programmations, forfait 24 h/48 h, filtrage MAC, découverte, limite, seuil,
  routeur) appellent les points d'entrée réels de l'API puis rechargent
  l'état. L'état est aussi rafraîchi automatiquement toutes les 5 secondes.
- Les identifiants affichés dans « Utilisateurs & sécurité » viennent de
  `GET /api/credentials` (divulgation limitée au PC local par le serveur).

## Lancer le projet

Le serveur MacGuard doit tourner sur `http://127.0.0.1:8080` (MacGuard.exe ou
`python run.py web`). `vite.config.ts` relaie `/api` vers ce serveur.

```powershell
npm install
npm run dev        # http://127.0.0.1:5173
```

Autres commandes :

```powershell
npm run build      # vérifie les types puis génère dist/
npm run preview    # sert dist/ sur http://127.0.0.1:4173 (proxy /api inclus)
npm run typecheck  # tsc --noEmit uniquement
```

## Déployer dans l'application MacGuard

```powershell
npm run build
# copier dist/ vers macguard/web/static/app/
# puis reconstruire MacGuard.exe : python build_pc.py
```

Le serveur sert `static/app/index.html` à la racine, `/assets/...` et
`/src/assets/...` depuis ce même dossier. L'ancienne interface vanilla reste
accessible en secours sur `/v2`.

## Visuels

Les 5 images référencées par le code (`/src/assets/images/*.jpg`) sont des
placeholders générés (dégradés indigo). Remplacez-les dans
`public/src/assets/images/` par les visuels 3D d'origine en gardant les mêmes
noms de fichiers :

- `hero_router_3d_1797724086972.jpg`
- `login_studio_3d_1797724084651.jpg`
- `card_discovery_3d_1797724087232.jpg`
- `card_shield_3d_1797724086887.jpg`
- `card_schedule_3d_1797724085644.jpg`

## Notes

- `manifest.json` provient du projet d'origine (métadonnées AI Studio), il n'est
  pas référencé par `index.html`.

## Version Android (Capacitor)

Ce projet peut générer un APK Android autonome grâce à **Capacitor**. Les
commandes sont :

```powershell
npm run android:add    # compile le bundle puis crée le projet Android
npm run android:sync   # resynchronise le projet Android après un changement
npm run android:open   # ouvre le projet dans Android Studio
```

### Méthode 1 — Sans Android Studio (recommandé)

1. Poussez le projet sur GitHub.
2. Ouvrez l'onglet **Actions** du dépôt.
3. Le workflow **Build Android APK** (fourni dans `.github/workflows/build-apk.yml`)
   compile le bundle, crée le projet Android avec Capacitor, applique les icônes
   et produit `app-debug.apk`.
4. Téléchargez l'artefact **MacGuard-Android-APK**, décompressez-le et
   installez `app-debug.apk` sur votre téléphone Android.

### Méthode 2 — Compiler en local

Prérequis : Node.js ≥ 24, JDK 21, Android Studio + SDK (API 37).

```powershell
npm install
npm run android:add
npm run android:open
```

L'APK embarque localement toute l'interface MacGuard, les visuels 3D, les
polices et le guide d'utilisation (localStorage). Aucun serveur web n'est
nécessaire pour ouvrir et utiliser l'application.
