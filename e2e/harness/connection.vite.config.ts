// TEST ONLY: builds the Connection progression (SP-GAM-002) screenshot harness into e2e-dist/ (never
// deployed; dist/ and the public site build are untouched).
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: fileURLToPath(new URL('./connection', import.meta.url)),
  // The real brand assets.
  publicDir: fileURLToPath(new URL('../../public', import.meta.url)),
  plugins: [react(), tailwindcss()],
  build: { outDir: fileURLToPath(new URL('../../e2e-dist/connection', import.meta.url)), emptyOutDir: true },
})
