import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The API runs separately (server/); proxying keeps requests same-origin in development.
    proxy: {
      '/api': process.env.API_URL ?? 'http://localhost:3000',
    },
  },
});
