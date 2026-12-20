import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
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
