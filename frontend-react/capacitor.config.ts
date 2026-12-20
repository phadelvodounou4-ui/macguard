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
  plugins: {
    // Les requêtes passent par le client HTTP natif Android : pas de blocage
    // CORS / contenu mixte, et le jeton Bearer est envoyé explicitement.
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
