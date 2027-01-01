import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const rawBase = process.env.VITE_BASE_PATH || '/';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

const normalizeWoff2Variations = {
  name: 'normalize-woff2-variations',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!/\.css(\?|$)/.test(id) || !code.includes('woff2-variations')) return null;
    return {
      code: code.replace(/format\((['"]?)woff2-variations\1\)/g, 'format($1woff2$1)'),
      map: null,
    };
  },
};

export default defineConfig({
  base,
  plugins: [
    normalizeWoff2Variations,
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'pwa-maskable-512x512.png'],
      manifest: {
        id: base,
        name: 'Séquentia',
        short_name: 'Séquentia',
        description: 'Générateur de fiches de révision, prise de cours Markdown et entraînement Anki hors ligne.',
        theme_color: '#DD0033',
        background_color: '#07080A',
        display: 'standalone',
        start_url: base,
        scope: base,
        lang: 'fr',
        icons: [
          {
            src: `${base}icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}pwa-maskable-512x512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        importScripts: ['push-sw.js'],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,ttf,otf,mjs}'],
        globIgnores: [
          '**/node_modules/**/*',
          'sw.js',
          'workbox-*.js',
          'assets/aistudio/**',
          'og-image.jpg',
          '**/*-cyrillic*',
          '**/*-vietnamese*',
          '**/*-greek-ext*',
        ],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\.(?:woff2?|ttf|otf)(?:\?.*)?$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'sequentia-fonts-cache',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: { host: '0.0.0.0', port: 3000, allowedHosts: true },
  test: { environment: 'jsdom', globals: true, include: ['tests/**/*.test.{ts,tsx}'] },
});
