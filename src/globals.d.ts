// Build-time flags, set by vite.config.ts. Both are true only in an approved
// Vercel Production build of the public site (see scripts/guard-build-target.mjs);
// everywhere else (Previews, local, tests) they are false.
declare const __CREVANT_PRODUCTION_SITE__: boolean
declare const __CREVANT_ALLOW_INDEXING__: boolean
// True only in a member app build (the splitpost-app project; scripts/build.mjs
// sets CREVANT_MEMBER_APP_BUILD for it). Always false in the public site build.
declare const __CREVANT_MEMBER_APP_BUILD__: boolean
// True only in a Staging build: the full app, not for Vercel Production,
// pointing at the staging Supabase project (scripts/policy-review.mjs). Only
// then are Staging review texts of the member documents bundled.
declare const __CREVANT_POLICY_REVIEW__: boolean
// The Staging review texts of the member documents, by path (vite.config.ts,
// scripts/policy-review.mjs): a glob of docs/policies/interim-1.0/review in a
// Staging build, an empty map in every other build.
declare module 'virtual:crevant-policy-review-texts' {
  const texts: Record<string, () => Promise<string>>
  export default texts
}
// SP-PRODUCT-005: true only in a non-Production full app build pointing at the staging (pilot) Supabase project
// (scripts/staging-preview.mjs): the Staging-only My Split sample preview. False (dead code) everywhere else.
declare const __CREVANT_STAGING_PREVIEW__: boolean
