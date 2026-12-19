import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

const port = Number(process.env.ENTRE_SYNC_PORT) || 8787;

export default defineConfig({
  plugins: [cloudflare({ inspectorPort: port + 1000 })],
  // Ledger validation uses domain.js but needs neither the UI catalogs nor browser listeners.
  build: { rolldownOptions: { treeshake: { moduleSideEffects: id => !id.endsWith('/src/i18n.js') } } },
  server: { host: '127.0.0.1', port, strictPort: true, cors: false },
});
