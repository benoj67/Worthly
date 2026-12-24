import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // GitHub Pages serves the project from /Worthly/, while Cloudflare serves it at /.
  base: process.env.VITE_BASE_PATH ?? (process.env.GITHUB_ACTIONS ? '/Worthly/' : '/'),
  devtools: {
    apply: 'serve',
  },
  plugins: [
    react(),
    tailwindcss(),
  ],
})
