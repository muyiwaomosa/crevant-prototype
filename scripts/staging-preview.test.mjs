// SP-PRODUCT-005 UI corrections: the Staging-only My Split sample preview is compiled in only for a non-Production full
// app build that points at the staging (pilot) project, and a Production member app bundle that contains it is refused.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { STAGING_PREVIEW_MARKER, SUPPORT_PROTOTYPE_MARKER, stagingPreviewBuild } from './staging-preview.mjs'
import { MEMBER_APP_MARKER, checkMemberAppBundle } from './check-member-app-bundle.mjs'
import { PROJECTS as REFS } from './check-supabase-target.mjs'

const staging = `https://${REFS.staging}.supabase.co`
const memberProduction = `https://${REFS.memberProduction}.supabase.co`

test('the preview is compiled in only for a Staging (Preview or local) full app build against the staging project', () => {
  assert.equal(stagingPreviewBuild({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: staging }), true)
  assert.equal(stagingPreviewBuild({ VITE_SUPABASE_URL: `${staging}/` }), true)
  // Production, whatever it points at.
  assert.equal(stagingPreviewBuild({ VERCEL_ENV: 'production', VITE_SUPABASE_URL: staging }), false)
  assert.equal(stagingPreviewBuild({ VERCEL_ENV: ' Production ', VITE_SUPABASE_URL: staging }), false)
  assert.equal(stagingPreviewBuild({ VERCEL_ENV: 'production', VITE_SUPABASE_URL: memberProduction }), false)
  // Any other project, a local stack, or none.
  assert.equal(stagingPreviewBuild({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: memberProduction }), false)
  assert.equal(stagingPreviewBuild({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321' }), false)
  assert.equal(stagingPreviewBuild({}), false)
  assert.equal(stagingPreviewBuild({ VITE_SUPABASE_URL: `${staging}.evil.test` }), false)
  // Never the public site build; never without a valid staging reference.
  assert.equal(stagingPreviewBuild({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: staging }, 'site'), false)
  assert.equal(stagingPreviewBuild({ VITE_SUPABASE_URL: staging }, 'app', { staging: null }), false)
})

test('vite.config compiles the decision in; the app reads only the build flag, never a URL alone', () => {
  const v = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
  assert.match(v, /__CREVANT_STAGING_PREVIEW__: JSON\.stringify\(stagingPreviewBuild\(process\.env, site \? 'site' : 'app'\)\)/)
  const flags = readFileSync(new URL('../src/build-flags.ts', import.meta.url), 'utf8')
  assert.match(flags, /export const STAGING_PREVIEW_BUILD: boolean = typeof __CREVANT_STAGING_PREVIEW__ !== 'undefined' && __CREVANT_STAGING_PREVIEW__/)
  const preview = readFileSync(new URL('../src/app/splitPreview.tsx', import.meta.url), 'utf8')
  assert.ok(preview.includes(STAGING_PREVIEW_MARKER), 'the preview carries the marker the Production bundle check looks for')
  assert.match(preview, /if \(!STAGING_PREVIEW_BUILD\) return null/)
})

test('a Production member app bundle that contains the preview is refused; a Staging one may contain it', () => {
  const html = `<!doctype html><html><head>${MEMBER_APP_MARKER}</head></html>`
  const prod = { 'index.html': html, 'assets/index.js': `const u="${memberProduction}";const m="${STAGING_PREVIEW_MARKER}";` }
  assert.ok(checkMemberAppBundle(prod, REFS, 'production').some((p) => /Staging-only My Split sample preview, in a Production build/.test(p)))
  const prodClean = { 'index.html': html, 'assets/index.js': `const u="${memberProduction}";` }
  assert.ok(!checkMemberAppBundle(prodClean, REFS, 'production').some((p) => /sample preview/.test(p)))
  const stagingBundle = { 'index.html': html, 'assets/index.js': `const u="${staging}";const m="${STAGING_PREVIEW_MARKER}";` }
  assert.deepEqual(checkMemberAppBundle(stagingBundle, REFS, 'preview'), [])
})

test('SP-PRODUCT-007: the Support Creator prototype carries its marker, loads only behind the Staging flag, and a Production bundle with it is refused', () => {
  const prototype = readFileSync(new URL('../src/app/supportPrototype.tsx', import.meta.url), 'utf8')
  assert.ok(prototype.includes(`'${SUPPORT_PROTOTYPE_MARKER}'`), 'the prototype carries the marker the Production bundle check looks for')
  assert.match(prototype, /if \(typeof __CREVANT_STAGING_PREVIEW__ === 'undefined' \|\| !__CREVANT_STAGING_PREVIEW__\) return false/)
  const sheet = readFileSync(new URL('../src/app/supportCreator.tsx', import.meta.url), 'utf8')
  // The only runtime import of the prototype is the dynamic one behind the compile-time flag (a type import is erased).
  assert.match(sheet, /if \(typeof __CREVANT_STAGING_PREVIEW__ === 'undefined' \|\| !__CREVANT_STAGING_PREVIEW__\) return null\n\s*prototypeEntry \?\?= lazy\(\(\) => import\('\.\/supportPrototype'\)/)
  assert.deepEqual([...sheet.matchAll(/^import (?!type )[^\n]*'\.\/supportPrototype'/gm)], [])
  const profile = readFileSync(new URL('../src/app/profileSignature.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(profile, /from '\.\/supportPrototype'/)
  const html = `<!doctype html><html><head>${MEMBER_APP_MARKER}</head></html>`
  const prod = { 'index.html': html, 'assets/index.js': `const u="${memberProduction}";const m="${SUPPORT_PROTOTYPE_MARKER}";` }
  assert.ok(checkMemberAppBundle(prod, REFS, 'production').some((p) => /Staging-only Support Creator prototype, in a Production build/.test(p)))
  const prodClean = { 'index.html': html, 'assets/index.js': `const u="${memberProduction}";` }
  assert.ok(!checkMemberAppBundle(prodClean, REFS, 'production').some((p) => /Support Creator prototype/.test(p)))
  const stagingBundle = { 'index.html': html, 'assets/index.js': `const u="${staging}";const m="${SUPPORT_PROTOTYPE_MARKER}";` }
  assert.deepEqual(checkMemberAppBundle(stagingBundle, REFS, 'preview'), [])
})

test('SP-PRODUCT-007: a Production member app bundle with any paid Support prompt is refused', () => {
  const html = `<!doctype html><html><head>${MEMBER_APP_MARKER}</head></html>`
  const base = `const u="${memberProduction}";`
  for (const prompt of [
    'If ${a} offered a monthly membership, how much would you be willing to pay?',
    "Would you join ${a}'s membership?",
    'Record my support intent',
    'Tell me when paid support opens',
  ]) {
    const prod = { 'index.html': html, 'assets/index.js': `${base}const t=\`${prompt}\`;` }
    assert.ok(checkMemberAppBundle(prod, REFS, 'production').some((p) => /a paid Support prompt \(what a member would pay\), in a Production build/.test(p)), prompt)
  }
  // The nonfinancial Support sheet's own words are fine.
  const clean = { 'index.html': html, 'assets/index.js': `${base}const t="Free ways to help Priya grow on Splitpost.";` }
  assert.deepEqual(checkMemberAppBundle(clean, REFS, 'production'), [])
})
