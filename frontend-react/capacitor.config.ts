import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.macguard.wifi',
  appName: 'MacGuard',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Le serveur MacGuard tourne sur le PC en HTTP simple (réseau Wi-Fi local).
    cleartext: true,
  },
  android: {
    backgroundColor: '#EEF2F8',
    allowMixedContent: true,
  },
  // Les requêtes passent par le fetch de la WebView (CORS géré par le serveur
  // MacGuard, jeton Bearer envoyé dans l'en-tête Authorization). Le plugin
  // natif CapacitorHttp est désactivé : sur Android il interroge le cookie
  // store de la WebView et reste bloqué sur une requête HTTP en clair.
  plugins: {
    CapacitorHttp: {
      enabled: false,
    },
  },
};

export default config;
