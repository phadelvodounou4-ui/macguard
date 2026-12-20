# MacGuard — Frontend React (Vite + Tailwind CSS v4)

Projet React autonome reconstitué à partir des fichiers envoyés. Il embarque un
état simulé local (`localStorage`), sans backend : il sert de maquette
fonctionnelle de l'interface MacGuard.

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
│   ├── data/initialState.ts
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

## Lancer le projet

```powershell
cd "C:\Users\ORIGINAL\Desktop\macguard-frontend-react"
npm install
npm run dev        # http://127.0.0.1:5173
```

Autres commandes :

```powershell
npm run build      # vérifie les types puis génère dist/
npm run preview    # sert dist/ sur http://127.0.0.1:4173
npm run typecheck  # tsc --noEmit uniquement
```

## Corrections apportées aux fichiers d'origine

- `types.ts` : l'interface `PromptOptions` était coupée, elle a été refermée.
- `utils/format.ts` : ligne de texte parasite retirée en fin de fichier.
- Les fichiers source ont été déplacés dans `src/` pour correspondre à
  `index.html` (`<script src="/src/main.tsx">`).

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

- MacGuard déployé reste l'application JavaScript vanilla (`v2/`). Ce projet
  React est indépendant et ne consomme pas l'API du serveur MacGuard.
- `manifest.json` provient du projet d'origine (métadonnées AI Studio), il n'est
  pas référencé par `index.html`.
