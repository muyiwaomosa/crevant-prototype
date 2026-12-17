// Tests for the permanent policy safeguard's CI check (SP-ACT-001 R1.9). Run with: node --test scripts/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REQUIRED_RECORD, ROOT, bundled, headerVersion, migrationRequirements, run } from './check-policy-versions.mjs'

const CURRENT = 'docs/policies/interim-1.0'
const ARCHIVE = `${CURRENT}/archive`

// A copy of what the check reads: the policy sources, the texts, the record and an empty migrations folder.
function repo(t) {
  const root = mkdtempSync(join(tmpdir(), 'policy-versions-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const p of ['src/public/policies', CURRENT, 'config']) mkdirSync(join(root, p), { recursive: true })
  for (const f of ['registry.ts', 'approved.ts', 'served.ts']) cpSync(join(ROOT, 'src/public/policies', f), join(root, 'src/public/policies', f))
  cpSync(join(ROOT, CURRENT), join(root, CURRENT), { recursive: true })
  cpSync(join(ROOT, REQUIRED_RECORD), join(root, REQUIRED_RECORD))
  mkdirSync(join(root, 'supabase/migrations'), { recursive: true })
  return root
}
const read = (root, f) => readFileSync(join(root, f), 'utf8')
const write = (root, f, s) => writeFileSync(join(root, f), s)
const withVersion = (text, from, to) => text.replace(`Version: ${from}`, `Version: ${to}`)
const record = (root, v) => write(root, REQUIRED_RECORD, JSON.stringify({ memberProduction: v }))
const required = () => JSON.parse(readFileSync(join(ROOT, REQUIRED_RECORD), 'utf8')).memberProduction
const migration = (root, name, sql) => write(root, `supabase/migrations/${name}`, sql)
// The version a current text states (after a publication it can be newer than the recorded requirement).
const currentVersion = (root, file) => headerVersion(read(root, `${CURRENT}/${file}.md`))
// Puts the required version back as the current text (undoing a publication not yet required), so a test can publish anew.
function asRequired(root, file, version) {
  const kept = `${ARCHIVE}/${file}-${version}.md`
  if (!existsSync(join(root, kept))) return
  write(root, `${CURRENT}/${file}.md`, read(root, kept))
  unlinkSync(join(root, kept))
}

test('the repository passes: every version that can be required has its text in the bundle', () => {
  const r = run()
  assert.deepEqual(r.problems, [])
  // The recorded member Production requirement is checked, document by document.
  assert.equal(r.need.filter((n) => n.why.includes(REQUIRED_RECORD)).length, 4)
  for (const [key, version] of Object.entries(required())) assert.ok(r.versions[key][version], `${key} ${version}`)
})

test('the bundle: the current texts and every archived one, by the version its header states', (t) => {
  const { versions, problems } = bundled(repo(t))
  assert.deepEqual(problems, [])
  assert.equal(versions.rewards['1.2-interim'], `${ARCHIVE}/REWARDS-RULES-1.2-interim.md`)
  assert.equal(versions.privacy['1.1-interim'], `${ARCHIVE}/MEMBER-PRIVACY-NOTICE-1.1-interim.md`)
  assert.equal(versions.terms[currentVersion(ROOT, 'TERMS-OF-SERVICE')], `${CURRENT}/TERMS-OF-SERVICE.md`)
  // The version member Production requires is carried too: the current text or an archived one.
  for (const [key, version] of Object.entries(required())) assert.ok(versions[key][version], `${key} ${version}`)
})

test('publishing a new text without keeping the one still required fails; archiving it passes (deploy before the requirement)', (t) => {
  const root = repo(t)
  const rewards = `${CURRENT}/REWARDS-RULES.md`
  const now = required().rewards
  asRequired(root, 'REWARDS-RULES', now)
  const old = read(root, rewards)
  // A version the bundle doesn't carry yet (the archive keeps every later published one).
  let n = 1
  while (bundled(root).versions.rewards[`1.${n}-interim`]) n++
  const next = `1.${n}-interim`
  write(root, rewards, withVersion(old, now, next))
  const r = run(root)
  assert.equal(r.problems.length, 1)
  assert.match(r.problems[0], new RegExp(`rewards ${now.replace('.', '\\.')} is not in the app's bundle, but member Production requires it`))
  assert.match(r.problems[0], /REWARDS-RULES-/)
  write(root, `${ARCHIVE}/REWARDS-RULES-${now}.md`, old)
  assert.deepEqual(run(root).problems, [])
  // Once the founder requires the new version and the record says so, it passes too (the requirement after the deploy).
  record(root, { ...required(), rewards: next })
  assert.deepEqual(run(root).problems, [])
})

test("an earlier text can't be removed while it is still required (for example a requirement rolled back)", (t) => {
  const root = repo(t)
  record(root, { ...required(), rewards: '1.2-interim' })
  assert.deepEqual(run(root).problems, [])
  unlinkSync(join(root, `${ARCHIVE}/REWARDS-RULES-1.2-interim.md`))
  assert.match(run(root).problems.join('\n'), /rewards 1\.2-interim is not in the app's bundle, but member Production requires it/)
})

test('a version a migration can require must be in the bundle: set_policy_requirements calls and inserted rows', (t) => {
  const root = repo(t)
  migration(root, '20990101000000_require.sql', "select ops.set_policy_requirements('founder', '1.0-interim', '1.1-interim', '1.0-interim', '9.9-interim', 'test');\n")
  migration(root, '20990102000000_rows.sql', "insert into ops.policy_requirements (document, version, set_by) values\n  ('terms', '7.0', 'x'), ('privacy', '1.2-interim', 'x');\n")
  migration(root, '20990103000000_clear.sql', "select ops.set_policy_requirements('founder', null, null, null, null, 'none');\n-- select ops.set_policy_requirements('founder', '8.0', '8.0', '8.0', '8.0', 'a comment');\n")
  assert.deepEqual(
    migrationRequirements(root).map((r) => `${r.migration} ${r.key} ${r.version}`),
    [
      '20990101000000_require.sql terms 1.0-interim',
      '20990101000000_require.sql privacy 1.1-interim',
      '20990101000000_require.sql standards 1.0-interim',
      '20990101000000_require.sql rewards 9.9-interim',
      '20990102000000_rows.sql terms 7.0',
      '20990102000000_rows.sql privacy 1.2-interim',
    ],
  )
  const problems = run(root).problems
  assert.equal(problems.length, 2)
  assert.match(problems[0], /rewards 9\.9-interim is not in the app's bundle, but 20990101000000_require\.sql can require it/)
  assert.match(problems[1], /terms 7\.0 is not in the app's bundle, but 20990102000000_rows\.sql can require it/)
})

test("the repository's migrations require no version literally today (the founder sets them in the SQL Editor)", () => {
  assert.deepEqual(migrationRequirements(), [])
})

test('an archived text must state the version its name says, be publishable, and name a document', (t) => {
  const root = repo(t)
  const f = `${ARCHIVE}/REWARDS-RULES-1.2-interim.md`
  const text = read(root, f)
  write(root, f, withVersion(text, '1.2-interim', '1.1-interim'))
  assert.match(run(root).problems.join('\n'), /REWARDS-RULES-1\.2-interim\.md: its header states 1\.1-interim, not 1\.2-interim/)
  write(root, f, `${text}\nFOUNDER TO CONFIRM\n`)
  assert.match(run(root).problems.join('\n'), /REWARDS-RULES-1\.2-interim\.md: its header states no publishable version/)
  write(root, f, text)
  write(root, `${ARCHIVE}/COOKIES-1.0.md`, text)
  assert.match(run(root).problems.join('\n'), /COOKIES-1\.0\.md: names no member document/)
})

test('the same version archived with different wording from the current text fails', (t) => {
  const root = repo(t)
  const now = currentVersion(root, 'TERMS-OF-SERVICE')
  const current = read(root, `${CURRENT}/TERMS-OF-SERVICE.md`)
  write(root, `${ARCHIVE}/TERMS-OF-SERVICE-${now}.md`, current)
  assert.deepEqual(run(root).problems, [])
  write(root, `${ARCHIVE}/TERMS-OF-SERVICE-${now}.md`, `${current}\nA changed sentence.\n`)
  assert.match(run(root).problems.join('\n'), /is also the current text, with different wording/)
})

test('the record: all four documents or null', (t) => {
  const root = repo(t)
  record(root, null)
  assert.deepEqual(run(root).problems, [])
  const { standards, ...three } = required()
  assert.ok(standards)
  record(root, three)
  assert.match(run(root).problems.join('\n'), /memberProduction must give all four documents/)
  record(root, { ...required(), terms: 'one' })
  assert.match(run(root).problems.join('\n'), /terms "one": not a version the database accepts/)
})

test("the app must bundle exactly the registry's current files and keep its archive glob", (t) => {
  const root = repo(t)
  const approved = 'src/public/policies/approved.ts'
  write(root, approved, read(root, approved).replace("'/docs/policies/interim-1.0/REWARDS-RULES.md'", "'/docs/policies/interim-1.0/OTHER.md'"))
  assert.match(run(root).problems.join('\n'), /approved\.ts: the texts it bundles .* are not the files in/)
  const served = 'src/public/policies/served.ts'
  write(root, approved, read(join(ROOT), approved))
  write(root, served, read(root, served).replace("import.meta.glob('/docs/policies/interim-1.0/archive/*.md'", 'loadNothing('))
  assert.match(run(root).problems.join('\n'), /served\.ts: the archive glob/)
})

test('headers are read like the app reads them', () => {
  assert.equal(headerVersion('Version: 1.3-interim | Effective date: December 5, 2026'), '1.3-interim')
  assert.equal(headerVersion('**Version:** 1.0 | **Effective date:** 2026-12-01'), '1.0')
  assert.equal(headerVersion('Version: 0.9 | Effective date: 2026-12-01'), null)
  assert.equal(headerVersion('Version: 1.1 (draft) | Effective date: 2026-12-01'), null)
  assert.equal(headerVersion('Version: 1.1 | Effective date: [Effective date]'), null)
  assert.equal(headerVersion('Version: 1.1'), null)
})
