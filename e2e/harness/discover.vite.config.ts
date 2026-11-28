// TEST ONLY: serves the Discover screenshot harness (e2e/harness/discover).
// Never deployed; dist/ and the app and site builds are untouched.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: fileURLToPath(new URL('./discover', import.meta.url)),
  plugins: [react(), tailwindcss()],
  // Every path (the app's routes) is served the one page.
  appType: 'spa',
  define: { __CREVANT_PRODUCTION_SITE__: 'false', __CREVANT_ALLOW_INDEXING__: 'false', __CREVANT_MEMBER_APP_BUILD__: 'false' },
  server: { port: 5199, strictPort: true, fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
})
