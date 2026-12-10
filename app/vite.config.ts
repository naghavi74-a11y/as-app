import { defineConfig, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The test server forwards /ext/... requests to outside services (prices and blockchains),
 * so the browser never has to call them directly. The released app will use our own server in Iran.
 */
const ext = (target: string, name: string): ProxyOptions => ({
  target,
  changeOrigin: true,
  secure: true,
  rewrite: (p) => p.replace(new RegExp(`^/ext/${name}`), ''),
  headers: { 'User-Agent': 'AS-app/0.1' },
});

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/ext/nobitex': ext('https://api.nobitex.ir', 'nobitex'),
      '/ext/trongrid': ext('https://api.trongrid.io', 'trongrid'),
      '/ext/toncenter': ext('https://toncenter.com', 'toncenter'),
      '/ext/eth': ext('https://ethereum-rpc.publicnode.com', 'eth'),
      '/ext/bsc': ext('https://bsc-rpc.publicnode.com', 'bsc'),
      '/ext/mempool': ext('https://mempool.space', 'mempool'),
    },
  },
});
