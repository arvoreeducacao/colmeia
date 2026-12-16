import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'candidate',
  base: '/public/trial/',
  plugins: [react()],
  build: { outDir: '../dist/candidate', emptyOutDir: true },
  server: { port: 5174, proxy: { '/public/recruiting': { target: 'http://localhost:3000', ws: true } } },
})
