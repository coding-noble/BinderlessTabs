import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Relative asset paths, so the built `dist/` works on any static host
  // (GitHub Pages project URLs, Netlify, Cloudflare Pages) without changes.
  base: './',
})
