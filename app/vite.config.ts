import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { forward } from './src/lib/crypto/forward';

const extProxy = (): Plugin => ({
  name: 'as-ext-proxy',
  configureServer(s) {
    s.middlewares.use(forward as never);
  },
  configurePreviewServer(s) {
    s.middlewares.use(forward as never);
  },
});

/**
 * The test server on a computer (npm run dev / Start-Test.bat) also answers /api/… like our real server (Part 6), so
 * login and sync can be tried without Liara: data in app/.data/, and login codes are not sent by SMS but shown in the
 * app (and printed here). Needs Node 22.5 or newer; with an older Node the app simply has no server.
 */
const testApi = (): Plugin => ({
  name: 'as-test-api',
  configureServer(s: ViteDevServer) {
    let handler: Promise<((req: unknown, res: unknown) => Promise<boolean>) | null> | null = null;
    const load = async () => {
      try {
        const root = new URL('../server/src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
        const { makeApi } = await s.ssrLoadModule(root + 'api.ts');
        const { Store } = await s.ssrLoadModule(root + 'store.ts');
        const { consoleSms } = await s.ssrLoadModule(root + 'sms.ts');
        return makeApi({
          store: new Store(new URL('./.data/as.sqlite', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
          sms: consoleSms(),
          secret: 'test-server-only',
          googleClients: (process.env.GOOGLE_CLIENT_IDS || process.env.VITE_GOOGLE_CLIENT_ID || '').split(',').filter(Boolean),
          showCodes: true,
        });
      } catch (e) {
        console.warn('[as] test login server not available:', e instanceof Error ? e.message : e);
        return null;
      }
    };
    s.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/api/')) return next();
      handler ??= load();
      const h = await handler;
      if (!h || !(await h(req, res))) next();
    });
  },
});

export default defineConfig({
  plugins: [testApi(), extProxy(), react()],
  server: { port: 5173 },
});
