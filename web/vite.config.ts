import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
