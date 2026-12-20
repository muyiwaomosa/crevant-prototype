// Staging review texts of the member documents (SP-PRODUCT-005 policy update).
//
// A "review" version (for example 1.5-review) is a draft text the founder is
// reviewing on Staging before deciding whether to publish it. It is never a
// published version:
//
//   * it is never the current text of a document (src/public/policies/approved.ts
//     refuses it, and scripts/check-policy-versions.mjs fails);
//   * it is never kept in the archive of published texts;
//   * its text lives only in docs/policies/interim-1.0/review/ and is bundled
//     only in a Staging build: the full app, not built for Vercel Production,
//     pointing at the staging Supabase project (policyReviewBuild below; in
//     that build vite.config.ts makes POLICY_REVIEW_MODULE a glob of the
//     folder and sets __CREVANT_POLICY_REVIEW__). Every other
//     build (member Production, the public site, local builds against anything
//     but staging, the tests) carries no review text at all;
//   * the app offers it only when the database requires exactly that version
//     (the existing safeguard, src/public/policies/served.ts), so it is shown
//     only on Staging, and only once the founder requires it there;
//   * member Production can never require it: the check fails if
//     config/member-production-policies.json or a migration names one, because
//     no Production build could offer it.
//
// Imported by vite.config.ts and scripts/check-policy-versions.mjs.

/** A review label: a publishable version whose suffix starts with "review" (the database accepts it as is). */
export const REVIEW_VERSION = /^[1-9][0-9]{0,3}\.[0-9]{1,4}-review[a-z0-9]{0,10}$/

/**
 * The module src/public/policies/served.ts imports the review texts from. vite.config.ts provides it: in a Staging
 * build, a glob of POLICY_REVIEW_DIR; in every other build, an empty map that never names the folder, so not even an
 * unreferenced chunk of a review text is emitted.
 */
export const POLICY_REVIEW_MODULE = 'virtual:crevant-policy-review-texts'

/** Where review texts are kept: <current file name>-<review version>.md. */
export const POLICY_REVIEW_DIR = 'docs/policies/interim-1.0/review'

export function isReviewVersion(version) {
  return typeof version === 'string' && REVIEW_VERSION.test(version)
}

const normalise = (url) => String(url ?? '').trim().replace(/\/+$/, '').toLowerCase()

/**
 * Whether this build may carry the review texts: only the full app (never the
 * public site), never a Vercel Production build, and only against the staging
 * Supabase project. Anything missing or unexpected: false (fail closed).
 */
export function policyReviewBuild(env, mode, stagingRef) {
  if (mode === 'site') return false
  if ((env.VERCEL_ENV || '').trim().toLowerCase() === 'production') return false
  if (typeof stagingRef !== 'string' || !/^[a-z0-9]{20}$/.test(stagingRef)) return false
  return normalise(env.VITE_SUPABASE_URL) === `https://${stagingRef}.supabase.co`
}
