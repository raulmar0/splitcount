import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Keep the runtime cached across app updates on mobile connections.
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// }] } },
    },
  },
  plugins: [
    react(),
    VitePWA({
      // Activate the new cache for the next navigation without reloading open forms.
      manifest: false,
      injectRegister: 'script',
      registerType: 'prompt',
      includeAssets: ['manifest.webmanifest', 'brand/icon-192.png', 'brand/icon-512.png', 'brand/apple-touch-icon.png'],
      workbox: {
        importScripts: ['push-worker.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,jpg}'],
        // Link previews and sharing need a connection anyway; oaxaca.jpg is no longer shown.
        globIgnores: ['brand/buenpar-symbol.png', 'brand/splitcount-symbol.png', 'brand/og.jpg', 'brand/invite.jpg', 'oaxaca.jpg'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: false,
        // Shared data always uses the API; only the static app is cached.
        runtimeCaching: [],
      },
    }),
  ],
  base: './',
});
