import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { aiMiddleware } from './server/ai.mjs';

export default defineConfig({
  plugins: [react(), { name: 'aegis-backend', configureServer(s) { s.middlewares.use(aiMiddleware()); } }],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  server: { port: 5173, strictPort: true, host: '127.0.0.1' },
});
