// Structure tests for the member Production database workflows
// (deploy-db-members-production.yml and members-activate-member-access.yml).
// Each rule is a function over the workflow text, so every rule is also shown
// to catch a deliberate break of the real file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const DEPLOY = '.github/workflows/deploy-db-members-production.yml'
const ACTIVATE = '.github/workflows/members-activate-member-access.yml'
const OWNER_IF = "    if: github.ref == 'refs/heads/main' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner"
const read = (p) => readFileSync(p, 'utf8')
const noComments = (t) => t.replace(/^\s*#.*$/gm, '')

function jobsOf(text) {
  const body = text.slice(text.search(/^jobs:$/m))
  const starts = [...body.matchAll(/^ {2}([A-Za-z0-9_-]+):$/gm)]
  return starts.map((m, i) => ({ name: m[1], text: body.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : undefined) }))
}
function stepsOf(jobText) {
  const starts = [...jobText.matchAll(/^ {6}- (?:name|uses): ?(.*)$/gm)]
  return starts.map((m, i) => ({ title: m[1], text: jobText.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : undefined) }))
}

// Every rule, as [name, check(text, file) -> problem string or null].
const RULES = [
  ['started by hand only', (t) => (/^on:\n {2}workflow_dispatch:$/m.test(t) && !/^ {2}(push|pull_request|pull_request_target|schedule|workflow_run|repository_dispatch|workflow_call):/m.test(t) ? null : 'not workflow_dispatch only')],
  ['every job: main only, started and re-run by the owner only', (t) => {
    const jobs = jobsOf(t)
    return jobs.length === 3 && jobs.every((j) => j.text.split('\n').includes(OWNER_IF)) ? null : 'a job lacks the owner-only condition'
  }],
  ['only read permission', (t) => (/^permissions:\n {2}contents: read\n\n/m.test(t) && (t.match(/permissions:/g) ?? []).length === 1 ? null : 'permissions widened')],
  ['its own queue, never cancelled', (t) => (/^concurrency:\n {2}group: deploy-database-members-production\n {2}cancel-in-progress: false$/m.test(t) ? null : 'wrong concurrency group')],
  ['the reviewed commit is required and must equal the run commit', (t) => (
    /expected_commit:\n(?: {8}.*\n)*? {8}required: true/.test(t)
    && t.includes('EXPECTED_COMMIT: ${{ inputs.expected_commit }}') && t.includes('RUN_COMMIT: ${{ github.sha }}')
    && t.includes('[ "$EXPECTED_COMMIT" = "$RUN_COMMIT" ] ||') && t.includes('^[0-9a-f]{40}$') ? null : 'commit pin missing')],
  ['only the members-production environment, on exactly one job', (t) => {
    const envs = [...t.matchAll(/^ {4}environment: (.+)$/gm)].map((m) => m[1])
    return envs.length === 1 && envs[0] === 'members-production' ? null : `environments: ${envs.join(', ')}`
  }],
  ['only member Production secrets and variable', (t) => {
    const secrets = new Set([...t.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))
    const vars = new Set([...t.matchAll(/vars\.([A-Z0-9_]+)/g)].map((m) => m[1]))
    const allowed = new Set(['MEMBERS_PRODUCTION_DATABASE_URL', 'MEMBERS_DB_IDENTITY_MARKER', 'MEMBERS_FOUNDER_ACCOUNT_ID'])
    const bad = [...secrets].filter((s) => !allowed.has(s)).concat([...vars].filter((v) => v !== 'MEMBERS_PROJECT_REF'))
    return bad.length ? `other secrets or variables: ${bad.join(', ')}` : null
  }],
  ['never names staging, the waitlist project, or their checks', (t) => (
    /kpudeppgokpjhvaqrprn|hmrliwoychnqrbbydorg|STAGING_|(^|[^A-Z_])PRODUCTION_DATABASE_URL|WAITLIST_ADMIN|verify-(staging|production)-target|staging-(activate|verify)|deploy-database-(staging|production)\b/m.test(noComments(t)) ? 'names staging or the waitlist project' : null)],
  ['the first job has no environment and refuses member secrets stored outside it', (t) => {
    const first = jobsOf(t)[0]
    return first.name === 'secret-scope' && !/environment:/.test(first.text)
      && first.text.includes('OUTSIDE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}')
      && first.text.includes('OUTSIDE_MARKER: ${{ secrets.MEMBERS_DB_IDENTITY_MARKER }}')
      && first.text.includes('OUTSIDE_FOUNDER: ${{ secrets.MEMBERS_FOUNDER_ACCOUNT_ID }}')
      && first.text.includes('if [ -n "$OUTSIDE_URL$OUTSIDE_MARKER$OUTSIDE_FOUNDER" ]; then') ? null : 'secret scope check missing'
  }],
  ['the database job needs the throwaway verification, which runs the member sequence test', (t) => {
    const [, verify, db] = jobsOf(t)
    return /needs: secret-scope/.test(verify.text) && verify.text.includes('run: scripts/db/members-workflow-test.sh')
      && verify.text.includes('run: scripts/db/test.sh') && new RegExp(`needs: ${verify.name}\\b`).test(db.text) ? null : 'verification chain broken'
  }],
  ['verify-full TLS on the database job', (t) => {
    const db = jobsOf(t)[2]
    return db.text.includes("      PGSSLMODE: verify-full\n      PGSSLROOTCERT: ${{ github.workspace }}/config/certs/supabase-root-2021-ca.crt\n      REQUIRE_VERIFY_FULL: '1'") ? null : 'verify-full missing'
  }],
  ['target check, then the identity marker, before anything else touches the database', (t) => {
    const steps = stepsOf(jobsOf(t)[2].text)
    const target = steps.findIndex((s) => s.text.includes('run: scripts/db/verify-members-target.sh'))
    const identity = steps.findIndex((s) => s.text.includes('run: scripts/db/verify-members-identity.sh'))
    if (target !== 1 || identity !== 2) return `target at ${target}, identity at ${identity} (expected 1 and 2, after checkout)`
    if (!/^ {6}- uses: actions\/checkout@v4/.test(steps[0].text)) return 'checkout is not first'
    for (const s of steps.slice(0, 3)) if (/^ {8}if:/m.test(s.text) || /continue-on-error/.test(s.text)) return 'a verification step is conditional'
    const id = steps[identity].text
    if (!id.includes('MEMBERS_DB_IDENTITY_MARKER: ${{ secrets.MEMBERS_DB_IDENTITY_MARKER }}')) return 'identity step lacks the marker secret'
    for (const s of steps.slice(0, identity)) if (/\bpsql\b|supabase |members-(pending|run|lock|activate)/.test(s.text.replace(/^\s*#.*$/gm, ''))) return 'something connects before the identity check'
    const marker = steps.filter((s) => s.text.includes('MEMBERS_DB_IDENTITY_MARKER'))
    if (marker.length !== 1) return 'the marker secret reaches more than the identity step'
    return null
  }],
  ['no step continues on error', (t) => (/continue-on-error/.test(noComments(t)) ? 'continue-on-error present' : null)],
]
const DEPLOY_RULES = [
  ['check is the default mode', (t) => (/mode:\n(?: {8}.*\n)*? {8}default: check\n/.test(t) ? null : 'check is not the default')],
  ['each apply mode needs its phrase and the backup confirmation', (t) => (
    t.includes('[ "$PHRASE" = "APPLY MEMBER PRODUCTION FOUNDATION" ]') && t.includes('[ "$PHRASE" = "APPLY TO MEMBER PRODUCTION" ]')
    && t.includes('[ "$BACKUP" = "true" ]') ? null : 'phrase or backup check missing')],
  ['db push runs only in the plan and apply modes, from the prepared member folder', (t) => {
    const pushes = [...t.matchAll(/^ {6}- name: (.*)\n((?: {8}.*\n)*?) {8}run: supabase --workdir "\$RUNNER_TEMP\/members" db push --db-url "\$MEMBERS_PRODUCTION_DATABASE_URL" (--dry-run|--yes)$/gm)]
    const all = (noComments(t).match(/db push/g) ?? []).length
    const wet = pushes.filter((m) => m[3] === '--yes')
    if (pushes.length !== 3 || all !== 3) return `db push count ${all}`
    if (!wet.every((m) => /if: inputs\.mode == 'apply(-foundation)?'\n/.test(m[2]))) return 'a real push is not limited to an apply mode'
    if (!/if: \(inputs\.mode == 'plan' \|\| inputs\.mode == 'apply-foundation' \|\| inputs\.mode == 'apply'\)/.test(pushes.find((m) => m[3] === '--dry-run')[2])) return 'dry run not limited'
    return null
  }],
  ['the foundation set only for a new project; apply only after activation', (t) => (
    t.includes('members-subset.sh prepare "$RUNNER_TEMP/members" foundation') && t.includes('apply-foundation) [ "$state" = empty ]')
    && t.includes('apply) [ "$state" = activated ]') ? null : 'state gating missing')],
  ['the waitlist logins are locked in apply-foundation, after the push', (t) => {
    const push = t.indexOf('- name: Apply the foundation migrations')
    const lock = t.indexOf('-f scripts/db/members-lock-waitlist-roles.sql')
    return push > 0 && lock > push && /Lock the waitlist logins[^\n]*\n {8}if: inputs\.mode == 'apply-foundation'\n/.test(t) ? null : 'lock missing or misplaced'
  }],
  ['the checks always run, and apply requires all of them', (t) => (
    t.includes('if [ "$MODE" = apply ]; then scripts/db/members-run-checks.sh --require-all; else scripts/db/members-run-checks.sh; fi')
    && !/- name: Member Production checks[^\n]*\n {8}if:/.test(t) ? null : 'checks conditional or incomplete')],
]
const ACTIVATE_RULES = [
  ['rehearse is the default mode', (t) => (/mode:\n(?: {8}.*\n)*? {8}default: rehearse\n/.test(t) ? null : 'rehearse is not the default')],
  ['activate needs its own phrase', (t) => (t.includes('activate) [ "$PHRASE" = "ACTIVATE MEMBER PRODUCTION ACCESS" ]') ? null : 'phrase missing')],
  ['never pushes migrations; runs the member activation SQL once', (t) => (
    !/db push/.test(noComments(t)) && (t.match(/-f scripts\/db\/members-activate-member-access\.sql/g) ?? []).length === 1 ? null : 'push or activation count wrong')],
  ['the founder id only through the environment, never on a command line', (t) => (
    !/-v [a-z_]+="?\$MEMBERS_FOUNDER_ACCOUNT_ID/.test(t) && !/echo[^\n]*\$MEMBERS_FOUNDER_ACCOUNT_ID/.test(t) ? null : 'founder id exposed')],
  ['after the commit, only read-only sessions', (t) => {
    const after = t.slice(t.indexOf('# Read only from here on.'))
    const steps = [...after.matchAll(/^ {6}- name:/gm)].length
    return steps === 3 && (after.match(/PGOPTIONS: '-c default_transaction_read_only=on'/g) ?? []).length === 3 ? null : 'a later step is not read only'
  }],
]

for (const [file, extra] of [[DEPLOY, DEPLOY_RULES], [ACTIVATE, ACTIVATE_RULES]]) {
  for (const [name, rule] of [...RULES, ...extra]) {
    test(`${file}: ${name}`, () => assert.equal(rule(read(file), file), null))
  }
}

// Deliberate breaks of the real files: each must be caught by its rule.
const BREAKS = [
  [DEPLOY, 'every job: main only, started and re-run by the owner only', (t) => t.replace(` && github.triggering_actor == github.repository_owner\n    runs-on: ubuntu-latest\n    timeout-minutes: 20`, `\n    runs-on: ubuntu-latest\n    timeout-minutes: 20`)],
  [DEPLOY, 'started by hand only', (t) => t.replace('on:\n  workflow_dispatch:', 'on:\n  push:\n  workflow_dispatch:')],
  [DEPLOY, 'the reviewed commit is required and must equal the run commit', (t) => t.replace('[ "$EXPECTED_COMMIT" = "$RUN_COMMIT" ] ||', 'true ||')],
  [DEPLOY, 'only the members-production environment, on exactly one job', (t) => t.replace('environment: members-production', 'environment: production')],
  [DEPLOY, 'only member Production secrets and variable', (t) => t.replace('${{ secrets.MEMBERS_DB_IDENTITY_MARKER }}\n          PGCONNECT', '${{ secrets.STAGING_DATABASE_URL }}\n          PGCONNECT')],
  [DEPLOY, 'never names staging, the waitlist project, or their checks', (t) => t.replace('run: scripts/db/verify-members-target.sh', 'run: scripts/db/verify-production-target.sh')],
  [DEPLOY, 'target check, then the identity marker, before anything else touches the database', (t) => t.replace(/ {6}- name: Verify the database identity marker[\s\S]*?run: scripts\/db\/verify-members-identity\.sh\n\n/, '')],
  [DEPLOY, 'target check, then the identity marker, before anything else touches the database', (t) => t.replace('        run: scripts/db/verify-members-identity.sh', "        if: inputs.mode != 'check'\n        run: scripts/db/verify-members-identity.sh")],
  [DEPLOY, 'target check, then the identity marker, before anything else touches the database', (t) => t.replace('        run: scripts/db/verify-members-target.sh', '        run: scripts/db/verify-members-target.sh && psql "$MEMBERS_PRODUCTION_DATABASE_URL" -c "select 1"')],
  [DEPLOY, 'its own queue, never cancelled', (t) => t.replace('group: deploy-database-members-production', 'group: deploy-database-staging')],
  [DEPLOY, 'check is the default mode', (t) => t.replace('default: check', 'default: apply')],
  [DEPLOY, 'db push runs only in the plan and apply modes, from the prepared member folder', (t) => t.replace("        if: inputs.mode == 'apply-foundation'\n        env:\n          MEMBERS_PRODUCTION_DATABASE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}\n        run: supabase", "        env:\n          MEMBERS_PRODUCTION_DATABASE_URL: ${{ secrets.MEMBERS_PRODUCTION_DATABASE_URL }}\n        run: supabase")],
  [DEPLOY, 'the waitlist logins are locked in apply-foundation, after the push', (t) => t.replace('-f scripts/db/members-lock-waitlist-roles.sql', '-c "select 1"')],
  [DEPLOY, 'the checks always run, and apply requires all of them', (t) => t.replace(' --require-all;', ';')],
  [DEPLOY, 'the first job has no environment and refuses member secrets stored outside it', (t) => t.replace('if [ -n "$OUTSIDE_URL$OUTSIDE_MARKER$OUTSIDE_FOUNDER" ]; then', 'if [ -n "$OUTSIDE_URL" ]; then')],
  [ACTIVATE, 'rehearse is the default mode', (t) => t.replace('default: rehearse', 'default: activate')],
  [ACTIVATE, 'the founder id only through the environment, never on a command line', (t) => t.replace('-v mode="$MODE"', '-v founder="$MEMBERS_FOUNDER_ACCOUNT_ID" -v mode="$MODE"')],
  [ACTIVATE, 'after the commit, only read-only sessions', (t) => t.replace("          PGOPTIONS: '-c default_transaction_read_only=on'\n          PGCONNECT_TIMEOUT: '15'\n        run: psql \"$MEMBERS_PRODUCTION_DATABASE_URL\" -X -q -v ON_ERROR_STOP=1 -v expect=activated", "          PGCONNECT_TIMEOUT: '15'\n        run: psql \"$MEMBERS_PRODUCTION_DATABASE_URL\" -X -q -v ON_ERROR_STOP=1 -v expect=activated")],
  [ACTIVATE, 'never pushes migrations; runs the member activation SQL once', (t) => t.replace('-f scripts/db/members-activate-member-access.sql', '-f scripts/db/members-activate-member-access.sql && supabase db push')],
  [ACTIVATE, 'target check, then the identity marker, before anything else touches the database', (t) => t.replace(/ {6}- name: Verify the database identity marker[\s\S]*?run: scripts\/db\/verify-members-identity\.sh\n\n/, '')],
]
for (const [file, ruleName, breakIt] of BREAKS) {
  test(`deliberate break caught: ${file.split('/').pop()}: ${ruleName}`, () => {
    const original = read(file)
    const broken = breakIt(original)
    assert.notEqual(broken, original, 'the break did not change the file (update the test)')
    const rule = [...RULES, ...DEPLOY_RULES, ...ACTIVATE_RULES].find(([n]) => n === ruleName)[1]
    assert.notEqual(rule(broken, file), null)
  })
}

test('founder-only photos are approved, invitations are approved for controlled early access, and the member Production project reference is recorded', () => {
  const approvals = JSON.parse(read('config/member-production.json'))
  // Approving allows the recorded steps only: photo posting stays off in the
  // database until the founder's gate, and limited to the founder (docs/PHOTOS.md).
  assert.equal(approvals.photosApproved, true)
  // Controlled early access (founder): external members may be admitted, but the database still keeps
  // external access closed until ops.set_external_access is run with its phrase.
  assert.equal(approvals.invitationsApproved, true, 'controlled early access is approved')
  assert.equal(approvals.postMediaFunctionApproved, true, 'post-media may be deployed to member Production (founder-only photos)')
  // BL-009: the waitlist bridge stays off member Production until separately approved.
  assert.equal(approvals.waitlistBridgeFunctionApproved, false, 'waitlist-bridge is not deployed to member Production yet')
  // SP-UX-002 UX-47: advertising stays off member Production (no switch, no live campaign) until approved.
  assert.equal(approvals.adsApproved, false, 'advertising is not approved for member Production')
  assert.deepEqual(Object.keys(approvals).filter((k) => !k.startsWith('_')).sort(), ['adsApproved', 'invitationsApproved', 'photosApproved', 'postMediaFunctionApproved', 'waitlistBridgeFunctionApproved'])
  // The member check enforces it: the ads switch on, or a live campaign, fails while adsApproved is false (the default).
  const check001 = read('supabase/tests-members/001_member_production.sql')
  assert.match(check001, /\\if :\{\?ads_approved\}\n\\else\n  \\set ads_approved false\n\\endif/)
  assert.match(check001, /if not ads_ok and coalesce\(\(select enabled from ops\.feature_switches where feature = 'ads'\), false\) then/)
  assert.match(check001, /if not ads_ok and exists \(select 1 from ads\.campaigns where status = 'active'\) then/)
  assert.match(read('scripts/db/members-run-checks.sh'), /-v ads_approved="\$ads"/)
  assert.match(read('scripts/db/members-workflow-test.sh'), /member_check "\$M" "advertising switched on"/)
  assert.match(JSON.parse(read('config/supabase-projects.json')).memberProduction.ref, /^[a-z]{20}$/)
})

test('the identity marker is provisioned by hand from a placeholder, and stored as a hash only', () => {
  const sql = read('scripts/db/members-identity-provision.sql')
  assert.equal((sql.match(/PASTE_THE_MARKER_SHA256_HERE/g) ?? []).length, 3, 'the placeholder appears in the instructions and once in code')
  assert.ok(!/[0-9a-f]{64}/.test(sql), 'no hash or marker is committed')
  assert.match(sql, /label = 'splitpost-members-production'/)
  const verify = read('scripts/db/verify-members-identity.sh')
  assert.match(verify, /echo "::add-mask::\$marker"/)
  assert.match(verify, /unset marker MEMBERS_DB_IDENTITY_MARKER/)
  assert.ok(!/psql[^\n]*\$marker/.test(verify), 'the marker never reaches psql')
})

test('the member checks list covers every shared check, each with a real migration', () => {
  const lines = read('supabase/members-checks.txt').split('\n').filter((l) => l && !l.startsWith('#'))
  const checks = lines.map((l) => l.split(' ')[0])
  const files = new Set(read('supabase/approved-migrations.sha256').split('\n').filter(Boolean).map((l) => l.split('/').pop().slice(0, 14)))
  for (const l of lines) assert.ok(files.has(l.split(' ')[1]), `${l}: no such migration`)
  assert.deepEqual(checks, readdirSync('supabase/tests').filter((f) => f.endsWith('.sql')).sort(), 'every shared check is listed once, in order')
})

test('member Production holds back exactly the listed migrations; plan and apply use the same list, and staging never reads it', () => {
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  // BL-009 (founder, Nov 28): the waitlist migrations stay off member Production until a reviewed change releases them.
  // UX-004-05: the official account, sponsored distribution to several categories and the official account's acceptance refinements stay off member Production until UX-004 is approved for it.
  // SP-GAM-003 Production release (founder, Nov 29): the Connection Economy, the Discover corrections and the qualification basis guard are released, independent of the held ones.
  assert.deepEqual(run('held').trim().split('\n'), ['20261223000000', '20261224000000', '20261225000000', '20261226000000', '20261227000000'])
  const unheld = run('unheld').trim().split('\n')
  assert.ok(!unheld.includes('20261223000000') && !unheld.includes('20261224000000') && !unheld.includes('20261225000000') && !unheld.includes('20261226000000') && !unheld.includes('20261227000000') && unheld.includes('20261222000000'))
  assert.ok(unheld.includes('20261230000000') && unheld.includes('20261231000000') && unheld.includes('20261231100000') && unheld.includes('20261231200000') && unheld.includes('20261231300000'))
  // SP-UX-001 baseline (work package M): independent of the held ones, and pushed.
  assert.ok(unheld.includes('20261231400000'))
  // SP-UX-001 refinement (M2): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231500000'))
  // SP-UX-001 M3 (the viewer counts switch): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231600000'))
  // SP-UX-002 M4 (Home reposts, visitor Reposts switch): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231700000'))
  // SP-UX-002 M5 (the pilot cap configuration): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231800000'))
  // SP-UX-002 M6b (the Post Connection Score, switched off): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231910000'))
  // SP-UX-002 UX-47 build B (the ads lifecycle): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231920000'))
  // UX-42 direct messages (built off behind direct_messages): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231930000'))
  // SP-UX-002 M6 (Discover affinity, built inactive behind its switch): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231900000'))
  // Controlled early access: the early access cohort and pilot baseline is newer than the held ones, independent of them, and pushed.
  assert.ok(unheld.includes('20261228000000'))
  assert.ok(unheld.includes('20261229000000'))
  const mw = read('.github/workflows/deploy-db-members-production.yml')
  // Plan and apply both build the "all" folder (which leaves out the held ones) and the same pending list.
  assert.match(mw, /activated\) scripts\/db\/members-subset\.sh prepare "\$RUNNER_TEMP\/members" all ;;/)
  assert.match(mw, /all="\$\(scripts\/db\/members-subset\.sh unheld/)
  assert.match(mw, /echo "Held for member Production: /, 'the held migrations are named in the log')
  assert.match(read('.github/workflows/members-activate-member-access.yml'), /expected="\$\(scripts\/db\/members-subset\.sh unheld/)
  assert.match(read('scripts/db/members-pending-migrations.sh'), /the hold was bypassed/)
  assert.match(read('scripts/db/members-run-checks.sh'), /is held for member Production/)
  // Staging receives every approved migration.
  for (const f of ['deploy-db-staging.yml']) assert.ok(!/members-held-migrations|members-subset\.sh/.test(read(`.github/workflows/${f}`)), `${f} must not read the member Production hold`)
})

// The objects a migration creates or replaces: functions, views, tables and triggers, by name.
function definedObjects(sql) {
  const body = sql.replace(/--.*$/gm, '').replace(/\$\$[\s\S]*?\$\$/g, '')
  return [...body.matchAll(/create\s+(or\s+replace\s+)?(function|view|table|trigger)\s+([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)/gi)].map((m) => ({
    replace: Boolean(m[1]),
    kind: m[2].toLowerCase(),
    name: m[3].toLowerCase(),
  }))
}

test('an independent migration redefines nothing and uses nothing that only a held migration creates', () => {
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const held = run('held').trim().split('\n').filter(Boolean)
  const independent = run('independent').trim().split('\n').filter(Boolean)
  // Controlled early access (founder, Nov 29): the early access cohort and pilot baseline, and member
  // policy acceptance, reach member Production without the held migrations.
  // The SP-GAM-003 release (20261230000000, 20261231000000, 20261231100000) joins them.
  // The SP-UX-001 baseline (20261231400000, work package M) joins them, then its refinement (20261231500000, M2)
  // and the viewer counts switch (20261231600000, M3), then SP-UX-002's Home reposts (20261231700000, M4), pilot cap configuration (20261231800000, M5), Discover affinity (20261231900000, M6, inactive), Post Connection Score (20261231910000, M6b) and ads lifecycle (20261231920000, UX-47), then UX-42 direct messages (20261231930000, off).
  assert.deepEqual(independent, ['20261228000000', '20261229000000', '20261230000000', '20261231000000', '20261231100000', '20261231200000', '20261231300000', '20261231400000', '20261231500000', '20261231600000', '20261231700000', '20261231800000', '20261231900000', '20261231910000', '20261231920000', '20261231930000'])
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  const file = (v) => files.find((f) => f.startsWith(`${v}_`))
  const heldObjects = held.flatMap((v) => definedObjects(read(`supabase/migrations/${file(v)}`)))
  const heldNames = new Set(heldObjects.map((o) => o.name))
  // Objects that only held migrations create (not already created by an unheld one).
  const unheldCreated = new Set(
    files.filter((f) => !held.includes(f.slice(0, 14)) && !independent.includes(f.slice(0, 14))).flatMap((f) => definedObjects(read(`supabase/migrations/${f}`)).map((o) => o.name)),
  )
  const heldOnly = [...heldNames].filter((n) => !unheldCreated.has(n))
  for (const v of independent) {
    const sql = read(`supabase/migrations/${file(v)}`)
    const mine = definedObjects(sql)
    assert.ok(mine.length > 0, `${v}: no objects found`)
    const code = sql.replace(/--.*$/gm, '').toLowerCase()
    // Functions it alters (a setting, or a rename to keep the earlier body under a new name, 20261231300000).
    const altered = [...code.matchAll(/\balter\s+function\s+([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)\s*\(/g)].map((m) => m[1])
    const renamed = new Set([...code.matchAll(/\balter\s+function\s+([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*)\s*\([^)]*\)\s*rename\s+to/g)].map((m) => m[1]))
    for (const n of altered) assert.ok(!heldNames.has(n), `${v} alters ${n}, which a held migration defines or replaces`)
    for (const o of mine) {
      // It may replace a function only if no held migration defines or replaces it (20261229000000: the account creation hook).
      assert.ok(!o.replace || o.kind === 'function', `${v} replaces the ${o.kind} ${o.name}: only a function may be replaced`)
      assert.ok(!heldNames.has(o.name), `${v} defines ${o.name}, which a held migration defines or replaces`)
      assert.ok(!unheldCreated.has(o.name) || o.replace || o.kind === 'trigger' || renamed.has(o.name), `${v} creates ${o.name}, which already exists`)
    }
    for (const n of heldOnly) if (n.includes('.')) assert.ok(!code.includes(n), `${v} uses ${n}, which only a held migration creates`)
    assert.ok(!/\bdrop\s+(function|view)\b/i.test(code) && !/\balter\s+view\b/i.test(code), `${v} drops a function or view, or alters a view`)
  }
  // The rule itself catches a break: a migration replacing a held migration's function would be refused.
  assert.ok(definedObjects('create or replace function public.app_founder_overview() returns jsonb as $$ select 1 $$;').some((o) => o.replace && heldNames.has(o.name)))
  // The release replaces only what it should: people search, and the two qualification functions from 20261218000000.
  assert.deepEqual(definedObjects(read(`supabase/migrations/${file('20261231000000')}`)).map((o) => `${o.replace ? 'replace ' : ''}${o.kind} ${o.name}`), ['replace function public.app_discover_people'])
  assert.deepEqual(definedObjects(read(`supabase/migrations/${file('20261231100000')}`)).map((o) => `${o.replace ? 'replace ' : ''}${o.kind} ${o.name}`), ['replace function sim.qualification_status', 'replace function sim.check_qualification'])
  // The SP-UX-001 baseline only creates: one table, the aggregate helper and eight member functions. It does not
  // redefine app_feed_items_page (the held 20261225000000 replaces it): share resurfacing is its own new function.
  assert.deepEqual(definedObjects(read(`supabase/migrations/${file('20261231400000')}`)).map((o) => `${o.replace ? 'replace ' : ''}${o.kind} ${o.name}`), [
    'table social.member_milestones', 'function public.app_my_milestones', 'function public.app_mark_milestone', 'function public.app_member_shares_page', 'function public.app_feed_resurfaced',
    'function public.app_discover_feed', 'function public.app_discover_empty_reason', 'function social.audience_figures', 'function public.app_post_insights',
    'function public.app_my_audience_summary',
  ])
  assert.ok(heldNames.has('public.app_feed_items_page') && !/app_feed_items_page/.test(read(`supabase/migrations/${file('20261231400000')}`).replace(/--.*$/gm, '')))
  assert.ok(!heldNames.has('public.app_feed_resurfaced'))
  // The SP-UX-001 refinement (M2) creates its own objects and replaces only three functions no held migration defines:
  // M's app_feed_resurfaced and app_discover_feed (same signatures) and the drain claim of 20261213000000. It never
  // touches app_feed_items_page.
  const m2 = definedObjects(read(`supabase/migrations/${file('20261231500000')}`))
  assert.deepEqual(m2.filter((o) => o.replace).map((o) => `${o.kind} ${o.name}`), ['function public.svc_media_drain_claim', 'function public.app_feed_resurfaced', 'function public.app_discover_feed'])
  assert.ok(!heldNames.has('public.app_discover_feed'))
  for (const o of m2) assert.ok(!heldNames.has(o.name), `20261231500000 defines ${o.name}, which a held migration defines or replaces`)
  assert.ok(!heldNames.has('public.svc_media_drain_claim'))
  assert.ok(!/app_feed_items_page|app_set_profile_details|app_founder_overview|app_founder_activation|app_ad_for|app_my_campaign_report/.test(read(`supabase/migrations/${file('20261231500000')}`).replace(/--.*$/gm, '')))
  // M3 (the viewer counts switch) replaces only M2's app_post_viewer_counts (same signature), creates nothing, and
  // touches nothing a held migration defines.
  const m3sql = read(`supabase/migrations/${file('20261231600000')}`)
  assert.deepEqual(definedObjects(m3sql).map((o) => `${o.replace ? 'replace ' : ''}${o.kind} ${o.name}`), ['replace function public.app_post_viewer_counts'])
  assert.ok(!heldNames.has('public.app_post_viewer_counts'))
  assert.match(m3sql, /and \(s\.author_id = v_uid or ops\.feature_on\('post_viewer_counts'\)\);/)
  assert.match(m3sql, /insert into ops\.feature_switches \(feature, enabled\) values \('post_viewer_counts', false\);/)
  assert.ok(!/sim\.|ads\.|app_feed_items_page|app_founder_set_switch|app_features/.test(m3sql.replace(/--.*$/gm, '')))
  // M4 (SP-UX-002 Home reposts) creates app_home_feed_page and replaces only app_member_shares_page (M) and
  // app_features (20261217000000), neither defined by a held migration. It never touches app_feed_items_page
  // (the held 20261225000000 replaces it), and reads the official account only dynamically.
  const m4sql = read(`supabase/migrations/${file('20261231700000')}`)
  assert.deepEqual(definedObjects(m4sql).map((o) => `${o.replace ? 'replace ' : ''}${o.kind} ${o.name}`), [
    'replace function public.app_features', 'function public.app_home_feed_page', 'replace function public.app_member_shares_page',
    'function public.app_member_follow_list',
  ])
  assert.ok(!heldNames.has('public.app_features') && !heldNames.has('public.app_member_shares_page') && !heldNames.has('public.app_home_feed_page') && !heldNames.has('public.app_member_follow_list'))
  const m4code = m4sql.replace(/--.*$/gm, '')
  assert.ok(!/ads\.|app_feed_items_page|app_founder_set_switch|social\.official_account|social\.is_official/.test(m4code))
  assert.deepEqual([...new Set(m4code.match(/\bsim\.[a-z_]+/g))], ['sim.reward_settings'])
  // Both switches are created off (UX-33 visitor Reposts; UX-44 others' Followers / Following lists).
  assert.match(m4sql, /insert into ops\.feature_switches \(feature, enabled\) values \('profile_reposts', false\), \('follow_lists_public', false\);/)
  // M5 (the pilot cap configuration) replaces only the award path, the economy switch, three member reads and the repost
  // undo (same signatures), none defined by a held migration; creates its own objects; never replaces the founder overview.
  const m5sql = read(`supabase/migrations/${file('20261231800000')}`)
  const m5 = definedObjects(m5sql)
  assert.deepEqual(m5.filter((o) => o.replace).map((o) => o.name).sort(), [
    'ops.set_economy_setting', 'public.app_boost_overview', 'public.app_connection_progress', 'public.app_points_schedule', 'public.app_unrepost', 'sim.award', 'sim.award_core',
  ])
  for (const o of m5) assert.ok(!heldNames.has(o.name), `20261231800000 defines ${o.name}, which a held migration defines or replaces`)
  assert.ok(!/app_founder_overview|app_founder_program|app_feed_items_page/.test(m5sql.replace(/--.*$/gm, '')))
  // Nothing is switched on apply: both caps are created enforced, no version reverses reposts, the active version stays.
  assert.match(m5sql, /add column aggregate_caps_enforced boolean not null default true,\n\s+add column creator_cap_enforced boolean not null default true;/)
  assert.match(m5sql, /alter table sim\.connection_rules add column repost_undo_reverses boolean not null default false;/)
  assert.ok(!/update sim\.reward_settings set (rule_version|aggregate_caps_enforced|creator_cap_enforced)[^;]*;\s*$/m.test(m5sql.split('create function ops.set_rule_version')[0].replace(/\$\$[\s\S]*?\$\$/g, '')))
  assert.ok(!/insert into sim\.(point_rules|connection_rules|connection_levels)\b/.test(m5sql), 'M5 creates no rule version')
  // M6b (SP-UX-002 Post Connection Score) only creates: the server-only calculation and two member functions (plus
  // two indexes); it replaces nothing, widens the switch list from the list in force, and reads only the share and
  // video tables of sim (never point rules, the rule version, the Clique, caps or the pause).
  const m6bsql = read(`supabase/migrations/${file('20261231910000')}`)
  assert.deepEqual(definedObjects(m6bsql).map((o) => `${o.replace ? 'replace ' : ''}${o.kind} ${o.name}`), [
    'function social.post_connection_scores', 'function public.app_post_connection_scores', 'function public.app_post_connection_score_detail',
  ])
  const m6bcode = m6bsql.replace(/--.*$/gm, '')
  assert.ok(!/ads\.|app_feed_items_page|app_founder_set_switch|app_features|social\.official_account|social\.is_official|point_rules|reward_settings|connection_settings|clique/.test(m6bcode))
  assert.deepEqual([...new Set(m6bcode.match(/\bsim\.[a-z_]+/g))].sort(), ['sim.normalized_text', 'sim.share_links', 'sim.share_opens', 'sim.video_sessions'])
  assert.match(m6bsql, /insert into ops\.feature_switches \(feature, enabled\) values \('post_connection_scores', false\);/)
  // The ads lifecycle replaces only ads.choose, saving and the two-argument status change, adds the recorded
  // three-argument one, and never touches app_ad_for or ads.campaign_report (held 20261226000000, 20261227000000).
  const adsql = read(`supabase/migrations/${file('20261231920000')}`)
  assert.deepEqual(definedObjects(adsql).map((o) => `${o.replace ? 'replace ' : ''}${o.kind} ${o.name}`), [
    'table ads.campaign_status_events', 'function ads.campaign_status_events_append_only', 'trigger campaign_status_events_append_only',
    'replace function ads.choose', 'function ads.enforce_delivery_limit', 'trigger impressions_delivery_limit',
    'replace function public.app_founder_save_campaign', 'replace function public.app_founder_set_campaign_status',
    'replace function public.app_founder_set_campaign_status', 'function public.app_founder_ads_lifecycle',
  ])
  for (const n of ['public.app_ad_for', 'ads.campaign_report', 'ads.check_targeting', 'ads.impressions_once', 'ads.category_is_sensitive', 'public.app_my_campaign_report']) {
    assert.ok(heldNames.has(n), `${n} is defined by a held migration`)
  }
  for (const n of ['ads.choose', 'public.app_founder_save_campaign', 'public.app_founder_set_campaign_status']) assert.ok(!heldNames.has(n))
  assert.ok(!/app_ad_for|campaign_report|check_targeting|impressions_once|category_is_sensitive|matched_category|feature_switches/.test(adsql.replace(/--.*$/gm, '')))
  assert.match(adsql, /and \(c\.delivery_limit is null\n\s+or \(select count\(\*\) from ads\.impressions i where i\.campaign_id = c\.id\) < c\.delivery_limit\)/)
  // M6 (SP-UX-002 Discover affinity, inactive) creates two server helpers and three member functions and replaces only
  // M2's app_discover_feed (same signature), which no held migration defines. It widens the switch list from its current
  // definition (so it neither needs nor removes another migration's switch), creates discover_affinity off, and keeps
  // 20261231500000's query word for word for while the switch is off. It reads nothing economic.
  const m6sql = read(`supabase/migrations/${file('20261231900000')}`)
  assert.deepEqual(definedObjects(m6sql).map((o) => `${o.replace ? 'replace ' : ''}${o.kind} ${o.name}`), [
    'function social.discover_inferable_topics', 'function social.discover_learned_topics', 'replace function public.app_discover_feed',
    'function public.app_discover_settings', 'function public.app_set_discover_personalised', 'function public.app_reset_discover_learning',
  ])
  for (const o of definedObjects(m6sql)) assert.ok(!heldNames.has(o.name), `20261231900000 defines ${o.name}, which a held migration defines or replaces`)
  assert.match(m6sql, /insert into ops\.feature_switches \(feature, enabled\) values \('discover_affinity', false\);/)
  assert.ok(!/check \(feature in \('ads'/.test(m6sql), 'M6 must not hard-code the switch list')
  const m2sql = read(`supabase/migrations/${file('20261231500000')}`)
  const m2query = m2sql.slice(m2sql.indexOf('  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);\n  return query\n  -- The eligibility'))
  const m2end = 'limit least(greatest(coalesce(p_limit, 30), 1), 50);'
  assert.ok(m2query.indexOf(m2end) > 3000 && m6sql.includes(m2query.slice(0, m2query.indexOf(m2end) + m2end.length)), 'M6 keeps M2\'s For you query word for word')
  const m6code = m6sql.replace(/--.*$/gm, '')
  assert.ok(!/\bsim\.|\bads\.|app_feed_items_page|app_founder_set_switch|app_features|app_set_profile_details|post_views|post_opens|social\.shares\b/.test(m6code))
  // UX-42 direct messages (built off) only creates: its private msg schema's tables and helpers, sixteen member and
  // moderator functions and one trigger on ops.content_reports. It replaces nothing, widens every check list from the
  // definition in force (never hard-coding one), creates direct_messages off, never touches app_report, app_block or the
  // moderation functions, and reads nothing economic, advertising or analytic.
  const dmsql = read(`supabase/migrations/${file('20261231930000')}`)
  const dm = definedObjects(dmsql)
  assert.ok(dm.every((o) => !o.replace), 'the direct messages migration replaces nothing')
  assert.deepEqual(dm.filter((o) => o.kind === 'table').map((o) => o.name), ['msg.settings', 'msg.conversations', 'msg.participants', 'msg.messages', 'msg.hidden_messages', 'msg.report_context'])
  assert.deepEqual(dm.filter((o) => o.kind === 'trigger').map((o) => o.name), ['message_report_data_purged'])
  assert.deepEqual(dm.filter((o) => o.kind === 'function' && o.name.startsWith('public.')).map((o) => o.name).sort(), [
    'public.app_dm_accept', 'public.app_dm_can_listen', 'public.app_dm_clear', 'public.app_dm_decline', 'public.app_dm_delete_for_me', 'public.app_dm_inbox',
    'public.app_dm_mark_read', 'public.app_dm_mute', 'public.app_dm_report', 'public.app_dm_send', 'public.app_dm_set_who', 'public.app_dm_state',
    'public.app_dm_thread', 'public.app_dm_unsend', 'public.app_mod_message_report', 'public.app_mod_remove_message',
  ])
  for (const o of dm) assert.ok(!heldNames.has(o.name) && !unheldCreated.has(o.name), `20261231930000 defines ${o.name}, which already exists`)
  assert.match(dmsql, /insert into ops\.feature_switches \(feature, enabled\) values \('direct_messages', false\);/)
  const dmcode = dmsql.replace(/--.*$/gm, '')
  assert.ok(!/check \((feature|target_type|action) in \('/.test(dmcode), 'the direct messages migration must not hard-code a check list')
  assert.ok(!/\bsim\.|\bads\.|analytics\.|app_feed_items_page|app_features|public\.app_report\b|public\.app_block\b|app_mod_hide|app_mod_report\b|social\.listed_members/.test(dmcode))
  assert.ok(!/create trigger [a-z_]+\s+[^;]*\bon msg\./i.test(dmcode), 'no trigger on a messaging table')
  // The member deploy test applies exactly the prepared folder, so the proof runs before every member Production apply.
  assert.match(read('scripts/db/members-workflow-test.sh'), /members-subset\.sh prepare "\$sub\/members" all/)
})
