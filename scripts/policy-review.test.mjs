// Tests for the Staging review texts of the member documents (scripts/policy-review.mjs): which builds may carry
// them. Every doubt fails closed. Run with: node --test scripts/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { POLICY_REVIEW_DIR, POLICY_REVIEW_MODULE, REVIEW_VERSION, isReviewVersion, policyReviewBuild } from './policy-review.mjs'
import { loadProjectRefs } from './supabase-projects.mjs'

const REFS = loadProjectRefs()
const STAGING = `https://${REFS.staging}.supabase.co`

test('review labels: a publishable version with a "review" suffix, nothing else', () => {
  for (const v of ['1.5-review', '1.6-review', '1.2-review2', '10.0-reviewb']) assert.ok(isReviewVersion(v), v)
  for (const v of ['1.5-interim', '1.5', '1.5-reviewer-x', '0.5-review', '1.5-Review', '1.5-preview', ' 1.5-review', null, undefined]) assert.ok(!isReviewVersion(v), String(v))
  // The database accepts every review label (ops.policy_requirements, ops.champions_privacy_versions).
  const db = /^[1-9][0-9]{0,3}\.[0-9]{1,4}(-[a-z0-9]{1,16})?$/
  for (const v of ['1.5-review', '1.2-review2']) assert.ok(db.test(v), v)
})

test('the app and the CI check use the same review rule and folder', () => {
  const registry = readFileSync(new URL('../src/public/policies/registry.ts', import.meta.url), 'utf8')
  const served = readFileSync(new URL('../src/public/policies/served.ts', import.meta.url), 'utf8')
  assert.ok(registry.includes(`export const REVIEW_VERSION = ${REVIEW_VERSION.toString()}`), 'registry.ts REVIEW_VERSION matches scripts/policy-review.mjs')
  assert.ok(served.includes(`export const POLICY_REVIEW_DIR = '${POLICY_REVIEW_DIR}'`))
  // served.ts never globs the review folder itself: it reads the texts only from the module vite.config.ts provides.
  assert.ok(!served.includes(`import.meta.glob('/${POLICY_REVIEW_DIR}`))
  assert.ok(served.includes(`import reviewTexts from '${POLICY_REVIEW_MODULE}'`))
})

test('a Staging build carries review texts: the full app, not for Vercel Production, against staging', () => {
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: STAGING }, 'app', REFS.staging), true)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: `${STAGING}/`, VERCEL_ENV: 'preview' }, 'app', REFS.staging), true)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: STAGING, VERCEL_ENV: 'development' }, 'app', REFS.staging), true)
})

test('every other build carries none: Production, the public site, another project, no project, a broken list', () => {
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: STAGING, VERCEL_ENV: 'production' }, 'app', REFS.staging), false)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: STAGING, VERCEL_ENV: ' Production ' }, 'app', REFS.staging), false)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: STAGING }, 'site', REFS.staging), false)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: `https://${REFS.memberProduction}.supabase.co`, VERCEL_ENV: 'preview' }, 'app', REFS.staging), false)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: `https://${REFS.production}.supabase.co` }, 'app', REFS.staging), false)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321' }, 'app', REFS.staging), false)
  assert.equal(policyReviewBuild({}, 'app', REFS.staging), false)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: STAGING }, 'app', null), false)
  assert.equal(policyReviewBuild({ VITE_SUPABASE_URL: 'https://.supabase.co' }, 'app', ''), false)
})

test('vite.config.ts compiles the flag from policyReviewBuild, and globs the review folder only in that build', () => {
  const vite = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
  assert.match(vite, /__CREVANT_POLICY_REVIEW__: JSON\.stringify\(policyReview\)/)
  assert.match(vite, /policyReview = policyReviewBuild\(/)
  assert.match(vite, /return policyReview\s*\?\s*`export default import\.meta\.glob\('\/\$\{POLICY_REVIEW_DIR\}\/\*\.md'/)
  assert.match(vite, /: 'export default \{\}\\n'/)
})
