import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import { VitePWA } from 'vite-plugin-pwa';

// En développement (`npm run dev`) et en aperçu (`npm run preview`), les appels
// `/api/...` sont relayés vers le serveur MacGuard local qui tourne sur le
// port 8080 (MacGuard.exe ou `python run.py web`).
const backend = {
  '/api': {
    target: 'http://127.0.0.1:8080',
    changeOrigin: false,
  },
};

// Copie src/assets dans dist/src/assets pour que les URLs relatives
// comme /src/assets/images/... fonctionnent dans le build de production.
const copyUnbundledSrcAssets = {
  name: 'copy-unbundled-src-assets',
  apply: 'build',
  closeBundle() {
    const distDir = path.resolve(process.cwd(), 'dist');
    const srcAssets = path.resolve(process.cwd(), 'src/assets');
    const distAssets = path.resolve(distDir, 'src/assets');
    if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
      fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
    }
  },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    copyUnbundledSrcAssets,
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: [
        'icon.svg',
        'icon-maskable.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
      ],
      manifest: {
        id: '/',
        name: 'MacGuard — Gestion Wi-Fi',
        short_name: 'MacGuard',
        description:
          'Application de gestion des appareils autorisés, filtrage MAC, programmations et surveillance pour box Celtis.',
        theme_color: '#4338CA',
        background_color: '#EEF2F8',
        display: 'standalone',
        orientation: 'portrait-primary',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          {
            name: 'Appareils connectés',
            short_name: 'Connectés',
            url: '/?view=connectes',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'Connecter un appareil',
            short_name: 'Connecter',
            url: '/?view=decouverte',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'Filtrage MAC',
            short_name: 'Filtrage',
            url: '/?view=filtrage',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,jpeg,svg,woff,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: backend,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    proxy: backend,
  },
});
