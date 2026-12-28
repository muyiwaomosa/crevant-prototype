// TEST ONLY: builds the Community Champions evidence harness (SP-UX-002 v1.3 S7) into e2e-dist/ (never
// deployed; dist/ and the public site build are untouched).
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: fileURLToPath(new URL('./champions', import.meta.url)),
  // The real brand assets.
  publicDir: fileURLToPath(new URL('../../public', import.meta.url)),
  plugins: [react(), tailwindcss()],
  build: { outDir: fileURLToPath(new URL('../../e2e-dist/champions', import.meta.url)), emptyOutDir: true },
})
