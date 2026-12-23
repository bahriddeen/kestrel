// Extra dev server with its own dependency cache, so several can run side by side: node tools/dev-server.mjs 5173
import { createServer } from 'vite';
const port = +(process.argv[2] ?? 5173);
const s = await createServer({ cacheDir: `node_modules/.vite-${port}`, server: { port, strictPort: true, host: '127.0.0.1', hmr: !process.env.NO_HMR } });
await s.listen();
s.printUrls();
