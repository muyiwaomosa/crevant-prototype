// Guard tests for the staging acceptance (SP-ACT-001): .github/workflows/staging-acceptance.yml, the SQL runner
// scripts/db/staging-acceptance.sh and its manifest, the test accounts scripts/db/staging-acceptance-accounts.sql and
// the hosted browser script e2e/hosted/sp-act-001.hosted.cjs. The workflow keeps its safeguards, the accounts are
// always removed, the password and the Vercel bypass secret are never shown or sent anywhere else, and nothing of it
// reaches member Production. The database behaviour is proved by scripts/db/staging-acceptance-test.sh.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const read = (p) => readFileSync(join(root, p), 'utf8')
const noComments = (t) => t.replace(/^\s*#.*$/gm, '')
const walk = (dir) => readdirSync(join(root, dir)).flatMap((n) => (statSync(join(root, dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]))

const WORKFLOW = '.github/workflows/staging-acceptance.yml'
const RUNNER = 'scripts/db/staging-acceptance.sh'
const ACCOUNTS = 'scripts/db/staging-acceptance-accounts.sql'
const HOSTED = 'e2e/hosted/sp-act-001.hosted.cjs'
const OWNER_IF = "    if: github.ref == 'refs/heads/staging' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner"
const STAGING_REF = 'kpudeppgokpjhvaqrprn'
const STAGING_HOST = 'splitpost-app-git-staging-crevant.vercel.app'

// The steps of one job: [{ name, text }] (six-space "- " items).
function jobText(t, job) {
  const start = t.indexOf(`\n  ${job}:\n`)
  assert.ok(start >= 0, `no job ${job}`)
  const rest = t.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[a-z][a-z-]*:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}
const stepsOf = (job) => job.split(/\n(?= {6}- )/).slice(1).map((s) => ({ name: (/^ {6}- (?:name|uses): (.*)$/m.exec(s) ?? [])[1] ?? '', text: s }))

test('the acceptance workflow is started by hand only, from the protected staging branch, by the owner only, in every job', () => {
  const t = read(WORKFLOW)
  assert.match(t, /^on:\n {2}workflow_dispatch:$/m)
  assert.doesNotMatch(t, /^ {2}(push|pull_request|pull_request_target|schedule|workflow_run|repository_dispatch|workflow_call):/m)
  const jobs = [...t.matchAll(/^ {2}([a-z][a-z-]*):\n {4}name:/gm)].map((m) => m[1])
  assert.deepEqual(jobs, ['release-commit', 'sql', 'browser'])
  const ifs = t.match(/^ {4}if:.*$/gm) ?? []
  assert.equal(ifs.length, jobs.length, 'every job carries the owner condition')
  for (const l of ifs) assert.equal(l, OWNER_IF)
  // Suite selection is per step, never a widened job condition.
  assert.match(t, /^ {6}suite:\n[\s\S]*?options:\n {10}- all\n {10}- sql\n {10}- browser\n {8}default: all$/m)
  assert.match(t, /^ {6}confirm_project_ref:$/m)
})

test('the acceptance workflow keeps its staging safeguards', () => {
  const t = noComments(read(WORKFLOW))
  assert.match(t, /^permissions:\n {2}contents: read$/m)
  assert.equal((t.match(/permissions:/g) ?? []).length, 1)
  assert.match(t, /^concurrency:\n {2}group: deploy-database-staging\n {2}cancel-in-progress: false$/m)
  assert.match(t, new RegExp(`^ {2}EXPECTED_PROJECT_REF: ${STAGING_REF}$`, 'm'))
  assert.deepEqual(t.match(/^ {4}environment: .*$/gm), ['    environment: staging', '    environment: staging'])
  assert.equal((t.match(/CONFIRM_PROJECT_REF: \$\{\{ inputs\.confirm_project_ref \}\}/g) ?? []).length, 2)
  // Staging secrets only, never a Production name.
  for (const s of t.match(/secrets\.[A-Z_]+/g) ?? []) assert.match(s, /^secrets\.STAGING_/)
  assert.doesNotMatch(t, /MEMBERS_|PRODUCTION|members-production|refs\/heads\/main/i)
  for (const job of ['sql', 'browser']) {
    const s = stepsOf(jobText(t, job))
    const gate = s.findIndex((x) => x.name === 'The run is on the protected staging branch at a verified, reviewed commit')
    const target = s.findIndex((x) => /run: scripts\/db\/verify-staging-target\.sh/.test(x.text))
    const firstSecret = s.findIndex((x) => /secrets\./.test(x.text))
    assert.ok(gate >= 0 && target > gate && firstSecret >= target, `${job}: the release gate, then the target check, before any other secret`)
    assert.doesNotMatch(s[gate].text, /^ {8}if:/m, `${job}: the gate is unconditional`)
  }
  // The browser suite runs only after the SQL suite (they share the launch settings row).
  assert.match(jobText(t, 'browser'), /^ {4}needs: \[release-commit, sql\]$/m)
})

test('the test accounts are always removed, and the run fails if any is left', () => {
  const t = noComments(read(WORKFLOW))
  const s = stepsOf(jobText(t, 'browser'))
  const seed = s.findIndex((x) => /-v mode=seed -f scripts\/db\/staging-acceptance-accounts\.sql/.test(x.text))
  const run = s.findIndex((x) => /node e2e\/hosted\/sp-act-001\.hosted\.cjs/.test(x.text))
  const remove = s.findIndex((x, i) => i > run && /-v mode=remove -f scripts\/db\/staging-acceptance-accounts\.sql/.test(x.text))
  assert.ok(seed > 0 && run > seed && remove > run, 'seed, run, then remove')
  // Leftovers from an earlier run are removed before the seed, in the same step.
  assert.ok(s[seed].text.indexOf('-v mode=remove') < s[seed].text.indexOf('-v mode=seed'))
  assert.match(s[remove].text, /^ {8}if: always\(\) && inputs\.suite != 'sql' && steps\.target\.outcome == 'success'$/m)
  assert.match(s[remove].text, /count\(\*\) from auth\.users where email like '%@staging-acceptance\.invalid'/)
  assert.match(s[remove].text, /exit 1/)
  assert.doesNotMatch(s[remove].text, /continue-on-error/)
})

test('the password is made per run, masked, and never echoed; the SQL never prints it', () => {
  const t = noComments(read(WORKFLOW))
  assert.match(t, /password="\$\(openssl rand -hex 24\)"\n\s*echo "::add-mask::\$password"\n\s*echo "STAGING_ACCEPTANCE_PASSWORD=\$password" >> "\$GITHUB_ENV"/)
  const shown = t.split('\n').filter((l) => /(echo|printf|cat).*\$\{?(password|STAGING_ACCEPTANCE_PASSWORD)\b/.test(l) && !l.includes('::add-mask::') && !l.includes('>> "$GITHUB_ENV"'))
  assert.deepEqual(shown, [], 'the password is never echoed')
  const sql = read(ACCOUNTS)
  assert.match(sql, /\\set VERBOSITY terse/)
  assert.match(sql, /\\set SHOW_CONTEXT never/)
  assert.match(sql, /extensions\.crypt\(:'sa_password', extensions\.gen_salt\('bf', 10\)\)/)
  assert.match(sql, /\\unset sa_password/)
  assert.doesNotMatch(sql, /\\echo[^\n]*sa_password|raise notice[^\n]*password/i)
  const hosted = read(HOSTED)
  assert.doesNotMatch(hosted, /console\.(log|error)\([^)]*(PASSWORD|SECRET)\b/)
})

test('the Vercel bypass secret is read by one step only, masked, and sent to the approved staging host only', () => {
  const t = noComments(read(WORKFLOW))
  const uses = t.split('\n').filter((l) => l.includes('STAGING_VERCEL_BYPASS_SECRET'))
  assert.ok(uses.length >= 1)
  assert.equal((t.match(/secrets\.STAGING_VERCEL_BYPASS_SECRET/g) ?? []).length, 1, 'one reference to the secret')
  const steps = stepsOf(jobText(t, 'browser')).filter((x) => x.text.includes('STAGING_VERCEL_BYPASS_SECRET'))
  assert.equal(steps.length, 1, 'one step holds it')
  assert.match(steps[0].text, /node e2e\/hosted\/sp-act-001\.hosted\.cjs/)
  assert.match(steps[0].text, /if \[ -z "\$STAGING_VERCEL_BYPASS_SECRET" \]; then\n\s*echo "::error::The staging environment secret STAGING_VERCEL_BYPASS_SECRET is empty/)
  assert.match(steps[0].text, /echo "::add-mask::\$STAGING_VERCEL_BYPASS_SECRET"/)
  assert.ok(steps[0].text.indexOf('::add-mask::') < steps[0].text.indexOf('node e2e/hosted'))
  const echoes = t.split('\n').filter((l) => /(echo|printf).*\$\{?STAGING_VERCEL_BYPASS_SECRET/.test(l) && !l.includes('::add-mask::'))
  assert.deepEqual(echoes, [], 'the secret is never echoed')
  // The artifact holds the screenshot and result folder only, for a short time.
  assert.deepEqual(t.match(/^ {10}path: .*$/gm), ['          path: e2e-hosted-results/'])
  assert.match(t, /retention-days: 7/)

  const h = read(HOSTED)
  // The host is the exact constant, https; a configured URL elsewhere is refused.
  assert.match(h, new RegExp(`^const STAGING_HOST = '${STAGING_HOST.replace(/\./g, '\\.')}'$`, 'm'))
  assert.match(h, /^const APP = `https:\/\/\$\{STAGING_HOST\}`$/m)
  assert.match(h, /new URL\(process\.env\.STAGING_URL\)\.host !== STAGING_HOST/)
  assert.match(t, new RegExp(`^ {2}STAGING_URL: https://${STAGING_HOST.replace(/\./g, '\\.')}$`, 'm'))
  // Per request, by route, to that host only, never following a redirect, and the answer must come from it.
  assert.doesNotMatch(h, /extraHTTPHeaders|setExtraHTTPHeaders|x-vercel-set-bypass-cookie/)
  assert.match(h, /await ctx\.route\('\*\*\/\*'/)
  assert.match(h, /if \(url\.protocol === 'https:' && url\.host === STAGING_HOST\) \{\n\s*const response = await route\.fetch\(\{ headers: \{ \.\.\.request\.headers\(\), \[BYPASS_HEADER\]: SECRET \}, maxRedirects: 0 \}\)/)
  assert.match(h, /if \(new URL\(response\.url\(\)\)\.host !== STAGING_HOST\)/)
  assert.match(h, /return route\.continue\(\)\n/)
  assert.equal((h.match(/\[BYPASS_HEADER\]: SECRET/g) ?? []).length, 2, 'the header is set in the route and in the first bypass check only')
  assert.match(h, /fetch\(`\$\{APP\}\/`, \{ headers: \{ \[BYPASS_HEADER\]: SECRET \}, redirect: 'manual' \}\)/)
  // A main-frame navigation to any other host fails the run; service workers cannot bypass the route.
  assert.match(h, /page\.on\('framenavigated'/)
  assert.match(h, /serviceWorkers: 'block'/)
  // Screenshots only: no session recording, and no header, body or console output kept.
  assert.doesNotMatch(h, /trace|recordHar|recordVideo|routeFromHAR|\.headers\(\)\)|allHeaders|console\.log\([^)]*request/)
  assert.doesNotMatch(h, /page\.on\('(console|request|response)'/)
})

test('the hosted script reports every row, the founder-only rows as skips with a reason, and fails on any failure', () => {
  const h = read(HOSTED)
  for (const n of ['1', '2', '3', '5', '8', '9', '10', '12', '13', '19', '20', '21', '22', '26', 'about']) {
    assert.match(h, new RegExp(`row\\('${n}', vp,`), `row ${n} is checked`)
  }
  for (const n of ['4', '6', '7', '11']) assert.match(h, new RegExp(`\\n\\s+${n}: 'founder, by hand: `), `row ${n} is a skip with its reason`)
  assert.match(h, /process\.exit\(failed \? 1 : 0\)/)
  assert.match(h, /desktop: \{ viewport: \{ width: 1280, height: 800 \} \}/)
  assert.match(h, /mobile: \{ \.\.\.devices\['iPhone 13'\] \}/)
  // The funnel recording call is answered locally: the acceptance writes no funnel row on staging.
  assert.match(h, /app_record_funnel_event'\)\) \{\n\s*return route\.fulfill/)
})

test('the runner refuses a persisting script before anything connects, and the manifest lists rolled back scripts only', () => {
  const dir = mkdtempSync(join(tmpdir(), 'staging-acceptance-'))
  try {
    const bad = join(dir, 'persists.sql')
    writeFileSync(bad, 'begin;\ncreate table t (id int);\ncommit;\n')
    let refused = false
    try {
      execFileSync(join(root, RUNNER), ['--check', bad], { cwd: root, stdio: 'pipe' })
    } catch (e) {
      refused = e.status !== 0 && /COMMIT|commit/.test(String(e.stdout) + String(e.stderr))
    }
    assert.ok(refused, 'a script that commits is refused')
    const listed = read('scripts/db/staging-acceptance/MANIFEST').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)
    assert.deepEqual(listed, ['scripts/db/staging-acceptance/sp-act-001.sql'])
    execFileSync(join(root, RUNNER), ['--check', ...listed], { cwd: root, stdio: 'pipe' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const r = read(RUNNER)
  // Every script is guarded before the first psql connection.
  assert.ok(r.indexOf('guard "${scripts[@]}"') > 0 && r.indexOf('guard "${scripts[@]}"') < r.indexOf('psql "$STAGING_DATABASE_URL"'))
})

test('nothing of the staging acceptance reaches member Production', () => {
  const production = [
    ...walk('.github/workflows').filter((p) => /members-|production/.test(p)),
    ...walk('scripts/db').filter((p) => /\/(members-|production-|verify-members-|verify-production-)/.test(p)),
    ...walk('config').filter((p) => /\.(json|txt)$/.test(p)),
    ...walk('supabase'),
  ]
  assert.ok(production.some((p) => p.endsWith('deploy-db-members-production.yml')))
  for (const p of production) assert.doesNotMatch(read(p), /staging[-_]acceptance|STAGING_VERCEL_BYPASS_SECRET|sp-act-001\.hosted/i, `${p} mentions the staging acceptance`)
  // No other workflow runs it or reads its secret.
  for (const p of walk('.github/workflows')) {
    if (p.endsWith('staging-acceptance.yml')) continue
    assert.doesNotMatch(read(p), /staging-acceptance|STAGING_VERCEL_BYPASS_SECRET|e2e\/hosted/, `${p} runs the staging acceptance`)
  }
  // The SQL refuses member Production and any database whose founder is not the staging founder.
  for (const f of ['scripts/db/staging-acceptance/sp-act-001.sql', ACCOUNTS]) {
    const s = read(f)
    assert.match(s, /to_regclass\('env_identity\.marker'\)/, f)
    assert.match(s, /\\getenv sa_founder STAGING_FOUNDER_ACCOUNT_ID/, f)
    assert.match(s, /launch founder is not the staging founder account/, f)
  }
})

// A workflow GitHub cannot parse runs nothing (the dispatch fails with no jobs). The usual slip: an unquoted value
// with ": " in it, such as a step name, reads as a nested mapping.
test('no workflow has an unquoted name with ": " in it (it would not parse)', () => {
  const bad = readdirSync(join(root, '.github/workflows'))
    .filter((f) => /\.ya?ml$/.test(f))
    .flatMap((f) => read(join('.github/workflows', f)).split('\n').map((l, i) => [f, i + 1, l]))
    .filter(([, , l]) => /^\s*(-\s+)?name:\s+[^'"\s|>].*:\s/.test(l))
    .map(([f, n]) => `${f}:${n}`)
  assert.deepEqual(bad, [])
})

// The staging registration window (genuine registration for the founder's email journeys, rows 4, 6, 7 and 11).
test('the staging registration window keeps its staging safeguards and records every change', () => {
  const wf = read('.github/workflows/staging-registration-window.yml')
  const sql = read('scripts/db/staging-registration-window.sql')
  const t = noComments(wf)
  assert.match(t, /^on:\n {2}workflow_dispatch:\n/m)
  assert.doesNotMatch(t, /^\s+(push|pull_request|schedule|workflow_run|repository_dispatch):/m, 'started by hand only')
  assert.ok(t.includes(OWNER_IF), 'staging branch and owner only')
  assert.match(t, /environment: staging\n/)
  assert.doesNotMatch(t, /environment: (production|members-production)/)
  assert.match(t, new RegExp(`EXPECTED_PROJECT_REF: ${STAGING_REF}\\n`))
  assert.match(t, /node scripts\/staging-release\.mjs gate/)
  assert.match(t, /scripts\/db\/verify-staging-target\.sh/)
  assert.match(t, /PGSSLMODE: verify-full/)
  assert.match(t, /REQUIRE_VERIFY_FULL: '1'/)
  assert.match(t, /^concurrency:\n {2}group: deploy-database-staging\n {2}cancel-in-progress: false$/m)
  assert.doesNotMatch(t, /STAGING_VERCEL_BYPASS_SECRET|PRODUCTION_DATABASE_URL|MEMBERS_/)
  // The SQL refuses member Production and any database whose founder is not the staging founder, and changes the
  // settings only through the recording functions.
  assert.match(sql, /to_regclass\('env_identity\.marker'\) is not null then\s+raise exception/)
  assert.match(sql, /\\getenv rw_founder STAGING_FOUNDER_ACCOUNT_ID/)
  assert.match(sql, /launch founder is not the staging founder account/)
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /\b(update|insert into|delete from)\s+ops\./i, 'changes go through the recording functions')
  assert.match(sql, /perform ops\.set_registration_settings\('staging-registration-window', [^)]*p_paused => false\);\s+perform ops\.set_external_access\('staging-registration-window', true, 'APPROVE EXTERNAL MEMBER ACCESS'\);/)
  assert.match(sql, /perform ops\.set_registration_settings\('staging-registration-window', [^)]*p_paused => true\);\s+perform ops\.set_external_access\('staging-registration-window', false, null\);/)
  // Nothing of it reaches member Production.
  for (const p of walk('.github/workflows').filter((p) => /members-|production/.test(p))) assert.doesNotMatch(read(p), /staging-registration-window/, p)
})
