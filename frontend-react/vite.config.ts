import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// En développement (`npm run dev`) et en aperçu (`npm run preview`), les appels
// `/api/...` sont relayés vers le serveur MacGuard local qui tourne sur le
// port 8080 (MacGuard.exe ou `python run.py web`).
const backend = {
  '/api': {
    target: 'http://127.0.0.1:8080',
    changeOrigin: false,
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
