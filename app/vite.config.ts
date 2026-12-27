import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { logoKeeper } from './logo-keeper';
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
 * Real SMS: put SMS_PROVIDER, SMS_API_KEY and SMS_TEMPLATE in app/.env.local (never committed; see
 * docs/SERVER-SETUP.md); codes are then sent by SMS and no longer shown. AI_API_KEY (+ AI_BASE_URL, AI_MODEL) there
 * turns on the AI that reads unclear bank SMS.
 */
const testApi = (env: Record<string, string>): Plugin => ({
  name: 'as-test-api',
  configureServer(s: ViteDevServer) {
    let handler: Promise<((req: unknown, res: unknown) => Promise<boolean>) | null> | null = null;
    const load = async () => {
      try {
        const root = new URL('../server/src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
        const { makeApi } = await s.ssrLoadModule(root + 'api.ts');
        const { Store } = await s.ssrLoadModule(root + 'store.ts');
        const { consoleSms, smsFromEnv } = await s.ssrLoadModule(root + 'sms.ts');
        const { aiFromEnv } = await s.ssrLoadModule(root + 'ai.ts');
        const real = env.SMS_PROVIDER && env.SMS_PROVIDER !== 'console' ? smsFromEnv(env) : null;
        if (env.SMS_PROVIDER && !real) console.warn('[as] SMS settings in .env.local are incomplete: codes are only shown in the app');
        if (real) console.log(`[as] login codes are sent by SMS (${real.name})`);
        return makeApi({
          store: new Store(new URL('./.data/as.sqlite', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
          sms: real ?? consoleSms(),
          secret: 'test-server-only',
          googleClients: (env.GOOGLE_CLIENT_IDS || env.VITE_GOOGLE_CLIENT_ID || '').split(',').filter(Boolean),
          showCodes: !real,
          ai: aiFromEnv(env),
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

export default defineConfig(({ mode }) => ({
  plugins: [testApi(loadEnv(mode, process.cwd(), '')), extProxy(), logoKeeper(), react()],
  server: { port: 5173 },
}));
