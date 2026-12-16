import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { resetNavigateAllowlist, resetNavigateDenylist } from './src/domain/passwordReset.ts'

// The website build registers the service worker. The store build does not.
const nativeShell = process.env.DYF_NATIVE_SHELL === '1'

export default defineConfig({
  plugins: [
    react(),
    ...(nativeShell
      ? []
      : [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon-32.png', 'icons/*.png', 'brand/*.png', 'welcome-horses-poster.jpg'],
      manifest: {
        name: 'Did You Feed?',
        short_name: 'Did You Feed?',
        description: "Everyone who helps, on the same page. See what each animal needs, what's already done, and who did it.",
        theme_color: '#2b2420',
        background_color: '#F1D3B2',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        cacheId: 'did-you-feed-129',
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,woff}'],
        // The welcome clip is about 2MB. Leave it out of the precache so the
        // service worker does not try to store it. The page fetches it when shown.
        globIgnores: ['**/welcome-horses.mp4', '**/version.json'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: resetNavigateDenylist,
        navigateFallbackAllowlist: resetNavigateAllowlist,
        importScripts: ['push-sw.js'],
      },
      devOptions: { enabled: true },
    }),
        ]),
  ],
  server: { host: '0.0.0.0', port: 43123, strictPort: true },
  preview: { host: '0.0.0.0', port: 43123, strictPort: true },
})
