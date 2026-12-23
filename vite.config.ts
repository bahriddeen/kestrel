import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { aiMiddleware } from './server/ai.mjs';

const sfx = 'public/assets/sfx/index.json'; // written by `npm run sounds`; the repository comes without recordings

export default defineConfig({
  base: './', // so the same build runs at the top of an address and in a folder, as on GitHub Pages
  define: { 'import.meta.env.SFX': existsSync(sfx) ? readFileSync(sfx, 'utf8') : '[]' },
  plugins: [react(), { name: 'aegis-backend', configureServer(s) { s.middlewares.use(aiMiddleware()); } }],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  server: { port: 5173, strictPort: true, host: '127.0.0.1' },
});
