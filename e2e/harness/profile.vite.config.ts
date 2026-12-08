// TEST ONLY: builds the profile screenshot harness into e2e-dist/ (never
// deployed; dist/ and the public site build are untouched).
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: fileURLToPath(new URL('./profile', import.meta.url)),
  // The real brand assets and the tour's sample photographs.
  publicDir: fileURLToPath(new URL('../../public', import.meta.url)),
  plugins: [react(), tailwindcss()],
  build: { outDir: fileURLToPath(new URL('../../e2e-dist/profile', import.meta.url)), emptyOutDir: true },
})
