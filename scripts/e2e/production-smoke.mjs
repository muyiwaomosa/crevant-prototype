#!/usr/bin/env node
// Read-only Production smoke test for the member app (app.splitpost.ca) and
// member Production (config/supabase-projects.json memberProduction). docs/sp-mvp-ext-001/31-PRODUCTION-RELEASE-PLAN.md section 6.
//
//   node scripts/e2e/production-smoke.mjs --phase <pre-database|post-official|post-database> [--expect-commit <sha>]
//        [--base-url https://app.splitpost.ca] [--dry-run]
//   SMOKE_ACCESS_TOKEN=<the founder test account's access token> node scripts/e2e/production-smoke.mjs ...
//
// What it does, and only this:
//   * GET the app page: 200, member app build, noindex, the expected commit in
//     the splitpost-commit meta tag, the app host's security headers, and a CSP
//     that connects to member Production only (never staging or the waitlist).
//   * GET each script the page names: 200, and the bundle names member
//     Production's Supabase URL and neither other project.
//   * GET each Edge Function's base path, unauthenticated: avatar and
//     post-media are deployed (not 404, not 5xx); classify-posts, join-waitlist
//     and waitlist-bridge are absent (404). A GET carries no body and no key, so
//     nothing is created.
//   * Only with SMOKE_ACCESS_TOKEN (copied from the founder's OWN test account
//     session; never a member's): GET /rest/v1/rpc/<fn> for a fixed list of
//     functions. PostgREST runs a GET only for STABLE or IMMUTABLE functions,
//     in a read-only transaction, so these calls cannot write. It checks every
//     SP-MVP-EXT-001 switch is off, ads are off, and that the new functions are
//     missing (pre-database) or present and answering (post-database).
//
// It never signs in (no auth write), never POSTs to the database, never prints
// the token, and exits 1 on any failed check. --dry-run prints the plan and
// touches no network. The logic is exported for scripts/production-smoke.test.mjs.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Project references come from config/supabase-projects.json (reviewed), never typed here.
const PROJECTS = JSON.parse(readFileSync(new URL('../../config/supabase-projects.json', import.meta.url), 'utf8'))
export const MEMBER_PRODUCTION_REF = PROJECTS.memberProduction.ref
export const STAGING_REF = PROJECTS.staging.ref
export const WAITLIST_REF = PROJECTS.production.ref
for (const r of [MEMBER_PRODUCTION_REF, STAGING_REF, WAITLIST_REF]) if (!/^[a-z]{20}$/.test(String(r))) throw new Error('config/supabase-projects.json: a project reference is missing or invalid')
if (new Set([MEMBER_PRODUCTION_REF, STAGING_REF, WAITLIST_REF]).size !== 3) throw new Error('config/supabase-projects.json: the three project references must differ')
export const DEFAULT_BASE_URL = 'https://app.splitpost.ca'
export const PHASES = Object.freeze(['pre-database', 'post-official', 'post-database'])

/** The twelve SP-MVP-EXT-001 switches (28 section 3). Every one must be off after deployment. */
export const EXT_SWITCHES = Object.freeze([
  'focus_areas', 'creator_profiles', 'content_classification', 'reading_sessions', 'member_preferences',
  'observed_summary_consent', 'label_proposals', 'classification_outcomes', 'classification_real_provider',
  'clique_loyalty', 'goal_discover', 'taxonomy_delegated_review',
])
/** Switches that must stay off in Production whatever the phase (adsApproved is false). */
export const ALWAYS_OFF = Object.freeze(['ads'])

/** Read-only (STABLE) functions checked with the founder token: [name, the phase from which it must exist]. */
export const READ_RPCS = Object.freeze([
  ['app_features', null],
  ['app_official_account', 'post-official'],
  ['app_taxonomy', 'post-database'],
  ['app_my_focus', 'post-database'],
  ['app_my_creator_profile', 'post-database'],
  ['app_my_observed_summary_consent', 'post-database'],
  ['app_discover_ranking_settings', 'post-database'],
  ['app_points_balance', 'post-database'],
  ['app_loyalty_summary', 'post-database'],
  ['app_my_personalisation_copy', 'post-database'],
])

export const DEPLOYED_FUNCTIONS = Object.freeze(['avatar', 'post-media'])
export const ABSENT_FUNCTIONS = Object.freeze(['classify-posts', 'join-waitlist', 'waitlist-bridge'])

const phaseIndex = (p) => PHASES.indexOf(p)

export function parseArgs(argv, env = {}) {
  const o = { baseUrl: DEFAULT_BASE_URL, phase: null, expectCommit: null, dryRun: false, token: env.SMOKE_ACCESS_TOKEN || null, key: env.SMOKE_PUBLISHABLE_KEY || null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const val = () => {
      const v = argv[++i]
      if (v == null || v.startsWith('--')) throw new Error(`${a} needs a value`)
      return v
    }
    if (a === '--base-url') o.baseUrl = val()
    else if (a === '--phase') o.phase = val()
    else if (a === '--expect-commit') o.expectCommit = val().toLowerCase()
    else if (a === '--publishable-key') o.key = val()
    else if (a === '--dry-run') o.dryRun = true
    else throw new Error(`unknown argument ${a}`)
  }
  if (!PHASES.includes(o.phase)) throw new Error(`--phase must be one of ${PHASES.join(', ')}`)
  if (o.expectCommit != null && !/^[0-9a-f]{7,40}$/.test(o.expectCommit)) throw new Error('--expect-commit must be a hex commit SHA (7 to 40 characters)')
  let u
  try { u = new URL(o.baseUrl) } catch { throw new Error('--base-url is not a URL') }
  if (u.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(u.hostname)) throw new Error('--base-url must be https')
  o.baseUrl = u.origin
  return o
}

export function metaContent(html, name) {
  const re = new RegExp(`<meta\\s+name="${name}"\\s+content="([^"]*)"`, 'i')
  return re.exec(html)?.[1] ?? null
}

export function scriptPaths(html) {
  return [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/gi)].map((m) => m[1]).filter((p) => p.startsWith('/'))
}

/** Problems with the app page (status, build markers, commit). */
export function pageProblems({ status, html }, { expectCommit }) {
  const p = []
  if (status !== 200) return [`the app page answered ${status}, not 200`]
  if (metaContent(html, 'crevant-build') !== 'member-app') p.push('the page is not a member app build (meta crevant-build)')
  if (!/noindex/.test(metaContent(html, 'robots') ?? '')) p.push('the member app must be noindex')
  const commit = metaContent(html, 'splitpost-commit')
  if (!commit || commit === 'local') p.push('no splitpost-commit meta tag (not a Vercel Git build)')
  else if (expectCommit && !expectCommit.startsWith(commit) && !commit.startsWith(expectCommit)) p.push(`the page is built from ${commit}, not ${expectCommit}`)
  if (scriptPaths(html).length === 0) p.push('the page names no script')
  return p
}

/** Problems with the response headers of the app host (vercel.json, app.splitpost.ca). */
export function headerProblems(headers) {
  const get = (k) => (typeof headers.get === 'function' ? headers.get(k) : headers[k.toLowerCase()]) ?? ''
  const p = []
  const csp = get('content-security-policy')
  if (!csp) p.push('no Content-Security-Policy header')
  else {
    const connect = /connect-src([^;]*)/.exec(csp)?.[1] ?? ''
    if (!connect.includes(`https://${MEMBER_PRODUCTION_REF}.supabase.co`)) p.push('the CSP does not connect to member Production')
    for (const ref of [STAGING_REF, WAITLIST_REF]) if (csp.includes(ref)) p.push(`the CSP names ${ref === STAGING_REF ? 'staging' : 'the waitlist project'}`)
    if (!/frame-ancestors 'none'/.test(csp)) p.push("the CSP lacks frame-ancestors 'none'")
  }
  if (get('x-content-type-options').toLowerCase() !== 'nosniff') p.push('X-Content-Type-Options is not nosniff')
  if (get('x-frame-options').toUpperCase() !== 'DENY') p.push('X-Frame-Options is not DENY')
  return p
}

/** Which project references a bundle names. */
export function bundleRefs(text) {
  return {
    member: text.includes(`${MEMBER_PRODUCTION_REF}.supabase.co`),
    staging: text.includes(STAGING_REF),
    waitlist: text.includes(WAITLIST_REF),
  }
}

export function bundleProblems(refs) {
  const p = []
  if (!refs.member) p.push('no script names the member Production Supabase URL')
  if (refs.staging) p.push('a script names the staging project')
  if (refs.waitlist) p.push('a script names the waitlist project')
  return p
}

/** A publishable key baked into the bundle (public by design); null when none. */
export function findPublishableKey(text) {
  return /\bsb_publishable_[A-Za-z0-9_-]{10,}/.exec(text)?.[0] ?? null
}

/** Expectation for an unauthenticated GET to an Edge Function's base path. */
export function functionProblem(fn, status) {
  if (ABSENT_FUNCTIONS.includes(fn)) return status === 404 ? null : `${fn} must not be deployed to member Production (answered ${status}, expected 404)`
  if (DEPLOYED_FUNCTIONS.includes(fn)) {
    if (status === 404) return `${fn} is not deployed (404)`
    if (status >= 500) return `${fn} answered ${status}`
    if (status === 200) return `${fn} answered 200 to an unauthenticated GET (expected a refusal)`
    return null
  }
  return `${fn} is not a known function`
}

/** PostgREST's answer to a GET rpc call: present (2xx), missing (PGRST202 / 404) or error. */
export function classifyRpc(status, body) {
  if (status >= 200 && status < 300) return 'present'
  const code = body && typeof body === 'object' ? body.code : null
  if (code === 'PGRST202' || (status === 404 && code == null)) return 'missing'
  return 'error'
}

/** Problems with one read rpc for the phase. */
export function rpcProblem(fn, mustExistFrom, phase, status, body) {
  const state = classifyRpc(status, body)
  if (state === 'error') return `${fn} failed (${status}${body?.code ? ` ${body.code}` : ''})`
  if (mustExistFrom == null) return state === 'present' ? null : `${fn} is missing`
  const expected = phaseIndex(phase) >= phaseIndex(mustExistFrom) ? 'present' : 'missing'
  if (state !== expected) return `${fn} is ${state} but should be ${expected} at phase ${phase}`
  return null
}

/** Problems with app_features for the phase: every EXT switch off (or absent before the database), ads off. */
export function featureProblems(features, phase) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return ['app_features did not answer an object']
  const p = []
  const afterDb = phaseIndex(phase) >= phaseIndex('post-database')
  for (const s of EXT_SWITCHES) {
    if (!(s in features)) { if (afterDb) p.push(`app_features does not name ${s}`); continue }
    if (!afterDb) p.push(`app_features names ${s} before the SP-MVP-EXT-001 migrations are applied`)
    if (features[s] !== false) p.push(`${s} is ${JSON.stringify(features[s])}, must be false`)
  }
  for (const s of ALWAYS_OFF) if (features[s] === true) p.push(`${s} is on (not approved for member Production)`)
  return p
}

/** The checks, in order, as text (the dry run prints this). */
export function plan(o) {
  const lines = [
    `GET ${o.baseUrl}/ : member app build, noindex, commit ${o.expectCommit ?? '(not pinned)'}, security headers, CSP to ${MEMBER_PRODUCTION_REF} only`,
    `GET each script the page names: 200, names ${MEMBER_PRODUCTION_REF}.supabase.co, never staging or the waitlist project`,
    ...DEPLOYED_FUNCTIONS.map((f) => `GET https://${MEMBER_PRODUCTION_REF}.supabase.co/functions/v1/${f} (no key): deployed, refuses`),
    ...ABSENT_FUNCTIONS.map((f) => `GET https://${MEMBER_PRODUCTION_REF}.supabase.co/functions/v1/${f} (no key): 404`),
  ]
  if (o.token) {
    for (const [fn, from] of READ_RPCS) lines.push(`GET /rest/v1/rpc/${fn} as the founder test account: ${from == null ? 'present' : phaseIndex(o.phase) >= phaseIndex(from) ? 'present' : 'missing'}${fn === 'app_features' ? `; the twelve SP-MVP-EXT-001 switches ${phaseIndex(o.phase) >= phaseIndex('post-database') ? 'named and false' : 'not yet named'}; ads off` : ''}`)
  } else lines.push('Founder account checks skipped: SMOKE_ACCESS_TOKEN is not set')
  return lines
}

async function readJson(res) {
  const t = await res.text()
  try { return JSON.parse(t) } catch { return t }
}

/** Runs every check with the given fetch; returns { passed, failed: [..] }. */
export async function run(o, fetchImpl = globalThis.fetch, log = console.log) {
  const failed = []
  const passed = []
  const record = (name, problems) => {
    const list = (Array.isArray(problems) ? problems : [problems]).filter(Boolean)
    if (list.length === 0) { passed.push(name); log(`PASS ${name}`) } else { for (const m of list) { failed.push(`${name}: ${m}`); log(`FAIL ${name}: ${m}`) } }
  }
  const page = await fetchImpl(`${o.baseUrl}/`, { method: 'GET', redirect: 'follow' })
  const html = await page.text()
  record('app page', pageProblems({ status: page.status, html }, o))
  record('app headers', headerProblems(page.headers))
  let bundle = ''
  for (const path of scriptPaths(html)) {
    const r = await fetchImpl(`${o.baseUrl}${path}`, { method: 'GET' })
    if (r.status !== 200) record(`script ${path}`, `answered ${r.status}`)
    else bundle += await r.text()
  }
  record('bundle targets', bundleProblems(bundleRefs(bundle)))
  const api = `https://${MEMBER_PRODUCTION_REF}.supabase.co`
  for (const fn of [...DEPLOYED_FUNCTIONS, ...ABSENT_FUNCTIONS]) {
    const r = await fetchImpl(`${api}/functions/v1/${fn}`, { method: 'GET' })
    record(`function ${fn}`, functionProblem(fn, r.status))
  }
  if (!o.token) { log('SKIP founder account checks (SMOKE_ACCESS_TOKEN not set)'); return { passed, failed } }
  const key = o.key ?? findPublishableKey(bundle)
  if (!key) { record('publishable key', 'not found in the bundle; pass --publishable-key'); return { passed, failed } }
  const headers = { apikey: key, Authorization: `Bearer ${o.token}`, Accept: 'application/json' }
  for (const [fn, from] of READ_RPCS) {
    const r = await fetchImpl(`${api}/rest/v1/rpc/${fn}`, { method: 'GET', headers })
    const body = await readJson(r)
    record(`rpc ${fn}`, rpcProblem(fn, from, o.phase, r.status, body))
    if (fn === 'app_features' && r.status === 200) record('switches', featureProblems(body, o.phase))
  }
  return { passed, failed }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let o
  try { o = parseArgs(process.argv.slice(2), process.env) } catch (e) { console.error(`production-smoke: ${e.message}`); process.exit(2) }
  console.log(`Production smoke, phase ${o.phase}, ${o.baseUrl} (read only)`)
  if (o.dryRun) { for (const l of plan(o)) console.log(`PLAN ${l}`); process.exit(0) }
  run(o).then(({ passed, failed }) => {
    console.log(`${passed.length} passed, ${failed.length} failed`)
    process.exit(failed.length ? 1 : 0)
  }, (e) => { console.error(`production-smoke: ${e.message}`); process.exit(1) })
}
