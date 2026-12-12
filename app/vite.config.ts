import { defineConfig, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The test server forwards /ext/... requests to outside services (prices and blockchains),
 * so the browser never has to call them directly. The released app will use our own server in Iran.
 */
const ext = (target: string, name: string, keepBrowserAgent = false): ProxyOptions => ({
  target,
  changeOrigin: true,
  secure: true,
  rewrite: (p) => p.replace(new RegExp(`^/ext/${name}`), ''),
  // Nobitex answers normal browsers; the others get a plain app name.
  headers: keepBrowserAgent ? {} : { 'User-Agent': 'AS-app/0.1' },
});

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // api.nobitex.ir stopped answering from Iranian networks (Dec 2026); apiv2 is Nobitex's current API address.
      '/ext/nobitex': ext('https://apiv2.nobitex.ir', 'nobitex', true),
      '/ext/trongrid': ext('https://api.trongrid.io', 'trongrid'),
      '/ext/toncenter': ext('https://toncenter.com', 'toncenter'),
      '/ext/eth': ext('https://ethereum-rpc.publicnode.com', 'eth'),
      '/ext/bsc': ext('https://bsc-rpc.publicnode.com', 'bsc'),
      '/ext/mempool': ext('https://mempool.space', 'mempool'),
      '/ext/blockstream': ext('https://blockstream.info', 'blockstream'),
    },
  },
});
