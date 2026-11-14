import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// L'appli est servie sous fabienjegu.fr/quiz : Caddy retire le préfixe avant de proxyfier vers le
// serveur Node (qui reste à la racine), mais les URLs générées côté navigateur (assets, routes,
// lien d'invitation) doivent le porter. Répercuté sur le basename du routeur et le lien
// d'invitation via import.meta.env.BASE_URL.
const BASE = '/quiz/'

// Précharge les polices visibles dès le premier écran (corps de texte + logo) : sans ça le
// navigateur ne les découvre qu'après avoir téléchargé et parsé le CSS.
const PRELOAD_FONTS = [/space-grotesk-latin-wght-normal.*\.woff2$/, /orbitron-latin-900-normal.*\.woff2$/]

function preloadFonts(): Plugin {
  return {
    name: 'preload-fonts',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle) return
        return Object.keys(ctx.bundle)
          .filter((f) => PRELOAD_FONTS.some((re) => re.test(f)))
          .map((f) => ({
            tag: 'link',
            attrs: { rel: 'preload', href: `${BASE}${f}`, as: 'font', type: 'font/woff2', crossorigin: '' },
            injectTo: 'head' as const,
          }))
      },
    },
  }
}

export default defineConfig({
  base: BASE,
  plugins: [react(), tailwindcss(), preloadFonts()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          // Pas de groupe forcé pour motion : Rollup doit pouvoir séparer le runtime léger
          // (m/LazyMotion, chargé au démarrage) des features domAnimation (chunk async).
          if (/[\\/](socket\.io-client|socket\.io-parser|engine\.io-client|engine\.io-parser)[\\/]/.test(id)) return 'socket'
          if (/[\\/](react-router|react-router-dom|@remix-run)[\\/]/.test(id)) return 'router'
          if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react'
        },
      },
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    warmup: {
      clientFiles: ['./src/main.tsx', './src/pages/Home.tsx', './src/pages/Login.tsx'],
    },
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
})
