// Guard tests for the staging acceptance (SP-ACT-001, the SP-UX-002 v1.3 suite ux13, the SP-PRODUCT-003 suites pkga and pkgbf, and the SP-PRODUCT-005 suite sp005):
// .github/workflows/staging-acceptance.yml, the SQL runner scripts/db/staging-acceptance.sh and its manifest, the test
// accounts scripts/db/staging-acceptance-accounts.sql and scripts/db/staging-acceptance-ux13-accounts.sql, the hosted
// browser scripts e2e/hosted/sp-act-001.hosted.cjs, e2e/hosted/sp-ux-002-v13.hosted.cjs and e2e/hosted/sp-product-003-pkga.hosted.cjs, and the local comparison
// scripts/ux13-visual-compare.mjs. The workflow keeps its safeguards, the accounts are always removed, the password
// and the Vercel bypass secret are never shown or sent anywhere else, and nothing of it reaches member Production. The
// database behaviour is proved by scripts/db/staging-acceptance-test.sh and scripts/db/staging-acceptance-ux13-test.sh.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
const UX13_ACCOUNTS = 'scripts/db/staging-acceptance-ux13-accounts.sql'
const UX13_HOSTED = 'e2e/hosted/sp-ux-002-v13.hosted.cjs'
const UX13_COMPARE = 'scripts/ux13-visual-compare.mjs'
const PKGA_HOSTED = 'e2e/hosted/sp-product-003-pkga.hosted.cjs'
const PKGBF_HOSTED = 'e2e/hosted/sp-product-003-bf.hosted.cjs'
const SP005_HOSTED = 'e2e/hosted/sp-product-005.hosted.cjs'
const BASELINE = 'docs/sp-ux-002/v1.3/baseline/screenshots'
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
  assert.match(t, /^ {6}suite:\n[\s\S]*?options:\n {10}- all\n {10}- sql\n {10}- browser\n {10}- ux13\n {10}- pkga\n {10}- pkgbf\n {10}- sp005\n {8}default: all$/m)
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
  for (const f of [ACCOUNTS, UX13_ACCOUNTS]) {
    const sql = read(f)
    assert.match(sql, /\\set VERBOSITY terse/, f)
    assert.match(sql, /\\set SHOW_CONTEXT never/, f)
    assert.match(sql, /extensions\.crypt\(:'sa_password', extensions\.gen_salt\('bf', 10\)\)/, f)
    assert.match(sql, /\\unset sa_password/, f)
    assert.doesNotMatch(sql, /\\echo[^\n]*sa_password|raise notice[^\n]*password/i, f)
  }
  for (const f of [HOSTED, UX13_HOSTED]) {
    const hosted = read(f)
    assert.doesNotMatch(hosted, /console\.(log|error)\([^)]*(PASSWORD|SECRET)\b/, f)
    assert.match(hosted, /delete process\.env\.STAGING_VERCEL_BYPASS_SECRET\n\s*delete process\.env\.STAGING_ACCEPTANCE_PASSWORD/, f)
  }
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

  assert.match(t, new RegExp(`^ {2}STAGING_URL: https://${STAGING_HOST.replace(/\./g, '\\.')}$`, 'm'))
  for (const f of [HOSTED, UX13_HOSTED, PKGA_HOSTED]) hostedKeepsTheBypassToStaging(read(f))
})

// Every hosted script: the bypass goes to the approved staging host only, and only screenshots are kept.
function hostedKeepsTheBypassToStaging(h) {
  // The host is the exact constant, https; a configured URL elsewhere is refused.
  assert.match(h, new RegExp(`^const STAGING_HOST = '${STAGING_HOST.replace(/\./g, '\\.')}'$`, 'm'))
  assert.match(h, /^const APP = `https:\/\/\$\{STAGING_HOST\}`$/m)
  assert.match(h, /new URL\(process\.env\.STAGING_URL\)\.host !== STAGING_HOST/)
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
}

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

test('the ux13 suite runs in the browser job: readiness checked, its accounts seeded for the run and always removed', () => {
  const t = noComments(read(WORKFLOW))
  const s = stepsOf(jobText(t, 'browser'))
  const target = s.findIndex((x) => /run: scripts\/db\/verify-staging-target\.sh/.test(x.text))
  const check = s.findIndex((x) => /-v mode=check -v purpose="\$SUITE" -f scripts\/db\/staging-acceptance-ux13-accounts\.sql/.test(x.text))
  const seed = s.findIndex((x) => /-v mode=seed -v purpose="\$SUITE" -f scripts\/db\/staging-acceptance-ux13-accounts\.sql/.test(x.text))
  const run = s.findIndex((x) => /node e2e\/hosted\/sp-ux-002-v13\.hosted\.cjs/.test(x.text))
  const remove = s.findIndex((x, i) => i > run && /-v mode=remove -f scripts\/db\/staging-acceptance-accounts\.sql/.test(x.text))
  assert.ok(target >= 0 && check > target && seed > check && run > seed && remove > run, 'target, readiness, seed, run, then remove')
  // The same readiness check and seed serve ux13 and pkga, each with its own readiness (-v purpose, the suite's name).
  for (const i of [check, seed]) {
    assert.match(s[i].text, /^ {8}if: inputs\.suite == 'ux13' \|\| inputs\.suite == 'pkga' \|\| inputs\.suite == 'pkgbf' \|\| inputs\.suite == 'sp005'$/m)
    assert.match(s[i].text, /^ {10}SUITE: \$\{\{ inputs\.suite \}\}$/m)
  }
  // The SP-ACT-001 seed and inputs never run for ux13 (its own seed refuses while other acceptance accounts exist).
  for (const x of s.filter((y) => /-v mode=seed -f scripts\/db\/staging-acceptance-accounts\.sql|id: inputs$/m.test(y.text))) {
    assert.match(x.text, /^ {8}if: inputs\.suite == 'browser' \|\| inputs\.suite == 'all'$/m)
  }
  // Leftovers from an earlier run (of either suite) are removed before the seed, in the same step.
  assert.ok(s[seed].text.indexOf('-v mode=remove -f scripts/db/staging-acceptance-accounts.sql') >= 0)
  assert.ok(s[seed].text.indexOf('-v mode=remove') < s[seed].text.indexOf('-v mode=seed'))
  // A refused readiness check fails the run, saying why, before anything is seeded.
  assert.match(s[check].text, /exit 1/)
  assert.match(s[check].text, /Staging is not ready for the \$SUITE acceptance/)
  // The one run step picks the script by suite, after the secret is masked.
  const r = s[run].text
  assert.match(r, /if \[ "\$SUITE" = ux13 \]; then\n\s*node e2e\/hosted\/sp-ux-002-v13\.hosted\.cjs\n\s*elif \[ "\$SUITE" = pkga \]; then\n\s*node e2e\/hosted\/sp-product-003-pkga\.hosted\.cjs\n\s*elif \[ "\$SUITE" = pkgbf \]; then\n\s*node e2e\/hosted\/sp-product-003-bf\.hosted\.cjs\n\s*elif \[ "\$SUITE" = sp005 \]; then\n\s*node e2e\/hosted\/sp-product-005\.hosted\.cjs\n\s*else\n[\s\S]*node e2e\/hosted\/sp-act-001\.hosted\.cjs\n\s*fi/)
  assert.ok(r.indexOf('::add-mask::') < r.indexOf('node e2e/hosted/sp-product-003-pkga'))
  assert.ok(r.indexOf('::add-mask::') < r.indexOf('node e2e/hosted/sp-product-003-bf'))
  assert.ok(r.indexOf('::add-mask::') < r.indexOf('node e2e/hosted/sp-product-005'))
  assert.ok(r.indexOf('::add-mask::') < r.indexOf('node e2e/hosted/sp-ux-002-v13'))
  assert.match(r, /SUITE: \$\{\{ inputs\.suite \}\}/)
  // The removal (always, unchanged) also fails the run if a v1.3 test post or feedback item is left.
  assert.match(s[remove].text, /^ {8}if: always\(\) && inputs\.suite != 'sql' && steps\.target\.outcome == 'success'$/m)
  assert.match(s[remove].text, /from social\.posts where body like '%\(Staging acceptance test data, removed after each run\.\)'/)
  assert.match(s[remove].text, /from ops\.feedback where body like '%\(Staging acceptance test data\.\)'/)
  // Only the browser job runs it; no other job and no new job.
  assert.equal((t.match(/sp-ux-002-v13\.hosted\.cjs/g) ?? []).length, 1)
  assert.equal((t.match(/sp-product-003-pkga\.hosted\.cjs/g) ?? []).length, 1)
  assert.equal((t.match(/sp-product-003-bf\.hosted\.cjs/g) ?? []).length, 1)
  assert.equal((t.match(/sp-product-005\.hosted\.cjs/g) ?? []).length, 1)
  // The ux13 SQL marks everything it makes as test data the removal finds.
  const sql = read(UX13_ACCOUNTS)
  assert.match(sql, /'acceptance-ux13-' \|\| p_what \|\| '@staging-acceptance\.invalid'/)
  assert.match(sql, /p_body \|\| ' \(Staging acceptance test data, removed after each run\.\)'/)
  assert.match(sql, /p_body \|\| ' \(Staging acceptance test data\.\)'/)
})

test('the ux13 accounts SQL checks the v1.3 switches and tx-0.3 first, and keeps the accounts pattern', () => {
  const sql = read(UX13_ACCOUNTS)
  for (const sw of ['ux13_navigation', 'ux13_post_layout', 'ux13_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover',
    'ux13_feedback', 'ux13_home_suggestions', 'feedback_recognition', 'community_champions']) assert.match(sql, new RegExp(`'${sw}'`))
  assert.match(sql, /v_release is distinct from 'tx-0\.3'/)
  assert.match(sql, /analytics\.home_measure_healthy\(\)/)
  assert.match(sql, /refused: not ready for the SP-UX-002 v1\.3 hosted acceptance: %/)
  // The readiness check comes before anything is made; seed refuses while acceptance accounts exist.
  assert.ok(sql.indexOf('refused: not ready') < sql.indexOf('\\ir staging-acceptance/accounts-lib.sql'))
  assert.match(sql, /refused: acceptance accounts are already here/)
  // The gate pattern of the other callers: checked before commit.
  assert.match(sql, /is distinct from current_setting\('sa\.gate_open'\)/)
  assert.match(sql, /count\(\*\) filter \(where e\.action = 'external_access_opened'\)/)
  // No removal of its own: the one removal is the existing one; no account outside the run is written.
  assert.doesNotMatch(sql, /delete from auth\.users/)
  assert.match(sql, /refused: feedback status changes only on a run account''s own feedback/)
  // No approval in the founder's name: no recognition award, no recognised status, the founder id only compared.
  const code = sql.replace(/^\s*--.*$/gm, '')
  assert.doesNotMatch(code, /feedback_recognition_award|recognition_awards|app_founder_feedback_recognise\((?!uuid,text\)'\))/i)
  assert.doesNotMatch(code, /'recognised'/)
  assert.doesNotMatch(code, /approved_by/)
  assert.deepEqual([...code.matchAll(/v_founder/g)].length, 3, 'the founder id is read and compared only')
})

test('the ux13 hosted script runs the twelve journeys at the baseline viewports and captures every baseline screen', () => {
  const h = read(UX13_HOSTED)
  const plan = JSON.parse(execFileSync(process.execPath, [join(root, UX13_HOSTED), '--list'], { cwd: root, env: { PATH: process.env.PATH }, encoding: 'utf8' }))
  assert.deepEqual(plan.viewports.mobile.viewport, { width: 390, height: 844 })
  assert.deepEqual(plan.viewports.desktop.viewport, { width: 1440, height: 900 })
  assert.deepEqual(Object.keys(plan.journeys), Array.from({ length: 12 }, (_, i) => `J${i + 1}`))
  for (let i = 1; i <= 12; i++) assert.match(h, new RegExp(`journey\\('J${i}', vp, page,`), `J${i} is run`)
  // Every baseline screenshot, by name, at its viewport (m mobile, d desktop), and nothing else.
  const names = readdirSync(join(root, BASELINE)).filter((n) => n.endsWith('.png')).sort()
  assert.deepEqual([...Object.values(plan.screens.mobile), ...Object.values(plan.screens.desktop)].sort(), names)
  for (const n of Object.values(plan.screens.mobile)) assert.match(n, /^m\d\d-/)
  for (const n of Object.values(plan.screens.desktop)) assert.match(n, /^d\d\d-/)
  for (const key of new Set([...Object.keys(plan.screens.mobile), ...Object.keys(plan.screens.desktop)])) assert.match(h, new RegExp(`screen\\(page, vp, '${key}'\\)`), `${key} is captured`)
  // Ready first: what the app reads (switches, tx-0.3), and nothing else runs if not.
  assert.match(h, /const problems = await ready\(page\)\n\s*if \(problems\.length\) \{\n\s*record\('ready', vp, 'fail', `not ready for the v1\.3 acceptance, nothing else was run/)
  assert.match(h, /process\.exit\(failed \? 1 : 0\)/)
  // The --list plan needs no secret and makes no request.
  assert.ok(h.indexOf("process.argv.includes('--list')") < h.indexOf("need('STAGING_VERCEL_BYPASS_SECRET')"))
  assert.ok(h.indexOf("process.argv.includes('--list')") < h.indexOf('fetch('))
  // Screenshots and results only, under RESULTS_DIR.
  assert.match(h, /const OUT = path\.resolve\(process\.env\.RESULTS_DIR \|\| 'e2e-hosted-results'\)/)
  const writes = [...h.matchAll(/writeFileSync\((path\.join\([^)]*\))/g)].map((m) => m[1])
  assert.deepEqual(writes, ["path.join(OUT, 'results.json')", "path.join(OUT, 'results.md')"])
  assert.equal((h.match(/writeFileSync\(/g) ?? []).length, 2)
  assert.equal((h.match(/\.screenshot\(/g) ?? []).length, 2, 'steps/ and screens/ only')
  // The recognition display is not covered by this run: one SKIP row saying so, never a failure.
  assert.match(h, /record\('recognition', 'both', 'skip', 'not covered by this run: /)
  assert.doesNotMatch(h, /UX13_RECOGNITION|Recognised with 50|Recognized includes 50/)
  assert.match(h, /const failed = results\.filter\(\(r\) => r\.outcome === 'fail'\)\.length/)
  assert.doesNotMatch(noComments(read(WORKFLOW)), /UX13_RECOGNITION|RECOGNITION:/)
})

test('the ux13 accounts SQL has a pkga readiness: Package A applied and its switches on, the v1.3 readiness unchanged without it', () => {
  const sql = read(UX13_ACCOUNTS)
  assert.match(sql, /\\if :\{\?purpose\}\n\\else\n\s*\\set purpose 'ux13'\n\\endif/)
  assert.match(sql, /raise exception 'refused: -v purpose must be ux13 \(the default\), pkga, pkgbf or sp005'/)
  for (const sw of ['my_split_tabs', 'membership_interest', 'repost_mutes', 'creator_profiles']) assert.match(sql, new RegExp(`'${sw}'`))
  assert.match(sql, /refused: not ready for the SP-PRODUCT-003 Package A hosted checks: /)
  // The v1.3 readiness runs for ux13 only; both come before anything is made.
  assert.match(sql, /if current_setting\('sa\.purpose'\) = 'ux13' then/)
  assert.ok(sql.indexOf('refused: not ready for the SP-PRODUCT-003') < sql.indexOf('\\ir staging-acceptance/accounts-lib.sql'))
})

test('the pkga hosted script checks Package A at both viewports, reads the switches first, and screenshots every step', () => {
  const h = read(PKGA_HOSTED)
  const plan = JSON.parse(execFileSync(process.execPath, [join(root, PKGA_HOSTED), '--list'], { cwd: root, env: { PATH: process.env.PATH }, encoding: 'utf8' }))
  assert.deepEqual(plan.viewports.mobile.viewport, { width: 390, height: 844 })
  assert.deepEqual(plan.viewports.desktop.viewport, { width: 1440, height: 900 })
  assert.deepEqual(Object.keys(plan.checks), ['A1', 'A2', 'A3', 'A4'])
  assert.deepEqual(Object.keys(plan.steps), ['A1', 'A2', 'A3', 'A4'])
  for (const n of Object.keys(plan.checks)) assert.match(h, new RegExp(`check\\('${n}', vp, page,`), `${n} is run`)
  for (const name of Object.values(plan.steps).flat()) assert.match(h, new RegExp(`step\\(page, vp, (?:'${name}'|shot)\\)`), `${name} is captured`)
  // Ready first: the three Package A switches as the app reads them; nothing else runs if any is off.
  assert.match(h, /const PKGA_SWITCHES = \['my_split_tabs', 'membership_interest', 'repost_mutes'\]/)
  assert.match(h, /const problems = await ready\(page\)\n\s*record\('ready', vp, problems\.length \? 'fail' : 'pass'/)
  assert.match(h, /if \(problems\.length\) return false/)
  // How to Earn shows the referral value the app reads as in force, and no money figure.
  assert.match(h, /r\.url\(\)\.endsWith\('\/rest\/v1\/rpc\/app_earning_rules'\)/)
  assert.match(h, /return rows\.length > 0 && referralOk && notEarn && noCash && !money/)
  // The run leaves nothing of its own behind: the interest is withdrawn and the mute lifted, as the run's accounts.
  assert.match(h, /name: 'Withdraw my interest'/)
  assert.match(h, /reposts\(restored\) > 0/)
  assert.match(h, /acceptance-ux13-established-\$\{vp\}@staging-acceptance\.invalid/)
  // The founder-only panel is a SKIP with its reason, never a failure.
  assert.match(h, /record\('founder-panel', 'both', 'skip', 'not covered by this run: /)
  assert.match(h, /process\.exit\(failed \? 1 : 0\)/)
  assert.ok(h.indexOf("process.argv.includes('--list')") < h.indexOf("need('STAGING_VERCEL_BYPASS_SECRET')"))
  assert.ok(h.indexOf("process.argv.includes('--list')") < h.indexOf('fetch('))
  assert.match(h, /const OUT = path\.resolve\(process\.env\.RESULTS_DIR \|\| 'e2e-hosted-results'\)/)
  const writes = [...h.matchAll(/writeFileSync\((path\.join\([^)]*\))/g)].map((m) => m[1])
  assert.deepEqual(writes, ["path.join(OUT, 'results.json')", "path.join(OUT, 'results.md')"])
  assert.equal((h.match(/\.screenshot\(/g) ?? []).length, 2, 'steps/ only (a step, or the error of a check)')
  assert.match(h, /app_record_funnel_event'\)\) \{\n\s*return route\.fulfill/)
})

test('the ux13 accounts SQL has a pkgbf readiness: the five migrations applied and the member switches on; Grace comments only for it', () => {
  const sql = read(UX13_ACCOUNTS)
  for (const sw of ['reactions', 'conversations', 'activity_centre', 'pilot_split']) assert.match(sql, new RegExp(`'${sw}'`))
  assert.match(sql, /refused: not ready for the SP-PRODUCT-003 Package B to F hosted checks: /)
  assert.ok(sql.indexOf('refused: not ready for the SP-PRODUCT-003 Package B to F') < sql.indexOf('\\ir staging-acceptance/accounts-lib.sql'))
  // The extra comment is made only for pkgbf, through the member's own comment function, and marked as test data.
  // (sp005 too, but only while conversations is on: the SP-PRODUCT-005 screenshots never require a switch.)
  assert.match(sql, /if current_setting\('sa\.purpose'\) = 'pkgbf' or \(current_setting\('sa\.purpose'\) = 'sp005' and ops\.feature_on\('conversations'\)\) then\n\s*-- Grace comments on it[^\n]*\n\s*perform pg_temp\.sa_get\(clique, pg_catalog\.format\('select public\.app_add_comment\(/)
  assert.match(sql, /\(Staging acceptance test data\.\)'\)\);\n\s*end if;/)
})

test('the pkgbf hosted script checks C to F at both viewports, reads the switches first, and screenshots every step', () => {
  const h = read(PKGBF_HOSTED)
  const plan = JSON.parse(execFileSync(process.execPath, [join(root, PKGBF_HOSTED), '--list'], { cwd: root, env: { PATH: process.env.PATH }, encoding: 'utf8' }))
  assert.deepEqual(plan.viewports.mobile.viewport, { width: 390, height: 844 })
  assert.deepEqual(plan.viewports.desktop.viewport, { width: 1440, height: 900 })
  assert.deepEqual(Object.keys(plan.checks), ['C1', 'E1', 'D1', 'E2', 'F1'])
  assert.deepEqual(Object.keys(plan.steps), Object.keys(plan.checks))
  for (const n of Object.keys(plan.checks)) assert.match(h, new RegExp(`check\\('${n}', vp, page,`), `${n} is run`)
  for (const name of Object.values(plan.steps).flat()) assert.match(h, new RegExp(`step\\(page, vp, '${name}'\\)`), `${name} is captured`)
  assert.match(h, /const BF_SWITCHES = \['reactions', 'conversations', 'activity_centre', 'pilot_split'\]/)
  assert.match(h, /const problems = await ready\(page\)\n\s*record\('ready', vp, problems\.length \? 'fail' : 'pass'/)
  assert.match(h, /if \(problems\.length\) return false/)
  assert.match(h, /acceptance-ux13-established-\$\{vp\}@staging-acceptance\.invalid/)
  // The founder-only shadow engine is a SKIP with its reason, never a failure.
  assert.match(h, /record\('shadow-engine', 'both', 'skip', 'not covered by this run: /)
  assert.match(h, /process\.exit\(failed \? 1 : 0\)/)
  assert.ok(h.indexOf("process.argv.includes('--list')") < h.indexOf("need('STAGING_VERCEL_BYPASS_SECRET')"))
  assert.ok(h.indexOf("process.argv.includes('--list')") < h.indexOf('fetch('))
  assert.match(h, /const OUT = path\.resolve\(process\.env\.RESULTS_DIR \|\| 'e2e-hosted-results'\)/)
  const writes = [...h.matchAll(/writeFileSync\((path\.join\([^)]*\))/g)].map((m) => m[1])
  assert.deepEqual(writes, ["path.join(OUT, 'results.json')", "path.join(OUT, 'results.md')"])
  assert.equal((h.match(/\.screenshot\(/g) ?? []).length, 2, 'steps/ only (a step, or the error of a check)')
  assert.match(h, /app_record_funnel_event'\)\) \{\n\s*return route\.fulfill/)
  // The bypass header goes to the approved host only, as in the other hosted scripts.
  assert.match(h, /if \(url\.protocol === 'https:' && url\.host === STAGING_HOST\) \{/)
  assert.match(h, /maxRedirects: 0/)
})

test('the ux13 accounts SQL has an sp005 readiness: the SP-PRODUCT-005 migrations applied, no SP-PRODUCT-005 switch required or changed', () => {
  const sql = read(UX13_ACCOUNTS)
  assert.match(sql, /if current_setting\('sa\.purpose'\) = 'sp005' then/)
  assert.match(sql, /refused: not ready for the SP-PRODUCT-005 hosted screenshots: /)
  assert.ok(sql.indexOf('refused: not ready for the SP-PRODUCT-005') < sql.indexOf('\\ir staging-acceptance/accounts-lib.sql'))
  for (const fn of ['app_activity_feed\\(timestamptz,integer\\)', 'app_member_post_counts\\(uuid\\)', 'app_champions_period\\(text\\)']) {
    assert.match(sql, new RegExp(`to_regprocedure\\('public\\.${fn}'\\)`))
  }
  // Only the earlier member switches the seed writes through are required; never an SP-PRODUCT-005 switch.
  const block = sql.slice(sql.indexOf("if current_setting('sa.purpose') = 'sp005' then"), sql.indexOf("if current_setting('sa.purpose') = 'pkgbf' then"))
  assert.match(block, /array\['creator_profiles', 'ux13_my_interests', 'ux13_feedback'\]/)
  for (const sw of ['reaction_identity', 'profile_reactions', 'activity_feed', 'split_journey', 'guide_v2', 'champions_periods', 'live_points',
    'reaction_permanence', 'founder_intelligence', 'sequenced_mentions']) assert.doesNotMatch(block, new RegExp(`feature_on\\('${sw}'\\)|'${sw}'\\]|'${sw}', '`), `${sw} is not required`)
  // No switch is written by the seed, for any purpose.
  assert.doesNotMatch(sql, /update ops\.feature_switches|insert into ops\.feature_switches|app_founder_set_switch/)
  // The reaction and Grace's comment only while the existing member switches allow; marked as test data.
  assert.match(sql, /if current_setting\('sa\.purpose'\) = 'sp005' and ops\.feature_on\('reactions'\) then/)
  assert.match(sql, /public\.app_create_reaction\(%L, %L, gen_random_uuid\(\)\)', grace_latest,\n\s*'[^']*\(Staging acceptance test data, removed after each run\.\)'\)\)/)
  assert.match(sql, /if current_setting\('sa\.purpose'\) = 'pkgbf' or \(current_setting\('sa\.purpose'\) = 'sp005' and ops\.feature_on\('conversations'\)\) then/)
  assert.match(sql, /if current_setting\('sa\.purpose'\) <> 'sp005' or ops\.feature_on\('community_champions'\) then\n\s*perform pg_temp\.sa_get\(m, \$q\$select public\.app_champions_set_show\(true\)\$q\$\);/)
  // The leaderboard's notice state for the hosted run: read only, after the transaction, for sp005's check only, and
  // only the state (awaiting, recorded or not-applied), never the versions; nothing writes the versions here.
  const after = sql.slice(sql.indexOf('\\elif :sa_sp005'))
  assert.match(after, /^select pg_catalog\.to_regclass\('ops\.champions_privacy_versions'\) is not null as sa_cpv \\gset$/m)
  assert.match(after, /^select case when exists \(select 1 from ops\.champions_privacy_versions\) then 'recorded' else 'awaiting' end as sa_champions_notice \\gset$/m)
  assert.match(after, /^\\set sa_champions_notice 'not-applied'$/m)
  assert.match(after, /^\\echo 'SP005 CHAMPIONS NOTICE:' :sa_champions_notice$/m)
  assert.ok(sql.indexOf('\\elif :sa_sp005') > sql.lastIndexOf('\ncommit;'), 'after the transaction')
  assert.ok(after.indexOf('SP005 CHAMPIONS NOTICE') < after.indexOf("\\else\n\\echo 'STAGING ACCEPTANCE UX13: READY"), 'sp005 only')
  assert.equal((sql.match(/champions_privacy_versions/g) ?? []).length, 3, 'read twice, named once in the header')
  assert.doesNotMatch(sql, /set_champions_privacy_versions|(insert into|update|delete from) ops\.champions_privacy_versions/)
})

test('the workflow hands the leaderboard notice state, and nothing else of it, from the sp005 readiness check to the hosted run', () => {
  const t = noComments(read(WORKFLOW))
  const s = stepsOf(jobText(t, 'browser'))
  const check = s.findIndex((x) => /-v mode=check -v purpose="\$SUITE" -f scripts\/db\/staging-acceptance-ux13-accounts\.sql/.test(x.text))
  const run = s.findIndex((x) => /node e2e\/hosted\/sp-product-005\.hosted\.cjs/.test(x.text))
  assert.ok(check >= 0 && run > check)
  assert.match(s[check].text, /^ {8}id: ready$/m)
  assert.match(s[check].text, /if \[ "\$SUITE" = sp005 \]; then\n\s*notice="\$\(grep -oE '\^SP005 CHAMPIONS NOTICE: \(awaiting\|recorded\|not-applied\)\$' <<<"\$out" \| head -1 \| cut -d' ' -f4 \|\| true\)"\n\s*echo "champions_notice=\$notice" >> "\$GITHUB_OUTPUT"\n\s*fi/)
  // Written only after a ready check (a refusal exits first).
  assert.ok(s[check].text.indexOf('exit 1') < s[check].text.indexOf('champions_notice='))
  assert.equal((t.match(/champions_notice/g) ?? []).length, 2, 'written once, read once')
  assert.match(s[run].text, /^ {10}SP005_CHAMPIONS_NOTICE: \$\{\{ steps\.ready\.outputs\.champions_notice \}\}$/m)
  // The hosted script takes only the three known states, and nothing else from it.
  const h = read(SP005_HOSTED)
  assert.match(h, /const CHAMPIONS_NOTICE = \['awaiting', 'recorded', 'not-applied'\]\.includes\(process\.env\.SP005_CHAMPIONS_NOTICE\) \? process\.env\.SP005_CHAMPIONS_NOTICE : null/)
})

test('the sp005 hosted script records the switches, never changes one, and names each screenshot before or after by its switch', () => {
  const h = read(SP005_HOSTED)
  const plan = JSON.parse(execFileSync(process.execPath, [join(root, SP005_HOSTED), '--list'], { cwd: root, env: { PATH: process.env.PATH }, encoding: 'utf8' }))
  assert.deepEqual(plan.widths['360'], { viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  assert.deepEqual(plan.widths['390'], { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  assert.deepEqual(plan.themes, ['light', 'dark'])
  assert.deepEqual(plan.switches, ['reaction_identity', 'profile_reactions', 'activity_feed', 'split_journey', 'guide_v2', 'community_champions',
    'champions_periods', 'live_points', 'reaction_permanence', 'founder_intelligence', 'sequenced_mentions'])
  assert.deepEqual(Object.keys(plan.screens), ['home', 'reaction-card', 'reaction-pip', 'action-row', 'profile', 'profile-grid', 'activity',
    'activity-conversation', 'my-split', 'my-split-qualification', 'my-split-connections', 'guide', 'champions', 'champions-creators',
    'champions-supporters', 'permanence-setting', 'reaction-original-state', 'review-champions', 'review-my-split-qualification',
    'review-my-split-connections', 'review-reaction-pip', 'review-reaction-original-state', 'review-sequenced-mention'])
  for (const [area, s] of Object.entries(plan.screens)) {
    assert.ok(plan.switches.includes(s.switch), `${area} is named by an SP-PRODUCT-005 switch`)
    for (const k of s.also ?? []) assert.ok(plan.switches.includes(k), `${area} also names an SP-PRODUCT-005 switch`)
    assert.match(h, new RegExp(`screen\\('${area}',`), `${area} is captured`)
  }
  // My Split revised is after only while live_points and split_journey are both on.
  for (const area of ['my-split-qualification', 'my-split-connections']) {
    assert.equal(plan.screens[area].switch, 'live_points')
    assert.deepEqual(plan.screens[area].also, ['split_journey'])
  }
  for (const area of ['champions', 'champions-creators', 'champions-supporters']) assert.equal(plan.screens[area].switch, 'champions_periods')
  for (const area of ['permanence-setting', 'reaction-original-state']) assert.equal(plan.screens[area].switch, 'reaction_permanence')
  // The review member's screens are named by their switches too (My Split revised by live_points with split_journey).
  for (const area of ['review-my-split-qualification', 'review-my-split-connections']) {
    assert.equal(plan.screens[area].switch, 'live_points')
    assert.deepEqual(plan.screens[area].also, ['split_journey'])
  }
  assert.equal(plan.screens['review-champions'].switch, 'champions_periods')
  assert.equal(plan.screens['review-reaction-original-state'].switch, 'reaction_permanence')
  assert.equal(plan.screens['review-sequenced-mention'].switch, 'sequenced_mentions')
  assert.deepEqual(Object.keys(plan.screens).filter((a) => plan.screens[a].review), Object.keys(plan.screens).filter((a) => a.startsWith('review-')))
  // The plan: 23 screens (17, and the review member's 6) at two widths in two themes, 92 screenshots.
  assert.equal(plan.files.length, 2 * 2 * Object.keys(plan.screens).length)
  assert.equal(plan.files.length, 92)
  assert.equal(plan.planned, 92)
  assert.match(h, /const PLANNED_SCREENSHOTS = Object\.keys\(WIDTHS\)\.length \* THEMES\.length \* Object\.keys\(SCREENS\)\.length/)
  assert.ok(plan.files.includes('home-360-dark-{before|after}.png'))
  assert.ok(plan.files.includes('my-split-connections-390-light-{before|after}.png'))
  // Every planned screenshot that was taken is captured, against the plan's count.
  assert.match(h, /`all \$\{planned\.size\} planned screenshots captured in screens\/ \(of \$\{PLANNED_SCREENSHOTS\} in the plan; the rest are the SKIP rows, not covered\)`/)
  // The label is the screen's switch (and any it also names) as the app reads it: before while off, after while on.
  assert.match(h, /const screenOn = \(area, sw\) => \[SCREENS\[area\]\.switch, \.\.\.\(SCREENS\[area\]\.also \|\| \[\]\)\]\.every\(\(k\) => sw\[k\] === true\)/)
  assert.match(h, /const label = screenOn\(area, sw\) \? 'after' : 'before'/)
  // A screen's problems fail its row (it is still captured).
  assert.match(h, /const ok = \(await screenChecks\(page, w, sw, errors, area, notes\)\) && problems\.length === 0/)
  assert.match(h, /const shotName = \(area, w, theme, label\) => `\$\{area\}-\$\{w\}-\$\{theme\}-\$\{label\}\.png`/)
  // The switches as the app itself reads them (app_features, signed in); never written: no founder or switch call, and
  // any switch-changing request is refused locally and fails the run.
  assert.match(h, /r\.url\(\)\.endsWith\('\/rest\/v1\/rpc\/app_features'\)/)
  assert.doesNotMatch(h, /\.rpc\(|app_founder_switches|founderSetSwitch/)
  assert.match(h, /if \(SWITCH_WRITE\.test\(url\.pathname\)\) \{\n\s*switchWrites\.push\(url\.pathname\)\n\s*return route\.abort\(\)/)
  assert.match(h, /record\('switches-untouched', 'all', 'fail'/)
  // Light and dark as the app chooses them: the device setting and the member's own choice on the device.
  assert.match(h, /colorScheme: theme/)
  assert.match(h, /const THEME_KEY = 'splitpost\.theme'/)
  assert.match(read('src/app/theme.ts'), /export const THEME_KEY = 'splitpost\.theme'/)
  // The checks that hold in both states, and the one gated on the recorded switch.
  assert.match(h, /if \(Number\(w\) === 360\) \{\n\s*notes\.push\(`horizontal overflow/)
  assert.match(h, /if \(overflow > 1\) ok = false/)
  assert.match(h, /if \(host === STAGING_HOST\) errors\.push/)
  assert.match(h, /if \(!sw\.live_points\) \{/)
  assert.match(h, /\\b50\\s\*\\\/\\s\*50\\b/)
  assert.match(h, /if \(!sw\.activity_feed\) record\('comments-filter', vp, 'skip'/)
  assert.match(h, /\.includes\('Comments and replies'\)/)
  // My Split revised: with live_points off, none of the revised engine shows; with both on, the relationships and the
  // qualification as the app read them (app_my_connections, app_my_qualification).
  assert.match(h, /const revisedOn = sw\.live_points && sw\.split_journey/)
  assert.match(h, /answerOf\(page, 'app_my_connections',/)
  assert.match(h, /answerOf\(page, 'app_my_qualification',/)
  assert.match(h, /if \(!sw\.live_points\) \{\n\s*const shown = \[/)
  for (const id of ['split-connection-multiplier', 'split-connection-earn', 'split-promise', 'split-revised-rules', 'split-journey-active-days']) {
    assert.match(h, new RegExp(`count\\('${id}'\\)`), `${id} is counted`)
  }
  assert.match(h, /problems\.push\(`live_points is off but My Split shows \$\{shown\.join\(', '\)\}`\)/)
  assert.match(h, /if \(!sw\.split_journey && \(hasJourney \|\| hasConn\)\) problems\.push/)
  assert.match(h, /record\('split-multipliers', vp, 'skip', `not covered: /)
  // Champions by category: exactly the three, each board or its empty state, never referral points, and the notice state
  // as its own row (awaiting is neither a pass nor a failure).
  assert.match(h, /const CHAMPIONS_CATEGORIES = \{ overall: 'Overall', creators: 'Top Creators', supporters: 'Top Supporters' \}/)
  assert.match(h, /if \(hasControl\) problems\.push\('champions_periods is off but the Overall \/ Top Creators \/ Top Supporters control shows'\)/)
  assert.match(h, /problems\.push\('champions_periods is on but there is no Overall \/ Top Creators \/ Top Supporters control/)
  assert.match(h, /if \(referral\) problems\.push\('the board mentions referrals'\)/)
  assert.match(h, /record\('champions-notice', 'all', 'skip', 'AWAITING THE FOUNDER\\'S NOTICE VERSION: /)
  // Reaction permanence: the setting shown (never changed) while on, absent while off; the original-state label or
  // not covered.
  assert.match(h, /const PERMANENCE_LABEL = 'Keep reactions if you delete a post'/)
  assert.match(read('src/app/reactionPermanence.tsx'), /settingLabel: 'Keep reactions if you delete a post'/)
  assert.match(h, /problems\.push\(`reaction_permanence is off but "\$\{PERMANENCE_LABEL\}" shows`\)/)
  assert.match(h, /problems\.push\(`reaction_permanence is on but "\$\{PERMANENCE_LABEL\}" is not on the creator's privacy settings`\)/)
  assert.doesNotMatch(h, /permanence-setting-toggle'\)\.(click|check|uncheck|setChecked)|toggle\.(click|check|uncheck|setChecked)/)
  assert.match(h, /return 'not covered: the seed has no reaction whose original was deleted or removed/)
  // Not reachable by the run's accounts: reported, never silently left out.
  assert.match(h, /record\('founder-dashboard', 'all', 'skip', `not covered: founder_intelligence /)
  assert.match(h, /record\('sequenced-mentions', 'all', 'skip', `not covered: sequenced_mentions /)
  // The run's accounts, the bypass to the approved host only, results and screenshots in RESULTS_DIR only.
  assert.match(h, /acceptance-ux13-established-mobile@staging-acceptance\.invalid/)
  assert.match(h, /if \(url\.protocol === 'https:' && url\.host === STAGING_HOST\) \{/)
  assert.match(h, /maxRedirects: 0/)
  assert.match(h, /app_record_funnel_event'\)\) \{\n\s*return route\.fulfill/)
  assert.ok(h.indexOf("process.argv.includes('--list')") < h.indexOf("need('STAGING_VERCEL_BYPASS_SECRET')"))
  assert.ok(h.indexOf("process.argv.includes('--list')") < h.indexOf('fetch('))
  assert.match(h, /const OUT = path\.resolve\(process\.env\.RESULTS_DIR \|\| 'e2e-hosted-results'\)/)
  const writes = [...h.matchAll(/writeFileSync\((path\.join\([^)]*\))/g)].map((m) => m[1])
  assert.deepEqual(writes, ["path.join(OUT, 'results.json')", "path.join(OUT, 'results.md')"])
  assert.equal((h.match(/\.screenshot\(/g) ?? []).length, 2, 'screens/ only (a screen, or the same screen when its check threw)')
  assert.doesNotMatch(h, /recordHar|recordVideo|storageState\(/)
  // Read only: it publishes, follows, likes, reposts and comments nothing.
  assert.doesNotMatch(h, /name: \/\^\(Publish\|Post\)\$\/|comment-reply|add-take'\)\.click|repost-action'\)\.click|like-action'\)\.click/)
  assert.match(h, /process\.exit\(failed \? 1 : 0\)/)
})

const REVIEW_SQL = 'scripts/db/staging-review-data.sql'
const REVIEW_WORKFLOW = '.github/workflows/staging-review-data.yml'
const REVIEW_MEDIA = 'scripts/media/staging-review-media.mjs'

test('the sp005 run reads the review data without changing it, and gives the review member this run\'s password only while it is present, cleared whatever happens', () => {
  const t = noComments(read(WORKFLOW))
  const s = stepsOf(jobText(t, 'browser'))
  const ready = s.findIndex((x) => /^ {8}id: ready$/m.test(x.text))
  const open = s.findIndex((x) => /^ {8}id: review_sign_in$/m.test(x.text))
  const run = s.findIndex((x) => /node e2e\/hosted\/sp-product-005\.hosted\.cjs/.test(x.text))
  const close = s.findIndex((x) => /-v mode=sign-in-close -v who=hosted -f scripts\/db\/staging-review-data\.sql/.test(x.text))
  const remove = s.findIndex((x, i) => i > run && /-v mode=remove -f scripts\/db\/staging-acceptance-accounts\.sql/.test(x.text))
  assert.ok(ready >= 0 && open > ready && run > open && close > run, 'read, open, run, then close')
  // The readiness check: the review data's own check mode (read only), for sp005 only, after the ready check, its
  // outcome reduced to the three states; any refusal (no registry) counts as absent and never fails the run.
  const r = s[ready].text
  assert.match(r, /if \[ "\$SUITE" = sp005 \]; then\n\s*review="\$\(psql "\$STAGING_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -v mode=check -f scripts\/db\/staging-review-data\.sql 2>&1 \|\| true\)"/)
  assert.match(r, /data="\$\(grep -oE '\^SP005 REVIEW DATA: \(present\|partial\|absent\)\$' <<<"\$review" \| head -1 \| cut -d' ' -f4 \|\| true\)"/)
  assert.match(r, /media="\$\(grep -oE '\^SP005 REVIEW MEDIA: \(present\|partial\|absent\)\$' <<<"\$review" \| head -1 \| cut -d' ' -f4 \|\| true\)"/)
  assert.match(r, /\{ echo "review_data=\$\{data:-absent\}"; echo "review_media=\$\{media:-absent\}"; \} >> "\$GITHUB_OUTPUT"/)
  assert.ok(r.indexOf('exit 1') < r.indexOf('review_data='), 'only after a ready check')
  assert.equal((t.match(/-f scripts\/db\/staging-review-data\.sql/g) ?? []).length, 3, 'check, open and close only (never seed or remove)')
  assert.doesNotMatch(t, /staging-review-data\.sql[^\n]*-v mode=(seed|remove)|-v mode=(seed|remove)[^\n]*staging-review-data\.sql/)
  // Open: Gita only (who=hosted), with this run's per-run password, nothing printed; only while the data is present.
  assert.match(s[open].text, /^ {8}if: inputs\.suite == 'sp005' && steps\.ready\.outputs\.review_data == 'present'$/m)
  assert.match(s[open].text, /STAGING_REVIEW_SIGN_IN_PASSWORD="\$STAGING_ACCEPTANCE_PASSWORD" psql "\$STAGING_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -v mode=sign-in-open -v who=hosted -f scripts\/db\/staging-review-data\.sql > \/dev\/null/)
  assert.doesNotMatch(s[open].text, /secrets\.STAGING_REVIEW_PASSWORD|STAGING_VERCEL_BYPASS_SECRET/)
  // The run takes the review screens only when the sign-in was opened in this run.
  assert.match(s[run].text, /^ {10}SP005_REVIEW_DATA: \$\{\{ steps\.review_sign_in\.outcome == 'success' && steps\.ready\.outputs\.review_data \|\| 'absent' \}\}$/m)
  assert.match(s[run].text, /^ {10}SP005_REVIEW_MEDIA: \$\{\{ steps\.ready\.outputs\.review_media \}\}$/m)
  // Close: always, and the run fails if Gita still has a password from this run.
  assert.match(s[close].text, /^ {8}if: always\(\) && inputs\.suite == 'sp005' && steps\.ready\.outputs\.review_data == 'present' && steps\.target\.outcome == 'success'$/m)
  assert.match(s[close].text, /raw_app_meta_data ->> 'sp005_review_sign_in' = 'hosted'/)
  assert.match(s[close].text, /exit 1/)
  assert.doesNotMatch(s[close].text, /continue-on-error/)
  assert.ok(remove > 0, 'the acceptance accounts are still removed')
  // The SQL gives the hosted password to Gita (review-07) alone, as a bcrypt hash, and forgets it.
  const sql = read(REVIEW_SQL)
  assert.match(sql, /case v_who when 'hosted' then r\.label = 'review-07'/)
  assert.match(sql, /extensions\.crypt\(:'rd_password', extensions\.gen_salt\('bf', 10\)\)/)
  assert.match(sql, /\\unset rd_password/)
  assert.doesNotMatch(sql, /\\echo[^\n]*rd_password|raise notice[^\n]*password/i)
})

test('the sp005 hosted script takes the review member\'s screens only while the review data is present, as Gita, looking only', () => {
  const h = read(SP005_HOSTED)
  assert.match(h, /const REVIEW_DATA = REVIEW_STATES\.includes\(process\.env\.SP005_REVIEW_DATA\) \? process\.env\.SP005_REVIEW_DATA : null/)
  assert.match(h, /const REVIEW_STATES = \['present', 'partial', 'absent'\]/)
  assert.match(h, /^const REVIEW_ACCOUNT = 'review-07@sp005-review\.invalid'$/m)
  // Absent (or anything but present): exactly the run as before, and each review screen one SKIP row saying so.
  assert.match(h, /if \(REVIEW_DATA !== 'present'\) continue\n\s*try \{\n\s*await runReview\(browser, w, theme\)/)
  assert.match(h, /if \(REVIEW_DATA !== 'present'\) \{\n\s*record\('sequenced-mentions', 'all', 'skip', `not covered: sequenced_mentions /)
  assert.match(h, /for \(const area of Object\.keys\(SCREENS\)\.filter\(\(a\) => SCREENS\[a\]\.review\)\) \{\n\s*record\(area, 'all', 'skip', `not covered: the SP-PRODUCT-005 review data is /)
  // Every review screen is captured through the same screen helper, with the same checks.
  const review = h.slice(h.indexOf('async function runReview('), h.indexOf(';(async () => {'))
  for (const area of ['review-champions', 'review-my-split-qualification', 'review-my-split-connections', 'review-reaction-pip', 'review-reaction-original-state', 'review-sequenced-mention']) {
    assert.match(review, new RegExp(`await screen\\('${area}',`), area)
  }
  assert.match(review, /await signIn\(page, REVIEW_ACCOUNT\)/)
  assert.match(review, /const screen = makeScreen\(\{ page, w, theme, sw, errors, vp, dark \}\)/)
  // What it asserts as a member: never a member who did not opt in; a populated board once the notice is recorded;
  // five relationships at different multipliers; the original-state label and the mention link by their switches.
  assert.match(review, /if \(shownAnyway\.length\) problems\.push\(`members who did not opt in show on the board: /)
  assert.match(review, /if \(sw\.community_champions && CHAMPIONS_NOTICE === 'recorded' && rows === 0\) problems\.push/)
  assert.match(review, /r\.answer\.rows < 5\) problems\.push/)
  assert.match(review, /if \(r\.inForce && tiers\.length < 2\) problems\.push/)
  assert.match(review, /if \(sw\.reaction_permanence && !n\) problems\.push/)
  assert.match(review, /if \(!sw\.reaction_permanence && n\) problems\.push/)
  assert.match(review, /if \(linking && line && !links\) problems\.push/)
  assert.match(review, /if \(!linking && links\) problems\.push/)
  // Looking only: the one click opens a sequenced reaction's player; nothing is published, followed, liked or chosen.
  assert.deepEqual(review.match(/\.click\(\)/g), ['.click()'])
  assert.match(review, /const play = post\.getByTestId\('sequenced-take-play'\)\.first\(\)\n\s*if \(await play\.count\(\)\) await play\.click\(\)/)
  assert.doesNotMatch(review, /\.fill\(|selectOption|setChecked|\.check\(|\.rpc\(|fetch\(/)
  for (const n of ['Femi Cole', 'Kemi Adeyemi', 'Musa Ibrahim', 'Omar Tahir', 'Pia Laine']) assert.ok(h.includes(`'${n}'`), `${n} is checked absent`)
})

test('the review data workflow: by hand, staging only, owner only, the release gate and the typed target before any secret, one queue', () => {
  const t = noComments(read(REVIEW_WORKFLOW))
  assert.match(t, /^on:\n {2}workflow_dispatch:$/m)
  assert.doesNotMatch(t, /^ {2}(push|pull_request|pull_request_target|schedule|workflow_run|repository_dispatch|workflow_call):/m)
  const jobs = [...t.matchAll(/^ {2}([a-z][a-z-]*):\n {4}name:/gm)].map((m) => m[1])
  assert.deepEqual(jobs, ['release-commit', 'secret-scope', 'review-data'])
  const ifs = t.match(/^ {4}if:.*$/gm) ?? []
  assert.equal(ifs.length, jobs.length)
  for (const l of ifs) assert.equal(l, OWNER_IF)
  assert.match(t, /^ {6}mode:\n[\s\S]*?options:\n {10}- check\n {10}- seed\n {10}- remove\n {10}- founder-sign-in-open\n {10}- founder-sign-in-close\n {8}default: check$/m)
  assert.match(t, /^ {6}confirm_project_ref:$/m)
  assert.match(t, /^permissions:\n {2}contents: read$/m)
  assert.match(t, /^concurrency:\n {2}group: deploy-database-staging\n {2}cancel-in-progress: false$/m)
  assert.match(t, new RegExp(`^ {2}EXPECTED_PROJECT_REF: ${STAGING_REF}$`, 'm'))
  assert.deepEqual(t.match(/^ {4}environment: .*$/gm), ['    environment: staging'])
  assert.equal((t.match(/CONFIRM_PROJECT_REF: \$\{\{ inputs\.confirm_project_ref \}\}/g) ?? []).length, 1)
  for (const sname of t.match(/secrets\.[A-Z_]+/g) ?? []) assert.match(sname, /^secrets\.STAGING_/)
  assert.doesNotMatch(t, /MEMBERS_|PRODUCTION|members-production|refs\/heads\/main|STAGING_VERCEL_BYPASS_SECRET|upload-artifact/i)
  const s = stepsOf(jobText(t, 'review-data'))
  const gate = s.findIndex((x) => x.name === 'The run is on the protected staging branch at a verified, reviewed commit')
  const target = s.findIndex((x) => /run: scripts\/db\/verify-staging-target\.sh/.test(x.text))
  const firstSecret = s.findIndex((x) => /secrets\./.test(x.text))
  assert.ok(gate >= 0 && target > gate && firstSecret >= target)
  assert.doesNotMatch(s[gate].text, /^ {8}if:/m)
  // The founder's review password exists only in the staging environment.
  const scope = jobText(t, 'secret-scope')
  assert.doesNotMatch(scope, /environment:/)
  assert.match(scope, /OUTSIDE_ENVIRONMENT: \$\{\{ secrets\.STAGING_REVIEW_PASSWORD \}\}/)
  assert.match(scope, /exit 1/)
})

test('the review data workflow: the founder\'s password only for founder-sign-in-open, masked; the media run\'s password per run, masked, cleared whatever happens', () => {
  const t = noComments(read(REVIEW_WORKFLOW))
  const s = stepsOf(jobText(t, 'review-data'))
  const main = s.findIndex((x) => /-f scripts\/db\/staging-review-data\.sql 2>&1\)" \|\| \{/.test(x.text) && /case "\$MODE" in/.test(x.text))
  assert.ok(main > 0)
  assert.match(s[main].text, /founder-sign-in-open\) args=\(-v mode=sign-in-open -v who=founder\); export STAGING_REVIEW_SIGN_IN_PASSWORD="\$STAGING_REVIEW_PASSWORD" ;;/)
  assert.match(s[main].text, /founder-sign-in-close\) args=\(-v mode=sign-in-close -v who=founder\) ;;/)
  assert.match(s[main].text, /unset STAGING_REVIEW_PASSWORD/)
  const secrets = s.findIndex((x) => x.name === 'The staging secrets are set (values never printed)')
  assert.ok(secrets > 0 && secrets < main)
  assert.match(s[secrets].text, /if \[ "\$MODE" = founder-sign-in-open \]; then\n\s*\[ "\$\{#STAGING_REVIEW_PASSWORD\}" -ge 16 \][^\n]*\n\s*echo "::add-mask::\$STAGING_REVIEW_PASSWORD"/)
  const pw = s.findIndex((x) => x.name.startsWith('Make this run\'s media password'))
  const media = s.findIndex((x) => /node scripts\/media\/staging-review-media\.mjs/.test(x.text))
  const close = s.findIndex((x) => /-v mode=sign-in-close -v who=media -f scripts\/db\/staging-review-data\.sql/.test(x.text))
  assert.ok(main < pw && pw < media && media < close, 'seed, password, media, close')
  assert.match(s[pw].text, /password="\$\(openssl rand -hex 24\)"\n\s*echo "::add-mask::\$password"\n\s*echo "REVIEW_MEDIA_PASSWORD=\$password" >> "\$GITHUB_ENV"/)
  for (const i of [pw, media]) assert.match(s[i].text, /^ {8}if: inputs\.mode == 'seed'$/m)
  // The publishable key: masked before use; without it, a warning and nothing uploaded (the rest stands).
  assert.match(s[media].text, /if \[ -z "\$STAGING_SUPABASE_PUBLISHABLE_KEY" \]; then\n\s*echo "::warning::[^\n]*"\n\s*exit 0\n\s*fi\n\s*echo "::add-mask::\$STAGING_SUPABASE_PUBLISHABLE_KEY"/)
  assert.ok(s[media].text.indexOf('-v mode=sign-in-open -v who=media') < s[media].text.indexOf('node scripts/media/staging-review-media.mjs'))
  assert.match(s[close].text, /^ {8}if: always\(\) && inputs\.mode == 'seed' && steps\.target\.outcome == 'success'$/m)
  assert.match(s[close].text, /exit 1/)
  const shown = t.split('\n').filter((l) => /(echo|printf|cat).*\$\{?(password|REVIEW_MEDIA_PASSWORD|STAGING_REVIEW_PASSWORD|STAGING_REVIEW_SIGN_IN_PASSWORD|STAGING_SUPABASE_PUBLISHABLE_KEY)\b/.test(l)
    && !l.includes('::add-mask::') && !l.includes('>> "$GITHUB_ENV"'))
  assert.deepEqual(shown, [], 'no password or key is echoed')
})

test('the review media script: the staging project only, no redirect, nothing printed or kept, a founder setting never worked around', () => {
  const m = read(REVIEW_MEDIA)
  for (const x of m.matchAll(/^import .* from '([^']+)'$/gm)) assert.match(x[1], /^node:/, `${x[1]} is not a built-in`)
  assert.match(m, /const ref = projects\.staging\?\.ref/)
  assert.match(m, /\[projects\.production\?\.ref, projects\.memberProduction\?\.ref\]\.includes\(ref\)/)
  assert.match(m, /if \(url\.protocol !== 'https:' \|\| url\.host !== HOST\) throw new Error/)
  assert.match(m, /fetch\(url, \{ \.\.\.init, redirect: 'error' \}\)/)
  assert.equal((m.match(/fetch\(/g) ?? []).length, 1, 'one fetch, behind the host check')
  assert.match(m, /if \(!location \|\| new URL\(location, BASE\)\.host !== HOST\)/)
  assert.match(m, /delete process\.env\.STAGING_SUPABASE_PUBLISHABLE_KEY\n\s*delete process\.env\.STAGING_REVIEW_SIGN_IN_PASSWORD/)
  assert.doesNotMatch(m, /console\.(log|error)\([^)]*\b(KEY|PASSWORD|token|access_token)\b/)
  // The generated files live in a temporary folder that is always deleted; nothing is written anywhere else.
  assert.match(m, /const dir = mkdtempSync\(join\(tmpdir\(\), 'sp005-review-media-'\)\)/)
  assert.match(m, /\} finally \{\n\s*rmSync\(dir, \{ recursive: true, force: true \}\)/)
  assert.doesNotMatch(m, /writeFileSync|appendFileSync/)
  // Only the app's own member routes, as the member (the key and the member's token), never a service or sample key.
  assert.doesNotMatch(m, /service_role|x-sample-media-key|x-media-drain-key|SERVICE_ROLE/i)
  for (const route of m.matchAll(/fn\(\w+, '([a-z/-]+)'/g)) assert.match(route[1], /^(avatar\/(urls|upload)|post-media\/video-(begin|verify|poster))$/)
  for (const r of m.matchAll(/rpc\(\w+, '([a-z_]+)'/g)) assert.match(r[1], /^(app_member_posts|app_create_post|app_create_sequenced_reaction)$/)
  // The review accounts only, on the reserved .invalid domain.
  assert.match(m, /export const EMAIL = \(slot\) => `review-\$\{String\(slot\)\.padStart\(2, '0'\)\}@sp005-review\.invalid`/)
  // No generated picture or video is committed.
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n')
  assert.deepEqual(tracked.filter((f) => /^scripts\/(media|db)\/.*\.(jpe?g|png|mp4|webm|mov)$/i.test(f)), [])
})

test('the review data changes no switch, rule, notice, exclusion or threshold, and sends no invitation', () => {
  const body = read(REVIEW_SQL).replace(/^\s*--.*$/gm, '')
  assert.doesNotMatch(body, /(update|insert into|delete from) ops\.feature_switches|app_founder_set_switch/i)
  assert.doesNotMatch(body, /set_champions_privacy_versions|(insert into|update|delete from) ops\.champions_privacy_versions/i)
  assert.doesNotMatch(body, /set_policy_requirements|(insert into|update|delete from) ops\.policy_requirements/i)
  assert.doesNotMatch(body, /(insert into|update|delete from) ops\.champions_excluded|(insert into|update|delete from) sim\.loyalty_cp_settings/i)
  assert.doesNotMatch(body, /bridge_invitation_create|svc_invitation|(insert into) ops\.(invitations|wave_members)/i)
  assert.doesNotMatch(body, /(insert into|update) sim\.(loyalty_ledger|points_ledger|loyalty_cp_cluster_flags)/i)
  assert.doesNotMatch(body, /disable\s+trigger|session_replication_role/i)
  // Production refuses it, and only the two staging workflows run it.
  assert.match(body, /to_regclass\('env_identity\.marker'\) is not null then\n\s*raise exception 'refused: this is the member Production database/)
  for (const p of walk('.github/workflows')) {
    if (p.endsWith('staging-review-data.yml') || p.endsWith('staging-acceptance.yml')) continue
    assert.doesNotMatch(read(p), /staging-review-data|staging-review-media|STAGING_REVIEW_PASSWORD|STAGING_SUPABASE_PUBLISHABLE_KEY|sp005-review/, p)
  }
  const production = [...walk('.github/workflows').filter((p) => /members-|production/.test(p)), ...walk('config').filter((p) => /\.(json|txt)$/.test(p))]
  for (const p of production) assert.doesNotMatch(read(p), /staging-review-data|sp005-review|STAGING_REVIEW_PASSWORD|STAGING_SUPABASE_PUBLISHABLE_KEY/, p)
})

test('the visual comparison puts baseline and Staging side by side, locally, with no new dependency', () => {
  const c = read(UX13_COMPARE)
  for (const m of c.matchAll(/^import .* from '([^']+)'$/gm)) assert.match(m[1], /^node:/, `${m[1]} is not a built-in`)
  assert.match(c, /createRequire\(import\.meta\.url\)\('playwright'\)/)
  assert.doesNotMatch(c, /https?:\/\/(?!www\.w3\.org)/, 'no network address')
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.dependencies?.playwright, undefined)
  assert.equal(pkg.devDependencies?.playwright, undefined)
  const dir = mkdtempSync(join(tmpdir(), 'ux13-compare-'))
  try {
    const hosted = join(dir, 'artifact', 'screens')
    mkdirSync(hosted, { recursive: true })
    copyFileSync(join(root, BASELINE, 'm01-home.png'), join(hosted, 'm01-home.png'))
    copyFileSync(join(root, BASELINE, 'd03-discover.png'), join(hosted, 'd03-discover.png'))
    writeFileSync(join(dir, 'artifact', 'results.md'), '| Journey | Viewport | Result | x |\n|---|---|---|---|\n| J1 | mobile | PASS | ok |\n')
    const out = join(dir, 'report')
    execFileSync(process.execPath, [join(root, UX13_COMPARE), '--hosted', join(dir, 'artifact'), '--out', out], { cwd: root, stdio: 'pipe' })
    const html = readFileSync(join(out, 'index.html'), 'utf8')
    const names = readdirSync(join(root, BASELINE)).filter((n) => n.endsWith('.png'))
    for (const n of names) assert.ok(html.includes(`id="${n}"`), `${n} has its row`)
    // Baseline left, Staging right, per screen; a missing Staging screen is said, not hidden.
    const row = html.slice(html.indexOf('id="m01-home.png"'))
    assert.ok(row.indexOf('baseline/m01-home.png') < row.indexOf('staging/m01-home.png'))
    assert.ok(existsSync(join(out, 'baseline', 'm01-home.png')) && existsSync(join(out, 'staging', 'm01-home.png')))
    assert.match(html, /Not captured on Staging:<\/strong> [^<]*m02-home-suggested-post\.png/)
    assert.match(html, /J1 \| mobile \| PASS/)
    const layout = JSON.parse(readFileSync(join(out, 'layout.json'), 'utf8'))
    const m01 = layout.screens.find((x) => x.name === 'm01-home.png')
    assert.ok(layout.error || (m01.layout.vertical === 1 && m01.layout.grid === 1), 'identical images read as the same layout')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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
    assert.deepEqual(listed, ['scripts/db/staging-acceptance/sp-act-001.sql', 'scripts/db/staging-acceptance/referral-auto-confirm.sql', 'scripts/db/staging-acceptance/sp-product-003-bf.sql'])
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
  for (const p of production) assert.doesNotMatch(read(p), /staging[-_]acceptance|STAGING_VERCEL_BYPASS_SECRET|sp-act-001\.hosted|sp-ux-002-v13\.hosted|sp-product-003-pkga\.hosted|sp-product-003-bf\.hosted|sp-product-005\.hosted|ux13-visual-compare/i, `${p} mentions the staging acceptance`)
  // No other workflow runs it or reads its secret.
  for (const p of walk('.github/workflows')) {
    if (p.endsWith('staging-acceptance.yml')) continue
    assert.doesNotMatch(read(p), /staging-acceptance|STAGING_VERCEL_BYPASS_SECRET|e2e\/hosted/, `${p} runs the staging acceptance`)
  }
  // The SQL refuses member Production and any database whose founder is not the staging founder.
  for (const f of ['scripts/db/staging-acceptance/sp-act-001.sql', 'scripts/db/staging-acceptance/referral-auto-confirm.sql', 'scripts/db/staging-acceptance/sp-product-003-bf.sql', ACCOUNTS, UX13_ACCOUNTS]) {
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
