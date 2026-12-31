// Tests for scripts/functions/deploy.mjs (Phase 1B-2), on a throwaway git
// repository with its own "origin", and fake `supabase` and `gh` commands
// that record every call. Nothing here reaches a real project or GitHub.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkDbRun, checkProjectIdentity, checkVerifyEvidence, checkVerifyRun, compareWithCommit, configFileRefs, exportProblems, gitBlobId, parseLsTree, phraseFor, servedBuild, targetProject } from './functions/deploy.mjs'
import { importClosure } from './functions/source-digest.mjs'
import { ledgerProblems } from './functions/ledger.mjs'
import { checkRecordedVersion, parseRecord, recordContext, recordDescription, runCheck } from './functions/deploy-record.mjs'

const SRC = new URL('..', import.meta.url).pathname
const MEMBER = 'membersprodtestrefab'
const STAGING = 'kpudeppgokpjhvaqrprn'
const WAITLIST = 'hmrliwoychnqrbbydorg'
const sh = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const FAKE_SUPABASE = `#!/usr/bin/env node
const fs = require('fs'), path = require('path')
const st = JSON.parse(fs.readFileSync(process.env.FAKE_STATE, 'utf8'))
const a = process.argv.slice(2)
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(['supabase', ...a]) + '\\n')
const save = () => fs.writeFileSync(process.env.FAKE_STATE, JSON.stringify(st))
const opt = (k) => { const i = a.indexOf(k); return i < 0 ? null : a[i + 1] }
if (a[0] === '--version') { console.log(st.version); process.exit(0) }
if (a[0] === 'projects' && a[1] === 'list') { console.log(JSON.stringify(st.projects)); process.exit(0) }
const ref = opt('--project-ref')
const fns = (st.functions[ref] = st.functions[ref] || [])
if (a[0] === 'functions' && a[1] === 'list') { console.log(JSON.stringify(fns)); process.exit(0) }
if (a[0] === 'functions' && a[1] === 'deploy') {
  if (st.deploy === 'fail') { console.error('deploy failed'); process.exit(1) }
  const name = a[2], wd = opt('--workdir')
  // Like the real CLI (2.122.1): the whole config is validated first, and every
  // active Auth template (content_path, relative to the workdir) must exist.
  for (const line of fs.readFileSync(path.join(wd, 'supabase/config.toml'), 'utf8').split(/\\r?\\n/)) {
    const m = /^\\s*content_path\\s*=\\s*"([^"]+)"/.exec(line)
    if (m && !fs.existsSync(path.join(wd, m[1]))) {
      console.error('Invalid config for auth.email.template.invite.content_path: ENOENT: no such file or directory, open ' + JSON.stringify(path.join(wd, m[1])))
      process.exit(1)
    }
  }
  st.exported = fs.readdirSync(path.join(wd, 'supabase')).sort()
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
  st.crFiles = walk(path.join(wd, 'supabase/functions')).filter((f) => fs.readFileSync(f).includes(13)).length
  st.lastBuild = fs.readFileSync(path.join(wd, 'supabase/functions/_shared/build-info.ts'), 'utf8')
  fs.cpSync(path.join(wd, 'supabase/functions'), path.join(process.env.FAKE_DIR, 'deployed', ref, 'functions'), { recursive: true })
  let f = fns.find((x) => x.slug === name)
  if (!f) { f = { slug: name, name, version: 0, status: 'ACTIVE', verify_jwt: false }; fns.push(f) }
  if (st.deploy !== 'no-bump') f.version += 1
  f.ezbr_sha256 = 'b'.repeat(64)
  if (st.deploy === 'jwt-on') f.verify_jwt = true
  if (st.deploy === 'extra') fns.push({ slug: 'join-waitlist', name: 'join-waitlist', version: 1, status: 'ACTIVE', verify_jwt: false })
  save()
  if (st.deploy === 'fail-after-change') { console.error('upload interrupted'); process.exit(1) }
  process.exit(0)
}
if (a[0] === 'functions' && a[1] === 'download') {
  if (st.download === 'unsupported') { console.error('not supported'); process.exit(1) }
  const wd = opt('--workdir'), name = a[2]
  const from = path.join(process.env.FAKE_DIR, 'deployed', ref, 'functions')
  for (const d of [name, '_shared']) fs.cpSync(path.join(from, d), path.join(wd, 'supabase/functions', d), { recursive: true })
  if (st.download === 'differs') fs.appendFileSync(path.join(wd, 'supabase/functions', name, 'index.ts'), '\\n// changed\\n')
  if (st.download === 'missing') fs.rmSync(path.join(wd, 'supabase/functions', name, 'handler.ts'))
  if (st.download === 'extra') fs.writeFileSync(path.join(wd, 'supabase/functions', name, 'extra.ts'), 'export const x = 1\\n')
  if (st.download === 'empty') fs.rmSync(path.join(wd, 'supabase/functions'), { recursive: true, force: true })
  if (st.download === 'crlf') {
    const f = path.join(wd, 'supabase/functions', name, 'handler.ts')
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\\r?\\n/g, '\\r\\n'))
  }
  process.exit(0)
}
if (a[0] === 'functions' && a[1] === 'delete') {
  if (st.delete !== 'stuck') st.functions[ref] = fns.filter((x) => x.slug !== a[2])
  save(); process.exit(0)
}
console.error('unexpected call'); process.exit(2)
`
const FAKE_GH = `#!/usr/bin/env node
const fs = require('fs')
const st = JSON.parse(fs.readFileSync(process.env.FAKE_STATE, 'utf8'))
const a = process.argv.slice(2)
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(['gh', ...a]) + '\\n')
// The deploy record: gh api --method POST repos/<slug>/statuses/<sha> -f state=... -f context=... -f description=...
if (a[0] === 'api' && a[1] === '--method' && a[2] === 'POST' && /^repos\\/[^/]+\\/[^/]+\\/statuses\\/[0-9a-f]{40}$/.test(a[3])) {
  if (st.statusPost === 'fail') { console.error('HTTP 403: Resource not accessible'); process.exit(1) }
  const f = {}
  for (let i = 4; i < a.length; i += 2) if (a[i] === '-f') { const j = a[i + 1].indexOf('='); f[a[i + 1].slice(0, j)] = a[i + 1].slice(j + 1) }
  st.posted = [...(st.posted || []), { sha: a[3].split('/').pop(), ...f }]
  fs.writeFileSync(process.env.FAKE_STATE, JSON.stringify(st))
  console.log('{}'); process.exit(0)
}
if (a[0] === 'api' && st.gh[a[1]] !== undefined) { console.log(JSON.stringify(st.gh[a[1]])); process.exit(0) }
console.error('HTTP 404'); process.exit(1)
`

// A stand-in for the public function endpoint: answers with the build the fake
// CLI last deployed (or state.served, to simulate an old version still serving).
const FAKE_ENDPOINT = `
const fs = require('fs'), http = require('http')
const server = http.createServer((req, res) => {
  let st = {}
  try { st = JSON.parse(fs.readFileSync(process.env.FAKE_STATE, 'utf8')) } catch {}
  const m = /BUILD = '([^']*)'/.exec(st.lastBuild || '')
  const build = st.served !== undefined ? st.served : (m ? m[1] : 'none')
  res.writeHead(401, { 'Content-Type': 'application/json', 'X-Splitpost-Build': build })
  res.end('{"error":"not_signed_in"}')
})
// Written whole, then renamed: the test never reads a port file that exists but is still empty.
server.listen(0, '127.0.0.1', () => {
  fs.writeFileSync(process.env.FAKE_PORT_FILE + '.tmp', String(server.address().port))
  fs.renameSync(process.env.FAKE_PORT_FILE + '.tmp', process.env.FAKE_PORT_FILE)
})
`

/** A throwaway repository: main has (optionally) a member Production config; returns helpers. */
function setup({ member = true, postMediaApproved = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fn-deploy-test-'))
  const repo = join(dir, 'repo')
  for (const p of ['scripts/functions', 'scripts/supabase-projects.mjs', 'scripts/staging-release.mjs', 'config', 'supabase/functions', 'supabase/config.toml', 'supabase/templates', '.github/workflows/deploy-db-staging.yml', 'docs/function-evidence-log.md']) {
    cpSync(join(SRC, p), join(repo, p), { recursive: true })
  }
  rmSync(join(repo, 'supabase/functions/_shared/policy.test.ts'), { force: true })
  const g = (...a) => sh(repo, 'git', a)
  g('init', '-q', '-b', 'main')
  g('config', 'user.email', 'test@example.test'); g('config', 'user.name', 'test')
  g('add', '-A'); g('commit', '-q', '-m', 'base')
  {
    // Every throwaway repository names its own member project, or none (null), whatever the committed config records.
    const p = JSON.parse(readFileSync(join(repo, 'config/supabase-projects.json'), 'utf8'))
    p.memberProduction = member ? { ref: MEMBER, name: 'splitpost-members-production', region: 'ca-central-1' } : { ref: null, name: null, region: null }
    writeFileSync(join(repo, 'config/supabase-projects.json'), JSON.stringify(p, null, 2) + '\n')
    const m = JSON.parse(readFileSync(join(repo, 'config/member-production.json'), 'utf8'))
    m.postMediaFunctionApproved = postMediaApproved
    writeFileSync(join(repo, 'config/member-production.json'), JSON.stringify(m, null, 2) + '\n')
    sh(repo, 'node', ['scripts/functions/projects-sync.mjs', '--write'])
    g('add', '-A'); g('commit', '-q', '-m', 'member config')
  }
  sh(dir, 'git', ['clone', '-q', '--bare', repo, join(dir, 'origin.git')])
  g('remote', 'add', 'origin', join(dir, 'origin.git'))
  g('push', '-q', 'origin', 'main:staging')
  g('fetch', '-q', 'origin')
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'supabase'), FAKE_SUPABASE); chmodSync(join(bin, 'supabase'), 0o755)
  writeFileSync(join(bin, 'gh'), FAKE_GH); chmodSync(join(bin, 'gh'), 0o755)
  writeFileSync(join(dir, 'endpoint.cjs'), FAKE_ENDPOINT)
  writeFileSync(join(dir, 'state.json'), '{}')
  const endpoint = spawn('node', [join(dir, 'endpoint.cjs')], { env: { ...process.env, FAKE_STATE: join(dir, 'state.json'), FAKE_PORT_FILE: join(dir, 'port') }, stdio: 'ignore' })
  // Under load the endpoint can take longer than 10 s to start (integration 3 saw this flake): wait up to 60 s for
  // its port, which it writes atomically, and fail with a clear message rather than an empty or missing port.
  const portFile = join(dir, 'port')
  for (const until = Date.now() + 60000; !existsSync(portFile) && Date.now() < until;) execFileSync('sleep', ['0.05'])
  const port = existsSync(portFile) ? readFileSync(portFile, 'utf8').trim() : ''
  if (!/^[0-9]+$/.test(port)) throw new Error('the fake endpoint did not start within 60 s')
  const head = () => g('rev-parse', 'HEAD')
  const state = (patch = {}) => {
    const commit = head()
    const s = {
      version: '2.122.1',
      projects: [
        { id: STAGING, ref: STAGING, name: 'staging-project', region: 'us-west-2' },
        { id: MEMBER, ref: MEMBER, name: 'splitpost-members-production', region: 'ca-central-1' },
        { id: WAITLIST, ref: WAITLIST, name: 'splitpost-production', region: 'us-west-2' },
      ],
      functions: { [MEMBER]: [], [STAGING]: [{ slug: 'avatar', name: 'avatar', version: 4, status: 'ACTIVE', verify_jwt: false }] },
      deploy: 'ok', download: 'match', delete: 'ok',
      gh: {
        'repos/test/repo': { owner: { login: 'founder' } },
        'repos/test/repo/actions/runs/500': dbRun(commit),
        'repos/test/repo/actions/runs/500/jobs': dbJobs('success'),
      },
      ...patch,
    }
    if (patch.gh) s.gh = { 'repos/test/repo': { owner: { login: 'founder' } }, ...patch.gh }
    writeFileSync(join(dir, 'state.json'), JSON.stringify(s))
  }
  // The protected staging tip as GitHub would report it: the branch (protected, at
  // this commit) and the commit (signed by GitHub when PR #1 was merged).
  const releaseApi = (sha, over = {}) => ({
    'repos/test/repo/branches/staging': { name: 'staging', protected: true, commit: { sha }, ...(over.branch ?? {}) },
    'repos/test/repo/rules/branches/staging': over.rules ?? [{ type: 'pull_request', parameters: { required_approving_review_count: 0 } }, { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'App (types, unit tests, build, secret scan)' }] } }, { type: 'non_fast_forward' }, { type: 'deletion' }],
    [`repos/test/repo/commits/${sha}`]: { sha, committer: { login: 'web-flow' }, commit: { message: 'Merge pull request #1 from test/release', verification: { verified: true, reason: 'valid' } }, ...(over.commit ?? {}) },
  })
  const run = (args) => {
    writeFileSync(join(dir, 'log'), '')
    // Unless a test says otherwise, staging deploys run at the protected, verified staging tip (HEAD).
    const s0 = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
    if (!s0.noStagingSync) {
      g('push', '-q', '-f', 'origin', 'HEAD:refs/heads/staging')
      s0.gh = { ...(s0.gh ?? {}), ...releaseApi(head(), s0.releaseOver ?? {}) }
      writeFileSync(join(dir, 'state.json'), JSON.stringify(s0))
    }
    const r = spawnSync('node', [join(repo, 'scripts/functions/deploy.mjs'), ...args], {
      cwd: repo, encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_STATE: join(dir, 'state.json'), FAKE_LOG: join(dir, 'log'), FAKE_DIR: dir, FUNCTIONS_TEST_GITHUB_REPO: 'test/repo', FUNCTIONS_TEST_BASE_URL: `http://127.0.0.1:${port}` },
    })
    const calls = readFileSync(join(dir, 'log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    return { code: r.status, out: r.stdout + r.stderr, calls, deploys: calls.filter((c) => c[0] === 'supabase' && c[1] === 'functions' && c[2] === 'deploy') }
  }
  const st = () => JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
  const evidence = () => readFileSync(join(repo, 'docs/function-evidence-log.md'), 'utf8')
  return { dir, repo, g, head, state, run, st, evidence, releaseApi, cleanup: () => { endpoint.kill(); rmSync(dir, { recursive: true, force: true }) } }
}
function dbRun(commit, over = {}) {
  return { id: 500, path: '.github/workflows/deploy-db-members-production.yml', event: 'workflow_dispatch', head_branch: 'main', display_title: `member database check at ${commit}`, head_sha: commit, actor: { login: 'founder' }, triggering_actor: { login: 'founder' }, status: 'completed', conclusion: 'success', updated_at: new Date().toISOString(), ...over }
}
function dbJobs(conclusion) {
  return { jobs: [{ name: 'Read-only checks on member Production', steps: [{ name: 'Verify the database identity marker (the first connection; read only)', conclusion }] }] }
}
const deployArgs = (fn, ref, commit, extra = []) => ['deploy', '--target', ref === MEMBER ? 'member-production' : 'staging', '--function', fn, '--commit', commit, '--confirm', phraseFor('deploy', fn, ref, commit), '--operator', 'founder', ...(ref === MEMBER ? ['--db-check-run', '500'] : []), ...extra]
const noPrune = (calls) => calls.every((c) => !c.includes('--prune'))

test('unit: the confirmation phrases name the action, function, project and commit', () => {
  assert.equal(phraseFor('deploy', 'avatar', MEMBER), `DEPLOY avatar TO ${MEMBER}`)
  assert.equal(phraseFor('rollback', 'avatar', MEMBER, 'a'.repeat(40)), `ROLL BACK avatar ON ${MEMBER} TO ${'a'.repeat(12)}`)
  assert.equal(phraseFor('delete', 'join-waitlist', MEMBER), `DELETE join-waitlist FROM ${MEMBER}`)
})

test('unit: member Production needs ref, name and region, valid and consistent', () => {
  const base = { staging: { ref: STAGING }, production: { ref: WAITLIST } }
  assert.throws(() => targetProject('member-production', { ...base, memberProduction: { ref: null, name: null, region: null } }), /not provisioned/)
  assert.throws(() => targetProject('member-production', { ...base, memberProduction: { ref: MEMBER, name: null, region: null } }), /must all be valid/)
  assert.throws(() => targetProject('member-production', { ...base, memberProduction: { ref: MEMBER, name: 'Bad Name', region: 'ca-central-1' } }), /must all be valid/)
  assert.throws(() => targetProject('member-production', { ...base, memberProduction: { ref: WAITLIST, name: 'x', region: 'ca-central-1' } }), /waitlist project/)
  assert.throws(() => targetProject('member-production', { ...base, memberProduction: { ref: STAGING, name: 'x', region: 'ca-central-1' } }), /staging project/)
  assert.throws(() => targetProject('production', base), /staging or member-production/)
  assert.deepEqual(targetProject('member-production', { ...base, memberProduction: { ref: MEMBER, name: 'splitpost-members-production', region: 'ca-central-1' } }), { ref: MEMBER, name: 'splitpost-members-production', region: 'ca-central-1' })
})

test('unit: project identity, database identity evidence and verification runs', () => {
  const p = { ref: MEMBER, name: 'splitpost-members-production', region: 'ca-central-1' }
  const ok = { ref: MEMBER, name: p.name, region: p.region }
  assert.doesNotThrow(() => checkProjectIdentity([ok], p))
  assert.throws(() => checkProjectIdentity([], p), /0 project/)
  assert.throws(() => checkProjectIdentity([ok, ok], p), /2 project/)
  assert.throws(() => checkProjectIdentity([{ ...ok, name: 'other' }], p), /named/)
  assert.throws(() => checkProjectIdentity([{ ...ok, region: 'us-east-1' }], p), /is in/)
  const c = 'c'.repeat(40)
  const opts = { owner: 'founder', commit: c }
  assert.doesNotThrow(() => checkDbRun(dbRun(c), dbJobs('success'), opts))
  for (const [over, re] of [
    [{ path: '.github/workflows/deploy-db-staging.yml' }, /not a run of the member/],
    [{ display_title: `member database plan at ${c}` }, /check-mode run/],
    [{ head_sha: 'd'.repeat(40) }, /another commit/],
    [{ actor: { login: 'someone' } }, /repository owner/],
    [{ triggering_actor: { login: 'someone' } }, /repository owner/],
    [{ conclusion: 'failure' }, /did not succeed/],
    [{ updated_at: new Date(Date.now() - 25 * 3600e3).toISOString() }, /older than 24 hours/],
    [{ event: 'push' }, /by hand/],
  ]) assert.throws(() => checkDbRun(dbRun(c, over), dbJobs('success'), opts), re)
  assert.throws(() => checkDbRun(dbRun(c), dbJobs('skipped'), opts), /identity marker step/)
  assert.throws(() => checkDbRun(dbRun(c), { jobs: [] }, opts), /identity marker step/)
  const entry = { function: 'avatar', commit: c, version: 3, verifyRunId: 77 }
  const vrun = { id: 77, path: '.github/workflows/verify-functions.yml', event: 'workflow_dispatch', head_branch: 'main', actor: { login: 'founder' }, triggering_actor: { login: 'founder' }, status: 'completed', conclusion: 'success', display_title: `verify member-production avatar deployed ${c} v3` }
  assert.doesNotThrow(() => checkVerifyRun(vrun, entry, 'member-production', { owner: 'founder' }))
  for (const over of [{ conclusion: 'failure' }, { display_title: `verify member-production avatar deployed ${c} v2` }, { display_title: `verify staging avatar deployed ${c} v3` }, { actor: { login: 'x' } }, { path: '.github/workflows/ci.yml' }, { id: 78 }]) {
    assert.throws(() => checkVerifyRun({ ...vrun, ...over }, entry, 'member-production', { owner: 'founder' }))
  }
})

test('unit: the ledger is strict, and holds exactly the approved deployments', () => {
  const ledger = JSON.parse(readFileSync(join(SRC, 'config/function-deployments.json'), 'utf8'))
  assert.deepEqual(ledgerProblems(ledger), [])
  // avatar at d2784151 (PR #102's merge): staging v4 (verify run 45080766334)
  // and member Production v1 (verify run 45081975316), both serving the same
  // runner-observed build. Any change here needs a reviewed PR (the founder's approval).
  const approved = 'd2784151ef162e5967851f9d7a8849b7c8a617ef'
  assert.deepEqual(ledger.deployments.map((e) => [e.target, e.ref, e.function, e.commit, e.version, e.build, e.verifyRunId]), [
    ['staging', 'kpudeppgokpjhvaqrprn', 'avatar', approved, 4, `${approved}.6ee3e5d51f2a89b457b54f713529b220baf0af43cfdcf6f14496ea09b8cc0bb1`, 45080766334],
    ['member-production', 'brfdqkondnnzsguailcc', 'avatar', approved, 1, `${approved}.6ee3e5d51f2a89b457b54f713529b220baf0af43cfdcf6f14496ea09b8cc0bb1`, 45081975316],
    // post-media at 74d41d7 (PR #120's merge: video and deletion register reporting), staging v3 (verify run 45862869246).
    ['staging', 'kpudeppgokpjhvaqrprn', 'post-media', '74d41d7e12c211d7f08c3aace5a51fab1fba4052', 3, '74d41d7e12c211d7f08c3aace5a51fab1fba4052.ded92eff6f22f8d5622cfc422358ee2f4233b2d409be43a48bb1bdbe60881c11', 45862869246],
    // post-media at 1fa2e7a (PB-2, founder-only Production), member Production v3 (verify run 46051971520).
    ['member-production', 'brfdqkondnnzsguailcc', 'post-media', '1fa2e7aa4b243019d69ec8ded901a1a40b3117c8', 3, '1fa2e7aa4b243019d69ec8ded901a1a40b3117c8.ded92eff6f22f8d5622cfc422358ee2f4233b2d409be43a48bb1bdbe60881c11', 46051971520],
    // SP-UX-001 M2 (Dec 1): staging post-media v10 and avatar v11 at d15e148 (PR #190's merge); member Production
    // post-media v4 and avatar v4 at a49e48c (PR #192's merge, the same function source), Gate 2.
    ['staging', 'kpudeppgokpjhvaqrprn', 'post-media', 'd15e14829c44b18ff303c4ed0e907247a86b77e2', 10, 'd15e14829c44b18ff303c4ed0e907247a86b77e2.fec520bf6447f381fd7f2231da1b5f81e50c470cc595065705070c24006db03c', 46699006587],
    ['staging', 'kpudeppgokpjhvaqrprn', 'avatar', 'd15e14829c44b18ff303c4ed0e907247a86b77e2', 11, 'd15e14829c44b18ff303c4ed0e907247a86b77e2.885b46b8cdec0b73e384066de5a8649f4e27cf9020fc5abfa86ebe1c77624465', 46699081203],
    ['member-production', 'brfdqkondnnzsguailcc', 'post-media', 'a49e48c7229f569927ef745061bf2e935ed324e8', 4, 'a49e48c7229f569927ef745061bf2e935ed324e8.fec520bf6447f381fd7f2231da1b5f81e50c470cc595065705070c24006db03c', 46743426995],
    ['member-production', 'brfdqkondnnzsguailcc', 'avatar', 'a49e48c7229f569927ef745061bf2e935ed324e8', 4, 'a49e48c7229f569927ef745061bf2e935ed324e8.885b46b8cdec0b73e384066de5a8649f4e27cf9020fc5abfa86ebe1c77624465', 46744550950],
    // SP-MVP-EXT-001 release (Dec 4, R5, doc 40 step 3): member Production post-media v5 at 9b1ab72 (PR #209's merge).
    ['member-production', 'brfdqkondnnzsguailcc', 'post-media', '9b1ab728d50fb0495bc0fd50ed1c15abae66b342', 5, '9b1ab728d50fb0495bc0fd50ed1c15abae66b342.43ad4fbf947a1ce4e53937456add5876a3d7330760d421ff5bef429bad7534f5', 47398402856],
    // SP-ACT-001 Gate 3 (Dec 8): staging post-media v13 at 11c7c7d (PR #269's merge: the sample media route), verify run 48152814912.
    ['staging', 'kpudeppgokpjhvaqrprn', 'post-media', '11c7c7d173378f19a0ad6a805c2e03edb38755d0', 13, '11c7c7d173378f19a0ad6a805c2e03edb38755d0.7463ea393e813d1ca045f084a9888ba076ad541cd29cec007a7202f5272fe5ec', 48152814912],
    // SP-ACT-001 Gate 4 (Dec 9, G4-4): member Production post-media v6 at db1ef75 (PR #273's merge), verify run 48328038988.
    ['member-production', 'brfdqkondnnzsguailcc', 'post-media', 'db1ef754084d7884cf45e723cb2d33b97beeac78', 6, 'db1ef754084d7884cf45e723cb2d33b97beeac78.7463ea393e813d1ca045f084a9888ba076ad541cd29cec007a7202f5272fe5ec', 48328038988],
    // SP-PRODUCT-004A/004B combined release (Dec 17): staging post-media v16 at 7f2ec9b (PR #345's merge, the protected staging tip), verify run 50053621766.
    ['staging', 'kpudeppgokpjhvaqrprn', 'post-media', '7f2ec9baf23b146ad7990586e7cc1e8593a7af71', 16, '7f2ec9baf23b146ad7990586e7cc1e8593a7af71.044858bab9c938c300cd303326b5b521fd4626fb63704d90375e8a5756a58311', 50053621766],
    // SP-PRODUCT-004A/004B combined release (Dec 17): member Production post-media v9 at 1d3a1f9 (PR #358's merge), verify run 50180251688.
    // The same source digest as staging v16. v9 is the version deploy.mjs observed and posted on the commit; the platform had counted
    // v7 and v8 for the unchanged v6 build (served build confirmed db1ef75 on Dec 17, 456 checks), so ledger versions are never inferred.
    ['member-production', 'brfdqkondnnzsguailcc', 'post-media', '1d3a1f9b79067eedb9c815140cf414d17b053c97', 9, '1d3a1f9b79067eedb9c815140cf414d17b053c97.044858bab9c938c300cd303326b5b521fd4626fb63704d90375e8a5756a58311', 50180251688],
    // SP-PRODUCT-007 (Dec 23): staging post-media v17 at f441649 (PR #415's merge, the protected staging tip), verify run 51441914459.
    ['staging', 'kpudeppgokpjhvaqrprn', 'post-media', 'f441649e531807307f91aedfd47e045dab47122c', 17, 'f441649e531807307f91aedfd47e045dab47122c.df86929a687a72caab14b485476e6bc69b41d1abfd2c15c0e565d16a7a038f38', 51441914459],
    // Splitpost v8.3 photos in comments (Dec 27): member Production post-media v13 at 5779c23 (PR #479's merge), verify run 52189699009
    // (attempt 2; attempt 1 had 6 gateway timeouts, 504). v13 is the version deploy.mjs observed and posted on the commit. Staging was not deployed.
    ['member-production', 'brfdqkondnnzsguailcc', 'post-media', '5779c2372550e72a69e8de27d6afb8daa7350e7b', 13, '5779c2372550e72a69e8de27d6afb8daa7350e7b.c4a41234f4c169cbc6bd07542888916ba2b10ca7e5e67fd5f2d2bd833fb1e48e', 52189699009],
    // Phone notifications (Dec 30): member Production push-notifications v1 at 4497a1c (PR #499's merge), verify run 52652411727. Staging was not deployed.
    ['member-production', 'brfdqkondnnzsguailcc', 'push-notifications', '4497a1cce26ca9bc2e5c680b1d0283ea6a5a9e71', 1, '4497a1cce26ca9bc2e5c680b1d0283ea6a5a9e71.cd308b65b904cba3207fe4870159569ed07fcf4c5cfbe28f7f3595f9cd1ab81f', 52652411727],
    // 20 minute video pilot (Dec 31): member Production post-media v15 at 7b2fc5a (PR #510's merge).
    ['member-production', 'brfdqkondnnzsguailcc', 'post-media', '7b2fc5abb50ae5475685ca1afc258cad029b22e4', 15, '7b2fc5abb50ae5475685ca1afc258cad029b22e4.0d70694f13041aaa71e8feebd26a8724253aa2a560a832b946a5b660c3ed6262', 52996452317],
    // Ad files, video thumbnails and the unread request body fix (Dec 31): member Production post-media v17 at 88e9ef9
    // (PR #517's merge). Version 16 never passed its verification, so it has no entry.
    ['member-production', 'brfdqkondnnzsguailcc', 'post-media', '88e9ef9d843c83ad6d2e543cd8f9943b96a022f5', 17, '88e9ef9d843c83ad6d2e543cd8f9943b96a022f5.ec9262535ae9f6aac1e5150f68f6c6d84597386e2dba05ce115283d36fb11b92', 53033337389],
  ])
  assert.ok(ledger.deployments.filter((e) => e.function === 'post-media').every((e) => ['staging', 'member-production'].includes(e.target)), 'post-media is approved on staging and member Production only')
  const c = 'c'.repeat(40)
  const good = { target: 'member-production', ref: MEMBER, function: 'avatar', commit: c, version: 2, build: `${c}.${'d'.repeat(64)}`, approvedBy: 'founder', approvedAt: '2026-12-01', verifyRunId: 9 }
  assert.deepEqual(ledgerProblems({ deployments: [good] }), [])
  for (const bad of [{ approvedBy: 'me@example.com' }, { build: `${'e'.repeat(40)}.${'d'.repeat(64)}` }, { version: 0 }, { function: 'join-waitlist' }, { target: 'production' }, { extra: 1 }, { verifyRunId: null }]) {
    assert.notDeepEqual(ledgerProblems({ deployments: [{ ...good, ...bad }] }), [], JSON.stringify(bad))
  }
  assert.notDeepEqual(ledgerProblems({ deployments: [good, good] }), [], 'duplicates')
})

test('while memberProduction.ref is null, nothing can be deployed to member Production (nothing is called)', () => {
  const t = setup({ member: false })
  try {
    t.state()
    const r = t.run(['deploy', '--target', 'member-production', '--function', 'avatar', '--commit', t.head(), '--confirm', 'DEPLOY avatar TO x', '--operator', 'founder', '--db-check-run', '500'])
    assert.equal(r.code, 1); assert.match(r.out, /memberProduction.ref is null/); assert.equal(r.deploys.length, 0)
  } finally { t.cleanup() }
})

test('staging: deploys exactly the HEAD commit export, stamped, with the exact CLI arguments, and records evidence', () => {
  const t = setup()
  try {
    t.state()
    const c = t.head()
    const r = t.run(deployArgs('avatar', STAGING, c))
    assert.equal(r.code, 0, r.out)
    assert.equal(r.deploys.length, 1)
    const d = r.deploys[0]
    assert.deepEqual(d.slice(0, 10), ['supabase', 'functions', 'deploy', 'avatar', '--project-ref', STAGING, '--no-verify-jwt', '--use-api', '--workdir', d[9]])
    assert.equal(d.length, 10)
    assert.ok(noPrune(r.calls))
    const digest = sh(t.repo, 'node', ['scripts/functions/source-digest.mjs', '.', 'avatar'])
    assert.match(t.st().lastBuild, new RegExp(`BUILD = '${c}\\.${digest}'`))
    const out = JSON.parse(r.out.slice(r.out.indexOf('{')))
    assert.equal(out.state, 'deployed, unverified'); assert.equal(out.cliVersion, 5); assert.equal(out.sourceComparison, 'exact match')
    assert.equal(out.served, `${c}.${digest}`, 'the endpoint was seen serving the new build')
    assert.match(out.next, /verify-functions\.yml/)
    assert.match(t.evidence(), /deploy started \| staging/); assert.match(t.evidence(), /deployed, unverified \| staging/)
    // The platform version it observed, recorded on the commit for the verify workflow.
    assert.deepEqual(t.st().posted, [{ sha: c, state: 'success', context: 'functions-deploy/staging/avatar', description: `deploy.mjs observed platform version 5 on ${STAGING}, digest ${digest.slice(0, 16)}` }])
    assert.deepEqual(out.versionRecord, { context: 'functions-deploy/staging/avatar', description: t.st().posted[0].description })
    assert.match(t.evidence(), /version record posted \(functions-deploy\/staging\/avatar: v5\)/)
    assert.deepEqual(t.st().exported, ['config.toml', 'functions', 'templates'], 'the export holds the config and the templates it references, nothing else')
    assert.equal(sh(t.repo, 'git', ['show', 'HEAD:supabase/functions/_shared/build-info.ts']).includes("'unstamped'"), true, 'the repository copy is never stamped')
  } finally { t.cleanup() }
})

test('member Production: avatar deploys with valid identity evidence; post-media is refused while unapproved, even with its phrase', () => {
  const t = setup()
  try {
    t.state()
    const c = t.head()
    let r = t.run(deployArgs('avatar', MEMBER, c))
    assert.equal(r.code, 0, r.out)
    assert.equal(r.deploys.length, 1)
    r = t.run(deployArgs('post-media', MEMBER, c))
    assert.equal(r.code, 1); assert.match(r.out, /postMediaFunctionApproved is false/); assert.equal(r.deploys.length, 0)
  } finally { t.cleanup() }
  const a = setup({ postMediaApproved: true })
  try {
    a.state()
    const r = a.run(deployArgs('post-media', MEMBER, a.head()))
    assert.equal(r.code, 0, r.out)
  } finally { a.cleanup() }
})

test('refusals before anything is deployed', () => {
  const t = setup()
  try {
    const c = t.head()
    const cases = [
      ['--prune', [...deployArgs('avatar', STAGING, c), '--prune', 'true'], /unknown option --prune/],
      ['an extra CLI flag', [...deployArgs('avatar', STAGING, c), '--import-map', 'x'], /unknown option/],
      ['join-waitlist', ['deploy', '--target', 'member-production', '--function', 'join-waitlist', '--commit', c, '--confirm', `DEPLOY join-waitlist TO ${MEMBER}`, '--operator', 'founder', '--db-check-run', '500'], /never deployed/],
      ['the waitlist project as a target', ['deploy', '--target', 'production', '--function', 'avatar', '--commit', c, '--confirm', `DEPLOY avatar TO ${WAITLIST}`, '--operator', 'founder'], /staging or member-production/],
      ['a phrase for another function', ['deploy', '--target', 'staging', '--function', 'avatar', '--commit', c, '--confirm', `DEPLOY post-media TO ${STAGING}`, '--operator', 'founder'], /phrase must be exactly/],
      ['a phrase for another project', ['deploy', '--target', 'member-production', '--function', 'avatar', '--commit', c, '--confirm', `DEPLOY avatar TO ${STAGING}`, '--operator', 'founder', '--db-check-run', '500'], /phrase must be exactly/],
      ['a lowercase phrase', ['deploy', '--target', 'staging', '--function', 'avatar', '--commit', c, '--confirm', `deploy avatar to ${STAGING}`, '--operator', 'founder'], /phrase must be exactly/],
      ['an email as operator', [...deployArgs('avatar', STAGING, c).slice(0, -2), '--operator', 'me@example.com'], /not an email/],
      ['a short commit', ['deploy', '--target', 'staging', '--function', 'avatar', '--commit', c.slice(0, 12), '--confirm', `DEPLOY avatar TO ${STAGING}`, '--operator', 'founder'], /40 character/],
      ['no database identity run', deployArgs('avatar', MEMBER, c).slice(0, -2), /--db-check-run .* is required/],
    ]
    for (const [what, args, re] of cases) {
      t.state()
      const r = t.run(args)
      assert.equal(r.code, 1, `${what}: ${r.out}`); assert.match(r.out, re, what); assert.equal(r.deploys.length, 0, what)
      assert.ok(noPrune(r.calls))
    }
    // Missing or mismatched identity evidence.
    for (const [what, gh, re] of [
      ['a database run that does not exist', { 'repos/test/repo/actions/runs/500/jobs': dbJobs('success') }, /gh api failed/],
      ['a plan-mode database run', { 'repos/test/repo/actions/runs/500': dbRun(c, { display_title: `member database plan at ${c}` }), 'repos/test/repo/actions/runs/500/jobs': dbJobs('success') }, /check-mode run/],
      ['a database run at another commit', { 'repos/test/repo/actions/runs/500': dbRun('e'.repeat(40)), 'repos/test/repo/actions/runs/500/jobs': dbJobs('success') }, /check-mode run|another commit/],
      ['a failed identity step', { 'repos/test/repo/actions/runs/500': dbRun(c), 'repos/test/repo/actions/runs/500/jobs': dbJobs('failure') }, /identity marker step/],
      ['a stale database run', { 'repos/test/repo/actions/runs/500': dbRun(c, { updated_at: '2026-01-01T00:00:00Z' }), 'repos/test/repo/actions/runs/500/jobs': dbJobs('success') }, /older than 24 hours/],
      ['someone else\'s database run', { 'repos/test/repo/actions/runs/500': dbRun(c, { actor: { login: 'mallory' } }), 'repos/test/repo/actions/runs/500/jobs': dbJobs('success') }, /repository owner/],
    ]) {
      t.state({ gh })
      const r = t.run(deployArgs('avatar', MEMBER, c))
      assert.equal(r.code, 1, what); assert.match(r.out, re, what); assert.equal(r.deploys.length, 0, what)
    }
    // Project identity.
    for (const [what, projects, re] of [
      ['a renamed project', [{ ref: MEMBER, name: 'something-else', region: 'ca-central-1' }], /named/],
      ['another region', [{ ref: MEMBER, name: 'splitpost-members-production', region: 'us-east-1' }], /is in/],
      ['a missing project', [], /0 project/],
    ]) {
      t.state({ projects })
      const r = t.run(deployArgs('avatar', MEMBER, c))
      assert.equal(r.code, 1, what); assert.match(r.out, re, what); assert.equal(r.deploys.length, 0, what)
    }
    t.state({ version: '2.100.0' })
    let r = t.run(deployArgs('avatar', STAGING, c))
    assert.match(r.out, /expected Supabase CLI 2\.122\.1/); assert.equal(r.deploys.length, 0)
    // An unexpected function already on member Production.
    t.state({ functions: { [MEMBER]: [{ slug: 'join-waitlist', version: 1, status: 'ACTIVE', verify_jwt: false }] } })
    r = t.run(deployArgs('avatar', MEMBER, c))
    assert.match(r.out, /unexpected function\(s\): join-waitlist/); assert.equal(r.deploys.length, 0)
    // The commit: not HEAD, a dirty tree, not on main.
    t.state()
    const base = t.g('rev-parse', 'HEAD~1')
    r = t.run(deployArgs('avatar', STAGING, base))
    assert.match(r.out, /not HEAD/); assert.equal(r.deploys.length, 0)
    writeFileSync(join(t.repo, 'supabase/functions/avatar/index.ts'), '// edited\n', { flag: 'a' })
    r = t.run(deployArgs('avatar', STAGING, c))
    assert.match(r.out, /not clean/); assert.equal(r.deploys.length, 0)
    t.g('commit', '-q', '-am', 'local only')
    t.state({ noStagingSync: true })
    r = t.run(deployArgs('avatar', STAGING, t.head()))
    assert.match(r.out, /not on origin\/staging/); assert.equal(r.deploys.length, 0)
    // Member Production is anchored to main: a commit that is only on staging is refused.
    t.g('push', '-q', '-f', 'origin', 'HEAD:refs/heads/staging')
    t.state({ noStagingSync: true, gh: { 'repos/test/repo/actions/runs/500': dbRun(t.head()), 'repos/test/repo/actions/runs/500/jobs': dbJobs('success') } })
    r = t.run(deployArgs('avatar', MEMBER, t.head()))
    assert.match(r.out, /not on origin\/main/); assert.equal(r.deploys.length, 0)
  } finally { t.cleanup() }
})

test('independent staging release: staging deploys only the protected, verified, reviewed staging tip', () => {
  const t = setup()
  try {
    const c = t.head()
    for (const [what, over, re] of [
      ['an unprotected staging branch (no ruleset)', { rules: [] }, /staging branch is not protected as required/],
      ['a ruleset that allows force pushes', { rules: [{ type: 'pull_request', parameters: { required_approving_review_count: 0 } }, { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'x' }] } }, { type: 'deletion' }] }, /missing rules: non_fast_forward/],
      ['a staging tip at another commit (GitHub view)', { branch: { commit: { sha: 'e'.repeat(40) } } }, /not the current tip of staging/],
      ['an unsigned commit', { commit: { commit: { message: 'Merge pull request #1 from test/release', verification: { verified: false, reason: 'unsigned' } } } }, /signature is not verified by GitHub \(unsigned\)/],
      ['a commit pushed directly (not made by GitHub)', { commit: { committer: { login: 'founder' } } }, /not made by GitHub merging a pull request/],
      ['a commit that names no pull request', { commit: { commit: { message: 'direct change', verification: { verified: true, reason: 'valid' } } } }, /does not name the pull request/],
    ]) {
      t.state({ releaseOver: over })
      const r = t.run(deployArgs('avatar', STAGING, c))
      assert.equal(r.code, 1, what); assert.match(r.out, re, what); assert.equal(r.deploys.length, 0, what)
    }
    // GitHub can't be read: refused (fail closed).
    t.state({ noStagingSync: true })
    let r = t.run(deployArgs('avatar', STAGING, c))
    assert.equal(r.code, 1); assert.match(r.out, /staging branch could not be read/); assert.equal(r.deploys.length, 0)
    // On staging but no longer its tip (staging moved on): refused before anything is called.
    writeFileSync(join(t.repo, 'docs/later.md'), 'later\n'); t.g('add', '-A'); t.g('commit', '-q', '-m', 'later')
    t.g('push', '-q', '-f', 'origin', 'HEAD:refs/heads/staging')
    t.g('checkout', '-q', c)
    t.state({ noStagingSync: true })
    r = t.run(deployArgs('avatar', STAGING, c))
    assert.equal(r.code, 1); assert.match(r.out, /not the current tip of origin\/staging/); assert.equal(r.deploys.length, 0)
    assert.ok(!r.calls.some((x) => x[0] === 'supabase' && x[1] === 'functions'), 'no functions call')
  } finally { t.cleanup() }
})

test('classify-posts: deployed to staging only (stand-in provider, no key); never member Production, whatever the approvals say', () => {
  const t = setup({ postMediaApproved: true })
  try {
    if (!existsSync(join(t.repo, 'supabase/functions/classify-posts/index.ts'))) {
      // A branch without the classification worker (main): a stand-in, for the deploy mechanics only.
      mkdirSync(join(t.repo, 'supabase/functions/classify-posts'), { recursive: true })
      writeFileSync(join(t.repo, 'supabase/functions/classify-posts/index.ts'), "import { BUILD_HEADER } from '../_shared/policy.ts'\nDeno.serve(() => new Response(null, { status: 404, headers: { [BUILD_HEADER]: 'x' } }))\n")
      t.g('add', '-A'); t.g('commit', '-q', '-m', 'classify-posts stand-in'); t.g('push', '-q', 'origin', 'main')
    }
    const c = t.head()
    t.state()
    let r = t.run(deployArgs('classify-posts', MEMBER, c))
    assert.equal(r.code, 1); assert.match(r.out, /classify-posts is deployed to staging only/); assert.equal(r.calls.length, 0, 'refused before any call')
    r = t.run(['rollback', '--target', 'member-production', '--function', 'classify-posts', '--commit', c, '--confirm', phraseFor('rollback', 'classify-posts', MEMBER, c), '--operator', 'founder', '--reason', 'test reason', '--db-check-run', '500'])
    assert.equal(r.code, 1); assert.match(r.out, /staging only/); assert.equal(r.calls.length, 0)
    // On member Production it is an unexpected function: any other deploy there refuses while it is present.
    t.state({ functions: { [MEMBER]: [{ slug: 'classify-posts', version: 1, status: 'ACTIVE', verify_jwt: false }] } })
    r = t.run(deployArgs('avatar', MEMBER, c))
    assert.match(r.out, /unexpected function\(s\): classify-posts/); assert.equal(r.deploys.length, 0)
    // Staging: deployed like any other function, at the verified staging tip, read back through its worker route.
    t.state()
    r = t.run(deployArgs('classify-posts', STAGING, c))
    assert.equal(r.code, 0, r.out)
    assert.equal(r.deploys.length, 1)
    assert.deepEqual(r.deploys[0].slice(0, 9), ['supabase', 'functions', 'deploy', 'classify-posts', '--project-ref', STAGING, '--no-verify-jwt', '--use-api', '--workdir'])
    const out = JSON.parse(r.out.slice(r.out.indexOf('{')))
    assert.equal(out.state, 'deployed, unverified')
    assert.match(out.next, /from the staging branch with target staging, function classify-posts/)
    // Once there, later staging deploys of other functions still work (it is expected on staging).
    r = t.run(deployArgs('post-media', STAGING, c))
    assert.equal(r.code, 0, r.out)
  } finally { t.cleanup() }
})

test('push-notifications: staging; member Production only once pushNotificationsFunctionApproved is true on main', () => {
  for (const approved of [false, true]) {
    const t = setup()
    try {
      if (!existsSync(join(t.repo, 'supabase/functions/push-notifications/index.ts'))) {
        mkdirSync(join(t.repo, 'supabase/functions/push-notifications'), { recursive: true })
        writeFileSync(join(t.repo, 'supabase/functions/push-notifications/index.ts'), "import { BUILD_HEADER } from '../_shared/policy.ts'\nDeno.serve(() => new Response(null, { status: 404, headers: { [BUILD_HEADER]: 'x' } }))\n")
      }
      const f = join(t.repo, 'config/member-production.json')
      writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), pushNotificationsFunctionApproved: approved }, null, 2) + '\n')
      t.g('add', '-A'); t.g('commit', '-q', '--allow-empty', '-m', 'push-notifications'); t.g('push', '-q', 'origin', 'main')
      const c = t.head()
      t.state()
      const r = t.run(deployArgs('push-notifications', MEMBER, c))
      if (approved) {
        assert.equal(r.code, 0, r.out); assert.equal(r.deploys.length, 1); assert.equal(r.deploys[0][3], 'push-notifications')
      } else {
        assert.equal(r.code, 1); assert.match(r.out, /pushNotificationsFunctionApproved is false on main/); assert.equal(r.deploys.length, 0)
        const s = t.run(deployArgs('push-notifications', STAGING, c))
        assert.equal(s.code, 0, s.out)
      }
    } finally { t.cleanup() }
  }
})

test('unit: the ledger records classify-posts on staging only; rollbacks verified on the staging branch count for staging only', () => {
  const c = 'a'.repeat(40)
  const e = { target: 'staging', ref: STAGING, function: 'classify-posts', commit: c, version: 1, build: `${c}.${'b'.repeat(64)}`, approvedBy: 'founder', approvedAt: '2026-12-03', verifyRunId: 9 }
  assert.deepEqual(ledgerProblems({ deployments: [e] }), [])
  assert.deepEqual(ledgerProblems({ deployments: [{ ...e, target: 'member-production', ref: MEMBER }] }), ['deployment 1: classify-posts may only be recorded on staging'])
  const run = (over) => ({ id: 9, path: '.github/workflows/verify-functions.yml', event: 'workflow_dispatch', head_branch: 'staging', actor: { login: 'founder' }, triggering_actor: { login: 'founder' }, status: 'completed', conclusion: 'success', display_title: `verify staging avatar deployed ${c} v1`, ...over })
  const entry = { function: 'avatar', commit: c, version: 1, verifyRunId: 9 }
  assert.doesNotThrow(() => checkVerifyRun(run(), entry, 'staging', { owner: 'founder' }))
  assert.doesNotThrow(() => checkVerifyRun(run({ head_branch: 'main' }), entry, 'staging', { owner: 'founder' }), 'verified on main before the independent release')
  assert.throws(() => checkVerifyRun(run({ head_branch: 'claude/x' }), entry, 'staging', { owner: 'founder' }), /started by hand on staging or main/)
  assert.throws(() => checkVerifyRun(run({ head_branch: 'staging', display_title: `verify member-production avatar deployed ${c} v1` }), entry, 'member-production', { owner: 'founder' }), /started by hand on main/)
})

test('after the deploy: JWT on, an unexpected function, an unchanged version, inexact source or an old served build fail verification', () => {
  const t = setup()
  try {
    const c = t.head()
    for (const [patch, re] of [
      [{ deploy: 'jwt-on' }, /JWT check on/],
      [{ deploy: 'extra' }, /unexpected function\(s\) on .*join-waitlist/],
      [{ deploy: 'no-bump' }, /version did not change/],
      [{ download: 'differs' }, /could not be compared exactly .*differs from the approved commit: avatar\/index\.ts/],
      [{ download: 'missing' }, /missing from the deployment: avatar\/handler\.ts/],
      [{ download: 'extra' }, /not in the approved commit: avatar\/extra\.ts/],
      [{ download: 'unsupported' }, /could not be compared exactly .*unavailable/],
      [{ download: 'empty' }, /could not be compared exactly .*unavailable/],
      [{ served: 'old.build' }, /the endpoint serves build old\.build, not/],
      [{ deploy: 'fail' }, /supabase functions deploy failed: deploy failed\. Nothing was deployed: remote unchanged \(v2\)/],
    ]) {
      t.state({ ...patch, functions: { [MEMBER]: [{ slug: 'avatar', name: 'avatar', version: 2, status: 'ACTIVE', verify_jwt: false }] } })
      const r = t.run(deployArgs('avatar', MEMBER, c))
      assert.equal(r.code, 1, JSON.stringify(patch)); assert.match(r.out, re, JSON.stringify(patch))
    }
    assert.match(t.evidence(), /FAILED VERIFICATION/)
  } finally { t.cleanup() }
})

test('the export carries the Auth templates config.toml references (the CLI validates them); a reference the commit lacks is refused before any functions call', () => {
  const t = setup()
  try {
    // Regression (staging rehearsal, Windows): the export once lacked supabase/templates, and the real CLI refused:
    // "Invalid config for auth.email.template.invite.content_path: ENOENT ... export/supabase/templates/invite.html".
    t.state()
    let r = t.run(deployArgs('avatar', STAGING, t.head()))
    assert.equal(r.code, 0, r.out)
    assert.deepEqual(t.st().exported, ['config.toml', 'functions', 'templates'])

    // A template named in config.toml but missing from the commit: refused locally, before any functions call or evidence row.
    appendFileSync(join(t.repo, 'supabase/config.toml'), '\n[auth.email.template.magic_link]\nsubject = "x"\ncontent_path = "./supabase/templates/missing.html"\n')
    t.g('add', '-A'); t.g('commit', '-q', '-m', 'a missing template'); t.g('push', '-q', 'origin', 'main')
    const before = t.evidence()
    t.state()
    r = t.run(deployArgs('avatar', STAGING, t.head()))
    assert.equal(r.code, 1); assert.match(r.out, /config\.toml references file\(s\) the commit doesn't have: supabase\/templates\/missing\.html/)
    assert.ok(!r.calls.some((c) => c[0] === 'supabase' && c[1] === 'functions'), 'no functions call at all')
    assert.equal(t.evidence(), before, 'nothing recorded')

    // A reference outside supabase/ (or absolute, or with ..) is refused the same way.
    for (const bad of ['../outside.html', '/etc/hosts', 'C:\\\\templates\\\\x.html', './supabase/../secret.html']) {
      const cfg = readFileSync(join(t.repo, 'supabase/config.toml'), 'utf8').replace(/content_path = "\.\/supabase\/templates\/missing\.html"/, `content_path = "${bad}"`)
      writeFileSync(join(t.repo, 'supabase/config.toml'), cfg)
      t.g('add', '-A'); t.g('commit', '-q', '-m', `bad path ${bad}`); t.g('push', '-q', 'origin', 'main')
      t.state()
      r = t.run(deployArgs('avatar', STAGING, t.head()))
      assert.equal(r.code, 1, bad); assert.match(r.out, /content_path must be a relative path inside supabase\//, bad)
      assert.ok(!r.calls.some((c) => c[0] === 'supabase' && c[1] === 'functions'), `no functions call (${bad})`)
      writeFileSync(join(t.repo, 'supabase/config.toml'), cfg.replace(`content_path = "${bad}"`, 'content_path = "./supabase/templates/missing.html"'))
    }
  } finally { t.cleanup() }
})

test('a failed deploy command is recorded with the remote state: unchanged, or changed', () => {
  const t = setup()
  try {
    const c = t.head()
    // Refused before uploading anything: the version is as before.
    t.state({ deploy: 'fail' })
    let r = t.run(deployArgs('avatar', STAGING, c))
    assert.equal(r.code, 1); assert.match(r.out, /supabase functions deploy failed: deploy failed\. Nothing was deployed: remote unchanged \(v4\)/)
    assert.equal(r.calls.filter((x) => x[1] === 'functions' && x[2] === 'list').length, 2, 'the list is read again after the failure')
    assert.match(t.evidence(), /deploy FAILED \| staging \| .* \| supabase functions deploy failed: deploy failed; remote unchanged \(v4\)/)
    // Failed after the upload changed the function: said loudly, and recorded.
    t.state({ deploy: 'fail-after-change' })
    r = t.run(deployArgs('avatar', STAGING, c))
    assert.equal(r.code, 1); assert.match(r.out, /CHECK THE PROJECT: remote CHANGED \(now v5, was v4\)\. Verify the function, or delete it\./)
    assert.match(t.evidence(), /remote CHANGED \(now v5, was v4\)/)
  } finally { t.cleanup() }
})

test('unit: config.toml file references (Auth templates only; Windows separators; never outside supabase/)', () => {
  assert.deepEqual(configFileRefs(readFileSync(join(SRC, 'supabase/config.toml'), 'utf8')), ['supabase/templates/confirmation.html', 'supabase/templates/invite.html', 'supabase/templates/recovery.html'])
  assert.deepEqual(configFileRefs('# content_path = "./supabase/templates/c.html"\n[auth.email.template.invite]\ncontent_path = "./supabase/templates/a.html" # note'), ['supabase/templates/a.html'])
  assert.deepEqual(configFileRefs('content_path = "supabase\\\\templates\\\\w.html"\r\ncontent_path = "supabase\\templates\\w.html"'), ['supabase/templates/w.html'])
  assert.deepEqual(configFileRefs('authorization_url_path = "/oauth/consent"\nsql_paths = ["./seed.sql"]'), [], 'URL paths and seed globs are not deploy files')
  for (const bad of ['../x.html', '/etc/hosts', 'C:/x.html', 'C:\\\\x.html', './supabase/../x', './other/x.html', '', 'supabase']) {
    assert.throws(() => configFileRefs(`content_path = "${bad}"`), /relative path inside supabase\//, bad)
  }
  for (const key of ['entrypoint', 'import_map', 'static_files']) {
    assert.throws(() => configFileRefs(`[functions.avatar]\n${key} = "./functions/avatar/x"`), /deploy export doesn't support/, key)
  }
})

test('unit: blob ids, the commit file list and the export check', () => {
  // Git's own object id for the same bytes.
  const f = 'supabase/functions/_shared/policy.ts'
  assert.equal(gitBlobId(readFileSync(join(SRC, f))), sh(SRC, 'git', ['hash-object', f]))
  assert.notEqual(gitBlobId(Buffer.from('a\n')), gitBlobId(Buffer.from('a\r\n')), 'line endings change the id')
  const id = 'a'.repeat(40)
  assert.deepEqual([...parseLsTree(`100644 blob ${id}\tsupabase/functions/a.ts\x00100755 blob ${id}\tsupabase/functions/b.sh\x00`)], [['supabase/functions/a.ts', id], ['supabase/functions/b.sh', id]])
  assert.throws(() => parseLsTree(`120000 blob ${id}\tsupabase/functions/link.ts\x00`), /not a regular file/, 'symbolic link')
  assert.throws(() => parseLsTree(`160000 commit ${id}\tsupabase/functions/sub\x00`), /not a regular file/, 'submodule')
  assert.throws(() => parseLsTree('garbage\x00'), /could not read/)
  const d = mkdtempSync(join(tmpdir(), 'fn-export-'))
  try {
    const blobs = new Map()
    for (const [path, text] of [['supabase/functions/a.ts', 'export const a = 1\n'], ['supabase/config.toml', 'x = 1\n']]) {
      mkdirSync(join(d, ...path.split('/').slice(0, -1)), { recursive: true }); writeFileSync(join(d, ...path.split('/')), text); blobs.set(path, gitBlobId(Buffer.from(text)))
    }
    assert.deepEqual(exportProblems(d, blobs), [], 'exact')
    writeFileSync(join(d, 'supabase/functions/a.ts'), 'export const a = 1\r\n')
    assert.deepEqual(exportProblems(d, blobs), ["differs from the commit's stored bytes: supabase/functions/a.ts"], 'CRLF conversion is caught')
    writeFileSync(join(d, 'supabase/functions/a.ts'), 'export const a = 2\n')
    assert.deepEqual(exportProblems(d, blobs), ["differs from the commit's stored bytes: supabase/functions/a.ts"], 'tampering is caught')
    rmSync(join(d, 'supabase/functions/a.ts')); writeFileSync(join(d, 'supabase/functions/b.ts'), 'x\n')
    assert.deepEqual(exportProblems(d, blobs), ['missing from the export: supabase/functions/a.ts', 'not in the commit: supabase/functions/b.ts'])
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('the export is the commit\'s exact bytes whatever Git converts: core.autocrlf=true and .gitattributes eol=crlf (Windows defaults)', () => {
  const t = setup()
  try {
    // The hazard is real in this repository: with these settings, git archive writes CRLF (staging avatar v3).
    t.g('config', 'core.autocrlf', 'true')
    writeFileSync(join(t.repo, '.gitattributes'), '*.ts text eol=crlf\n*.js text eol=crlf\n')
    t.g('add', '-A'); t.g('commit', '-q', '-m', 'Windows-style line ending settings'); t.g('push', '-q', 'origin', 'main')
    const archived = sh(t.repo, 'git', ['archive', '--format=tar', 'HEAD', 'supabase/functions/avatar/handler.ts'])
    assert.ok(archived.includes('\r\n'), 'git archive converts to CRLF here')
    const c = t.head()
    const lfDigest = (() => {
      const x = mkdtempSync(join(tmpdir(), 'fn-lf-'))
      try {
        for (const path of sh(t.repo, 'git', ['ls-files', 'supabase/functions']).split('\n')) {
          mkdirSync(join(x, ...path.split('/').slice(0, -1)), { recursive: true })
          writeFileSync(join(x, ...path.split('/')), execFileSync('git', ['cat-file', 'blob', `${c}:${path}`], { cwd: t.repo }))
        }
        return sh(t.repo, 'node', ['scripts/functions/source-digest.mjs', x, 'avatar'])
      } finally { rmSync(x, { recursive: true, force: true }) }
    })()
    t.state()
    const r = t.run(deployArgs('avatar', STAGING, c))
    assert.equal(r.code, 0, r.out)
    assert.equal(t.st().crFiles, 0, 'nothing deployed carries a CR: the bytes stored in Git')
    const out = JSON.parse(r.out.slice(r.out.indexOf('{')))
    assert.equal(out.served, `${c}.${lfDigest}`, 'the build is the commit\'s true digest, the one the verifier computes on Linux')
    assert.equal(out.sourceComparison, 'exact match')
  } finally { t.cleanup() }
})

test('C1: a deployed copy whose line endings differ from the commit fails verification (anchoring to the commit itself is unit-tested above)', () => {
  const t = setup()
  try {
    t.state({ download: 'crlf' })
    const r = t.run(deployArgs('avatar', STAGING, t.head()))
    assert.equal(r.code, 1); assert.match(r.out, /could not be compared exactly .*differs from the approved commit: avatar\/handler\.ts/)
    assert.match(t.evidence(), /FAILED VERIFICATION/)
  } finally { t.cleanup() }
})

test('rollback: only to a recorded, founder-approved deployment whose verification passed and matches it', () => {
  const t = setup()
  try {
    const old = t.head()
    // A later main commit, so the rollback target is older than HEAD.
    writeFileSync(join(t.repo, 'docs/later.md'), 'later\n'); t.g('add', '-A'); t.g('commit', '-q', '-m', 'later'); t.g('push', '-q', 'origin', 'main')
    const main = t.head()
    const digest = sh(t.repo, 'node', ['scripts/functions/source-digest.mjs', '.', 'avatar'])
    const entry = { target: 'member-production', ref: MEMBER, function: 'avatar', commit: old, version: 3, build: `${old}.${digest}`, approvedBy: 'founder', approvedAt: '2026-12-01', verifyRunId: 77 }
    const vrun = (over = {}) => ({ id: 77, path: '.github/workflows/verify-functions.yml', event: 'workflow_dispatch', head_branch: 'main', actor: { login: 'founder' }, triggering_actor: { login: 'founder' }, status: 'completed', conclusion: 'success', display_title: `verify member-production avatar deployed ${old} v3`, ...over })
    const args = (commit = old) => ['rollback', '--target', 'member-production', '--function', 'avatar', '--commit', commit, '--confirm', phraseFor('rollback', 'avatar', MEMBER, commit), '--operator', 'founder', '--reason', 'avatar upload regression', '--db-check-run', '500']
    const note = (over = {}) => ({ title: 'Verified deployment', annotation_level: 'notice', message: Object.entries({ target: 'member-production', ref: MEMBER, function: 'avatar', mode: 'deployed', commit: old, observed_build: `${old}.${digest}`, ...over }).map(([k, v]) => `${k}=${v}`).join(' ') })
    const evidenceFor = (notes) => ({ 'repos/test/repo/actions/runs/77/jobs': { jobs: [{ id: 900 }] }, 'repos/test/repo/check-runs/900/annotations': notes })
    const gh = (v, notes = [note()]) => ({ 'repos/test/repo/actions/runs/500': dbRun(main), 'repos/test/repo/actions/runs/500/jobs': dbJobs('success'), ...(v ? { 'repos/test/repo/actions/runs/77': v } : {}), ...evidenceFor(notes) })
    const withLedger = (deployments) => {
      writeFileSync(join(t.repo, 'config/function-deployments.json'), JSON.stringify({ deployments }, null, 2))
      t.g('add', '-A'); t.g('commit', '-q', '-m', 'ledger'); t.g('push', '-q', 'origin', 'main')
      return t.head()
    }
    // No ledger entry, even though a verification passed: refused.
    t.state({ gh: gh(vrun()) })
    let r = t.run(args())
    assert.equal(r.code, 1); assert.match(r.out, /no founder-approved avatar deployment/); assert.equal(r.deploys.length, 0)
    // A ledger entry, but its verification failed, does not match, is someone else's, or is missing.
    const m2 = withLedger([entry])
    for (const [what, v, re] of [
      ['failed verification', vrun({ conclusion: 'failure' }), /did not succeed/],
      ['another version', vrun({ display_title: `verify member-production avatar deployed ${old} v2` }), /does not match the deployment/],
      ['another target', vrun({ display_title: `verify staging avatar deployed ${old} v3` }), /does not match the deployment/],
      ['someone else', vrun({ actor: { login: 'mallory' } }), /repository owner/],
      ['missing run', null, /gh api failed/],
    ]) {
      t.state({ gh: { ...gh(v), 'repos/test/repo/actions/runs/500': dbRun(m2) } })
      r = t.run(args())
      assert.equal(r.code, 1, what); assert.match(r.out, re, what); assert.equal(r.deploys.length, 0, what)
    }
    // The verification passed, but its runner-observed evidence is missing or does not match the ledger.
    for (const [what, notes, re] of [
      ['no evidence', [], /0 "Verified deployment" record/],
      ['two evidence records', [note(), note()], /2 "Verified deployment" record/],
      ['another served build', [note({ observed_build: `${old}.${'0'.repeat(64)}` })], /observed observed_build=/],
      ['another project', [note({ ref: STAGING })], /observed ref=/],
      ['another function', [note({ function: 'post-media' })], /observed function=/],
      ['a removed-mode check', [note({ mode: 'removed', observed_build: 'none' })], /observed mode=/],
    ]) {
      t.state({ gh: { ...gh(vrun(), notes), 'repos/test/repo/actions/runs/500': dbRun(m2) } })
      r = t.run(args())
      assert.equal(r.code, 1, what); assert.match(r.out, re, what); assert.equal(r.deploys.length, 0, what)
    }
    // A commit that is not on main.
    t.state({ gh: { ...gh(vrun()), 'repos/test/repo/actions/runs/500': dbRun(m2) } })
    r = t.run(args('f'.repeat(40)))
    assert.equal(r.code, 1); assert.equal(r.deploys.length, 0)
    // A wrong phrase (another commit).
    r = t.run([...args().slice(0, 7), '--confirm', phraseFor('rollback', 'avatar', MEMBER, m2), ...args().slice(9)])
    assert.match(r.out, /phrase must be exactly/); assert.equal(r.deploys.length, 0)
    // A malformed ledger refuses every rollback.
    const m3 = withLedger([entry, { ...entry, approvedBy: 'me@example.com', version: 4 }])
    t.state({ gh: { ...gh(vrun()), 'repos/test/repo/actions/runs/500': dbRun(m3) } })
    r = t.run(args())
    assert.match(r.out, /ledger on main is invalid/); assert.equal(r.deploys.length, 0)
    // The valid case: deploys the OLD commit's export, stamped with the old commit; state unverified.
    const m4 = withLedger([entry])
    t.state({ gh: { ...gh(vrun()), 'repos/test/repo/actions/runs/500': dbRun(m4) }, functions: { [MEMBER]: [{ slug: 'avatar', name: 'avatar', version: 5, status: 'ACTIVE', verify_jwt: false }] } })
    r = t.run(args())
    assert.equal(r.code, 0, r.out)
    assert.match(t.st().lastBuild, new RegExp(`'${old}\\.${digest}'`))
    const out = JSON.parse(r.out.slice(r.out.indexOf('{')))
    assert.equal(out.state, 'deployed, unverified'); assert.equal(out.cliVersion, 6)
    assert.match(t.evidence(), /rollback started .*avatar upload regression/)
    assert.deepEqual(t.st().posted.map((x) => [x.sha, x.context, parseRecord(x.description)?.version]), [[old, 'functions-deploy/member-production/avatar', 6]], 'the rollback records the version it observed on the rolled-back commit')
    assert.ok(noPrune(r.calls))
  } finally { t.cleanup() }
})

test('emergency deletion: exact target, function and phrase, operator and reason recorded first, absence confirmed', () => {
  const t = setup()
  try {
    const fns = () => ({ [MEMBER]: [{ slug: 'avatar', version: 3, status: 'ACTIVE', verify_jwt: false }, { slug: 'join-waitlist', version: 1, status: 'ACTIVE', verify_jwt: false }] })
    const del = (fn, extra = {}) => ['delete', '--target', 'member-production', '--function', fn, '--confirm', extra.confirm ?? phraseFor('delete', fn, MEMBER), '--operator', extra.operator ?? 'founder', ...(extra.reason === null ? [] : ['--reason', extra.reason ?? 'accidental deployment'])]
    for (const [what, args, re] of [
      ['a phrase for another function', del('avatar', { confirm: phraseFor('delete', 'join-waitlist', MEMBER) }), /phrase must be exactly/],
      ['a phrase for another project', del('avatar', { confirm: phraseFor('delete', 'avatar', STAGING) }), /phrase must be exactly/],
      ['no reason', del('avatar', { reason: null }), /--reason/],
      ['an email operator', del('avatar', { operator: 'me@example.com' }), /not an email/],
      ['join-waitlist from staging', ['delete', '--target', 'staging', '--function', 'join-waitlist', '--confirm', phraseFor('delete', 'join-waitlist', STAGING), '--operator', 'founder', '--reason', 'test reason'], /only be deleted from member Production/],
    ]) {
      t.state({ functions: fns() })
      const r = t.run(args)
      assert.equal(r.code, 1, what); assert.match(r.out, re, what)
      assert.ok(!r.calls.some((c) => c[2] === 'delete'), what)
    }
    t.state({ functions: fns() })
    let r = t.run(del('join-waitlist'))
    assert.equal(r.code, 0, r.out)
    assert.ok(!t.st().functions[MEMBER].some((f) => f.slug === 'join-waitlist'))
    const ev = t.evidence()
    assert.ok(ev.indexOf('delete requested') < ev.indexOf('| deleted |'), 'recorded before deleting')
    assert.match(ev, /delete requested \| member-production \| membersprodtestrefab \| join-waitlist \|  \|  \| founder \| accidental deployment/)
    assert.ok(!r.calls.some((c) => c[0] === 'gh' && /actions\/runs/.test(c[2] ?? '')), 'no database or verification run needed')
    assert.ok(r.calls.some((c) => c[1] === 'projects'), 'the exact project is still checked')
    assert.match(r.out, /Redeploying needs a normal, approved deploy/)
    t.state({ functions: fns(), delete: 'stuck' })
    r = t.run(del('avatar'))
    assert.equal(r.code, 1); assert.match(r.out, /still listed/); assert.match(t.evidence(), /delete FAILED/)
  } finally { t.cleanup() }
})

test('unit: exact source comparison, served build and runner evidence', async () => {
  const d = mkdtempSync(join(tmpdir(), 'fn-compare-'))
  try {
    const exp = join(d, 'exp'), dl = join(d, 'dl')
    cpSync(join(SRC, 'supabase/functions'), join(exp, 'supabase/functions'), { recursive: true })
    const closure = importClosure(exp, 'avatar')
    assert.ok(closure.includes('avatar/vendor/jpeg-js-0.4.4/decoder.js') && closure.includes('_shared/policy.ts') && closure.includes('_shared/build-info.ts') && !closure.includes('_shared/jpeg-js-0.4.4/decoder.js'))
    // The commit's blobs: the repository's own bytes (LF), independent of any export.
    const blobs = new Map()
    for (const f of sh(SRC, 'git', ['ls-files', 'supabase/functions']).split('\n')) blobs.set(f, gitBlobId(readFileSync(join(SRC, f))))
    const stamp = "// Stamped by scripts/functions/deploy.mjs for this deployment only.\nexport const BUILD = 'x.y'\n"
    const put = (files) => {
      rmSync(dl, { recursive: true, force: true })
      for (const f of files) cpSync(join(exp, 'supabase/functions', f), join(dl, 'supabase/functions', f))
      if (files.includes('_shared/build-info.ts')) writeFileSync(join(dl, 'supabase/functions/_shared/build-info.ts'), stamp)
    }
    put(closure)
    assert.deepEqual(compareWithCommit(dl, closure, blobs, stamp), { result: 'match', problems: [] }, 'exactly the imported files, with the stamp')
    put([...closure, '_shared/jpeg-js-0.4.4/decoder.js'])
    assert.equal(compareWithCommit(dl, closure, blobs, stamp).result, 'match', 'an extra file identical to the commit is accepted')
    put(closure.filter((f) => f !== '_shared/policy.ts'))
    assert.deepEqual(compareWithCommit(dl, closure, blobs, stamp).problems, ['missing from the deployment: _shared/policy.ts'])
    put(closure); writeFileSync(join(dl, 'supabase/functions/_shared/projects.ts'), 'export const STAGING_REF = "x"\n')
    assert.deepEqual(compareWithCommit(dl, closure, blobs, stamp).problems, ['differs from the approved commit: _shared/projects.ts'])
    // Regression (staging avatar v3): the download matched a CRLF export, but not the commit. Anchored to the commit, it fails.
    put(closure); writeFileSync(join(dl, 'supabase/functions/avatar/handler.ts'), readFileSync(join(exp, 'supabase/functions/avatar/handler.ts'), 'utf8').replace(/\n/g, '\r\n'))
    assert.deepEqual(compareWithCommit(dl, closure, blobs, stamp).problems, ['differs from the approved commit: avatar/handler.ts'])
    // The stamp is the only permitted difference, and it must be exactly the one written.
    put(closure); writeFileSync(join(dl, 'supabase/functions/_shared/build-info.ts'), stamp.replace('x.y', 'other'))
    assert.deepEqual(compareWithCommit(dl, closure, blobs, stamp).problems, ['the build stamp differs from the one written for this deployment: _shared/build-info.ts'])
    put(closure); writeFileSync(join(dl, 'supabase/functions/avatar/extra.ts'), 'export const x = 1\n')
    assert.deepEqual(compareWithCommit(dl, closure, blobs, stamp).problems, ['not in the approved commit: avatar/extra.ts'])
    rmSync(dl, { recursive: true, force: true })
    assert.equal(compareWithCommit(dl, closure, blobs, stamp).result, 'unavailable')
  } finally { rmSync(d, { recursive: true, force: true }) }
  const fakeFetch = (builds) => { let i = 0; return async () => ({ headers: { get: () => builds[Math.min(i++, builds.length - 1)] }, body: null }) }
  assert.deepEqual(await servedBuild('http://x', 'avatar', 'upload', 'new', { tries: 3, waitMs: 1, fetchImpl: fakeFetch(['old', 'new']) }), { ok: true, served: 'new' })
  assert.deepEqual(await servedBuild('http://x', 'avatar', 'upload', 'new', { tries: 3, waitMs: 1, fetchImpl: fakeFetch(['old']) }), { ok: false, served: 'old' })
  const entry = { ref: MEMBER, function: 'avatar', commit: 'c'.repeat(40), build: `${'c'.repeat(40)}.${'d'.repeat(64)}` }
  const msg = `target=member-production ref=${MEMBER} function=avatar mode=deployed commit=${entry.commit} observed_build=${entry.build}`
  assert.doesNotThrow(() => checkVerifyEvidence([{ title: 'Verified deployment', annotation_level: 'notice', message: msg }], entry, 'member-production'))
  assert.throws(() => checkVerifyEvidence([{ title: 'Verified deployment', annotation_level: 'warning', message: msg }], entry, 'member-production'), /0 "Verified deployment"/)
  assert.throws(() => checkVerifyEvidence([{ title: 'Verified deployment', annotation_level: 'notice', message: msg }], entry, 'staging'), /observed target=/)
})

test('the deploy script never passes --prune, never deploys without a name, and only deploys from an export', () => {
  const s = readFileSync(join(SRC, 'scripts/functions/deploy.mjs'), 'utf8')
  const code = s.replace(/^\s*\/\/.*$/gm, '')
  assert.equal((code.match(/'functions', 'deploy'/g) ?? []).length, 1, 'one deploy call')
  assert.match(code, /attempt\('supabase', \['functions', 'deploy', fn, '--project-ref', p\.ref, '--no-verify-jwt', '--use-api', '--workdir', out\]\)/)
  assert.ok(!/['"]--prune['"]/.test(code.replace(/--prune least of all/g, '')), 'no --prune anywhere in the calls')
  assert.ok(existsSync(join(SRC, 'docs/function-evidence-log.md')))
})

test('a deployment whose version record cannot be posted is refused, and recorded as such (verification would fail)', () => {
  const t = setup()
  try {
    t.state({ statusPost: 'fail' })
    const c = t.head()
    const r = t.run(deployArgs('avatar', STAGING, c))
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /REFUSED: deployed v5, serving build .* but the platform version could not be recorded for the verify workflow/)
    assert.match(r.out, /gh api --method POST repos\/test\/repo\/statuses\//)
    assert.match(t.evidence(), /deployed, unverified \| staging .*version record NOT posted/)
    assert.equal(t.st().posted, undefined)
  } finally { t.cleanup() }
})

test('unit: the deploy record, and the verify workflow\'s check of deployed_version against it', () => {
  const c = 'c'.repeat(40)
  const build = `${c}.${'d'.repeat(16)}${'e'.repeat(48)}`
  assert.equal(recordContext('member-production', 'avatar'), 'functions-deploy/member-production/avatar')
  const d = recordDescription({ version: 12, ref: MEMBER, build })
  assert.equal(d, `deploy.mjs observed platform version 12 on ${MEMBER}, digest ${'d'.repeat(16)}`)
  assert.ok(d.length <= 140)
  assert.deepEqual(parseRecord(d), { version: 12, ref: MEMBER, digest16: 'd'.repeat(16) })
  assert.equal(parseRecord('v12'), null)
  assert.throws(() => recordDescription({ version: 0, ref: MEMBER, build }), /positive integer/)
  assert.throws(() => recordDescription({ version: 3, ref: MEMBER, build: c }), /build stamp/)
  const st = (version, over = {}) => ({ id: version, context: 'functions-deploy/member-production/avatar', state: 'success', description: recordDescription({ version, ref: MEMBER, build }), creator: { login: 'founder' }, created_at: `2026-12-0${version % 9 + 1}T00:00:00Z`, ...over })
  const opts = { target: 'member-production', ref: MEMBER, fn: 'avatar', owner: 'founder', digest: 'd'.repeat(16) + 'e'.repeat(48) }
  // Matches: the latest record by the owner names exactly this version.
  assert.equal(checkRecordedVersion([st(4)], { ...opts, version: '4' }).ok, true)
  assert.equal(checkRecordedVersion([st(3), st(4)], { ...opts, version: 4 }).ok, true, 'order does not matter: the newest record counts')
  // The Dec 1 case: v1 typed, the platform was at v4.
  let r = checkRecordedVersion([st(4)], { ...opts, version: '1' })
  assert.equal(r.ok, false); assert.match(r.message, /recorded platform version 4 .* not 1/)
  r = checkRecordedVersion([st(3), st(4)], { ...opts, version: 3 })
  assert.equal(r.ok, false, 'an older record does not count once a newer deploy of the commit was recorded')
  r = checkRecordedVersion([], { ...opts, version: 4 })
  assert.equal(r.ok, false); assert.match(r.message, /no deploy record/)
  r = checkRecordedVersion([st(4, { creator: { login: 'someone' } })], { ...opts, version: 4 })
  assert.equal(r.ok, false); assert.match(r.message, /1 by someone else, ignored/)
  r = checkRecordedVersion([st(4, { context: 'functions-deploy/staging/avatar' })], { ...opts, version: 4 })
  assert.equal(r.ok, false, 'another target\'s record does not count')
  r = checkRecordedVersion([st(4, { description: `deploy.mjs observed platform version 4 on ${STAGING}, digest ${'d'.repeat(16)}` })], { ...opts, version: 4 })
  assert.equal(r.ok, false); assert.match(r.message, /names project/)
  r = checkRecordedVersion([st(4)], { ...opts, digest: 'f'.repeat(64), version: 4 })
  assert.equal(r.ok, false); assert.match(r.message, /source digest/)
  r = checkRecordedVersion([st(4, { description: 'v4 deployed' })], { ...opts, version: 4 })
  assert.equal(r.ok, false); assert.match(r.message, /not one the deploy script writes/)
  for (const v of ['0', 'x', '', '4.0', '-4']) assert.equal(checkRecordedVersion([st(4)], { ...opts, version: v }).ok, false, `version ${JSON.stringify(v)}`)
  assert.equal(checkRecordedVersion(null, { ...opts, version: 4 }).ok, false)

  // The command the workflow runs: the project from config, the digest from the exported commit.
  const dir = mkdtempSync(join(tmpdir(), 'deploy-record-'))
  try {
    const digest = sh(SRC, 'node', ['scripts/functions/source-digest.mjs', '.', 'avatar'])
    const realBuild = `${c}.${digest}`
    const stagingRef = JSON.parse(readFileSync(join(SRC, 'config/supabase-projects.json'), 'utf8')).staging.ref
    const file = join(dir, 'statuses.json')
    writeFileSync(file, JSON.stringify([{ id: 1, context: 'functions-deploy/staging/avatar', description: recordDescription({ version: 11, ref: stagingRef, build: realBuild }), creator: { login: 'founder' }, created_at: '2026-12-01T00:00:00Z' }]))
    const base = { statuses: file, target: 'staging', function: 'avatar', commit: c, owner: 'founder', 'source-root': SRC, 'config-root': SRC }
    assert.equal(runCheck({ ...base, version: '11' }).ok, true)
    assert.equal(runCheck({ ...base, version: '10' }).ok, false)
    const cli = spawnSync('node', [join(SRC, 'scripts/functions/deploy-record.mjs'), 'check', '--statuses', file, '--target', 'staging', '--function', 'avatar', '--commit', c, '--version', '1', '--owner', 'founder', '--source-root', SRC], { cwd: SRC, encoding: 'utf8' })
    assert.equal(cli.status, 1); assert.match(cli.stdout, /::error title=Deployed version::the deploy script recorded platform version 11 .* not 1/)
    const ok = spawnSync('node', [join(SRC, 'scripts/functions/deploy-record.mjs'), 'check', '--statuses', file, '--target', 'staging', '--function', 'avatar', '--commit', c, '--version', '11', '--owner', 'founder', '--source-root', SRC], { cwd: SRC, encoding: 'utf8' })
    assert.equal(ok.status, 0, ok.stdout + ok.stderr); assert.match(ok.stdout, /^PASS/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('unit: with no deploy record, the reviewed ledger stands in (deployments made before the record existed)', () => {
  const ledger = JSON.parse(readFileSync(join(SRC, 'config/function-deployments.json'), 'utf8'))
  const PROD = 'brfdqkondnnzsguailcc'
  const a49 = 'a49e48c7229f569927ef745061bf2e935ed324e8'
  const opts = (over = {}) => ({ target: 'member-production', ref: PROD, fn: 'avatar', owner: 'founder', commit: a49, digest: '885b46b8cdec0b73e384066de5a8649f4e27cf9020fc5abfa86ebe1c77624465', ledger, ...over })
  // Existing approved deployments verify without a redeploy.
  assert.equal(checkRecordedVersion([], { ...opts(), version: '4' }).ok, true)
  assert.equal(checkRecordedVersion([], { ...opts({ fn: 'post-media', digest: 'fec520bf6447f381fd7f2231da1b5f81e50c470cc595065705070c24006db03c' }), version: '4' }).ok, true)
  const d15 = 'd15e14829c44b18ff303c4ed0e907247a86b77e2'
  assert.equal(checkRecordedVersion([], { ...opts({ target: 'staging', ref: STAGING, fn: 'post-media', commit: d15, digest: 'fec520bf6447f381fd7f2231da1b5f81e50c470cc595065705070c24006db03c' }), version: '10' }).ok, true)
  assert.equal(checkRecordedVersion([], { ...opts({ target: 'staging', ref: STAGING, commit: d15 }), version: '11' }).ok, true)
  // Without a digest (not given), the version alone must match.
  assert.equal(checkRecordedVersion([], { ...opts({ digest: undefined }), version: '4' }).ok, true)
  // Otherwise it fails as before.
  let r = checkRecordedVersion([], { ...opts(), version: '1' })
  assert.equal(r.ok, false); assert.match(r.message, /ledger has only v4 .* not v1/)
  r = checkRecordedVersion([], { ...opts({ target: 'staging', ref: STAGING }), version: '4' })
  assert.equal(r.ok, false); assert.match(r.message, /no entry/)
  r = checkRecordedVersion([], { ...opts({ commit: 'c'.repeat(40) }), version: '4' })
  assert.equal(r.ok, false, 'another commit')
  r = checkRecordedVersion([], { ...opts({ fn: 'post-media' }), version: '4' })
  assert.equal(r.ok, false, 'the entry\'s build must be this commit\'s source digest'); assert.match(r.message, /for build/)
  r = checkRecordedVersion([], { ...opts({ ledger: { deployments: [{ ...ledger.deployments[0], extra: 1 }] } }), version: '4' })
  assert.equal(r.ok, false); assert.match(r.message, /ledger is invalid/)
  r = checkRecordedVersion([], { ...opts({ ledger: undefined }), version: '4' })
  assert.equal(r.ok, false); assert.match(r.message, /no deploy record/)
  // A record by someone else does not count, and does not block the ledger fallback.
  const foreign = { id: 9, context: 'functions-deploy/member-production/avatar', description: `deploy.mjs observed platform version 1 on ${PROD}, digest 885b46b8cdec0b73`, creator: { login: 'someone' }, created_at: '2026-12-02T00:00:00Z' }
  assert.equal(checkRecordedVersion([foreign], { ...opts(), version: '4' }).ok, true)
  // Once the deploy script has recorded a version on the commit, the record decides, not the ledger.
  const own = { ...foreign, creator: { login: 'founder' }, description: `deploy.mjs observed platform version 5 on ${PROD}, digest 885b46b8cdec0b73` }
  r = checkRecordedVersion([own], { ...opts(), version: '4' })
  assert.equal(r.ok, false); assert.match(r.message, /recorded platform version 5 .* not 4/)
  assert.equal(checkRecordedVersion([own], { ...opts(), version: '5' }).ok, true)

  // The workflow's command: the ledger and project from config, the digest from the exported source
  // (here the working tree, with a ledger written for it: CI checks out one commit only).
  const dir = mkdtempSync(join(tmpdir(), 'deploy-record-ledger-'))
  try {
    const file = join(dir, 'statuses.json')
    writeFileSync(file, '[]')
    mkdirSync(join(dir, 'config'))
    cpSync(join(SRC, 'config/supabase-projects.json'), join(dir, 'config/supabase-projects.json'))
    const c = 'c'.repeat(40)
    const digest = sh(SRC, 'node', ['scripts/functions/source-digest.mjs', '.', 'avatar'])
    const entry = { ...ledger.deployments.find((e) => e.target === 'member-production' && e.function === 'avatar'), commit: c, version: 7, build: `${c}.${digest}` }
    writeFileSync(join(dir, 'config/function-deployments.json'), JSON.stringify({ deployments: [entry] }))
    const base = { statuses: file, target: 'member-production', function: 'avatar', commit: c, owner: 'founder', 'source-root': SRC, 'config-root': dir }
    assert.equal(runCheck({ ...base, version: '7' }).ok, true)
    assert.equal(runCheck({ ...base, version: '6' }).ok, false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
