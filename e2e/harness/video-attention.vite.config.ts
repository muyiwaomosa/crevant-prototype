// TEST ONLY: builds the PTS-2 video attention evidence harness into e2e-dist/ (never deployed; dist/ and the public
// site build are untouched). The fixture video (e2e/fixtures/video) is served as its public folder.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: fileURLToPath(new URL('./video-attention', import.meta.url)),
  publicDir: fileURLToPath(new URL('../fixtures/video', import.meta.url)),
  plugins: [react()],
  build: { outDir: fileURLToPath(new URL('../../e2e-dist/video-attention', import.meta.url)), emptyOutDir: true },
})
