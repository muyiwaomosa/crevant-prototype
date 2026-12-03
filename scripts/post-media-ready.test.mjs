// The post-media dependency of the focus_areas, member_preferences and goal_discover switches
// (scripts/functions/post-media-ready.mjs): the static source check, and the
// live gate against a stand-in endpoint (no network, no project).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { live, parseBuild, REQUIRED_KINDS, sourceProblems, switchOnStatement } from './functions/post-media-ready.mjs'
import { sourceDigest } from './functions/source-digest.mjs'

const root = new URL('..', import.meta.url).pathname
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim()

/** An export of HEAD's supabase/functions, as verify-functions.yml makes it. */
function exportHead() {
  const dir = mkdtempSync(join(tmpdir(), 'pm-ready-'))
  execFileSync('sh', ['-c', 'git archive --format=tar HEAD supabase/functions | tar -x -C "$1"', 'sh', dir], { cwd: root })
  return dir
}
const fakeFetch = (build) => async () => ({ headers: { get: (h) => (h.toLowerCase() === 'x-splitpost-build' ? build : null) }, body: null })

test('the switches and their kinds are exactly the three the held migrations register', () => {
  assert.deepEqual(REQUIRED_KINDS, { focus_areas: 'focus_areas:changed', member_preferences: 'creator_signals:changed', goal_discover: 'discover_settings:changed' })
  assert.ok(Object.isFrozen(REQUIRED_KINDS))
})

// Every kind a held migration adds to the deletion register reaches the ready
// check: the register's own kind list, read from the migrations, against REQUIRED_KINDS.
test('every SP-MVP-EXT-001 register kind on this branch is required by the ready check, and the post-media of HEAD reports it', () => {
  const migs = join(root, 'supabase/migrations')
  const sql = (f) => readFileSync(join(migs, f), 'utf8')
  const files = readdirSync(migs)
  const byKind = { focus_areas: '20270104100000', creator_signals: '20270108000000', discover_settings: '20270112000000' }
  const required = new Set(Object.values(REQUIRED_KINDS))
  let present = 0
  for (const [kind, prefix] of Object.entries(byKind)) {
    const f = files.find((x) => x.startsWith(prefix))
    if (!f) continue // main: the held migration is not here
    present++
    assert.match(sql(f), new RegExp(`insert into ops\\.deletion_register \\(kind, target_id, event\\) values \\('${kind}'`), f)
    assert.ok(required.has(`${kind}:changed`), `${kind}:changed is not required by post-media-ready`)
  }
  if (!present) return
  const dir = exportHead()
  try { assert.deepEqual(sourceProblems(dir), []) } finally { rmSync(dir, { recursive: true, force: true }) }
})

// The held migrations' post-media (on the staging release branch) reports all
// three kinds; on a branch without them (main) the fixture adds them, so the
// positive case is always tested.
const BOTH = "export const REPORTED_CHANGES = new Set([\n  'account:deleted', 'account:restored', 'post:deleted', 'post:restored', 'comment:deleted', 'comment:restored', 'focus_areas:changed',\n  'creator_signals:changed', 'discover_settings:changed',\n])"

test('static: a post-media that reports all three kinds passes; a build without any one is refused, naming the switch', () => {
  const dir = exportHead()
  try {
    const handler = join(dir, 'supabase/functions/post-media/handler.ts')
    const head = readFileSync(handler, 'utf8')
    const original = /export const REPORTED_CHANGES = new Set\(\[[\s\S]*?\]\)/.test(head) ? head.replace(/export const REPORTED_CHANGES = new Set\(\[[\s\S]*?\]\)/, BOTH) : `${head}\n${BOTH}\n`
    writeFileSync(handler, original)
    assert.deepEqual(sourceProblems(dir), [])
    writeFileSync(handler, original.replace("'creator_signals:changed', ", ''))
    assert.deepEqual(sourceProblems(dir), ['post-media does not report creator_signals:changed, so member_preferences must stay off: redeploy post-media from the staging tip first'])
    writeFileSync(handler, original.replace(" 'discover_settings:changed',", ''))
    assert.deepEqual(sourceProblems(dir), ['post-media does not report discover_settings:changed, so goal_discover must stay off: redeploy post-media from the staging tip first'])
    writeFileSync(handler, original.replace(", 'focus_areas:changed',", ','))
    assert.deepEqual(sourceProblems(dir), ['post-media does not report focus_areas:changed, so focus_areas must stay off: redeploy post-media from the staging tip first'])
    writeFileSync(handler, original.replace(/export const REPORTED_CHANGES = new Set\(\[[\s\S]*?\]\)/, 'export const REPORTED = 1'))
    assert.match(sourceProblems(dir).join(' '), /no REPORTED_CHANGES list/)
    rmSync(join(dir, 'supabase/functions/post-media'), { recursive: true })
    assert.match(sourceProblems(dir).join(' '), /could not be read/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('unit: build stamps', () => {
  const c = 'a'.repeat(40), d = 'b'.repeat(64)
  assert.deepEqual(parseBuild(`${c}.${d}`), { commit: c, digest: d })
  for (const bad of ['unstamped', null, `${c}.${d.slice(1)}`, `${c.slice(1)}.${d}`, `${c}.${d}x`]) assert.equal(parseBuild(bad), null)
})

test('live: READY only when staging serves exactly a commit on the release branch whose post-media reports both kinds', async () => {
  const head = git('rev-parse', 'HEAD')
  const dir = exportHead()
  let digest
  try { digest = sourceDigest(dir, 'post-media') } finally { rmSync(dir, { recursive: true, force: true }) }
  const base = 'http://127.0.0.1:9'
  // READY exactly when HEAD's own post-media reports both kinds (the staging release branch does; main does not yet).
  const dir2 = exportHead()
  let headReports
  try { headReports = sourceProblems(dir2).length === 0 } finally { rmSync(dir2, { recursive: true, force: true }) }
  let r = await live({ baseUrl: base, anchor: 'HEAD', fetchImpl: fakeFetch(`${head}.${digest}`) })
  assert.equal(r.ready, headReports, r.problems.join('; '))
  if (!headReports) assert.match(r.problems.join(' '), /must stay off|no REPORTED_CHANGES/)
  for (const [what, build, re] of [
    ['an unstamped build', 'unstamped', /no recognisable build/],
    ['no build header', null, /no recognisable build/],
    ['a digest that is not the commit\'s source', `${head}.${'0'.repeat(64)}`, /does not match its commit/],
    ['a commit not on the release branch', `${'f'.repeat(40)}.${digest}`, /is not on HEAD/],
  ]) {
    r = await live({ baseUrl: base, anchor: 'HEAD', fetchImpl: fakeFetch(build) })
    assert.equal(r.ready, false, what); assert.match(r.problems.join(' '), re, what)
  }
  r = await live({ baseUrl: base, anchor: 'HEAD', fetchImpl: async () => { throw new Error('connect ECONNREFUSED') } })
  assert.equal(r.ready, false); assert.match(r.problems.join(' '), /could not be reached/)
  r = await live({ baseUrl: 'https://evil.example', anchor: 'HEAD', fetchImpl: fakeFetch(`${head}.${digest}`) })
  assert.equal(r.ready, false); assert.match(r.problems.join(' '), /for the script's own tests only/)
})

test('an older post-media build (before the focus_areas kind) is refused by the live gate', async () => {
  // The member Production ledger's post-media at a49e48c predates 20270104100000.
  const old = 'a49e48c7229f569927ef745061bf2e935ed324e8'
  let present = true
  try { git('cat-file', '-e', `${old}^{commit}`) } catch { present = false }
  if (!present) return // shallow clone: the static case above covers it
  const dir = mkdtempSync(join(tmpdir(), 'pm-old-'))
  let digest
  try {
    execFileSync('sh', ['-c', 'git archive --format=tar "$1" supabase/functions | tar -x -C "$2"', 'sh', old, dir], { cwd: root })
    digest = sourceDigest(dir, 'post-media')
    assert.notDeepEqual(sourceProblems(dir), [])
  } finally { rmSync(dir, { recursive: true, force: true }) }
  const r = await live({ baseUrl: 'http://127.0.0.1:9', anchor: 'HEAD', fetchImpl: fakeFetch(`${old}.${digest}`) })
  assert.equal(r.ready, false)
  assert.match(r.problems.join(' '), /focus_areas must stay off|no REPORTED_CHANGES/)
})


test('the switch statement exists only for the three dependent switches and a verified build, and is audited', () => {
  const build = `${'a'.repeat(40)}.${'b'.repeat(64)}`
  const sql = switchOnStatement('focus_areas', build)
  assert.match(sql, /^-- STAGING ONLY \(kpudeppgokpjhvaqrprn\)/)
  assert.match(sql, /update ops\.feature_switches set enabled = true, .* where feature = 'focus_areas' and not enabled;/)
  assert.match(sql, /insert into ops\.feature_switch_events \(feature, enabled, reason, changed_by\) values \('focus_areas', true, 'staging acceptance: post-media aaaaaaaaaaaa verified ready \(post-media-ready\.mjs\)', 'founder:staging-sql-editor'\);/)
  const reason = /values \('focus_areas', true, '([^']*)'/.exec(sql)[1]
  assert.ok(reason.length >= 3 && reason.length <= 300, 'fits the audit row check')
  assert.match(switchOnStatement('member_preferences', build), /where feature = 'member_preferences'/)
  assert.match(switchOnStatement('goal_discover', build), /where feature = 'goal_discover' and not enabled;/)
  assert.match(switchOnStatement('goal_discover', build), /values \('goal_discover', true, 'staging acceptance: post-media aaaaaaaaaaaa verified ready/)
  for (const bad of ['clique_loyalty', 'taxonomy_delegated_review', 'toString', "focus_areas'; drop table x; --"]) assert.throws(() => switchOnStatement(bad, build), /focus_areas, member_preferences or goal_discover/)
  assert.throws(() => switchOnStatement('focus_areas', 'unstamped'), /no verified post-media build/)
})
