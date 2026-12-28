#!/usr/bin/env node
// Drift between main (what Production is) and staging, by FILE CONTENTS, not commits.
//
// Both branches take squash merges only, so git ancestry can never show that a main commit is "in" staging: a
// commit comparison always reports drift, even when the trees agree. This compares the two trees instead
// (git diff --name-status --no-renames <production-ref> <staging-ref>) and classifies every differing path:
//
//   (a) staging-ahead   expected: work not released yet. Product source (src/, e2e/, public/, the build files),
//                       migrations newer than main's appliedThrough with their checks and rollback tests, the
//                       staging acceptance suites and staging workflows, product documentation, and CI or tooling
//                       changes that reach main with the next release. Release-record entries that only staging
//                       has and that only concern unreleased work (a held line, an RPC allowlist entry, an approved
//                       checksum for a migration newer than appliedThrough; a staging function deployment) are (a).
//   (b) release record  must match main: what main and staging say Production is. The member Production schema,
//                       policies and approvals JSON, the held and independent migration lists, the member check
//                       list, rpc-ahead-of-production.json, function-deployments.json, the evidence logs,
//                       docs/MEMBER-PRODUCTION.md and release closure records, approved-migrations.sha256 for
//                       released migrations, every migration at or before appliedThrough, the Production deploy
//                       and release workflows, and the guard and test scripts for all of these.
//   (c) unexpected      anything else (Production targets in config/, vercel.json, supabase/config.toml, an
//                       unknown workflow or top-level file): a person looks.
//
// Exit 0 when every difference is (a); 1 when any is (b) or (c); 2 when the refs or main's appliedThrough cannot
// be read. Needs no secrets and no network: only refs already fetched (git fetch origin main staging).
//
// Usage: node scripts/branch-drift.mjs [--json] [--repo <dir>] [<production-ref> [<staging-ref>]]
//        defaults: origin/main origin/staging
// The sync procedure that uses it: docs/RELEASE-GOVERNANCE.md, "Keeping Staging in step with main's release records".
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export const SCHEMA_CONFIG = 'config/member-production-schema.json'
const MIGRATION = /^supabase\/migrations\/(\d{14})_[^/]+\.sql$/

// ---------------------------------------------------------------------------------------------------------------
// Release records compared entry by entry: an entry only staging has is (a) when it concerns unreleased work.
// parse(text) -> { header: string, entries: Map<key, { text, ahead(appliedThrough): boolean }> }

const versionAhead = (version) => (at) => /^\d{14}$/.test(version) && version > at

function parseVersionLines(text) { // <version> <reason>: held and independent migration lists
  const header = []
  const entries = new Map()
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) { header.push(line); continue }
    const version = t.split(/\s+/)[0]
    entries.set(version, { text: t, ahead: versionAhead(version) })
  }
  return { header: header.join('\n').trim(), entries }
}

function parseChecks(text) { // <check file> <migration version>
  const header = []
  const entries = new Map()
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) { header.push(line); continue }
    const [file, version = ''] = t.split(/\s+/)
    entries.set(file, { text: t, ahead: versionAhead(version) })
  }
  return { header: header.join('\n').trim(), entries }
}

function parseChecksums(text) { // <sha256>  supabase/migrations/<version>_<name>.sql
  const header = []
  const entries = new Map()
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) { header.push(line); continue }
    const file = t.split(/\s+/)[1] ?? t
    const version = (file.match(MIGRATION) ?? [])[1] ?? ''
    entries.set(file, { text: t, ahead: versionAhead(version) })
  }
  return { header: header.join('\n').trim(), entries }
}

function parseRpcAhead(text) { // { _comment, rpcs: { name: { migration, note } } }
  const json = JSON.parse(text)
  const { rpcs = {}, ...rest } = json
  const entries = new Map()
  for (const [name, value] of Object.entries(rpcs)) {
    entries.set(name, { text: JSON.stringify(value), label: `${name} (${value?.migration ?? 'no migration'})`, ahead: versionAhead(String(value?.migration ?? '').slice(0, 14)) })
  }
  return { header: JSON.stringify(rest), entries }
}

function parseDeployments(text) { // { _comment, deployments: [ { target, ... } ] }
  const json = JSON.parse(text)
  const { deployments = [], ...rest } = json
  const entries = new Map()
  for (const d of deployments) {
    const key = JSON.stringify(d)
    entries.set(key, { text: `${d?.target ?? '?'} ${d?.function ?? '?'} v${d?.version ?? '?'} at ${String(d?.commit ?? '?').slice(0, 8)}`, ahead: () => d?.target === 'staging' })
  }
  return { header: JSON.stringify(rest), entries }
}

function parseEvidenceLog(text) { // Markdown table; the third column is the target
  const header = []
  const entries = new Map()
  for (const line of text.split('\n')) {
    const cells = line.trim().startsWith('|') ? line.split('|').map((c) => c.trim()) : null
    // cells[0] is '' before the first pipe: [ '', when, event, target, ... ]
    if (!cells || cells.length < 5 || /^-+$/.test(cells[1].replace(/[: ]/g, '')) || cells[3] === 'target' || cells[3] === 'Target') { header.push(line); continue }
    entries.set(line.trim(), { text: `${cells[1]} ${cells[2]} (${cells[3]})`, ahead: () => cells[3] === 'staging' })
  }
  return { header: header.join('\n').trim(), entries }
}

export const ENTRY_RECORDS = {
  'supabase/members-held-migrations.txt': parseVersionLines,
  'supabase/members-independent-migrations.txt': parseVersionLines,
  'supabase/members-checks.txt': parseChecks,
  'supabase/approved-migrations.sha256': parseChecksums,
  'config/rpc-ahead-of-production.json': parseRpcAhead,
  'config/function-deployments.json': parseDeployments,
  'docs/function-evidence-log.md': parseEvidenceLog,
}

// ---------------------------------------------------------------------------------------------------------------
// Path rules, first match wins. (b) before (a): a guard script under scripts/ is a release record, not tooling.

export const RELEASE_RECORDS = [
  [/^config\/member-production(-schema|-policies)?\.json$/, 'member Production schema, policies or approvals'],
  [/^supabase\/production-(migrations|checks)\.txt$/, 'waitlist Production migration or check list'],
  [/^docs\/MEMBER-PRODUCTION\.md$/, 'member Production release evidence'],
  [/^docs\/(.+\/)?[^/]*evidence-log[^/]*\.md$/, 'evidence log'],
  [/^docs\/(.+\/)?[^/]*RELEASE-CLOSURE[^/]*\.md$/, 'release closure record'],
  [/^\.github\/workflows\/(deploy-db-production|deploy-db-members-production[^/]*|release-db-[^/]+|members-[^/]+|waitlist-[^/]+-production|verify-functions)\.ya?ml$/, 'Production deploy or release workflow'],
  [/^scripts\/db\/(members-[^/]+|verify-members-[^/]+|verify-production-target\.sh|production-[^/]+|release-[^/]+|check-approved-migrations\.sh|test-guards\.sh)$/, 'release guard or its test'],
  [/^scripts\/(check-rpc-compat|check-policy-versions)(\.test)?\.mjs$/, 'release guard or its test'],
  [/^scripts\/(members-[^/]+|functions-[^/]+|production-admin|db-tls|staging-release-workflows)\.test\.mjs$/, 'release guard test'],
  [/^scripts\/functions\//, 'Edge Function deploy and ledger tooling'],
  [/^scripts\/fixtures\/members-[^/]+\//, 'release guard fixture'],
  [/^scripts\/e2e\/production-schema-compat\.sh$/, 'Production compatibility sweep'],
]

export const STAGING_AHEAD = [
  [/^(src|e2e|public)\//, 'product source'],
  [/^(index\.html|package\.json|package-lock\.json|vite\.config\.ts|vitest\.config\.ts|tsconfig[^/]*\.json)$/, 'product build files'],
  [/^supabase\/(tests|tests-local|tests-members|functions|templates)\//, 'database checks, Edge Function source or templates'],
  [/^scripts\/db\/(staging-[^/]+|rollback-[^/]+)$/, 'staging acceptance suite or rollback test'],
  [/^scripts\/staging-[^/]+$/, 'staging acceptance or preview tooling'],
  [/^\.github\/workflows\/(staging-[^/]+|deploy-db-staging|waitlist-admin|waitlist-health|waitlist-rollback-staging)\.ya?ml$/, 'staging workflow'],
  [/^\.github\/workflows\/ci\.ya?ml$/, 'CI change, reaches main with the next release'],
  [/^docs\/[^/]/, 'product documentation'],
  [/^scripts\//, 'tooling change, reaches main with the next release'],
  [/^(\.gitignore|README\.md|\.github\/pull_request_template\.md)$/, 'repository housekeeping'],
]

const firstMatch = (rules, path) => (rules.find(([re]) => re.test(path)) ?? [])[1]

/**
 * Classify one differing path.
 * @param {{status: 'A'|'M'|'D'|string, path: string}} change  A: only staging has it, D: only main has it
 * @param {{appliedThrough: string, read: (side: 'main'|'staging', path: string) => string|null}} ctx
 * @returns {{path, status, class: 'a'|'b'|'c', reason: string, details: string[]}}
 */
export function classifyChange({ status, path }, ctx) {
  const out = (cls, reason, details = []) => ({ path, status, class: cls, reason, details })
  const at = ctx.appliedThrough

  const mig = path.match(MIGRATION)
  if (mig) {
    const v = mig[1]
    if (status === 'D') return out('b', `migration ${v} only main has`)
    if (v <= at) return out('b', `migration ${v} is at or before appliedThrough ${at}: released or held, must not change`)
    return out('a', `migration newer than appliedThrough ${at}`)
  }
  if (path.startsWith('supabase/migrations/')) return out('c', 'unrecognised file in supabase/migrations')

  if (ENTRY_RECORDS[path]) return compareEntries(path, status, ctx)

  const record = firstMatch(RELEASE_RECORDS, path)
  if (record) return out('b', status === 'D' ? `${record} (only main has it)` : status === 'A' ? `${record} (only staging has it)` : record)

  if (status === 'D' && path.startsWith('docs/')) return out('b', 'document only main has: release PRs land on main first, so this is a record staging lacks')

  const ahead = firstMatch(STAGING_AHEAD, path)
  if (ahead) return out('a', status === 'D' ? `${ahead} (only main has it)` : ahead)

  return out('c', 'not a known product, staging or release path')
}

function compareEntries(path, status, ctx) {
  const parse = ENTRY_RECORDS[path]
  const at = ctx.appliedThrough
  const result = (cls, reason, details) => ({ path, status, class: cls, reason, details })
  if (status !== 'M') return result('b', `release record only ${status === 'D' ? 'main' : 'staging'} has`, [])
  let m, s
  try { m = parse(ctx.read('main', path) ?? ''); s = parse(ctx.read('staging', path) ?? '') } catch (e) {
    return result('b', `release record could not be parsed: ${e.message}`, [])
  }
  const b = []
  const a = []
  const brief = (e) => { const t = e.label ?? e.text; return t.length > 160 ? `${t.slice(0, 157)}...` : t }
  if (m.header !== s.header) b.push('header or comment text differs')
  for (const [key, e] of m.entries) {
    const se = s.entries.get(key)
    if (!se) b.push(`only main has: ${brief(e)}`)
    else if (se.text !== e.text) (e.ahead(at) && se.ahead(at) ? a : b).push(`differs: ${e.label ?? key}`)
  }
  for (const [key, e] of s.entries) {
    if (m.entries.has(key)) continue
    ;(e.ahead(at) ? a : b).push(`only staging has: ${brief(e)}`)
  }
  if (b.length) return result('b', 'release record entries disagree', [...b, ...a.map((x) => `(staging-ahead) ${x}`)])
  return result('a', 'only staging-ahead entries (unreleased work)', a)
}

// ---------------------------------------------------------------------------------------------------------------

function git(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
}

function show(repo, ref, path) {
  try { return git(repo, ['show', `${ref}:${path}`]) } catch { return null }
}

export function nameStatus(repo, mainRef, stagingRef) {
  const raw = git(repo, ['diff', '--name-status', '--no-renames', '-z', mainRef, stagingRef])
  const parts = raw.split('\0').filter((x) => x !== '')
  const rows = []
  for (let i = 0; i < parts.length; i += 2) rows.push({ status: parts[i][0], path: parts[i + 1] })
  return rows
}

export class DriftError extends Error {}

/** Compare two refs. Throws DriftError when a ref or main's appliedThrough cannot be read. */
export function drift({ repo = '.', mainRef = 'origin/main', stagingRef = 'origin/staging' } = {}) {
  const shas = {}
  for (const [name, ref] of [['main', mainRef], ['staging', stagingRef]]) {
    try { shas[name] = git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).trim() } catch {
      throw new DriftError(`cannot read ${ref}: fetch it first (git fetch origin main staging)`)
    }
  }
  const schemaText = show(repo, shas.main, SCHEMA_CONFIG)
  let appliedThrough
  try { appliedThrough = String(JSON.parse(schemaText ?? '').appliedThrough ?? '') } catch { appliedThrough = '' }
  if (!/^\d{14}$/.test(appliedThrough)) throw new DriftError(`${mainRef}:${SCHEMA_CONFIG} has no 14-digit appliedThrough`)
  const stagingSchema = show(repo, shas.staging, SCHEMA_CONFIG)
  let stagingAppliedThrough = null
  try { stagingAppliedThrough = String(JSON.parse(stagingSchema ?? '').appliedThrough ?? '') || null } catch { /* reported as a (b) difference */ }

  const ctx = { appliedThrough, read: (side, path) => show(repo, shas[side], path) }
  const changes = nameStatus(repo, shas.main, shas.staging).map((c) => classifyChange(c, ctx))
  const counts = { a: 0, b: 0, c: 0 }
  for (const c of changes) counts[c.class]++
  return {
    mainRef, stagingRef, mainSha: shas.main, stagingSha: shas.staging,
    appliedThrough, stagingAppliedThrough,
    counts, ok: counts.b === 0 && counts.c === 0, changes,
  }
}

const TITLES = {
  b: '(b) Release records that must match main',
  c: '(c) Unexpected differences',
  a: '(a) Expected staging-ahead (not released yet)',
}
const STATUS = { A: 'only staging', D: 'only main', M: 'differs' }

export function formatReport(r) {
  const lines = []
  lines.push(`Branch drift by file contents: ${r.mainRef} (${r.mainSha.slice(0, 8)}) vs ${r.stagingRef} (${r.stagingSha.slice(0, 8)})`)
  lines.push(`Member Production appliedThrough on ${r.mainRef}: ${r.appliedThrough}${r.stagingAppliedThrough && r.stagingAppliedThrough !== r.appliedThrough ? ` (${r.stagingRef} says ${r.stagingAppliedThrough})` : ''}`)
  lines.push(`${r.changes.length} differing paths: ${r.counts.b} release record, ${r.counts.c} unexpected, ${r.counts.a} staging-ahead`)
  for (const cls of ['b', 'c', 'a']) {
    const rows = r.changes.filter((c) => c.class === cls)
    if (!rows.length) continue
    lines.push('', `${TITLES[cls]}: ${rows.length}`)
    for (const c of rows) {
      lines.push(`  ${(STATUS[c.status] ?? c.status).padEnd(12)} ${c.path}  -- ${c.reason}`)
      const shown = cls === 'a' ? c.details.slice(0, 3) : c.details.slice(0, 12)
      for (const d of shown) lines.push(`      ${d}`)
      if (c.details.length > shown.length) lines.push(`      ... ${c.details.length - shown.length} more`)
    }
  }
  lines.push('')
  if (r.ok) lines.push('RESULT: no release-record or unexpected drift. Main and staging agree about what Production is.')
  else lines.push(`RESULT: DRIFT. ${r.counts.b + r.counts.c} path(s) mean main and staging disagree about Production. Open a "Staging: bring main's release records back" PR taking main's side for every (b) path (docs/RELEASE-GOVERNANCE.md), and look at every (c) path.`)
  return lines.join('\n')
}

export function main(argv = process.argv.slice(2), { stdout = (s) => process.stdout.write(s), stderr = (s) => process.stderr.write(s) } = {}) {
  let json = false
  let repo = '.'
  const refs = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') json = true
    else if (a === '--repo') repo = argv[++i]
    else if (a === '-h' || a === '--help') { stdout('Usage: node scripts/branch-drift.mjs [--json] [--repo <dir>] [<production-ref> [<staging-ref>]]\n'); return 0 }
    else if (a.startsWith('-')) { stderr(`unknown option ${a}\n`); return 2 }
    else refs.push(a)
  }
  if (refs.length > 2 || !repo) { stderr('at most two refs, and --repo needs a directory\n'); return 2 }
  let r
  try { r = drift({ repo, mainRef: refs[0] ?? 'origin/main', stagingRef: refs[1] ?? 'origin/staging' }) } catch (e) {
    stderr(`branch-drift: ${e instanceof DriftError ? e.message : e.stderr?.toString() || e.message}\n`)
    return 2
  }
  stdout(json ? `${JSON.stringify(r, null, 2)}\n` : `${formatReport(r)}\n`)
  return r.ok ? 0 : 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main()
