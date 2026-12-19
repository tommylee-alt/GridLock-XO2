import {readFileSync} from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {version: string};

export default defineConfig({
  define: {__APP_VERSION__: JSON.stringify(pkg.version)},
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'Gridlock XO',
        short_name: 'Gridlock XO',
        description: 'Tic-tac-toe with a twist: Bolt mode, smart AI, and ranked online play.',
        theme_color: '#081022',
        background_color: '#081022',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        categories: ['games'],
        icons: [
          {src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any'},
          {src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any'},
          {src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/ws/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
      '/ws': {target: 'ws://localhost:8787', ws: true},
    },
  },
});
