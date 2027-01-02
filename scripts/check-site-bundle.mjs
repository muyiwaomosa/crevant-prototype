#!/usr/bin/env node
// Inspects a public site build (npm run build:site) and fails if it contains
// anything beyond the landing page and its public pages: sign in or
// account code, the Supabase client, member routes, Supabase project
// addresses or keys, or anything that looks like a secret.
//
// This is the check a future Production build must pass. It reads the built
// files, so it catches member code however it got there.
//
// Usage: node scripts/check-site-bundle.mjs [dir]   (default: dist)
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/** [label, pattern] pairs that must never appear in the public site. */
export const FORBIDDEN = [
  // Supabase client and its services
  ['Supabase client library', /supabase-js|GoTrueClient/],
  ['Supabase Auth API', /auth\/v1/],
  ['Supabase Data API', /rest\/v1/],
  ['Supabase Storage or Realtime', /(storage|realtime)\/v1/],
  ['sign in or password code', /signInWithPassword|signInWithOtp|resetPasswordForEmail|verifyOtp|updateUser\(/],
  // Member pages
  ['a member route', /["'`]\/?(sign-in|forgot-password|auth\/confirm|auth\/set-password|app\/account)["'`/]/],
  ['the members area route', /["'`]\/app["'`]/],
  ['member page text', /Your profile is ready|Sign out of all devices|Set your password/],
  // The member app address's routes and layout (src/public/PublicApp.tsx,
  // MemberHostLayout.tsx): full app only, never the public site.
  // The only exceptions are ALLOWED_MEMBER_LINKS below, removed before this check.
  ['member app address code', /app\.splitpost\.ca|member-host-(header|footer)|data-testid="public-site-link"|public-site-link|content="member-app"/i],
  // Project addresses and keys
  // The one Supabase address allowed is the waitlist function itself: the
  // form posts to it with no key. Anything else on a project is refused.
  ['a Supabase project address', /[a-z0-9]{20}\.supabase\.(co|com)(?!\/functions\/v1\/join-waitlist(?![\w/-]))/],
  ['a Supabase key', /sb_(publishable|secret)_[A-Za-z0-9_-]{8,}/],
  // A database connection string, or Supabase's database pooler host: the
  // browser never connects to a database, so either can only be a leak.
  ['a database connection string', /postgres(ql)?:\/\/[^\s"'`]*@|pooler\.supabase\.(com|co)/],
  ['a JSON Web Token', /eyJhbGciOi[A-Za-z0-9_-]{10,}\./],
  ['a secret', /service_role|sk_(live|test)_[A-Za-z0-9]|whsec_[A-Za-z0-9]|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  // Test-only code that must never ship (the isolated test harness)
  ['test-only code', /waitlist-e2e|e2e\/edge|TEST ONLY\. Never deployed/],
]

/**
 * The only member app addresses the public site may contain: its sign-in page
 * and the Community Standards (founder's homepage copy, Jan 2, 2027), as plain
 * links (src/public/member-sign-in.ts). Each is accepted only as a complete
 * quoted string, with nothing before or after it inside the quotes, so no
 * other address on that host, no path or query added to one, no other scheme
 * and no differently written host gets through: the original text is still
 * scanned for everything else.
 */
export const ALLOWED_MEMBER_LINKS = ['https://app.splitpost.ca/sign-in', 'https://app.splitpost.ca/community-standards']
const ALLOWED_MEMBER_LINK_RE = /(["'`])https:\/\/app\.splitpost\.ca\/(?:sign-in|community-standards)\1/g

/** The text with each exact, quoted occurrence of the allowed link removed. */
export function withoutAllowedLink(text) {
  return text.replace(ALLOWED_MEMBER_LINK_RE, '$1$1')
}

/**
 * Project references a build must never contain, from
 * config/supabase-projects.json: a Production build may never contain the
 * staging project, and no other build may contain the Production (waitlist)
 * project. No public site build, in any environment, may ever contain the
 * member Production project.
 */
export function forbiddenProjectRefs(env, projects = JSON.parse(readFileSync(new URL('../config/supabase-projects.json', import.meta.url), 'utf8'))) {
  const production = (env.VERCEL_ENV || '').trim().toLowerCase() === 'production'
  const ref = production ? projects.staging?.ref : projects.production?.ref
  const refs = ref ? [ref] : []
  if (projects.memberProduction?.ref) refs.push(projects.memberProduction.ref)
  return refs
}

const TEXT = /\.(js|mjs|css|html|json|map|txt|svg)$/

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

/** Returns a list of problems; empty means the build is a clean public site. */
export function checkSiteBundle(dir, { forbiddenRefs = [] } = {}) {
  const problems = []
  let all
  try {
    all = files(dir)
  } catch {
    return [`${dir} not found; run npm run build:site first`]
  }
  const indexPath = join(dir, 'index.html')
  const index = all.includes(indexPath) ? readFileSync(indexPath, 'utf8') : ''
  if (!/<meta name="crevant-build" content="public-site"/.test(index)) {
    problems.push('index.html is not a public site build (missing the crevant-build marker)')
  }
  if (/\/src\//.test(index)) problems.push('index.html still points at source files')
  if (all.some((f) => f.endsWith('.map'))) problems.push('the build includes source maps')
  for (const f of all.filter((p) => TEXT.test(p))) {
    const text = withoutAllowedLink(readFileSync(f, 'utf8'))
    for (const [label, re] of FORBIDDEN) {
      const m = text.match(re)
      if (m) problems.push(`${relative(dir, f)}: ${label} (${JSON.stringify(m[0].slice(0, 40))})`)
    }
    for (const ref of forbiddenRefs) {
      if (text.includes(ref)) problems.push(`${relative(dir, f)}: a Supabase project this build must never use (${ref})`)
    }
  }
  return problems
}

const isMain = import.meta.url === `file://${process.argv[1]}`
if (isMain) {
  const dir = process.argv[2] || 'dist'
  const problems = checkSiteBundle(dir, { forbiddenRefs: forbiddenProjectRefs(process.env) })
  if (problems.length) {
    console.error(`\n✖ ${dir} is not a clean public site build:`)
    for (const p of problems) console.error(`  ${p}`)
    process.exit(1)
  }
  console.log(`Public site build is clean: no member pages, sign in code, Supabase client, project addresses, keys or secrets (${dir}).`)
}
