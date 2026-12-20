import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.macguard.wifi',
  appName: 'MacGuard',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#EEF2F8',
    allowMixedContent: false,
  },
};

export default config;
