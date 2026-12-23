// SP-PRODUCT-005 UI corrections (founder, Dec 19): whether a build may offer the Staging-only sample preview of My
// Split (src/app/splitPreview.tsx), decided at build time and compiled in as __CREVANT_STAGING_PREVIEW__
// (vite.config.ts). True only for the full app (never the public site), never for a Vercel Production build, and only
// when the build points at exactly the staging (pilot) Supabase project from config/supabase-projects.json. Every
// other build (Production, the member Production project, a local stack, no Supabase at all, tests) gets false, so the
// preview's code is dead and removed from the bundle; scripts/check-member-app-bundle.mjs fails a Production build
// that contains its marker. Never decided by a URL or anything a visitor can set.
import { REF, loadProjectRefs } from './supabase-projects.mjs'

/** In the preview's code only (src/app/splitPreview.tsx): its presence in a Production bundle fails the build. */
export const STAGING_PREVIEW_MARKER = 'splitpost-staging-sample-preview'

/**
 * SP-PRODUCT-007: in the Staging-only Support Creator prototype's code only (src/app/supportPrototype.tsx): its
 * presence in a Production bundle fails the build. The nonfinancial Support sheet loads the prototype only behind
 * __CREVANT_STAGING_PREVIEW__, so a Production build never contains it.
 */
export const SUPPORT_PROTOTYPE_MARKER = 'splitpost-staging-support-prototype'

export function stagingPreviewBuild(env, mode = 'app', refs = loadProjectRefs()) {
  if (mode === 'site') return false
  if ((env.VERCEL_ENV || '').trim().toLowerCase() === 'production') return false
  const staging = refs?.staging
  if (!staging || !REF.test(staging)) return false
  const url = (env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '')
  return url === `https://${staging}.supabase.co`
}
