import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Online games need the server too. Start it next to this one: npm run dev:server
  server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true } } },
  plugins: [
    react(),
    // Writes the web app manifest and the service worker: what makes the site install to
    // the Home Screen and open without a connection.
    VitePWA({
      // Wait for a tap on "Update available", rather than reloading by itself.
      registerType: 'prompt',
      manifest: {
        id: '/',
        name: 'Meridian',
        short_name: 'Meridian',
        description: 'A calm, fast strategy game of territory and conquest.',
        lang: 'en',
        start_url: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#F4F2ED',
        theme_color: '#F4F2ED',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          // Android may crop this one into a circle, which its margin allows for.
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Keep every file of the app on the phone.
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        // Not the daily puzzle while it is a prototype. It always comes from the server, so
        // that everybody who tests it has the same version.
        globIgnores: ['daily/**'],
        // Every address the phone doesn't know opens the menu, except those of the daily
        // puzzle (docs/DAILY.md). People only get this with their next update, so it has to
        // be live for a while before anyone shares a link to the puzzle.
        navigateFallbackDenylist: [/^\/daily/],
      },
    }),
  ],
});
