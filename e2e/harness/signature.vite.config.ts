// TEST ONLY: builds the Cobalt Signature screenshot harness (SP-UX-001) into e2e-dist/ (never
// deployed; dist/ and the public site build are untouched).
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// src/public/policies/served.ts imports the Staging review texts as a virtual module (vite.config.ts). This harness
// carries none: an empty map, exactly as in every non-Staging build.
const POLICY_REVIEW_MODULE = 'virtual:crevant-policy-review-texts'
const noPolicyReviewTexts = {
  name: 'crevant-policy-review-texts-none',
  resolveId: (id: string) => (id === POLICY_REVIEW_MODULE ? `\0${POLICY_REVIEW_MODULE}` : undefined),
  load: (id: string) => (id === `\0${POLICY_REVIEW_MODULE}` ? 'export default {}\n' : undefined),
}

export default defineConfig({
  root: fileURLToPath(new URL('./signature', import.meta.url)),
  // The real brand assets and the tour's sample portraits and photos.
  publicDir: fileURLToPath(new URL('../../public', import.meta.url)),
  plugins: [react(), tailwindcss(), noPolicyReviewTexts],
  // The sign-in page reads the build flags: a local, non-production build. The SP-PRODUCT-005 My Split sample
  // preview is on here, as on a Staging build, so it can be photographed (this harness is never deployed).
  define: { __CREVANT_PRODUCTION_SITE__: 'false', __CREVANT_ALLOW_INDEXING__: 'false', __CREVANT_MEMBER_APP_BUILD__: 'false', __CREVANT_STAGING_PREVIEW__: 'true', __CREVANT_POLICY_REVIEW__: 'false' },
  build: { outDir: fileURLToPath(new URL('../../e2e-dist/signature', import.meta.url)), emptyOutDir: true },
})
