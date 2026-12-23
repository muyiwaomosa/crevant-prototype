// The single member Production release run (.github/workflows/release-db-members-production.yml)
// and its verification evidence (scripts/db/members-release-evidence.sh). No network, no credentials.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const WORKFLOW = '.github/workflows/release-db-members-production.yml'
const EVIDENCE = 'scripts/db/members-release-evidence.sh'
const text = readFileSync(join(root, WORKFLOW), 'utf8')
const HEAD = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const OWNER_IF = "github.ref == 'refs/heads/main' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner"

/** Jobs of the workflow: { name: { text, steps: [{ name, uses, text }] } }. */
function jobs() {
  const lines = text.split('\n')
  const out = {}
  let name = null
  for (const line of lines.slice(lines.indexOf('jobs:') + 1)) {
    const m = /^ {2}([a-z0-9-]+):$/.exec(line)
    if (m) out[(name = m[1])] = { text: '', steps: [] }
    else if (name) out[name].text += line + '\n'
  }
  for (const j of Object.values(out)) {
    let cur = null
    for (const line of j.text.split('\n')) {
      const m = /^ {6}- (?:id: [a-z]+|name: (.*)|uses: (.*))$/.exec(line)
      if (m) j.steps.push((cur = { name: m[1], uses: m[2], text: line + '\n' }))
      else if (cur) {
        cur.text += line + '\n'
        const n = /^ {8}name: (.*)$/.exec(line)
        if (n) cur.name = n[1]
        const u = /^ {8}uses: (.*)$/.exec(line)
        if (u) cur.uses = u[1]
      }
    }
  }
  return out
}
const J = jobs()
const stepIndex = (job, re) => J[job].steps.findIndex((s) => re.test(s.text))

function evidence(cmd, file, env = {}) {
  return spawnSync(join(root, EVIDENCE), [cmd, file], { cwd: root, encoding: 'utf8', env: { ...process.env, EXPECTED_COMMIT: HEAD, RUN_ID: '424242', ...env } })
}
const scratch = () => join(mkdtempSync(join(tmpdir(), 'release-evidence-')), 'evidence.txt')
function made() {
  const f = scratch()
  const r = evidence('create', f)
  assert.equal(r.status, 0, r.stderr)
  return f
}
const edit = (f, key, value) => writeFileSync(f, readFileSync(f, 'utf8').replace(new RegExp(`^${key} .*$`, 'm'), `${key} ${value}`))
function refused(f, what, env = {}, pattern = /Nothing was done/) {
  const r = evidence('validate', f, env)
  assert.notEqual(r.status, 0, `${what}: refused`)
  assert.match(r.stderr, pattern, what)
}

test('evidence: made for this commit and run, then accepted', () => {
  const f = made()
  const lines = readFileSync(f, 'utf8').trim().split('\n').map((l) => l.split(' ')[0])
  assert.deepEqual(lines, ['format', 'commit', 'run_id', 'verified_at', 'inputs_sha256', 'held'])
  const r = evidence('validate', f)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /Verification evidence valid/)
})

test('evidence: refused when missing, from another run, for another commit, expired, from the future or malformed', () => {
  refused(join(tmpdir(), 'no-such-evidence.txt'), 'missing', {}, /No verification evidence/)
  refused(made(), 'another run', { RUN_ID: '1' }, /never reused across runs/)
  { const f = made(); edit(f, 'commit', 'a'.repeat(40)); refused(f, 'another commit in the file', {}, /is for commit/) }
  refused(made(), 'another expected commit', { EXPECTED_COMMIT: 'b'.repeat(40) }, /The checkout is at/)
  { const f = made(); edit(f, 'verified_at', String(Math.floor(Date.now() / 1000) - 86401)); refused(f, 'over a day old', {}, /over the limit/) }
  { const f = made(); edit(f, 'verified_at', String(Math.floor(Date.now() / 1000) - 120)); refused(f, 'older than a shorter limit', { MAX_AGE_SECONDS: '60' }, /over the limit/) }
  { const f = made(); edit(f, 'verified_at', String(Math.floor(Date.now() / 1000) + 3600)); refused(f, 'dated in the future', {}, /in the future/) }
  { const f = made(); edit(f, 'verified_at', 'soon'); refused(f, 'no valid time', {}, /no valid time/) }
  { const f = made(); edit(f, 'format', 'members-release-evidence/0'); refused(f, 'unknown format', {}, /unknown format/) }
  { const f = made(); writeFileSync(f, readFileSync(f, 'utf8') + 'extra 1\n'); refused(f, 'an extra key', {}, /malformed/) }
  { const f = made(); writeFileSync(f, readFileSync(f, 'utf8').split('\n').filter((l) => !l.startsWith('held ')).join('\n')); refused(f, 'a missing key', {}, /malformed/) }
  refused(made(), 'a malformed run id', { RUN_ID: '12x' }, /RUN_ID/)
  refused(made(), 'a short commit', { EXPECTED_COMMIT: HEAD.slice(0, 12) }, /40 character/)
})

test('evidence: refused when what was verified differs from the checkout (inputs or held list)', () => {
  { const f = made(); edit(f, 'inputs_sha256', '0'.repeat(64)); refused(f, 'different inputs', {}, /differ from those that were verified/) }
  { const f = made(); edit(f, 'held', '20990101000000'); refused(f, 'a different held list', {}, /held migrations differ/) }
})

test('workflow: started by hand only, one queue with the other member Production workflows', () => {
  assert.match(text, /^on:\n {2}workflow_dispatch:\n/m)
  assert.doesNotMatch(text, /^\s+(pull_request|pull_request_target|push|schedule|workflow_run|workflow_call):/m, 'no automatic trigger')
  assert.match(text, /^concurrency:\n {2}group: deploy-database-members-production\n {2}cancel-in-progress: false$/m)
  assert.match(text, /^permissions:\n {2}contents: read\n/m)
  assert.match(text, /^ {2}SUPABASE_CLI_VERSION: 2\.122\.1$/m, 'the same pinned CLI as deploy-db-members-production.yml')
  const other = readFileSync(join(root, '.github/workflows/deploy-db-members-production.yml'), 'utf8')
  assert.match(other, /^ {2}SUPABASE_CLI_VERSION: 2\.122\.1$/m)
})

test('workflow: the jobs, in order, each owner only and main only; only plan and apply hold the environment', () => {
  assert.deepEqual(Object.keys(J), ['release-gate', 'verify-empty', 'verify-members', 'evidence', 'plan', 'apply'])
  for (const [name, j] of Object.entries(J)) assert.ok(j.text.includes(`    if: ${OWNER_IF}\n`), `${name}: owner and main only`)
  const env = (n) => /^ {4}environment: (.+)$/m.exec(J[n].text)?.[1] ?? null
  assert.deepEqual(Object.keys(J).map(env), [null, null, null, null, 'members-production', 'members-production'])
  const needs = (n) => /^ {4}needs: (.+)$/m.exec(J[n].text)?.[1] ?? null
  assert.deepEqual(Object.keys(J).map(needs), [null, 'release-gate', 'release-gate', '[verify-empty, verify-members]', 'evidence', '[verify-empty, verify-members, plan]'])
  for (const n of ['release-gate', 'verify-empty', 'verify-members', 'evidence']) {
    const reads = [...J[n].text.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1])
    if (n === 'release-gate') assert.deepEqual(reads, ['MEMBERS_PRODUCTION_DATABASE_URL', 'MEMBERS_DB_IDENTITY_MARKER', 'MEMBERS_FOUNDER_ACCOUNT_ID'], 'the gate names secrets only to refuse them outside the environment')
    else assert.deepEqual(reads, [], `${n} reads no secret`)
  }
})

test('workflow: the gate refuses another commit, a missing phrase or no backup, before any approval', () => {
  const gate = J['release-gate'].text
  assert.match(gate, /\[ "\$EXPECTED_COMMIT" = "\$RUN_COMMIT" \]/)
  assert.match(gate, /\[ "\$PHRASE" = "APPLY TO MEMBER PRODUCTION" \]/)
  assert.match(gate, /\[ "\$BACKUP" = "true" \]/)
})

test('workflow: the verification is every step deploy-db-members-production.yml runs, split across two parallel jobs', () => {
  const runs = (n) => [...J[n].text.matchAll(/^ {8}run: (scripts\/db\/\S+)/gm)].map((m) => m[1])
  assert.deepEqual(runs('verify-empty'), ['scripts/db/test-guards.sh', 'scripts/db/check-approved-migrations.sh', 'scripts/db/members-subset.sh', 'scripts/db/test.sh'])
  assert.deepEqual(runs('verify-members'), ['scripts/db/check-approved-migrations.sh', 'scripts/db/members-subset.sh', 'scripts/db/members-workflow-test.sh'])
  assert.match(J['verify-members'].text, /REQUIRE_POOLER_TEST: '1'/)
  const other = readFileSync(join(root, '.github/workflows/deploy-db-members-production.yml'), 'utf8')
  for (const s of ['scripts/db/test-guards.sh', 'scripts/db/check-approved-migrations.sh', 'scripts/db/members-subset.sh verify', 'scripts/db/test.sh', 'scripts/db/members-workflow-test.sh']) assert.ok(other.includes(`run: ${s}`), `${s} is what the existing verification runs`)
})

for (const job of ['plan', 'apply']) {
  test(`workflow ${job}: target, then identity (the first connection), then the evidence, before anything else reads a secret or the database`, () => {
    const s = J[job].steps
    const target = stepIndex(job, /run: scripts\/db\/verify-members-target\.sh/)
    const identity = stepIndex(job, /run: scripts\/db\/verify-members-identity\.sh/)
    const validate = stepIndex(job, /members-release-evidence\.sh validate/)
    assert.ok(target > 0 && target < identity && identity < validate, `${job}: target ${target}, identity ${identity}, evidence ${validate}`)
    for (const [i, st] of s.entries()) if (i < target) assert.ok(!/secrets\./.test(st.text), `${job}: no secret before the target check (step ${st.name})`)
    for (const [i, st] of s.entries()) if (i > identity && i < validate) assert.ok(!/MEMBERS_PRODUCTION_DATABASE_URL/.test(st.text), `${job}: nothing connects between the identity check and the evidence`)
    assert.match(s[validate].text, /RUN_ID: \$\{\{ github\.run_id \}\}/, 'evidence from this run only')
    assert.match(s[validate].text, /EXPECTED_COMMIT: \$\{\{ inputs\.expected_commit \}\}/)
    assert.match(J[job].text, /PGSSLMODE: verify-full\n/)
    assert.match(J[job].text, /REQUIRE_VERIFY_FULL: '1'\n/)
  })
}

test('workflow: only the apply job pushes, after the drift check and a dry run, then every migration recorded, identity again and every check', () => {
  const pushes = (n) => (J[n].text.match(/db push --db-url "\$MEMBERS_PRODUCTION_DATABASE_URL" --yes/g) ?? []).length
  assert.deepEqual(Object.keys(J).map(pushes), [0, 0, 0, 0, 0, 1])
  assert.match(J.plan.text, /--dry-run/)
  const at = (re) => stepIndex('apply', re)
  const drift = at(/PLANNED: \$\{\{ needs\.plan\.outputs\.pending \}\}/)
  const dry = at(/--dry-run/)
  const push = at(/--yes/)
  const recorded = at(/Still not applied after apply/)
  const identityAgain = J.apply.steps.findIndex((s, i) => i > push && /verify-members-identity\.sh/.test(s.text))
  const checks = at(/members-run-checks\.sh --require-all/)
  assert.ok(drift > 0 && drift < dry && dry < push && push < recorded && recorded < identityAgain && identityAgain < checks, `${drift} ${dry} ${push} ${recorded} ${identityAgain} ${checks}`)
  assert.match(J.apply.steps[drift].text, /\[ "\$pending" = "\$PLANNED" \]/, 'exactly what the approved plan listed')
  assert.match(J.plan.text, /pending: \$\{\{ steps\.pending\.outputs\.pending \}\}/)
  assert.match(J.plan.text, /GITHUB_STEP_SUMMARY/, 'the exact list goes to the run summary for the second approval')
})

test('workflow: the plan refuses an unactivated project or nothing to release', () => {
  assert.match(J.plan.text, /20261122000000/)
  assert.match(J.plan.text, /Nothing is pending on member Production/)
})

test('workflow: the evidence is written after both verification jobs and is this run\'s artifact', () => {
  assert.match(J.evidence.text, /members-release-evidence\.sh create/)
  assert.match(J.evidence.text, /RUN_ID: \$\{\{ github\.run_id \}\}/)
  assert.match(J.evidence.text, /uses: actions\/upload-artifact@v4\n {8}with:\n {10}name: verification-evidence\n/)
  for (const n of ['plan', 'apply']) assert.match(J[n].text, /uses: actions\/download-artifact@v4\n {8}with:\n {10}name: verification-evidence\n/)
  assert.doesNotMatch(text, /run-id:|github-token:/, 'never another run\'s artifact')
})
