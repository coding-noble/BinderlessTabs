import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // Installable, and works with no connection (a gig without Wi-Fi): every file of the app is
    // cached on the first visit. Songs live in the browser or a chosen folder, never online.
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Binderless Tabs',
        short_name: 'Binderless',
        description: 'Chord songs and sheet music, with transposing, chord diagrams, auto-scroll, pedals and setlists.',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#121316',
        theme_color: '#121316',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
        // On Android, text shared from another app (a song on a web page) opens Import.
        share_target: { action: './', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico}'],
        // pdf.js's worker is over the default 2 MB limit.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
      },
    }),
  ],
  // Relative asset paths, so the built `dist/` works on any static host
  // (GitHub Pages project URLs, Netlify, Cloudflare Pages) without changes.
  base: './',
})
