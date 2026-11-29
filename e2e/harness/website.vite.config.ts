// TEST ONLY: serves the website app-screens harness (e2e/harness/website), used
// to capture the five HOW screens of the public website. Never deployed;
// dist/ and the app and site builds are untouched.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: fileURLToPath(new URL('./website', import.meta.url)),
  // The real public assets: the sample people and post photos are the licensed stock photos of the asset register.
  publicDir: fileURLToPath(new URL('../../public', import.meta.url)),
  plugins: [react(), tailwindcss()],
  // Every path (the app's routes) is served the one page.
  appType: 'spa',
  define: { __CREVANT_PRODUCTION_SITE__: 'false', __CREVANT_ALLOW_INDEXING__: 'false', __CREVANT_MEMBER_APP_BUILD__: 'false' },
  server: { port: 5198, strictPort: true, fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
})
