// Build-time flags, set by vite.config.ts. Both are true only in an approved
// Vercel Production build of the public site (see scripts/guard-build-target.mjs);
// everywhere else (Previews, local, tests) they are false.
declare const __CREVANT_PRODUCTION_SITE__: boolean
declare const __CREVANT_ALLOW_INDEXING__: boolean
// True only in a member app build (the splitpost-app project; scripts/build.mjs
// sets CREVANT_MEMBER_APP_BUILD for it). Always false in the public site build.
declare const __CREVANT_MEMBER_APP_BUILD__: boolean
// SP-PRODUCT-005: true only in a non-Production full app build pointing at the staging (pilot) Supabase project
// (scripts/staging-preview.mjs): the Staging-only My Split sample preview. False (dead code) everywhere else.
declare const __CREVANT_STAGING_PREVIEW__: boolean
