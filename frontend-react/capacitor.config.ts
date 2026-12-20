import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.macguard.wifi',
  appName: 'MacGuard',
  webDir: 'dist',
  server: {
    // L'application s'ouvre en http://localhost : le serveur MacGuard est en
    // HTTP simple, et http://localhost évite le blocage "contenu mixte" du
    // navigateur pour les requêtes vers le PC.
    androidScheme: 'http',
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
