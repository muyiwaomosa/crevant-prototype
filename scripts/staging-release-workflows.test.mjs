// Independent staging release (founder direction of Dec 3, section 1;
// docs/sp-mvp-ext-001/20-STAGING-RELEASE-STRUCTURE.md). Structure tests over
// every workflow, and unit and CLI tests for scripts/staging-release.mjs:
//
//   * every workflow that uses the `staging` environment runs only from
//     refs/heads/staging, by the owner, uses only staging secrets, and runs the
//     release gate before any step that reads a secret;
//   * every Production workflow still runs only from main, in its own
//     environment, and never uses the staging environment or its secrets;
//   * a Production workflow started from staging refuses (its jobs are
//     skipped), and a staging workflow started from main refuses;
//   * the staging target check and the gate refuse both Production projects;
//   * verify-functions pairs staging with staging and member Production with main.
// Each structural rule is also shown to catch a deliberate break of a real file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GATE_STEP_NAME, protectionProblems, pullRequestNumber, releaseCommitProblems, REQUIRED_RULES, stagingProjectProblems, summaryLines } from './staging-release.mjs'

const root = new URL('..', import.meta.url).pathname
const WF = '.github/workflows'
const read = (f) => readFileSync(join(root, WF, f), 'utf8')
const PROJECTS = JSON.parse(readFileSync(join(root, 'config/supabase-projects.json'), 'utf8'))
const STAGING_REF = PROJECTS.staging.ref
const PRODUCTION_REFS = [PROJECTS.production.ref, PROJECTS.memberProduction.ref]
const OWNER = 'muyiwaomosa'

const STAGING_WORKFLOWS = ['deploy-db-staging.yml', 'staging-activate-member-access.yml', 'staging-photo-cleanup-check.yml', 'staging-photo-cleanup-schedule.yml', 'staging-acceptance.yml', 'staging-remove-pg-net.yml', 'staging-review-fixture.yml', 'waitlist-admin.yml', 'waitlist-rollback-staging.yml', 'staging-sample-media-upload.yml', 'staging-sp007-switch.yml']
const PRODUCTION_WORKFLOWS = { 'deploy-db-production.yml': 'production', 'waitlist-admin-production.yml': 'production', 'deploy-db-members-production.yml': 'members-production', 'members-activate-member-access.yml': 'members-production', 'members-photo-cleanup.yml': 'members-production', 'deploy-db-members-production-out-of-order.yml': 'members-production', 'members-sample-media-upload.yml': 'members-production', 'members-poster-backfill.yml': 'members-production', 'release-db-members-production.yml': 'members-production', 'waitlist-health-production.yml': null }
// Stream O's out of order member Production release (26-OFFICIAL-ACCOUNT-RELEASE.md) travels with
// integrated head B, whose held guard and held list it needs; the CI-only PR to main does not carry it.
// Where it exists, every rule below applies to it in full; only its absence is tolerated.
const OUT_OF_ORDER = 'deploy-db-members-production-out-of-order.yml'
const present = (f) => f !== OUT_OF_ORDER || existsSync(join(root, '.github/workflows', f))
const STAGING_SECRETS = ['STAGING_DATABASE_URL', 'STAGING_FOUNDER_ACCOUNT_ID', 'STAGING_FIXTURE_MEMBER_EMAIL', 'STAGING_VERCEL_BYPASS_SECRET', 'WAITLIST_ADMIN_DATABASE_URL', 'STAGING_SAMPLE_MEDIA_KEY']
const PRODUCTION_SECRETS = ['PRODUCTION_DATABASE_URL', 'MEMBERS_PRODUCTION_DATABASE_URL', 'MEMBERS_DB_IDENTITY_MARKER', 'MEMBERS_FOUNDER_ACCOUNT_ID', 'MEMBERS_SAMPLE_MEDIA_KEY', 'MEMBERS_POSTER_BACKFILL_KEY']
// WAITLIST_ADMIN_DATABASE_URL is held by BOTH environments under the same name, each with its own project's value.
const SHARED_NAME = 'WAITLIST_ADMIN_DATABASE_URL'
const STAGING_IF = "github.ref == 'refs/heads/staging' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner"

/** Jobs of a workflow text: { name: { lines, if, environment } } (two-space job keys under `jobs:`). */
function jobs(text) {
  const lines = text.split('\n')
  const start = lines.indexOf('jobs:')
  assert.ok(start > 0, 'no jobs: section')
  const out = {}
  let name = null
  for (const line of lines.slice(start + 1)) {
    const m = /^ {2}([a-z0-9-]+):$/.exec(line)
    if (m) out[(name = m[1])] = { lines: [] }
    else if (name) out[name].lines.push(line)
  }
  for (const j of Object.values(out)) {
    const i = j.lines.findIndex((l) => /^ {4}if:/.test(l))
    if (i >= 0) {
      const first = j.lines[i].replace(/^ {4}if:\s*/, '')
      j.if = first === '>-' ? j.lines.slice(i + 1).filter((l, k, a) => /^ {6}\S/.test(l) && a.slice(0, k).every((x) => /^ {6}\S/.test(x))).map((l) => l.trim()).join(' ') : first
    }
    j.environment = j.lines.map((l) => /^ {4}environment: (.+)$/.exec(l)?.[1]).find(Boolean) ?? null
    j.needs = j.lines.map((l) => /^ {4}needs: (.+)$/.exec(l)?.[1]).find(Boolean) ?? null
  }
  return out
}

/** Steps of a job: name, uses, env (name -> expression), run. */
function steps(job) {
  const out = []
  let cur = null
  let section = null
  for (const line of job.lines) {
    let m
    if ((m = /^ {6}- (name|uses): (.*)$/.exec(line))) out.push((cur = { [m[1]]: m[2], env: {}, run: '', text: line + '\n' })), (section = null)
    else if (!cur) continue
    else {
      cur.text += line + '\n'
      if ((m = /^ {8}(name|uses): (.*)$/.exec(line))) cur[m[1]] = m[2]
      else if (/^ {8}env:$/.test(line)) section = 'env'
      else if (/^ {8}run: \|$/.test(line)) section = 'run'
      else if ((m = /^ {8}run: (.+)$/.exec(line))) (cur.run = m[1]), (section = null)
      else if (/^ {8}\S/.test(line)) section = null
      else if (section === 'env' && (m = /^ {10}([A-Z_]+): (.*)$/.exec(line))) cur.env[m[1]] = m[2]
      else if (section === 'run') cur.run += `${line.slice(10)}\n`
    }
  }
  return out
}

/**
 * A strict evaluator for GitHub job conditions: ==, &&, || and parentheses over
 * github.<name>, inputs.<name>, vars.<name> and quoted literals. Anything else
 * throws, so a changed condition can't be silently misread as passing.
 */
export function evaluate(expr, ctx) {
  const tokens = expr.match(/\(|\)|&&|\|\||==|'[^']*'|(?:github|inputs|vars)\.[A-Za-z_]+|\S+/g)
  let i = 0
  const peek = () => tokens[i]
  const take = (t) => { if (tokens[i] !== t) throw new Error(`expected ${t} at ${tokens[i]} in: ${expr}`); i++ }
  const value = () => {
    const t = tokens[i++]
    if (t === undefined) throw new Error(`unexpected end of: ${expr}`)
    if (t.startsWith("'")) return t.slice(1, -1)
    const m = /^(github|inputs|vars)\.([A-Za-z_]+)$/.exec(t)
    if (!m) throw new Error(`unsupported token ${t} in: ${expr}`)
    const v = ctx[m[1]]?.[m[2]]
    if (v === undefined && m[1] !== 'vars') throw new Error(`unknown context ${t} in: ${expr}`)
    return v ?? ''
  }
  const primary = () => {
    if (peek() === '(') { take('('); const v = or(); take(')'); return v }
    const a = value(); take('=='); const b = value()
    return a === b
  }
  const and = () => { let v = primary(); while (peek() === '&&') { i++; v = primary() && v } return v }
  const or = () => { let v = and(); while (peek() === '||') { i++; v = and() || v } return v }
  const v = or()
  if (i !== tokens.length) throw new Error(`trailing tokens in: ${expr}`)
  return v
}
const ctx = (over = {}, inputs = {}, vars = {}) => ({ github: { ref: 'refs/heads/staging', repository_owner: OWNER, actor: OWNER, triggering_actor: OWNER, event_name: 'workflow_dispatch', ...over }, inputs, vars })

// --- Rules over one staging workflow text (null when it holds) ---------------
function stagingWorkflowProblem(text) {
  const J = jobs(text)
  const envJobs = Object.entries(J).filter(([, j]) => j.environment)
  if (!envJobs.length) return 'no job uses the staging environment'
  for (const [name, j] of Object.entries(J)) {
    if (j.if !== STAGING_IF) return `${name}: not staging-only and owner-only (${j.if})`
    if (j.environment && j.environment !== 'staging') return `${name}: uses the ${j.environment} environment`
  }
  if (/refs\/heads\/main/.test(text)) return 'names refs/heads/main'
  if (!/^permissions:\n {2}contents: read\n\n/m.test(text) || (text.match(/^\s*permissions:/gm) ?? []).length !== 1) return 'permissions widened'
  const secrets = [...new Set([...text.matchAll(/secrets\.([A-Za-z_]+)/g)].map((m) => m[1]))]
  const foreign = secrets.filter((s) => !STAGING_SECRETS.includes(s))
  if (foreign.length) return `uses non-staging secrets: ${foreign.join(', ')}`
  if (/secrets\s*:\s*inherit|toJSON\(secrets\)/.test(text)) return 'passes every secret'
  if (!new RegExp(`^ {2}EXPECTED_PROJECT_REF: ${STAGING_REF}$`, 'm').test(text)) return 'the expected project is not the staging project'
  if (PRODUCTION_REFS.some((r) => text.includes(r))) return 'names a Production project'
  for (const [name, j] of envJobs) {
    const s = steps(j)
    const gate = s.findIndex((x) => x.name === GATE_STEP_NAME)
    if (gate < 0) return `${name}: no staging release gate`
    if (s[gate].run !== 'node scripts/staging-release.mjs gate' || JSON.stringify(s[gate].env) !== JSON.stringify({ GH_TOKEN: '${{ github.token }}' })) return `${name}: the gate step changed`
    if (/^ {8}(if|continue-on-error):/m.test(s[gate].text)) return `${name}: the gate is conditional or may fail`
    if (s.slice(0, gate).some((x) => x.uses !== 'actions/checkout@v4' && /secrets\./.test(x.text))) return `${name}: a secret is read before the gate`
    if (s.slice(0, gate).some((x) => x.uses === undefined && /secrets\./.test(x.text))) return `${name}: a secret is read before the gate`
    const target = s.findIndex((x) => x.run === 'scripts/db/verify-staging-target.sh')
    if (target < 0 || target < gate) return `${name}: the staging target check is missing or comes before the gate`
  }
  return null
}

function productionWorkflowProblem(text, env) {
  const J = jobs(text)
  for (const [name, j] of Object.entries(J)) {
    if (!j.if || !j.if.startsWith("github.ref == 'refs/heads/main' &&")) return `${name}: not main only (${j.if})`
    if (j.environment && j.environment !== env) return `${name}: uses the ${j.environment} environment`
  }
  if (env && !Object.values(J).some((j) => j.environment === env)) return `no job uses the ${env} environment`
  if (/refs\/heads\/staging|environment: staging/.test(text)) return 'names the staging branch or environment'
  if (text.includes(STAGING_REF)) return 'names the staging project'
  const secrets = [...new Set([...text.matchAll(/secrets\.([A-Za-z_]+)/g)].map((m) => m[1]))]
  const foreign = secrets.filter((s) => !PRODUCTION_SECRETS.includes(s) && s !== SHARED_NAME)
  if (foreign.length) return `uses staging secrets: ${foreign.join(', ')}`
  return null
}

test('every workflow is classified: staging, Production, or neither (no secret, no environment)', () => {
  const all = readdirSync(join(root, WF)).filter((f) => f.endsWith('.yml')).sort()
  const neither = all.filter((f) => !STAGING_WORKFLOWS.includes(f) && !(f in PRODUCTION_WORKFLOWS))
  assert.deepEqual(neither, ['ci.yml', 'verify-functions.yml', 'waitlist-health.yml'])
  for (const f of neither) {
    const t = read(f).replace(/^\s*#.*$/gm, '')
    assert.ok(!/secrets\.|environment:/.test(t), `${f} holds no secret and no environment`)
  }
  for (const f of all) {
    const envs = [...read(f).matchAll(/^ {4}environment: (.+)$/gm)].map((m) => m[1])
    if (STAGING_WORKFLOWS.includes(f)) assert.deepEqual([...new Set(envs)], ['staging'], f)
    else if (PRODUCTION_WORKFLOWS[f]) assert.deepEqual([...new Set(envs)], [PRODUCTION_WORKFLOWS[f]], f)
    else assert.deepEqual(envs, [], f)
  }
})

for (const f of STAGING_WORKFLOWS) {
  test(`${f}: staging branch only, owner only, staging environment and secrets only, gate before any secret`, () => {
    assert.equal(stagingWorkflowProblem(read(f)), null)
  })
  test(`${f}: started from main (the Production branch) or another branch, or by anyone but the owner, every job refuses`, () => {
    for (const [name, j] of Object.entries(jobs(read(f)))) {
      assert.equal(evaluate(j.if, ctx()), true, `${name}: the owner from staging runs`)
      for (const [what, c] of [
        ['from main', ctx({ ref: 'refs/heads/main' })],
        ['from another branch', ctx({ ref: 'refs/heads/claude/x' })],
        ['from a tag named staging', ctx({ ref: 'refs/tags/staging' })],
        ['by a collaborator', ctx({ actor: 'collaborator', triggering_actor: 'collaborator' })],
        ["a collaborator re-running the owner's run", ctx({ triggering_actor: 'collaborator' })],
      ]) assert.equal(evaluate(j.if, c), false, `${name}: ${what}`)
    }
  })
}

for (const [f, env] of Object.entries(PRODUCTION_WORKFLOWS).filter(([f]) => present(f))) {
  test(`${f}: unchanged rule, main only, its own environment (${env ?? 'none'}), no staging secret`, () => {
    assert.equal(productionWorkflowProblem(read(f), env), null)
  })
  test(`${f}: started from the staging branch, every job refuses`, () => {
    for (const [name, j] of Object.entries(jobs(read(f)))) {
      const vars = { PRODUCTION_WAITLIST_HEALTH_ENABLED: 'true' }
      assert.equal(evaluate(j.if, ctx({ ref: 'refs/heads/main' }, {}, vars)), true, `${name}: the owner from main runs`)
      assert.equal(evaluate(j.if, ctx({}, {}, vars)), false, `${name}: from staging`)
      assert.equal(evaluate(j.if, ctx({ event_name: 'schedule' }, {}, vars)), false, `${name}: a schedule on staging`)
    }
  })
}

test('the out of order member Production release (stream O) refuses every staging ref and the staging project, and never pushes', { skip: !present(OUT_OF_ORDER) && 'not on this branch (it travels with integrated head B)' }, () => {
  const f = 'deploy-db-members-production-out-of-order.yml'
  const text = readFileSync(join(root, '.github/workflows', f), 'utf8')
  const js = jobs(text)
  for (const [name, j] of Object.entries(js)) {
    assert.match(j.if ?? '', /^github\.ref == 'refs\/heads\/main' && github\.actor == github\.repository_owner && github\.triggering_actor == github\.repository_owner$/, `${f} ${name}`)
    assert.ok(j.environment == null || j.environment === 'members-production', `${f} ${name}: only members-production`)
  }
  assert.ok(!/refs\/heads\/staging|environment: staging|STAGING_|kpudeppgokpjhvaqrprn/.test(text), 'nothing staging in it')
  assert.ok(!/db push|--include-all/.test(text.replace(/^\s*#.*$/gm, '')), 'no db push outside comments')
  assert.match(text, /group: deploy-database-members-production\n/, 'the member Production queue')
  assert.match(text, /run: scripts\/db\/verify-members-target\.sh/)
  // Its target check refuses the staging project however it arrives.
  const url = (ref) => `postgresql://postgres:Fake-Pw-For-Tests-73@db.${ref}.supabase.co:5432/postgres?sslmode=verify-full`
  const member = PROJECTS.memberProduction.ref
  for (const [what, env] of [
    ['the staging environment variable', { MEMBERS_PROJECT_REF: STAGING_REF, CONFIRM_PROJECT_REF: member, MEMBERS_PRODUCTION_DATABASE_URL: url(member) }],
    ['the staging project typed', { MEMBERS_PROJECT_REF: member, CONFIRM_PROJECT_REF: STAGING_REF, MEMBERS_PRODUCTION_DATABASE_URL: url(member) }],
    ['a staging connection string', { MEMBERS_PROJECT_REF: member, CONFIRM_PROJECT_REF: member, MEMBERS_PRODUCTION_DATABASE_URL: url(STAGING_REF) }],
  ]) {
    const r = spawnSync('bash', ['scripts/db/verify-members-target.sh'], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } })
    assert.notEqual(r.status, 0, what); assert.match(r.stdout + r.stderr, /Nothing was done/, what)
  }
  const ok = spawnSync('bash', ['scripts/db/verify-members-target.sh'], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, MEMBERS_PROJECT_REF: member, CONFIRM_PROJECT_REF: member, MEMBERS_PRODUCTION_DATABASE_URL: url(member) } })
  assert.equal(ok.status, 0, `the member Production target itself passes: ${ok.stdout}${ok.stderr}`)
})

test('the only secret name both environments hold is WAITLIST_ADMIN_DATABASE_URL, each in its own environment', () => {
  const users = (name) => readdirSync(join(root, WF)).filter((f) => read(f).includes(`secrets.${name}`)).sort()
  for (const s of STAGING_SECRETS.filter((x) => x !== SHARED_NAME)) assert.ok(users(s).every((f) => STAGING_WORKFLOWS.includes(f)), `${s} only in staging workflows`)
  for (const s of PRODUCTION_SECRETS) assert.ok(users(s).every((f) => f in PRODUCTION_WORKFLOWS), `${s} only in Production workflows`)
  assert.deepEqual(users(SHARED_NAME), ['waitlist-admin-production.yml', 'waitlist-admin.yml'])
})

test('deploy-db-staging.yml: release gate first (no environment), then the throwaway test, then plan before apply, checks and the migration list', () => {
  const t = read('deploy-db-staging.yml')
  const J = jobs(t)
  assert.deepEqual(Object.keys(J), ['release-commit', 'verify-migrations', 'staging'])
  assert.equal(J['release-commit'].environment, null, 'the gate job holds no environment, so it refuses before any approval')
  assert.ok(!J['release-commit'].lines.some((l) => /secrets\./.test(l)), 'and no secret')
  assert.equal(J['verify-migrations'].needs, 'release-commit')
  assert.equal(J.staging.needs, 'verify-migrations')
  const names = steps(J.staging).map((s) => s.name ?? s.uses)
  const at = (n) => names.indexOf(n)
  for (const n of [GATE_STEP_NAME, 'Verify the target is the approved staging project', 'Pilot membership protection (20261122000000 only through the activation workflow)', 'Only approved, unchanged migrations are present', 'Plan (dry run, lists pending migrations, changes nothing)', 'Apply approved migrations', 'Security and separation checks on staging', 'Applied migrations on staging']) assert.ok(at(n) > 0, `step ${n}`)
  assert.ok(at(GATE_STEP_NAME) < at('Verify the target is the approved staging project'))
  assert.ok(at('Plan (dry run, lists pending migrations, changes nothing)') < at('Apply approved migrations'), 'plan before apply')
  assert.match(t, /- name: Plan \(dry run, lists pending migrations, changes nothing\)\n {8}if: inputs\.mode == 'plan' \|\| inputs\.mode == 'apply'\n/, 'apply always plans first')
  assert.match(t, /- name: Apply approved migrations\n {8}if: inputs\.mode == 'apply'\n/)
  assert.match(t, /confirm_project_ref:\n {8}description: "Type the staging project reference to confirm: kpudeppgokpjhvaqrprn"/)
  assert.match(t, /^concurrency:\n {2}group: deploy-database-staging\n {2}cancel-in-progress: false$/m)
  assert.match(t, /^ {2}SUPABASE_CLI_VERSION: 2\.122\.1$/m)
})

test('verify-functions.yml: member Production only from main, staging only from staging; the step re-checks the pairing', () => {
  const t = read('verify-functions.yml')
  const J = jobs(t)
  const cond = J.verify.if
  const c = (ref, target) => evaluate(cond, ctx({ ref }, { target }))
  assert.equal(c('refs/heads/main', 'member-production'), true)
  assert.equal(c('refs/heads/staging', 'staging'), true)
  assert.equal(c('refs/heads/staging', 'member-production'), false, 'staging can never verify member Production')
  assert.equal(c('refs/heads/main', 'staging'), false, 'staging deployments are verified from staging')
  assert.equal(c('refs/heads/claude/x', 'staging'), false)
  assert.equal(evaluate(cond, ctx({ ref: 'refs/heads/main', triggering_actor: 'x' }, { target: 'member-production' })), false)
  assert.match(t, /case "\$TARGET:\$GITHUB_REF" in\n {12}staging:refs\/heads\/staging\|member-production:refs\/heads\/main\) ;;\n {12}\*\) echo "::error::/)
  assert.match(t, /- name: post-media reports the register kinds focus_areas, member_preferences and goal_discover need\n {8}if: inputs\.target == 'staging' && inputs\.function == 'post-media' && inputs\.mode == 'deployed'\n {8}run: node scripts\/functions\/post-media-ready\.mjs check --source-root "\$RUNNER_TEMP\/src"\n/)
  const names = steps(J.verify).map((s) => s.name ?? s.uses)
  assert.ok(names.indexOf('Verify (public requests only)') < names.indexOf('post-media reports the register kinds focus_areas, member_preferences and goal_discover need'), 'the build is proven first')
})

// --- Deliberate breaks of the real files are caught ---------------------------
test('deliberate breaks are caught', () => {
  const s = read('deploy-db-staging.yml')
  const breaks = [
    ['a staging job opened to main', s.replace("    if: github.ref == 'refs/heads/staging'", "    if: github.ref == 'refs/heads/main'")],
    ['a staging job opened to any branch', s.replace(`    if: ${STAGING_IF}\n    runs-on: ubuntu-latest\n    timeout-minutes: 15`, '    if: github.actor == github.repository_owner\n    runs-on: ubuntu-latest\n    timeout-minutes: 15')],
    ['the members-production environment', s.replace('    environment: staging', '    environment: members-production')],
    ['a Production secret', s.replace('STAGING_DATABASE_URL: ${{ secrets.STAGING_DATABASE_URL }}', 'STAGING_DATABASE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}')],
    ['the gate removed from the staging job', s.replace(/(environment: staging[\s\S]*?)      - name: The run is on the protected staging branch at a verified, reviewed commit\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/staging-release\.mjs gate\n/, '$1')],
    ['the gate allowed to fail', s.replace(/(environment: staging[\s\S]*?- name: The run is on the protected staging branch at a verified, reviewed commit\n)/, '$1        continue-on-error: true\n')],
    ['a Production project expected', s.replace(`EXPECTED_PROJECT_REF: ${STAGING_REF}`, `EXPECTED_PROJECT_REF: ${PROJECTS.memberProduction.ref}`)],
    ['the token widened', s.replace('permissions:\n  contents: read\n', 'permissions:\n  contents: write\n')],
  ]
  for (const [what, broken] of breaks) {
    assert.notEqual(broken, s, `${what}: the break did not change the file (update the test)`)
    assert.notEqual(stagingWorkflowProblem(broken), null, what)
  }
  const p = read('deploy-db-members-production.yml')
  for (const [what, broken] of [
    ['a Production job opened to staging', p.replace("    if: github.ref == 'refs/heads/main'", "    if: github.ref == 'refs/heads/staging'")],
    ['a Production job in the staging environment', p.replace('    environment: members-production', '    environment: staging')],
    ['a staging secret in a Production workflow', p.replace('${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}', '${{ secrets.STAGING_DATABASE_URL }}')],
  ]) {
    assert.notEqual(broken, p, what)
    assert.notEqual(productionWorkflowProblem(broken, 'members-production'), null, what)
  }
})

// --- scripts/staging-release.mjs ------------------------------------------------
const SHA = 'c'.repeat(40)
const branch = (over = {}) => ({ name: 'staging', protected: true, commit: { sha: SHA }, ...over })
// The rules GitHub reports in force on staging once the ruleset of 20-STAGING-RELEASE-STRUCTURE.md is applied.
const RULES = () => [{ type: 'pull_request', parameters: { required_approving_review_count: 0 } }, { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'App (types, unit tests, build, secret scan)' }] } }, { type: 'non_fast_forward' }, { type: 'deletion' }]
const without = (type) => RULES().filter((r) => r.type !== type)
const commit = (over = {}) => ({ sha: SHA, committer: { login: 'web-flow' }, commit: { message: 'Merge pull request #212 from muyiwaomosa/claude/x\n\nbody', verification: { verified: true, reason: 'valid' } }, ...over })

test('unit: the project check refuses both Production projects and anything but staging', () => {
  assert.deepEqual(stagingProjectProblems(STAGING_REF), [])
  for (const r of PRODUCTION_REFS) assert.match(stagingProjectProblems(r).join(' '), /Production project/)
  assert.match(stagingProjectProblems('abcdefghijabcdefghij').join(' '), /not the staging project/)
  assert.match(stagingProjectProblems('').join(' '), /missing or malformed/)
  assert.match(stagingProjectProblems(undefined).join(' '), /missing or malformed/)
})

test('unit: protection means the ruleset requires a PR and the checks, and blocks force pushes and deletion', () => {
  assert.deepEqual(REQUIRED_RULES, ['pull_request', 'required_status_checks', 'non_fast_forward', 'deletion'])
  assert.deepEqual(protectionProblems(RULES()), [])
  assert.deepEqual(protectionProblems([...RULES(), { type: 'required_signatures' }, { type: 'pull_request', parameters: { required_approving_review_count: 0 } }]), [], 'extra rules and rulesets are fine')
  assert.match(protectionProblems(undefined).join(' '), /could not be read/)
  assert.match(protectionProblems({}).join(' '), /could not be read/)
})

test('unit: a release commit must be the protected staging tip, signed by GitHub for a merged pull request', () => {
  const ok = { githubRef: 'refs/heads/staging', sha: SHA, branch: branch(), rules: RULES(), commit: commit() }
  assert.deepEqual(releaseCommitProblems(ok), [])
  assert.deepEqual(releaseCommitProblems({ ...ok, commit: commit({ commit: { message: 'Release notes (#213)', verification: { verified: true, reason: 'valid' } } }) }), [], 'a squash merge')
  for (const [what, over, re] of [
    ['run from main', { githubRef: 'refs/heads/main' }, /only from refs\/heads\/staging/],
    ['run from a tag', { githubRef: 'refs/tags/staging' }, /only from refs\/heads\/staging/],
    ['no ruleset at all', { rules: [] }, /not protected as required \(missing rules: pull_request, required_status_checks, non_fast_forward, deletion\)/],
    ['rules unreadable', { rules: null }, /rules in force on the staging branch could not be read/],
    ...REQUIRED_RULES.map((t) => [`no ${t} rule`, { rules: without(t) }, new RegExp(`missing rules: ${t}\\)`)]),
    ['a status check rule naming no check', { rules: RULES().map((r) => (r.type === 'required_status_checks' ? { type: r.type, parameters: { required_status_checks: [] } } : r)) }, /names none/],
    ['an old commit (staging moved on)', { branch: branch({ commit: { sha: 'd'.repeat(40) } }) }, /not the current tip/],
    ['unreadable branch', { branch: null }, /could not be read/],
    ['unreadable commit', { commit: null }, /could not be read/],
    ['unsigned', { commit: commit({ commit: { message: 'Merge pull request #1 from a/b', verification: { verified: false, reason: 'unsigned' } } }) }, /not verified by GitHub \(unsigned\)/],
    ['a bad signature', { commit: commit({ commit: { message: 'Merge pull request #1 from a/b', verification: { verified: false, reason: 'bad_email' } } }) }, /bad_email/],
    ['pushed by a person', { commit: commit({ committer: { login: OWNER } }) }, /not made by GitHub merging a pull request/],
    ['no pull request named', { commit: commit({ commit: { message: 'tidy', verification: { verified: true, reason: 'valid' } } }) }, /does not name the pull request/],
    ['a short sha', { sha: SHA.slice(0, 12) }, /40 character/],
  ]) assert.match(releaseCommitProblems({ ...ok, ...over }).join(' '), re, what)
  assert.equal(pullRequestNumber('Merge pull request #7 from a/b'), 7)
  assert.equal(pullRequestNumber('Fix (#8)'), 8)
  assert.equal(pullRequestNumber('Fix (#8) and more'), null)
  const lines = summaryLines({ workflow: 'Deploy database to staging', sha: SHA, commit: commit(), ref: STAGING_REF, actor: OWNER }).join('\n')
  for (const x of [SHA, '#212', STAGING_REF, OWNER, 'protected']) assert.ok(lines.includes(x), `the summary records ${x}`)
})

/** Runs the gate CLI with a fake gh answering from `api` (path -> JSON), as on a runner. */
function gateCli(env, api) {
  const dir = mkdtempSync(join(tmpdir(), 'staging-gate-'))
  try {
    writeFileSync(join(dir, 'api.json'), JSON.stringify(api))
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env node\nconst a = process.argv.slice(2), api = require(${JSON.stringify(join(dir, 'api.json'))})\nrequire('fs').appendFileSync(${JSON.stringify(join(dir, 'calls'))}, a.join(' ') + '\\n')\nif (a[0] === 'api' && api[a[1]]) { console.log(JSON.stringify(api[a[1]])); process.exit(0) }\nconsole.error('HTTP 404'); process.exit(1)\n`)
    chmodSync(join(dir, 'gh'), 0o755)
    writeFileSync(join(dir, 'summary'), '')
    writeFileSync(join(dir, 'calls'), '')
    const r = spawnSync('node', [join(root, 'scripts/staging-release.mjs'), 'gate'], {
      cwd: root, encoding: 'utf8',
      env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', GITHUB_REF: 'refs/heads/staging', GITHUB_SHA: SHA, GITHUB_WORKFLOW: 'Deploy database to staging', GITHUB_ACTOR: OWNER, GITHUB_STEP_SUMMARY: join(dir, 'summary'), EXPECTED_PROJECT_REF: STAGING_REF, ...env },
    })
    return { code: r.status, out: r.stdout + r.stderr, summary: readFileSync(join(dir, 'summary'), 'utf8'), calls: readFileSync(join(dir, 'calls'), 'utf8') }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('CLI: the gate passes at the verified staging tip and records the commit in the run summary', () => {
  const r = gateCli({}, { 'repos/o/r/branches/staging': branch(), 'repos/o/r/rules/branches/staging': RULES(), [`repos/o/r/commits/${SHA}`]: commit() })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, new RegExp(`::notice title=Staging release commit::ref=refs/heads/staging commit=${SHA} project=${STAGING_REF}`))
  assert.match(r.summary, new RegExp(`\\| Commit \\| \`${SHA}\` \\|`))
  assert.match(r.summary, /\| Pull request \| #212 \|/)
})

test('CLI: the gate refuses from main, at a Production project, at an unprotected or moved branch, and when GitHub cannot be read', () => {
  const api = { 'repos/o/r/branches/staging': branch(), 'repos/o/r/rules/branches/staging': RULES(), [`repos/o/r/commits/${SHA}`]: commit() }
  for (const [what, env, a, re] of [
    ['from main', { GITHUB_REF: 'refs/heads/main' }, api, /only from refs\/heads\/staging/],
    ['the member Production project', { EXPECTED_PROJECT_REF: PROJECTS.memberProduction.ref }, api, /member Production project/],
    ['the waitlist Production project', { EXPECTED_PROJECT_REF: PROJECTS.production.ref }, api, /waitlist Production project/],
    ['no ruleset on the branch', {}, { ...api, 'repos/o/r/rules/branches/staging': [] }, /not protected as required/],
    ['force pushes allowed', {}, { ...api, 'repos/o/r/rules/branches/staging': without('non_fast_forward') }, /missing rules: non_fast_forward/],
    ['rules unreadable', {}, { ...api, 'repos/o/r/rules/branches/staging': undefined }, /rules in force on the staging branch could not be read/],
    ['staging moved on', {}, { ...api, 'repos/o/r/branches/staging': branch({ commit: { sha: 'd'.repeat(40) } }) }, /not the current tip/],
    ['GitHub unreadable', {}, {}, /could not be read/],
  ]) {
    const r = gateCli(env, a)
    assert.equal(r.code, 1, what); assert.match(r.out, re, what); assert.match(r.out, /Refused: nothing was done\./, what)
    assert.equal(r.summary, '', `${what}: nothing recorded as released`)
  }
  // A Production project is refused before GitHub is even asked.
  assert.equal(gateCli({ EXPECTED_PROJECT_REF: PROJECTS.memberProduction.ref }, api).calls, '')
})

// Regression: the commit read must ask only for the fields the gate checks
// (a squash-merged promotion's full commit answer is over 1 MB, past Node's
// default buffer, which made the gate refuse with "the commit could not be read").
test('the gate reads only the commit fields it checks, and they are enough for every check', async () => {
  const { commitReadArgs, COMMIT_FIELDS_JQ, releaseCommitProblems, GH_MAX_BUFFER } = await import('./staging-release.mjs')
  const args = commitReadArgs('o/r', 'a'.repeat(40))
  assert.deepEqual(args.slice(0, 2), ['api', `repos/o/r/commits/${'a'.repeat(40)}`])
  assert.equal(args[2], '--jq')
  assert.equal(args[3], COMMIT_FIELDS_JQ)
  for (const f of ['.sha', '.committer.login', '.commit.message', '.commit.verification.verified', '.commit.verification.reason']) assert.ok(COMMIT_FIELDS_JQ.includes(f), f)
  assert.ok(!COMMIT_FIELDS_JQ.includes('.files'))
  assert.ok(GH_MAX_BUFFER >= 4 * 1024 * 1024)
  // The slim shape the jq produces passes the commit checks, and a bad one still fails them.
  const sha = 'b'.repeat(40)
  const slim = (verified, login, message) => ({ sha, committer: { login }, commit: { message, verification: { verified, reason: verified ? 'valid' : 'unsigned' } } })
  const base = { githubRef: 'refs/heads/staging', sha, branch: { name: 'staging', commit: { sha } }, rules: [{ type: 'pull_request' }, { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'x' }] } }, { type: 'non_fast_forward' }, { type: 'deletion' }] }
  assert.deepEqual(releaseCommitProblems({ ...base, commit: slim(true, 'web-flow', 'Staging promotion (#198)') }), [])
  assert.ok(releaseCommitProblems({ ...base, commit: slim(false, 'web-flow', 'x (#1)') }).some((p) => p.includes('not verified')))
  assert.ok(releaseCommitProblems({ ...base, commit: slim(true, 'someone', 'x (#1)') }).some((p) => p.includes('web-flow')))
  assert.ok(releaseCommitProblems({ ...base, commit: null }).some((p) => p.includes('could not be read')))
})
