// Tests for scripts/branch-drift.mjs: the main and staging drift check by file contents. Each case builds a
// throwaway git repository whose main and staging branches share no commits (squash merges never do), so only
// the trees can say whether they agree.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { classifyChange, drift, main, ENTRY_RECORDS } from './branch-drift.mjs'

const AT = '20270129200000'
const held = (...lines) => ['# Held migrations', '# Format: <version> <reason>', ...lines, ''].join('\n')
const sha = (...files) => files.map((f, i) => `${String(i).padStart(64, 'a')}  ${f}`).join('\n') + '\n'
const json = (o) => `${JSON.stringify(o, null, 2)}\n`
const deployment = (target, version) => ({ target, function: 'post-media', commit: `c0ffee${version}`, version })
const logHeader = ['# Function evidence log', '', '| Time (UTC) | Action | Target | Project | Function |', '| --- | --- | --- | --- | --- |']
const logRow = (when, target) => `| ${when} | deploy | ${target} | ref | post-media |`

// The release records as main has them: member Production applied through AT; 20261223000000 is held.
function baseTree() {
  return {
    'config/member-production-schema.json': json({ _comment: 'member Production', appliedThrough: AT }),
    'config/rpc-ahead-of-production.json': json({ _comment: 'ahead', rpcs: { app_old: { migration: '20261223000000_held.sql', note: 'held' } } }),
    'config/function-deployments.json': json({ _comment: 'ledger', deployments: [deployment('member-production', 9)] }),
    'config/supabase-projects.json': json({ staging: 'abc' }),
    'supabase/members-held-migrations.txt': held('20261223000000 waitlist handoff: held'),
    'supabase/members-independent-migrations.txt': held('20270127700000 own posts: independent'),
    'supabase/members-checks.txt': '# checks\n001_schema.sql 20261106000000\n',
    'supabase/approved-migrations.sha256': sha('supabase/migrations/20261106000000_foundations.sql', 'supabase/migrations/20261223000000_held.sql', `supabase/migrations/${AT}_released.sql`),
    'supabase/migrations/20261106000000_foundations.sql': 'create schema ops;\n',
    'supabase/migrations/20261223000000_held.sql': 'create table held();\n',
    [`supabase/migrations/${AT}_released.sql`]: 'create table released();\n',
    'docs/function-evidence-log.md': [...logHeader, logRow('2026-12-17T23:08:26Z', 'member-production'), ''].join('\n'),
    'docs/MEMBER-PRODUCTION.md': '# Member Production\n\nApplied through 20270129200000.\n',
    'docs/PRODUCT.md': '# Product\n',
    '.github/workflows/deploy-db-members-production.yml': 'name: deploy\n',
    '.github/workflows/staging-acceptance.yml': 'name: staging acceptance\n',
    '.github/workflows/ci.yml': 'name: CI\n',
    'scripts/db/members-held-guard.mjs': '// guard\n',
    'scripts/check-bundle-secrets.sh': '#!/bin/sh\n',
    'src/app/App.tsx': 'export const App = 1\n',
    'vercel.json': '{}\n',
    'package.json': '{"name":"x"}\n',
  }
}

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function writeTree(dir, tree) {
  git(dir, 'rm', '-rqf', '--ignore-unmatch', '.')
  for (const [path, text] of Object.entries(tree)) {
    if (text === null) continue
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  git(dir, 'add', '-A')
}

// main and staging as two unrelated histories (orphan branches), like after squash merges.
function repo(t, mainTree, stagingTree) {
  const dir = mkdtempSync(join(tmpdir(), 'branch-drift-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'test')
  git(dir, 'config', 'commit.gpgsign', 'false')
  writeTree(dir, mainTree)
  git(dir, 'commit', '-qm', 'main: release')
  git(dir, 'checkout', '-q', '--orphan', 'staging')
  writeTree(dir, stagingTree)
  git(dir, 'commit', '-qm', 'staging: squashed sync', '--allow-empty')
  return dir
}

const run = (dir, ...args) => {
  let out = ''
  let err = ''
  const code = main(['--repo', dir, ...args, 'main', 'staging'], { stdout: (s) => { out += s }, stderr: (s) => { err += s } })
  return { code, out, err }
}
const byPath = (r) => Object.fromEntries(r.changes.map((c) => [c.path, c]))

test('identical trees with no shared commit: zero differing paths and exit 0 (commits are never compared)', (t) => {
  const dir = repo(t, baseTree(), baseTree())
  assert.equal(spawnSync('git', ['-C', dir, 'merge-base', 'main', 'staging']).status, 1, 'no common ancestor at all')
  assert.notEqual(git(dir, 'rev-parse', 'main'), git(dir, 'rev-parse', 'staging'))
  const r = drift({ repo: dir, mainRef: 'main', stagingRef: 'staging' })
  assert.deepEqual(r.counts, { a: 0, b: 0, c: 0 })
  assert.equal(r.ok, true)
  assert.equal(r.appliedThrough, AT)
  const { code, out } = run(dir)
  assert.equal(code, 0)
  assert.match(out, /0 differing paths/)
  assert.match(out, /RESULT: no release-record or unexpected drift/)
})

test('(a) staging-ahead work only: product, new migration with its record entries, staging workflow, tooling; exit 0', (t) => {
  const s = baseTree()
  const NEW = '20270130000000'
  s['src/app/App.tsx'] = 'export const App = 2\n'
  s['src/app/New.tsx'] = 'export const New = 1\n'
  s['package.json'] = '{"name":"x","dependencies":{"font":"1"}}\n'
  s[`supabase/migrations/${NEW}_new.sql`] = 'create table new();\n'
  s['supabase/members-held-migrations.txt'] = held('20261223000000 waitlist handoff: held', `${NEW} new work: held`)
  s['supabase/members-checks.txt'] = `# checks\n001_schema.sql 20261106000000\n099_new.sql ${NEW}\n`
  s['supabase/approved-migrations.sha256'] += `${'f'.repeat(64)}  supabase/migrations/${NEW}_new.sql\n`
  s['config/rpc-ahead-of-production.json'] = json({ _comment: 'ahead', rpcs: { app_old: { migration: '20261223000000_held.sql', note: 'held' }, app_new: { migration: `${NEW}_new.sql`, note: 'new' } } })
  s['config/function-deployments.json'] = json({ _comment: 'ledger', deployments: [deployment('member-production', 9), deployment('staging', 17)] })
  s['docs/function-evidence-log.md'] = [...logHeader, logRow('2026-12-17T23:08:26Z', 'member-production'), logRow('2026-12-20T10:00:00Z', 'staging'), ''].join('\n')
  s['supabase/tests-local/099_new.sql'] = 'select 1;\n'
  s['scripts/db/rollback-new-test.sh'] = '#!/bin/sh\n'
  s['scripts/db/staging-acceptance-new.sql'] = 'select 1;\n'
  s['.github/workflows/staging-acceptance.yml'] = 'name: staging acceptance v2\n'
  s['.github/workflows/ci.yml'] = 'name: CI v2\n'
  s['scripts/check-bundle-secrets.sh'] = '#!/bin/sh\necho v2\n'
  s['docs/PRODUCT.md'] = '# Product v2\n'
  const dir = repo(t, baseTree(), s)
  const r = drift({ repo: dir, mainRef: 'main', stagingRef: 'staging' })
  const unexpected = r.changes.filter((c) => c.class !== 'a')
  assert.deepEqual(unexpected, [], 'every difference is staging-ahead')
  assert.equal(r.counts.a, 17)
  const p = byPath(r)
  assert.match(p[`supabase/migrations/${NEW}_new.sql`].reason, /newer than appliedThrough/)
  assert.match(p['supabase/members-held-migrations.txt'].details.join('\n'), new RegExp(`only staging has: ${NEW}`))
  assert.match(p['config/rpc-ahead-of-production.json'].details.join('\n'), /app_new/)
  assert.equal(run(dir).code, 0)
})

test('(b) main recorded a release staging lacks: every record named, exit 1', (t) => {
  const m = baseTree()
  const s = baseTree()
  // Staging still says Production is at an older version and still holds what main released.
  s['config/member-production-schema.json'] = json({ _comment: 'member Production', appliedThrough: '20261223000000' })
  m['supabase/members-held-migrations.txt'] = held()
  m['config/rpc-ahead-of-production.json'] = json({ _comment: 'ahead', rpcs: {} })
  m['config/function-deployments.json'] = json({ _comment: 'ledger', deployments: [deployment('member-production', 9), deployment('member-production', 10)] })
  m['docs/function-evidence-log.md'] = [...logHeader, logRow('2026-12-17T23:08:26Z', 'member-production'), logRow('2026-12-22T09:00:00Z', 'member-production'), ''].join('\n')
  m['docs/MEMBER-PRODUCTION.md'] += '\nReleased 20261223000000.\n'
  m['docs/sp-product-009/RELEASE-CLOSURE.md'] = '# Closure\n'
  m['.github/workflows/release-db-members-production.yml'] = 'name: release\n'
  m['scripts/db/members-held-guard.mjs'] = '// guard v2\n'
  m['scripts/fixtures/members-before-x-release/members-held-migrations.txt'] = held()
  m['docs/RELEASE-NOTES-X.md'] = '# a record only main has\n'
  const dir = repo(t, m, s)
  const r = drift({ repo: dir, mainRef: 'main', stagingRef: 'staging' })
  const p = byPath(r)
  for (const path of [
    'config/member-production-schema.json', 'supabase/members-held-migrations.txt', 'config/rpc-ahead-of-production.json',
    'config/function-deployments.json', 'docs/function-evidence-log.md', 'docs/MEMBER-PRODUCTION.md',
    'docs/sp-product-009/RELEASE-CLOSURE.md', '.github/workflows/release-db-members-production.yml',
    'scripts/db/members-held-guard.mjs', 'scripts/fixtures/members-before-x-release/members-held-migrations.txt', 'docs/RELEASE-NOTES-X.md',
  ]) assert.equal(p[path]?.class, 'b', `${path} is a release record: ${JSON.stringify(p[path])}`)
  assert.equal(r.counts.b, 11)
  assert.equal(r.stagingAppliedThrough, '20261223000000')
  assert.match(p['supabase/members-held-migrations.txt'].details.join('\n'), /only staging has: 20261223000000/)
  assert.match(p['config/function-deployments.json'].details.join('\n'), /only main has: member-production post-media v10/)
  assert.match(p['docs/function-evidence-log.md'].details.join('\n'), /only main has: 2026-12-22T09:00:00Z/)
  const { code, out } = run(dir)
  assert.equal(code, 1)
  assert.match(out, /\(b\) Release records that must match main: 11/)
  assert.match(out, /appliedThrough on main: 20270129200000 \(staging says 20261223000000\)/)
  assert.match(out, /RESULT: DRIFT/)
})

test('(b) entries for released or held migrations disagree even when staging only adds or edits a line', (t) => {
  const s = baseTree()
  // An old version held only on staging, an independent line changed, a released checksum changed.
  s['supabase/members-held-migrations.txt'] = held('20261223000000 waitlist handoff: held', '20261106000000 should never be held')
  s['supabase/members-independent-migrations.txt'] = held('20270127700000 own posts: independent (edited)')
  s['supabase/approved-migrations.sha256'] = s['supabase/approved-migrations.sha256'].replace(/^a+0/m, 'b'.repeat(63) + '0')
  s['supabase/members-checks.txt'] = '# checks, edited header\n001_schema.sql 20261106000000\n'
  const dir = repo(t, baseTree(), s)
  const p = byPath(drift({ repo: dir, mainRef: 'main', stagingRef: 'staging' }))
  assert.equal(p['supabase/members-held-migrations.txt'].class, 'b')
  assert.match(p['supabase/members-held-migrations.txt'].details.join('\n'), /only staging has: 20261106000000/)
  assert.equal(p['supabase/members-independent-migrations.txt'].class, 'b')
  assert.match(p['supabase/members-independent-migrations.txt'].details.join('\n'), /differs: 20270127700000/)
  assert.equal(p['supabase/approved-migrations.sha256'].class, 'b')
  assert.equal(p['supabase/members-checks.txt'].class, 'b')
  assert.match(p['supabase/members-checks.txt'].details.join('\n'), /header or comment text differs/)
})

test('(b) a migration at or before appliedThrough changed, and one only main has', (t) => {
  const m = baseTree()
  const s = baseTree()
  s[`supabase/migrations/${AT}_released.sql`] = 'create table released(id int);\n'
  s['supabase/migrations/20261223000000_held.sql'] = 'create table held(id int);\n'
  m['supabase/migrations/20270131000000_main_only.sql'] = 'select 1;\n'
  const dir = repo(t, m, s)
  const p = byPath(drift({ repo: dir, mainRef: 'main', stagingRef: 'staging' }))
  assert.match(p[`supabase/migrations/${AT}_released.sql`].reason, /at or before appliedThrough/)
  assert.equal(p[`supabase/migrations/${AT}_released.sql`].class, 'b')
  assert.equal(p['supabase/migrations/20261223000000_held.sql'].class, 'b')
  assert.equal(p['supabase/migrations/20270131000000_main_only.sql'].class, 'b')
  assert.equal(run(dir).code, 1)
})

test('(c) unexpected: Production targets, vercel.json, an unknown workflow or top-level file; exit 1', (t) => {
  const s = baseTree()
  s['vercel.json'] = '{"headers":[]}\n'
  s['config/supabase-projects.json'] = json({ staging: 'abd' })
  s['.github/workflows/something-new.yml'] = 'name: new\n'
  s['Makefile'] = 'all:\n'
  const dir = repo(t, baseTree(), s)
  const r = drift({ repo: dir, mainRef: 'main', stagingRef: 'staging' })
  assert.deepEqual(r.counts, { a: 0, b: 0, c: 4 })
  const { code, out } = run(dir)
  assert.equal(code, 1)
  assert.match(out, /\(c\) Unexpected differences: 4/)
})

test('--json gives the same classification, machine-readable', (t) => {
  const s = baseTree()
  s['src/app/App.tsx'] = 'export const App = 3\n'
  s['vercel.json'] = '{"x":1}\n'
  const dir = repo(t, baseTree(), s)
  const { code, out } = run(dir, '--json')
  assert.equal(code, 1)
  const r = JSON.parse(out)
  assert.equal(r.ok, false)
  assert.deepEqual(r.counts, { a: 1, b: 0, c: 1 })
  assert.deepEqual(r.changes.map((c) => [c.path, c.status, c.class]), [['src/app/App.tsx', 'M', 'a'], ['vercel.json', 'M', 'c']])
  assert.equal(r.appliedThrough, AT)
  assert.match(r.mainSha, /^[0-9a-f]{40}$/)
})

test('exit 2: a ref that is not fetched, main without appliedThrough, a bad option', (t) => {
  const dir = repo(t, baseTree(), baseTree())
  let err = ''
  assert.equal(main(['--repo', dir, 'main', 'origin/nope'], { stdout: () => {}, stderr: (s) => { err += s } }), 2)
  assert.match(err, /cannot read origin\/nope: fetch it first/)
  const noSchema = baseTree()
  noSchema['config/member-production-schema.json'] = null
  const dir2 = repo(t, noSchema, baseTree())
  err = ''
  assert.equal(main(['--repo', dir2, 'main', 'staging'], { stdout: () => {}, stderr: (s) => { err += s } }), 2)
  assert.match(err, /no 14-digit appliedThrough/)
  assert.equal(main(['--frobnicate'], { stdout: () => {}, stderr: () => {} }), 2)
})

test('the command line: exit code and report, from any working directory', (t) => {
  const s = baseTree()
  s['config/member-production-schema.json'] = json({ _comment: 'member Production', appliedThrough: '20261223000000' })
  const dir = repo(t, baseTree(), s)
  const script = new URL('./branch-drift.mjs', import.meta.url).pathname
  const r = spawnSync(process.execPath, [script, '--repo', dir, 'main', 'staging'], { encoding: 'utf8', cwd: tmpdir() })
  assert.equal(r.status, 1, r.stderr)
  assert.match(r.stdout, /config\/member-production-schema\.json\s+-- member Production schema/)
})

test('path rules on the real repository layout', () => {
  const ctx = { appliedThrough: AT, read: () => null }
  const cls = (path, status = 'M') => classifyChange({ status, path }, ctx).class
  // Release records and their guards.
  for (const path of [
    'config/member-production.json', 'config/member-production-policies.json', 'supabase/production-migrations.txt',
    'supabase/production-checks.txt', 'docs/sp-product-005/RELEASE-CLOSURE-005A.md', '.github/workflows/deploy-db-production.yml',
    '.github/workflows/deploy-db-members-production-out-of-order.yml', '.github/workflows/members-photo-cleanup.yml',
    '.github/workflows/waitlist-admin-production.yml', '.github/workflows/verify-functions.yml', 'scripts/db/members-subset.sh',
    'scripts/db/verify-members-target.sh', 'scripts/db/release-verify.sql', 'scripts/db/check-approved-migrations.sh',
    'scripts/db/test-guards.sh', 'scripts/check-rpc-compat.mjs', 'scripts/check-rpc-compat.test.mjs', 'scripts/members-workflows.test.mjs',
    'scripts/functions-deploy.test.mjs', 'scripts/db-tls.test.mjs', 'scripts/staging-release-workflows.test.mjs',
    'scripts/functions/deploy.mjs', 'scripts/e2e/production-schema-compat.sh',
  ]) assert.equal(cls(path), 'b', path)
  // Staging-ahead.
  for (const path of [
    'src/app/pages.tsx', 'e2e/hosted/sp-ux-002-v13.hosted.cjs', 'public/licenses/fonts.txt', 'package-lock.json',
    'supabase/functions/post-media/index.ts', 'supabase/tests-members/001.sql', 'scripts/db/staging-acceptance.sh',
    'scripts/db/rollback-sp005-interface-test.sh', 'scripts/staging-acceptance.test.mjs', 'scripts/staging-preview.mjs',
    '.github/workflows/staging-acceptance.yml', '.github/workflows/deploy-db-staging.yml', '.github/workflows/waitlist-health.yml',
    '.github/workflows/ci.yml', 'docs/sp-product-007/PLAN.md', 'scripts/check-member-app-bundle.mjs', 'scripts/branch-drift.mjs',
    `supabase/migrations/20990101000000_future.sql`,
  ]) assert.equal(cls(path, path.endsWith('future.sql') ? 'A' : 'M'), 'a', path)
  // Unexpected.
  for (const path of ['vercel.json', 'config/vercel-projects.json', 'config/certs/supabase-root-2021-ca.crt', 'supabase/config.toml', 'supabase/migrations/README', 'Dockerfile'])
    assert.equal(cls(path), 'c', path)
  // A product file only main has is staging's deletion; a document only main has is a record staging lacks.
  assert.equal(cls('src/app/old.tsx', 'D'), 'a')
  assert.equal(cls('docs/sp-product-009/NOTES.md', 'D'), 'b')
  // Every entry-compared record exists in the real repository.
  for (const path of Object.keys(ENTRY_RECORDS)) assert.ok(execFileSync('git', ['ls-files', path], { encoding: 'utf8' }).trim(), path)
})
