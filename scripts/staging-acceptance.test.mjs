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
  // The twelve v1.3 journeys, then the premium Home (design_v3, V3) and SP-PRODUCT-007 P7 (Porcelain Home), each run.
  assert.deepEqual(Object.keys(plan.journeys), [...Array.from({ length: 12 }, (_, i) => `J${i + 1}`), 'V3', 'V8O', 'BK', 'P7'])
  for (let i = 1; i <= 12; i++) assert.match(h, new RegExp(`journey\\('J${i}', vp, page,`), `J${i} is run`)
  assert.match(h, /journey\('P7', vp, page,/, 'P7 is run')
  // Premium redesign PR A (design_v3): V3 checks the new Home where the switch is on and is a skip, with its reason,
  // where it is off; P7 (the Porcelain Home) is a skip while design_v3 is on, so switch off keeps every earlier check.
  assert.match(h, /journey\('V3', vp, page,/, 'V3 is run')
  // v8 redesign, the other screens (design_v3): V8O, read-only, a skip with its reason while design_v3 is off.
  assert.match(h, /journey\('V8O', vp, page,/, 'V8O is run')
  // v8.3 Back (founder, Dec 26): BK, read-only, a skip with its reason while design_v3 is off. Home scrolled › a Trending
  // card › Back, both the post's own Back and the browser's: the same page position (2px), the carousel at the same
  // card (2px) and that card on screen; Discover › a category › New › a post › Back: the address with ?sort=new, New
  // chosen, the same position; Back again: Discover at the address it was left. No Trending carousel is a note (not
  // applicable), never a pass of the Trending part; a category with no posts is a note; Discover with none to open fails.
  assert.match(h, /journey\('BK', vp, page,/, 'BK is run')
  assert.match(h, /if \(!\(await designV3\(page\)\)\) return \['skip', 'design_v3 is off on Staging: Back as J1 and J3 check it'\]/)
  assert.match(h, /const trending = await homeBack\('in-app'\)\n\s*if \(trending\) await homeBack\('system'\)/)
  assert.match(h, /if \(how === 'in-app'\) await backButton\(page\)\.click\(\)\n\s*else await page\.goBack\(\)/)
  assert.match(h, /ok: Math\.abs\(r\.y - before\.y\) <= 2 && Math\.abs\(r\.x - before\.x\) <= 2 && r\.cardShown/)
  assert.match(h, /problems\.push\(`Back \(\$\{how\}\) from a Trending post did not return Home to the same place with the carousel at the same card`\)/)
  assert.match(h, /await page\.waitForURL\(\/\[\?&\]sort=new\/, \{ timeout: TIMEOUT \}\)/)
  assert.match(h, /ok: Math\.abs\(r\.y - y0\) <= 2 && r\.sel/)
  assert.match(h, /problems\.push\('Back from a post did not return to the category’s page on the same tab at the same place'\)/)
  assert.match(h, /if \(here\(page\) !== discoverAt\) problems\.push/)
  assert.match(h, /problems\.push\('Discover shows no category to open'\)/)
  assert.match(h, /if \(!\(await designV3\(page\)\)\) return \['skip', 'design_v3 is off on Staging: the post page, Settings, Insights and Your Clique as before'\]/)
  assert.match(h, /problems\.push\('a post’s own page is not the v8 layout \(picture, headline, counts pill, named Back\)'\)/)
  assert.match(h, /if \(tabs\.join\('\|'\) !== 'Today\|This week\|All-time'\)/)
  assert.match(h, /if \(!state \|\| state === 'v8-top-error'\) problems\.push/)
  assert.match(h, /problems\.push\('Settings does not lead with Appearance \(Light, Dark and Match device\)'\)/)
  assert.match(h, /problems\.push\('Your Clique is not under the v8 back bar with Add to Clique'\)/)
  assert.match(h, /if \(trends && trendTiles !== 4\) problems\.push\(`Insights trends show \$\{trendTiles\} totals, not Likes, Comments, Reactions and Saves`\)/)
  assert.match(h, /if \(!\(await designV3\(page\)\)\) return \['skip', 'design_v3 is off on Staging: Home as before \(P7 and J12 check it\)'\]/)
  assert.match(h, /if \(await designV3\(page\)\) return \['skip', 'design_v3 is on on Staging: /)
  assert.match(h, /const designV3 = \(page\) => page\.evaluate\(\(\) => document\.documentElement\.getAttribute\('data-design-v3'\) === 'on'\)/)
  assert.match(h, /bar\.names\.join\('\|'\) !== 'Home\|Discover\|Create\|My Split\|Profile'/)
  // v8 Home (Dec 25), inside V3: no Today title, the v8 Clique (v8.2: large ringed circles opening catch-up, folding into
  // the capsule on scroll and unfolding from it), colour-block cards with the counts pill, a card's reactions strip
  // opening and closing; v8.2: no Reactions or Top reactions rail on Home (they move to Discover: either is a failure)
  // and the Trending carousel checked where shown; the old rail is a failure.
  assert.match(h, /problems\.push\(`Home's heading is not the one "Home" with no Today title/)
  assert.match(h, /problems\.push\('the Clique pictures are not the large ringed circles with the name under them'\)/)
  assert.match(h, /problems\.push\('a Clique tile does not open that person’s new posts \(catch-up\)'\)/)
  assert.match(h, /problems\.push\('Your Clique does not fold into the named capsule under the header on scroll'\)/)
  // v8.1: the capsule drops Your Clique open in place (no jump) and Escape folds it; a strip row opens its reaction inline.
  assert.match(h, /problems\.push\('tapping the Clique capsule does not drop Your Clique open in place'\)/)
  assert.match(h, /problems\.push\('Escape does not fold the dropped-open Clique'\)/)
  assert.match(h, /problems\.push\('a row of a card’s reactions strip does not open its reaction inline'\)/)
  assert.match(h, /problems\.push\('the scrolled header is not the lifted one with the wordmark \(and no Today\)'\)/)
  assert.match(h, /problems\.push\('a card is not the colour block with the 44px counts pill \(Like and Share\)'\)/)
  assert.match(h, /problems\.push\('a caption is not on the colour \(above the picture in light\)'\)/)
  assert.match(h, /if \(rails\.rx \|\| rails\.top\) problems\.push\('a reactions rail \(Reactions or Top reactions\) still shows on Home'\)/)
  assert.match(h, /problems\.push\('the Trending carousel is not a titled, named, sideways-snapping list of at least two posts'\)/)
  assert.match(h, /problems\.push\('the old per-original reactions rail still shows'\)/)
  assert.match(h, /problems\.push\('a card’s reactions strip does not name who reacted, open into the list and close'\)/)
  // FA5: a v8 Home card's caption sits on its colour block (inside it); the counts pill still below the picture.
  assert.match(h, /!!a\.querySelector\('\[data-testid="v8-block"\]'\)\?\.contains\(c\)/)
  // Premium redesign PR B (design_v3), inside V3: the Clique card (open, circles, folds), one ground on every screen,
  // Discover simplified (For you | Interests | Reactions), your own profile (the username once, Help & support; Posts, Reactions and Saved only), another's
  // (Support beside Follow and Clique, no coming-soon card; founder, Dec 24) and My Split (the ring, no tick); the old
  // capsule is a failure. The header: Insights, Settings and the bell at the top, named, never overlapping.
  assert.match(h, /const card = page\.getByTestId\('clique-card'\)/)
  assert.match(h, /if \(await page\.getByTestId\('clique-capsule'\)\.count\(\)\) problems\.push\('the old Clique capsule still shows'\)/)
  for (const where of ['Home', 'Discover', 'Profile', 'Another profile', 'My Split']) assert.match(h, new RegExp(`await ground\\('${where}'\\)`), `the ground is read on ${where}`)
  // v8.1: the light ground is the tinted porcelain (#f3f6fc).
  assert.match(h, /const want = g\.dark \? 'rgb\(18, 53, 102\)' : 'rgb\(243, 246, 252\)'/)
  assert.match(h, /d\.placeholder !== 'Interests, creators, posts'/)
  assert.match(h, /problems\.push\('your own profile has no Help & support row/)
  assert.match(h, /problems\.push\('someone else’s profile has no Support button beside Follow and Clique in the new look'\)/)
  assert.match(h, /problems\.push\('the coming-soon Support card is still on someone else’s profile'\)/)
  // v8.2: under design_v3 Posts, Stories and Saved (no Reactions tab); classic, Posts, Reactions and Saved as before.
  assert.match(h, /problems\.push\(`your own profile's tabs are \$\{names\}, not \$\{allowed\.join\(' or '\)\}`\)/)
  assert.match(h, /problems\.push\('a profile tab label is cut off'\)/)
  assert.match(h, /problems\.push\(`the header actions are not Insights, Settings and the bell, named, in that order/)
  assert.match(h, /problems\.push\('header controls overlap'\)/)
  assert.match(h, /problems\.push\('My Split does not lead with the ring \(no tick, simulated, no claims\)'\)/)
  // PR B follow-up: no empty or broken creator tile; My Split below the ring is the redesign; Discover is still found by its Signature mark.
  assert.match(h, /problems\.push\('Discover shows an empty or broken tile'\)/)
  // v8.3 Discover (founder, Dec 25: "combine all 3 tabs into Interests"): the large title and search, then the interests
  // (the member's own first and marked, not pushed), no views, For you or any of the old sections, the quiet Browse all
  // posts link, 44px controls and the two exact subtitles. The posts screen (?tab=posts): a Back bar with Filters, one
  // stream with each post once, named tiles with colour footers, at most one Creators you may like row. The old Reactions
  // address opens Top reactions, every card and tile with its reaction thumbnail. Each creator card shows a picture.
  assert.match(h, /problems\.push\('Discover is not the v8\.3 design \(the large title and search on the ground, then the interests with the member’s own first and marked, no views or For you, the quiet Browse all posts link, 44px controls\)'\)/)
  assert.match(h, /const old = \['discover-seg', 'discover-tab-posts', 'discover-tab-topics', 'discover-tab-reactions', 'discover-for-you', 'discover-grid', 'discover-creators-row', 'discover-reactions', 'discover-tabs', 'discover-hero', 'discover-pills', 'discover-trending', 'discover-browse-interests', 'discover-more-posts', 'discover-interest', 'discover-new-creators', 'discover-creators-rail'\]/)
  assert.match(h, /const subs = \['Your interests first\. Choose one for its posts and creators', 'Choose an interest for its posts and creators'\]/)
  assert.match(h, /d\.titleSize < 33 \|\| d\.upper !== 'uppercase' \|\| !subs\.includes\(d\.sub\) \|\| d\.old\.length \|\| !d\.tiles \|\| !d\.ordered \|\| !d\.marked \|\| d\.pushed \|\| d\.small \|\| d\.links\[0\] !== '\/app\/discover\?tab=posts'/)
  assert.match(h, /problems\.push\('Discover’s posts screen is not the v8\.3 design \(a Back bar with Filters, one stream with each post once, named tiles with colour footers, at most one Creators you may like row, 44px controls\)'\)/)
  assert.match(h, /if \(!tiles \|\| tiles\.title !== 'Posts' \|\| !tiles\.pushed \|\| !tiles\.filters \|\| !tiles\.unique \|\| tiles\.rows > 1 \|\| tiles\.footless \|\| tiles\.unlabelled \|\| tiles\.small\)/)
  assert.match(h, /if \(tiles && \(tiles\.empty \|\| tiles\.broken \|\| tiles\.failed\)\) problems\.push\('Discover shows an empty or broken tile'\)/)
  assert.match(h, /problems\.push\('Discover’s old Reactions address does not open the Top reactions page'\)/)
  assert.match(h, /problems\.push\('Top reactions shows neither its ranking, its empty state nor the latest reactions'\)/)
  assert.match(h, /if \(\(rx\.hero && !rx\.heroThumb\) \|\| rx\.rowThumbs !== rx\.rows \|\| rx\.latestThumbs !== rx\.latest\) problems\.push\('a reaction card or tile has no reaction thumbnail'\)/)
  for (const shot of ['discover-top', 'discover-scrolled', 'discover-posts', 'discover-reactions']) assert.match(h, new RegExp(`await step\\(page, vp, 'V3', '${shot}'\\)`), `V3 captures ${shot}`)
  assert.match(h, /const empty = cards\.filter\(\(c\) => !c\.querySelector\('\[data-avatar\]'\)\)\.length/)
  assert.match(h, /problems\.push\('My Split below the ring is not the redesign \(mint panels or a cobalt slab\)'\)/)
  // My Split restructure (founder concept v6): the title, this week, How you earn rows opening their card word for word,
  // the disclaimer verbatim and More, inside V3.
  assert.match(h, /problems\.push\('My Split is not the restructured page \(title, this week, How you earn rows, the disclaimer, More\)'\)/)
  assert.match(h, /problems\.push\('a How you earn row does not open its full card word for word'\)/)
  assert.match(h, /rs\.disclaimer !== 'Simulated points\. No cash value\.'/)
  // My Split restructure (design_v3): J9 opens the Progressing alongside you row of More, only while design_v3 is on,
  // before it waits for the link to Community Champions; the screens are captured after it.
  // v8.2: with My Split's own Champions view (viewsOn) the board opens from its tab instead of the More row.
  assert.match(h, /if \(!viewsOn && \(await journeyOn\.count\(\)\) > 0 && \(await designV3\(page\)\)\) \{\n\s*const row = page\.locator\('\[data-testid="v3-split-more-row"\]\[data-key="alongside"\]'\)\.first\(\)/)
  assert.ok(h.indexOf('[data-key="alongside"]') < h.indexOf("await screen(page, vp, 'split')"))
  assert.match(h, /await step\(page, vp, 'V3', 'split-earn-sheet'\)/)
  // v8 redesign (design_v3, Dec 25): My Split's colour card, saffron ring, Archivo title, colour rows and More tiles inside
  // V3; Champions' title, tabs, podium and rounded points inside J9, which fails without them while design_v3 is on.
  assert.match(h, /problems\.push\('My Split is not the v8 look \(colour card, saffron ring, Archivo title, colour rows, More tiles\)'\)/)
  assert.match(h, /v8\.arc !== 'rgb\(255, 194, 51\)'/)
  assert.match(h, /v8\.cards !== v8\.rows/)
  assert.match(h, /v8\.tiles !== v8\.more/)
  assert.match(h, /let v8ok = true\n\s*if \(await designV3\(page\)\) \{/)
  assert.match(h, /v8ok = c\.v8 && c\.title && c\.seg && c\.peds === want\.length && .* && !c\.loose/)
  assert.match(h, /return reads\.every\(\(r\) => r\.endsWith\('true'\)\) && how && optedIn && hidden && kept && v8ok/)
  const v8at = h.indexOf('let v8ok = true')
  assert.ok(v8at > 0 && h.lastIndexOf('await sw.click()', v8at) < h.lastIndexOf("const sw = page.getByRole('switch', { name: 'Show me on the Splitpost leaderboard' })", v8at), 'the v8 Champions check runs before Show me is switched off')
  assert.match(h, /data-design-v3'\) === 'on' \? 'v3'/)
  // v8 Discover (design_v3, Dec 25), inside V3: search's filter pills (All chosen) full screen on a phone; an interest's
  // page opened from Discover's interests (hero name, Follow, Share, Back, Top and New, the grid). J1 finds Kofi's posts in
  // the v8 grid's tiles while design_v3 is on, the post cards otherwise.
  assert.match(h, /const chosen = d\.href/)
  assert.match(h, /problems\.push\('Discover search is not the v8 results \(All, Creators, Posts and Interests filters, All chosen, 44px; full screen on a phone\)'\)/)
  assert.match(h, /fp\.map\(\(b\) => b\.t\)\.join\('\|'\) !== 'All\|Creators\|Posts\|Interests'/)
  // v8.3: Discover itself is the interests (no tabs; Porcelain keeps its Topics tab, chosen as before); Back from an
  // interest returns to Discover. FA-03 on design_v3 checks the posts screen's sideways row (Creators you may like) and
  // the keyboard moves it; Porcelain keeps the tab list and its arrow keys, replacing the entry.
  assert.match(h, /if \(\(await v8\.count\(\)\) === 0\) \{\n\s*if \(\(await tab\.getAttribute\('aria-selected'\)\) !== 'true'\) await tab\.click\(\)/)
  assert.match(h, /await page\.waitForURL\(signature && !v8Discover \? \/\\\/app\\\/discover\\\?tab=topics\$\/ : \/\\\/app\\\/discover\$\/\)/)
  assert.match(h, /await page\.getByTestId\('discover-tab-posts'\)\.focus\(\)\n\s*await page\.keyboard\.press\('ArrowRight'\)/)
  assert.match(h, /moved = chosen && focused && replaced/)
  assert.match(h, /if \(signatureD && !v8D\) \{/)
  assert.match(h, /const rows = v8D \? page\.locator\('\[data-testid="discover-panel-posts"\] \[data-testid="discover-row"\], \[data-testid="discover-sheet"\] \[role="group"\]'\) : signatureD \? page\.locator\('\[data-testid="discover-tabs"\], \[data-testid="discover-sheet"\] \[role="group"\]'\) : page\.getByTestId\('discover-row'\)/)
  assert.match(h, /const row = v8D \? page\.getByTestId\('discover-panel-posts'\)\.getByTestId\('discover-row'\)\.first\(\) : page\.getByTestId\('discover-row'\)\.nth\(1\)/)
  assert.match(h, /await page\.goto\(appUrl\('\/app\/discover\?tab=posts'\)\)\n\s*const discover = await both\('discover', gridReady\)/)
  assert.match(h, /problems\.push\(`the interest page is not the v8 design \(hero with the name, Follow and Share; Back; Top and New; the colour grid\): \$\{chosen\}/)
  assert.match(h, /if \(!ip \|\| !ip\.name \|\| !ip\.follow \|\| !ip\.share \|\| !ip\.back \|\| ip\.tabs\.join\('\|'\) !== 'Top\*\|New' \|\| \(!ip\.tiles && !ip\.empty\) \|\| \(vp === 'mobile' && !ip\.headerHidden\) \|\| ip\.videos\)/)
  assert.match(h, /ip\.tabs\.join\('\|'\) !== 'Top\*\|New'/)
  for (const shot of ['discover-search', 'interest']) assert.match(h, new RegExp(`await step\\(page, vp, 'V3', '${shot}'\\)`), `V3 captures ${shot}`)
  assert.match(h, /const posts = await visible\(page\.locator\(v8Topic \? '\[data-testid="v8-interest-grid"\] a\[data-testid="mosaic-tile"\]' : 'article\[data-testid="post"\]'\)\.filter\(\{ hasText: 'Kofi' \}\)\)/)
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
  // Files: steps/ and screens/ only. MW (SP-PRODUCT-007) also reads a video frame's pixels in memory: a screenshot with
  // no options writes no file, and it is the only other kind allowed.
  assert.equal((h.match(/\.screenshot\(\{ path:/g) ?? []).length, 2, 'steps/ and screens/ only')
  const inMemory = (h.match(/\.screenshot\(\)/g) ?? []).length
  assert.equal((h.match(/\.screenshot\(/g) ?? []).length, 2 + inMemory, 'every other screenshot is in memory (no options, no file)')
  assert.ok(inMemory <= 1, 'one in-memory pixel read (MW)')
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
  // The run leaves nothing of its own behind: A3 records nothing (the paid Support option is gone, SP-PRODUCT-007, and
  // it asserts that), and the mute is lifted, as the run's accounts.
  assert.match(h, /return noMenuSupport && noAmounts/)
  assert.match(h, /getByTestId\('support-button'\)\.count\(\)/)
  assert.doesNotMatch(h, /membership-confirm-button|recordSupportIntent/)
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
  assert.deepEqual(Object.keys(plan.checks), ['C1', 'E1', 'D1', 'E2', 'TC1', 'F1'])
  // Top comments (founder request, Dec 24): one or two shown, "View all N comments" naming the post's count, a 44px
  // target, and it opens the comments view in place of the preview.
  assert.match(h, /return items\.length >= 1 && items\.length <= 2 && label === wantLabel && !!ab && ab\.height >= 43\.5 && opened && hidden/)
  // Top comments are part of the premium redesign: TC1 is a skip, with its reason, while design_v3 is off.
  assert.match(h, /designV3 = !!f && f\.design_v3 === true/)
  assert.match(h, /check\('TC1', vp, page, async \(notes\) => \{\n\s*if \(!designV3\) return \['skip', 'design_v3 is off on Staging: /)
  assert.match(h, /if \(Array\.isArray\(ok\) && ok\[0\] === 'skip'\) record\(n, vp, 'skip', ok\[1\]\)/)
  assert.deepEqual(Object.keys(plan.steps), Object.keys(plan.checks))
  for (const n of Object.keys(plan.checks)) assert.match(h, new RegExp(`check\\('${n}', vp, page,`), `${n} is run`)
  for (const name of Object.values(plan.steps).flat()) assert.match(h, new RegExp(`step\\(page, vp, '${name}'\\)`), `${name} is captured`)
  assert.match(h, /const BF_SWITCHES = \['reactions', 'conversations', 'activity_centre', 'pilot_split'\]/)
  assert.match(h, /const problems = await ready\(page\)\n\s*record\('ready', vp, problems\.length \? 'fail' : 'pass'/)
  assert.match(h, /if \(problems\.length\) return false/)
  // E1, SP-PRODUCT-007H: with design_v2 the one bell keeps unread conversations until they are read, so the
  // conversation is read first; the count must still be gone.
  assert.match(h, /mergedBell = !!f && f\.design_v2 === true/)
  assert.match(h, /if \(mergedBell && listed\) \{/)
  assert.match(h, /return counted && Number\(count\.replace\(\/\\D\/g, ''\)\) >= 1 && listed && cleared/)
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

test('the sp005 real video picture in picture: one video reaction made through the app by the run\'s own members, played for real on Home', () => {
  const h = read(SP005_HOSTED)
  const sql = read('scripts/db/staging-acceptance-ux13-accounts.sql')
  // The run's own seeded members (no new account, no further secret), and the committed test clip (no new media file).
  assert.match(h, /const VIDEO_CREATOR = \{ email: 'acceptance-ux13-new-desktop@staging-acceptance\.invalid'/)
  assert.match(h, /const VIDEO_REACTOR = \{ email: 'acceptance-ux13-new-mobile@staging-acceptance\.invalid'/)
  assert.match(h, /const VIDEO_FIXTURE = path\.join\(__dirname, '\.\.', 'fixtures', 'video', 'h264-720p-3s\.mp4'\)/)
  assert.ok(existsSync(join(root, 'e2e/fixtures/video/h264-720p-3s.mp4')))
  assert.doesNotMatch(h, /process\.env\.(?!STAGING_URL|STAGING_VERCEL_BYPASS_SECRET|STAGING_ACCEPTANCE_PASSWORD|SP005_TIMEOUT_MS|RESULTS_DIR|SP005_CHAMPIONS_NOTICE)[A-Z_]+/)
  // Every text it writes says it is test data, as the removal check counts it.
  assert.match(h, /const TEST_DATA = '\(Staging acceptance test data, removed after each run\.\)'/)
  assert.match(h, /p_body: `Nia: [^`]*\$\{TEST_DATA\}`/)
  assert.match(h, /fill\(`Nia: my test video reaction \$\{TEST_DATA\}`\)/)
  // Made only while every switch it needs is on as the app reads it; never a switch changed. A failure while they are
  // on fails the run; a switch off is a SKIP with the reason, as before.
  assert.match(h, /const VIDEO_NEEDS = \['reactions', 'reaction_identity', \.\.\.VIDEO_SWITCHES\]/)
  assert.match(h, /const VIDEO_SWITCHES = \['take_v2', 'take_capture', 'take_sequencing', 'live_camera', 'video_posts', 'video_playback'\]/)
  assert.match(h, /state: 'not-possible', reason: `needed switch\(es\) off as the app reads them: /)
  assert.match(h, /videoReaction\.state === 'failed' \? 'fail' : 'skip'/)
  assert.match(h, /problems\.push\(`no video reaction on Home: the run could not make one/)
  assert.match(h, /problems\.push\(`the run's video reaction \(by \$\{VIDEO_REACTOR\.name\}, whom this member follows\) is not on Home`\)/)
  // The member's own session goes to the staging project's API host only, and the bypass header never does.
  assert.match(h, /const SUPABASE_HOST = 'kpudeppgokpjhvaqrprn\.supabase\.co'/)
  assert.match(h, /if \(url\.protocol === 'https:' && url\.host === SUPABASE_HOST\) \{\n\s*const h = request\.headers\(\)/)
  assert.match(h, /await ctx\.request\.post\(`https:\/\/\$\{SUPABASE_HOST\}\$\{p\}`/)
  assert.match(h, /if \(at\.origin !== new URL\(endpoint\)\.origin\) throw/)
  assert.doesNotMatch(h.slice(h.indexOf('async function memberCall('), h.indexOf('async function readPoints(')), /BYPASS_HEADER|SECRET/)
  // Fake camera and microphone for the reactor's browser only.
  assert.match(h, /chromium\.launch\(\{ args: \['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'\] \}\)/)
  // The checks: real playback, the lock and the handle drag, the scroll over the window, the 58vh cap, no points.
  assert.match(h, /problems\.push\('the reaction\\'s video in the floating window did not play \(its currentTime did not advance\)'\)/)
  assert.match(h, /problems\.push\('while playing the floating window is still locked'\)/)
  assert.match(h, /problems\.push\(`a drag on the move handle did not move the window/)
  assert.match(h, /problems\.push\(`a scroll starting on the floating window did not scroll the feed/)
  assert.match(h, /problems\.push\(`a touch on the floating window cannot scroll the feed \(touch-action/)
  assert.match(h, /problems\.push\('a scroll starting on the floating window swapped the two videos/)
  // Each step of making the reaction is named, logs the page as text when it fails, and waits on real readiness.
  for (const step of ['sign in as the creator', 'publish the original video', 'sign in as the reactor', 'the original is ready for a reaction',
    'open the original', 'press React', 'the reaction screen opens on Record', 'the recorder gets the (fake) camera ready',
    'the original plays in the recorder', 'recording starts with the original paused', 'recording ends and the preview opens', 'share the reaction']) {
    assert.ok(h.includes(`'${step}'`), `the step "${step}" is named`)
  }
  assert.match(h, /console\.log\(`VIDEO REACTION STEP FAILED: \$\{name\}\\n  waiting for: \$\{waitingFor\}/)
  assert.match(h, /throw new Error\(`step "\$\{name\}" failed waiting for \$\{waitingFor\}/)
  assert.match(h, /memberCall\(ctx, '\/rest\/v1\/rpc\/app_post_reactions', \{ p_posts: \[originalId\] \}\)/)
  assert.match(h, /memberCall\(ctx, '\/functions\/v1\/post-media\/video-links', \{ ids: \[originalId\] \}\)/)
  // The reaction screen's wrapper has no box of its own (the recorder is a portal on the body): attached, not visible.
  assert.match(h, /await flow\.waitFor\(\{ state: 'attached', timeout: TIMEOUT \* 1\.5 \}\)/)
  assert.match(h, /problems\.push\(`scrolling over the window stopped playback/)
  assert.match(h, /problems\.push\(`the media frame is \$\{cap\.h\}px high, over its cap of/)
  assert.match(h, /limit: Math\.max\(180, Math\.min\(0\.58 \* vh, vh - 290\)\)/)
  assert.match(read('src/index.css'), /--reaction-media-max-h: max\(180px, min\(58vh, calc\(100vh - 290px/)
  assert.match(h, /problems\.push\(`simply scrolling past the video generated points: /)
  assert.match(h, /\/\^app_video_session_\(start\|report\)\$\/\.test\(c\) \|\| c === 'app_mark_viewed:played'/)
  assert.match(h, /problems\.push\('after a pause the floating window is not locked again/)
  assert.match(h, /record\('video-reaction-points', 'all', ok \? 'pass' : 'fail'/)
  // It is on the UI screens, so at 320, 360, 390 and 430 in light and dark.
  const plan = JSON.parse(execFileSync(process.execPath, [join(root, SP005_HOSTED), '--list'], { cwd: root, env: { PATH: process.env.PATH }, encoding: 'utf8' }))
  assert.ok(plan.uiScreens.includes('reaction-pip'))
  assert.deepEqual([...Object.keys(plan.widths), ...Object.keys(plan.uiWidths)].sort(), ['320', '360', '390', '430'])
  // The seed: each established member follows Nia Mobile, sp005 only, through the member's own function.
  assert.match(sql, /if current_setting\('sa\.purpose'\) = 'sp005' then\n\s*-- SP-PRODUCT-005 real video picture in picture[\s\S]*?select u\.id into p from auth\.users u where u\.email = 'acceptance-ux13-new-mobile@staging-acceptance\.invalid';[\s\S]*?perform pg_temp\.sa_get\(m, pg_catalog\.format\('select public\.app_follow\(%L, %L\)', p, 'search'\)\);/)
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
    'activity-conversation', 'my-split', 'my-split-qualification', 'my-split-connections', 'my-split-earn', 'my-split-preview-new',
    'my-split-preview-progressing', 'my-split-preview-established', 'guide', 'champions', 'champions-creators',
    'champions-supporters', 'permanence-setting', 'reaction-original-state'])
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
  // SP-PRODUCT-005 UI corrections: the UI screens also at 320 and 430 (the full plan stays at 360 and 390), on the
  // run's existing accounts (no new account, no further secret).
  assert.deepEqual(plan.uiWidths['320'], { viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  assert.deepEqual(plan.uiWidths['430'], { viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  assert.deepEqual(Object.keys(plan.uiWidths), ['320', '430'])
  assert.deepEqual(plan.uiScreens, ['reaction-card', 'reaction-pip', 'my-split', 'my-split-earn', 'my-split-connections', 'my-split-preview-new',
    'my-split-preview-progressing', 'my-split-preview-established'])
  for (const area of plan.uiScreens) assert.ok(plan.screens[area], `${area} is a planned screen`)
  for (const area of ['my-split-earn', 'my-split-preview-new', 'my-split-preview-progressing', 'my-split-preview-established']) assert.equal(plan.screens[area].switch, 'split_journey')
  assert.match(h, /ACCOUNT\[320\] = ACCOUNT\[360\]\nACCOUNT\[430\] = ACCOUNT\[390\]/)
  assert.match(h, /if \(uiOnly && !UI_SCREENS\.includes\(area\)\) return\n/)
  // Every UI screen gets the checks that hold at every width (overflow), and its own: REACTION and 50/50 apart, the
  // media above the bottom navigation and the window locked before playback, the cards, the preview banner.
  assert.match(h, /if \(!skip && UI_SCREENS\.includes\(area\)\) await uiChecks\(page, w, notes, problems\)/)
  assert.match(h, /problems\.push\('the REACTION identifier and the 50\/50 indicator overlap'\)/)
  assert.match(h, /problems\.push\(`the reaction media runs under the bottom navigation/)
  assert.match(h, /problems\.push\('before playback the floating window is not locked \(or a move handle shows\)'\)/)
  assert.match(h, /problems\.push\('the Invite card does not say 10 CP per qualified referral'\)/)
  assert.match(h, /problems\.push\('the revised engine is not in force but Earn more points names a multiplier'\)/)
  assert.match(h, /const PREVIEW_BANNER = 'Preview with sample data\. Not your points\. Simulated, no cash value\.'/)
  assert.match(read('src/app/splitPreview.tsx'), /export const PREVIEW_BANNER = 'Preview with sample data\. Not your points\. Simulated, no cash value\.'/)
  assert.match(h, /page\.goto\(appUrl\(`\/app\/split\?preview=\$\{example\}`\)\)/)
  // Nothing is played, dragged or moved on Staging but the run's own video reaction, in pipPlayback alone (the real video
  // picture in picture test below), which runs only on that reaction with reaction_identity on.
  const pipFn = h.slice(h.indexOf('async function pipPlayback('), h.indexOf('\n}\n', h.indexOf('async function pipPlayback(')))
  assert.ok(pipFn.length > 1000, 'pipPlayback is there')
  assert.doesNotMatch(h.replace(pipFn, ''), /reaction-play'\)\.(click|tap)|reaction-move'\)\.(click|tap|dragTo)|dispatchTouchEvent|mouse\.(down|move)/)
  assert.equal((h.match(/await pipPlayback\(/g) ?? []).length, 1)
  assert.match(h, /if \(created && sw\.reaction_identity\) \{\n\s*await pipPlayback\(page, ctx, immersive, w, theme, notes, problems\)/)
  // The plan: 21 screens at two widths in two themes, and the 8 UI screens at two more widths: 84 + 32 = 116 screenshots.
  assert.equal(plan.files.length, 2 * 2 * Object.keys(plan.screens).length + 2 * 2 * plan.uiScreens.length)
  assert.equal(plan.files.length, 116)
  assert.equal(plan.planned, 116)
  assert.equal(new Set(plan.files).size, plan.files.length, 'no file name twice')
  assert.ok(plan.files.includes('my-split-preview-established-320-dark-{before|after}.png'))
  assert.ok(plan.files.includes('reaction-pip-430-light-{before|after}.png'))
  assert.ok(!plan.files.includes('champions-320-light-{before|after}.png'))
  assert.match(h, /const PLANNED_SCREENSHOTS = Object\.keys\(WIDTHS\)\.length \* THEMES\.length \* Object\.keys\(SCREENS\)\.length \+\n\s*Object\.keys\(UI_WIDTHS\)\.length \* THEMES\.length \* UI_SCREENS\.length/)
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
  // SP-PRODUCT-007H: Activity's filter is exactly All (and Conversations while conversations is on).
  assert.match(h, /if \(!sw\.activity_feed\) record\('activity-filters', vp, 'skip'/)
  // v8 (design_v3): New posts after All exactly when the app's own app_activity_new_posts read answered (a page), never
  // when it answered null or failed; Conversations while conversations is on.
  assert.match(h, /newPostsRead = answerOf\(page, 'app_activity_new_posts', \(j\) => \(j && typeof j === 'object' && Array\.isArray\(j\.items\) \? 'answered' : j === null \? 'null' : 'unreadable'\)\)\n\s*await page\.goto\(appUrl\('\/app\/activity'\)\)/)
  assert.match(h, /const want = \['All', \.\.\.\(posts === 'answered' \? \['New posts'\] : \[\]\), \.\.\.\(sw\.conversations \? \['Conversations'\] : \[\]\)\]/)
  assert.match(h, /const exact = labels\.length === want\.length && want\.every\(\(w, i\) => labels\[i\] === w\)/)
  assert.match(h, /const exact = labels\.length === want\.length && want\.every\(\(w, i\) => labels\[i\] === w\)/)
  assert.match(h, /record\('activity-filters', vp, exact \? 'pass' : 'fail'/)
  assert.match(h, /problems\.push\('a conversation row has no title'\)/)
  // SP-PRODUCT-007G: the My Split snapshot, gated on design_v2: no repeated balance, the header's goal and bar,
  // "N more" only when it multiplies out and never with live_points on.
  assert.match(h, /if \(!sw\.design_v2\) record\('my-split-snapshot', vp, 'skip'/)
  assert.match(h, /if \(headerBalance && repeated\) problems\.push/)
  assert.match(h, /if \(barPct !== null && ring !== null && Number\(ring\) !== barPct\) problems\.push/)
  assert.match(h, /each \* views !== total\) problems\.push/)
  assert.match(h, /if \(sw\.live_points\) problems\.push\('"N more qualified views" shows while live_points is on/)
  assert.match(h, /record\('my-split-snapshot', vp, problems\.length \? 'fail' : 'pass'/)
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
  // My Split restructure (design_v3): only while the app marks the root design_v3, each section is read after its row
  // of More is opened (the snapshot and the goal in the milestone row, Today's breakdown in its own, Your Clique for the
  // screenshot) and Earn more points as How you earn's rows, every sheet opened in turn; the assertions are the same.
  assert.match(h, /const designV3 = \(page\) => page\.evaluate\(\(\) => document\.documentElement\.getAttribute\('data-design-v3'\) === 'on'\)/)
  assert.match(h, /async function openSplitMore\(page, key\) \{/)
  assert.match(h, /if \(v3\) await openSplitMore\(page, 'connection'\)\n\s*const snap = page\.getByTestId\('split-snapshot'\)\.first\(\)/)
  assert.match(h, /const todayZone = v3 \? \(\(await openSplitMore\(page, 'today'\)\) \?\? /)
  assert.match(h, /await openGoal\(notes\)\n\s*await splitRevised\(notes, problems\)/)
  assert.match(h, /await openGoal\(notes\)\n\s*const r = await splitRevised\(notes, problems\)/)
  assert.match(h, /const earn = page\.getByTestId\(v3 \? 'v3-split-earn-list' : 'split-earn-more'\)\.first\(\)/)
  assert.match(h, /problems\.push\(`the \$\{keys\[i\]\} row does not open its card`\)/)
  for (const fail of ["split_journey is on but My Split shows no Earn more points section", "the Invite card does not say 10 CP per qualified referral", "Earn more points names money", "design_v2 is on but My Split shows no snapshot"]) {
    assert.ok(h.includes(`problems.push('${fail}')`), `kept: ${fail}`)
  }
  assert.match(h, /for \(const k of \['connect', 'engage', 'invite'\]\) if \(!keys\.includes\(k\)\) problems\.push/)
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
  // screens/ (a screen, or the same screen when its check threw), and pip-real/ (the real video playback states).
  assert.equal((h.match(/\.screenshot\(/g) ?? []).length, 3)
  assert.equal((h.match(/\.screenshot\(\{ path: path\.join\(SHOT_DIR, file\)/g) ?? []).length, 2)
  assert.match(h, /page\.screenshot\(\{ path: path\.join\(PIP_DIR, `pip-real-\$\{w\}-\$\{theme\}-\$\{state\}\.png`\)/)
  assert.match(h, /const PIP_DIR = path\.join\(OUT, 'pip-real'\)/)
  assert.doesNotMatch(h, /recordHar|recordVideo|storageState\(/)
  // It follows, likes, reposts and comments nothing; the one thing it publishes is the run's own video reaction (its
  // original and the reaction, as the run's new members; the test above).
  assert.doesNotMatch(h, /name: \/\^\(Publish\|Post\)\$\/|comment-reply|add-take'\)\.click|repost-action'\)\.click|like-action'\)\.click/)
  assert.match(h, /process\.exit\(failed \? 1 : 0\)/)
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
    assert.deepEqual(listed, ['scripts/db/staging-acceptance/sp-act-001.sql', 'scripts/db/staging-acceptance/referral-auto-confirm.sql', 'scripts/db/staging-acceptance/sp-product-003-bf.sql', 'scripts/db/staging-acceptance/sp007-visual-first.sql'])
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
  for (const f of ['scripts/db/staging-acceptance/sp-act-001.sql', 'scripts/db/staging-acceptance/referral-auto-confirm.sql', 'scripts/db/staging-acceptance/sp-product-003-bf.sql', 'scripts/db/staging-acceptance/sp007-visual-first.sql', ACCOUNTS, UX13_ACCOUNTS]) {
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

test('v8 Profile + Create (design_v3, bucket profile-create): the hosted suites check the new profile and Create, and still read the old markup', () => {
  const ux = read(UX13_HOSTED)
  // Your own profile: the name in capitals, the three number tiles and Member since as a month and year.
  assert.match(ux, /problems\.push\('your own v8 profile is missing the name in capitals or the Posts, Reactions and In your Clique tiles'\)/)
  assert.match(ux, /problems\.push\(`Member since is not a month and year: \$\{own\.since\}`\)/)
  assert.match(ux, /el\.querySelector\('\[data-testid="profile-username"\]'\)\?\.textContent \|\| el\.querySelector\('\[data-testid="profile-identity"\] p'\)\?\.textContent/)
  // Someone else's: Support in the new look (either class), the cover band, the number tiles (v8.2: the counts live there,
  // never a Clique tile), plain tabs (Posts, and Stories where a post has one), Add to Clique in words.
  assert.match(ux, /b\.classList\.contains\('sp3-support-btn'\) \|\| b\.classList\.contains\('v8p-support'\)/)
  assert.match(ux, /problems\.push\('someone else’s v8 profile has no cover band or not the Posts \(and Reactions\) number tiles'\)/)
  assert.match(ux, /if \(names\[0\] !== 'Posts' \|\| names\.some\(\(t\) => !\['Posts', 'Stories'\]\.includes\(t\)\)\) problems\.push/)
  // v8.2, your own: the Clique once (its tile, not also the Your Clique button); tabs Posts, Stories and Saved, no counts.
  assert.match(ux, /problems\.push\('your own v8 profile shows your Clique twice \(the tile and the Your Clique button\)'\)/)
  assert.match(ux, /const allowed = own\.v8 \? \['Posts\|Saved', 'Posts\|Stories\|Saved'\] : \['Posts\|Reactions\|Saved', 'Posts\|Saved'\]/)
  assert.match(ux, /problems\.push\('someone else’s v8 profile does not say Add to Clique in words'\)/)
  // Create: the colour tiles' names and short lines; the review layer named New post under v8, Review before it.
  assert.match(ux, /problems\.push\('a v8 Create tile is missing its short line'\)/)
  assert.match(ux, /page\.getByRole\('dialog', \{ name: v8Review \? 'New post' : 'Review', exact: true \}\)/)
  const sp005 = read(SP005_HOSTED)
  // v8.2: a v8 visitor's tabs carry no counts and are Posts (and Stories); the classic profile keeps Posts and Reactions.
  assert.match(sp005, /problems\.push\(`v8 visitor tabs carry counts \(\$\{shownNames\.join\(', '\)\}\); the tiles say them`\)/)
  assert.match(sp005, /problems\.push\(`v8 visitor tabs are \$\{shownNames\.join\(', '\)\}, not Posts \(and Stories\)`\)/)
  assert.match(sp005, /else if \(shownNames\[0\] !== 'Posts' \|\| shownNames\.some\(\(n\) => !\['Posts', 'Reactions'\]\.includes\(n\)\)\) problems\.push/)
  const act = read(HOSTED)
  assert.match(act, /page\.getByTestId\('composer-publish'\)\.first\(\)\n\s*: page\.getByRole\('button', \{ name: 'Publish', exact: true \}\)/)
  assert.match(act, /cpage\.getByTestId\('review-layer'\)\.getByTestId\('composer-publish'\) : cpage\.getByRole\('button', \{ name: 'Publish', exact: true \}\)/)
})

test('v8 acceptance fixes (Dec 25): the hosted checks read the v8 markup for the same facts, and FA-05 is left as it was', () => {
  const ux = read(UX13_HOSTED)
  const sp005 = read(SP005_HOSTED)
  // V3, My Split below the ring: a former mint panel must be the page's own card colour (--sp3-card as resolved, v8's
  // surface since the foundation), never the mint itself; cobalt slabs as before.
  assert.match(ux, /probe\.style\.background = 'var\(--sp3-card\)'/)
  assert.match(ux, /probe\.style\.background = 'var\(--color-sp-secondary-tint\)'/)
  assert.match(ux, /const allowed = card === mintTone \? \['rgba\(0, 0, 0, 0\)'\] : \[card, 'rgba\(0, 0, 0, 0\)'\]/)
  assert.match(ux, /if \(!lower \|\| lower\.mint \|\| lower\.slabs\) problems\.push\('My Split below the ring is not the redesign \(mint panels or a cobalt slab\)'\)/)
  assert.doesNotMatch(ux, /'rgb\(246, 246, 244\)', 'rgb\(19, 32, 74\)'/)
  // FA under the v8 Profile: Creator Insights is the Profile's header chart, Settings its Settings row; the rest as before.
  assert.match(ux, /const chart = header\.getByTestId\('header-insights'\)\n\s*insights = \(await chart\.isVisible\(\)\) && \(await chart\.getAttribute\('href'\)\) === '\/app\/insights'/)
  assert.match(ux, /settings = \(await row\.isVisible\(\)\) && \(await row\.getAttribute\('href'\)\) === '\/app\/settings'/)
  assert.match(ux, /headerOk = moved\.length === 0 && insights && settings && fits && atTop/)
  // J7: the v8 Create tiles' names from their bold line, Text from the Text post link; the same rule on what is offered.
  assert.match(ux, /const v8Modes = \(await page\.getByTestId\('create-modes-v8'\)\.count\(\)\) > 0/)
  assert.match(ux, /const create = offered\[0\] === 'Library' && textRight && offered\.every\(\(t\) => \['Library', 'Photo', 'Video', 'Text'\]\.includes\(t\)\)/)
  // The posted caption on the v8 post page: the heading's own text (CSS capitals), visible.
  assert.match(ux, /return \(await el\.isVisible\(\)\) \? flat\(\(await el\.textContent\(\)\) \|\| ''\) : ''/)
  assert.match(ux, /const caption = \(await captionEl\.count\(\)\) > 0 && \(await captionText\(captionEl\.first\(\)\)\)\.includes\(text\)/)
  // FA-05 applies to the post page under design_v3 (founder decision, Dec 25 2026, "Hybrid"): the media-before-caption
  // checks on the post page are unchanged (J7, VIDEO) and must pass against the media-first v8 post page.
  assert.match(ux, /order = !!\(ph && cap && ph\.y \+ ph\.height <= cap\.y \+ 1\)/)
  assert.match(ux, /return !!\(v && c && b && v\.y \+ v\.height <= c\.y \+ 1 && c\.y \+ c\.height <= b\.y \+ 1\)/)
  assert.match(ux, /above2 = !!\(v2 && b2 && v2\.y \+ v2\.height <= b2\.y \+ 1\)/)
  // MW: the v8 post page's hero video frame is measured (and photographed) as a video frame.
  assert.equal((ux.match(/\[data-testid="v8-post-hero"\] \[data-testid="post-video"\] > \[data-ratio\]/g) || []).length, 3)
  assert.match(ux, /if \(Math\.abs\(m\.width - m\.col\) > 1\) problems\.push/)
  // J1: what the topic page shows when the v8 grid is missing (diagnostics; the pass rule is unchanged).
  assert.match(ux, /return posts && near\(y1, y0\) && near\(x1, x0\) && topicsOn/)
  // sp005: React on the v8 post page is the React pill, then Record in its sheet.
  assert.match(sp005, /post\.locator\('\[data-testid="react-icon"\], \[data-testid="add-take"\], \[data-testid="v8-react"\]'\)\.first\(\)/)
  assert.match(sp005, /const record = sheet\.getByTestId\('v8-react-record'\)/)
  // sp005: the prototype leads every way to support; only the v8 head (portrait and @handle, no controls) comes before it.
  assert.match(sp005, /first: \(head \? kids\[1\] : kids\[0\]\) === el/)
  assert.match(sp005, /if \(!l\.first\) problems\.push\('the Staging prototype does not lead the design_v3 Support sheet'\)/)
})

test('FA-05 under design_v3 applies to the post page (founder decision, Dec 25 2026, "Hybrid"); the feed keeps the approved v8 look', () => {
  const ux = read(UX13_HOSTED)
  const bf = read(PKGBF_HOSTED)
  // Written down where the checks are.
  assert.match(ux, /Under\n\s*\/\/ design_v3, FA-05 applies to the post page \(founder decision, Dec 25 2026, "Hybrid"\): the media fully first, the\n\s*\/\/ caption below its bottom edge with no overlap/)
  assert.match(ux, /\/\/ FA-05 under design_v3 applies to the post page \(founder decision, Dec 25 2026, "Hybrid"; checked by VIDEO, J7 and/)
  // The post page: the media's bottom at or above the caption's top, the caption above the bar (VIDEO), the photo above
  // the caption (J7), the run-time video above its caption (J7); unchanged, never loosened.
  assert.match(ux, /return !!\(v && c && b && v\.y \+ v\.height <= c\.y \+ 1 && c\.y \+ c\.height <= b\.y \+ 1\)/)
  assert.match(ux, /return shown && onPage && onProfile/)
  assert.match(ux, /order = !!\(ph && cap && ph\.y \+ ph\.height <= cap\.y \+ 1\)/)
  assert.match(ux, /above2 = !!\(v2 && b2 && v2\.y \+ v2\.height <= b2\.y \+ 1\)/)
  // MW: the post page's video fills the page's width (its frame is the column's width) and fills its frame (cover).
  assert.match(ux, /if \(Math\.abs\(m\.width - m\.col\) > 1\) problems\.push/)
  assert.match(ux, /else if \(m\.kind === 'video' && m\.fit !== 'cover'\) problems\.push/)
  // The feed: FA5 keeps the v8 rule (a v8 card's caption on its colour block; the counts pill below the picture).
  assert.match(ux, /!!a\.querySelector\('\[data-testid="v8-block"\]'\)\?\.contains\(c\)/)
  assert.match(ux, /if \(b && mr\.bottom > b\.getBoundingClientRect\(\)\.top \+ 1\) out\.bad\+\+/)
  // bf C1 is unchanged: it taps React on Grace's Home card, and the v8 Home card's white React pill keeps add-take
  // (reaction_identity off) and the link to the take composer (take_v2 off), as before v8 (HomeCard.tsx V8HomeReact).
  assert.match(bf, /const offered = await visible\(post\.getByTestId\('add-take'\)\)/)
  assert.match(bf, /await post\.getByTestId\('add-take'\)\.click\(\)\n\s*await page\.waitForURL\(\/\\\/app\\\/new\\\?take=\/\)/)
  const card = read('src/app/v8/HomeCard.tsx')
  assert.match(card, /const testId = identityOn \? 'react-icon' : 'add-take'/)
  assert.match(card, /if \(f\?\.takeV2 !== true\)\n\s*return \(\n\s*<Link to=\{takePath\(post\.id\)\}/)
})

test('v8 V3 waits for the interest page Follow and the own profile number tiles, which load from their own reads, and still requires them', () => {
  const ux = readFileSync(new URL('../e2e/hosted/sp-ux-002-v13.hosted.cjs', import.meta.url), 'utf8')
  assert.match(ux, /locator\('\[data-testid="v8-topic-hero"\] \[data-testid="topic-interest"\]'\)\.waitFor\(\{ timeout: TIMEOUT \}\)/)
  assert.match(ux, /for \(const id of \['v8-stat-posts', 'v8-stat-reactions', 'v8-stat-clique'\]\)/)
  // The pass rules are unchanged: Follow and all three tiles are still required.
  assert.match(ux, /if \(!ip \|\| !ip\.name \|\| !ip\.follow \|\| !ip\.share/)
  assert.match(ux, /if \(!own\.caps \|\| !own\.tiles\) problems\.push/)
})

test('v8.2 My Split: the hosted J9 opens Community Champions from My Split’s own Champions view under design_v3, else as before', () => {
  const ux = read(UX13_HOSTED)
  assert.match(ux, /const open = viewsOn \? page\.getByTestId\('split-view-tab-champions'\) : \(await journeyOn\.count\(\)\) > 0 \? page\.getByTestId\('split-alongside-link'\) : page\.getByTestId\('split-champions-entry'\)/)
  assert.match(ux, /await page\.waitForURL\(viewsOn \? \/\\\/app\\\/split\\\?view=champions\$\/ : \/\\\/app\\\/split\\\/champions\$\/\)/)
})
