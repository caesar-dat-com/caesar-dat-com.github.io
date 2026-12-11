import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          // 'three' retirado: la luna 3D ya no se usa (queda la luna ASCII del fondo).
          'framer-motion': ['framer-motion'],
        },
      },
    },
  },
})