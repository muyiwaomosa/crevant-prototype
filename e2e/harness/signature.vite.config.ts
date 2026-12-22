// TEST ONLY: builds the Cobalt Signature screenshot harness (SP-UX-001) into e2e-dist/ (never
// deployed; dist/ and the public site build are untouched).
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// The member documents' Staging review texts (vite.config.ts) are never in this harness: the module is an empty map.
const noPolicyReviewTexts: Plugin = {
  name: 'harness-no-policy-review-texts',
  resolveId: (id) => (id === 'virtual:crevant-policy-review-texts' ? '\0virtual:crevant-policy-review-texts' : undefined),
  load: (id) => (id === '\0virtual:crevant-policy-review-texts' ? 'export default {}\n' : undefined),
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
