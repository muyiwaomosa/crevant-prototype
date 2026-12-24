#!/usr/bin/env node
// Inspects a member app build (the full app, built in the splitpost-app
// project for app.splitpost.ca) and fails unless it can reach ONLY its one
// expected Supabase project: staging (pilot) for Previews and local builds,
// the member Production project (memberProduction) for Production. A
// Production build fails closed while memberProduction is unset.
//
//   * it must contain the expected project's address (the build really
//     points there);
//   * it must never contain the Production waitlist project reference,
//     anywhere, in any form;
//   * a Production build must never contain the staging reference, and any
//     other build never the member Production reference;
//   * it must contain no other Supabase project address;
//   * it must contain no waitlist function address (members never use the
//     waitlist form);
//   * it must contain nothing that looks like a secret or service key;
//   * a Production build must carry no Staging review text of a member
//     document (scripts/policy-review.mjs): neither the review folder nor a
//     review version line;
//   * a Production build must never contain the Staging-only My Split sample
//     preview (its marker, scripts/staging-preview.mjs: SP-PRODUCT-005);
//   * a Production build must never contain the Staging-only Support Creator
//     prototype (its marker, scripts/staging-preview.mjs: SP-PRODUCT-007),
//     nor any paid Support prompt (what a member would pay);
//   * its index.html must carry the member app build marker, proving
//     member-only routing was compiled in (so its Previews and every other
//     address it is served from show only member pages, never the public site).
//
// It reads the built files, so it catches a wrong target however it got
// there. scripts/check-supabase-target.mjs checks the settings before the
// build; this checks the result after it. Both must pass.
//
// Usage: node scripts/check-member-app-bundle.mjs [dir]   (default: dist)
// The build environment comes from VERCEL_ENV (scripts/build.mjs passes it on).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { REF, loadProjectRefs, projectRefProblems } from './supabase-projects.mjs'
import { STAGING_PREVIEW_MARKER, SUPPORT_PROTOTYPE_MARKER } from './staging-preview.mjs'

/** Written into index.html by vite.config.ts in a member app build. */
export const MEMBER_APP_MARKER = '<meta name="crevant-build" content="member-app" />'

/** [label, pattern] pairs that must never appear in a member Production build: Staging review policy texts. */
export const FORBIDDEN_IN_PRODUCTION = [
  ['a Staging review policy text (docs/policies/interim-1.0/review)', /policies\/interim-1\.0\/review\//],
  // SP-PRODUCT-007 (founder, Dec 23): no paid Support prompt reaches a member in Production: neither the removed
  // Support Intent and membership interest dialogs nor the Staging-only Support prototype.
  ['a paid Support prompt (what a member would pay)', /willing to pay|Would you join .{0,60}membership|Record my support intent|Tell me when paid support opens/i],
  ['a Staging review policy version', /Version[*_]*:?[*_]*\s*[1-9][0-9]{0,3}\.[0-9]{1,4}-review[a-z0-9]{0,10}\b/],
]

/** [label, pattern] pairs that must never appear in the member app. */
export const FORBIDDEN = [
  ['a waitlist function address', /functions\/v1\/join-waitlist/],
  ['a Supabase secret key', /sb_secret_[A-Za-z0-9_-]{8,}/],
  ['a database connection string', /postgres(ql)?:\/\/[^\s"'`]*@|pooler\.supabase\.(com|co)/],
  ['a secret', /service_role|sk_(live|test)_[A-Za-z0-9]|whsec_[A-Za-z0-9]|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
]

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

/**
 * @param texts   { [path]: contents } of the built files
 * @param refs    { staging, production, memberProduction } project references (default: config)
 * @param target  the build environment (VERCEL_ENV): 'production', or anything else
 */
export function checkMemberAppBundle(texts, refs = loadProjectRefs(), target = '') {
  const problems = []
  const configProblems = projectRefProblems(refs)
  if (configProblems.length) return configProblems
  const production = String(target || '').trim().toLowerCase() === 'production'
  if (production && !refs.memberProduction) {
    return ['the member Production project is not configured (memberProduction in config/supabase-projects.json): member Production builds fail closed']
  }
  const expected = production ? refs.memberProduction : refs.staging
  const name = production ? 'the member Production project' : 'the staging (pilot) project'
  const expectedHost = `${expected}.supabase.co`
  const html = Object.entries(texts).find(([p]) => p === 'index.html' || p.endsWith('/index.html'))
  if (!html) problems.push('index.html is missing')
  else if (!html[1].includes(MEMBER_APP_MARKER)) {
    problems.push('index.html: the member app build marker is missing, so member-only routing was not compiled in (Previews would show public pages)')
  }
  let sawExpected = false
  for (const [path, text] of Object.entries(texts)) {
    if (text.includes(expectedHost)) sawExpected = true
    if (refs.production && REF.test(refs.production) && text.includes(refs.production)) {
      problems.push(`${path}: the Production project reference (the Production waitlist database)`)
    }
    if (production && text.includes(refs.staging)) problems.push(`${path}: the staging (pilot) project reference, in a Production build`)
    if (production && text.includes(STAGING_PREVIEW_MARKER)) problems.push(`${path}: the Staging-only My Split sample preview, in a Production build`)
    if (production && text.includes(SUPPORT_PROTOTYPE_MARKER)) problems.push(`${path}: the Staging-only Support Creator prototype, in a Production build`)
    if (!production && refs.memberProduction && text.includes(refs.memberProduction)) {
      problems.push(`${path}: the member Production project reference, in a non-Production build`)
    }
    for (const m of text.matchAll(/([a-z0-9]{20})\.supabase\.(co|com)/g)) {
      if (m[1] !== expected) problems.push(`${path}: a Supabase project other than ${production ? 'the member Production project' : 'staging'} (${m[1]})`)
    }
    for (const [label, re] of FORBIDDEN) if (re.test(text)) problems.push(`${path}: ${label}`)
    if (production) for (const [label, re] of FORBIDDEN_IN_PRODUCTION) if (re.test(text)) problems.push(`${path}: ${label}, in a Production build`)
  }
  if (!sawExpected) problems.push(`the build does not point at ${name} (${expectedHost} not found)`)
  return [...new Set(problems)]
}

const isMain = import.meta.url === `file://${process.argv[1]}`
if (isMain) {
  const dir = process.argv[2] || 'dist'
  const texts = Object.fromEntries(
    files(dir)
      .filter((p) => /\.(js|mjs|css|html|json|txt|map|webmanifest)$/.test(p))
      .map((p) => [relative(dir, p), readFileSync(p, 'utf8')]),
  )
  const target = (process.env.VERCEL_ENV || '').trim().toLowerCase()
  const problems = checkMemberAppBundle(texts, loadProjectRefs(), target)
  if (problems.length) {
    console.error(`\n✖ The member app build is not safe to deploy:\n${problems.map((p) => `  - ${p}`).join('\n')}\n`)
    process.exit(1)
  }
  console.log(`Member app bundle check passed: ${target === 'production' ? 'member Production project' : 'staging (pilot) project'} only, ${Object.keys(texts).length} files checked.`)
}
