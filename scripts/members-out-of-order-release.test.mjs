// Tests for the out of order release of the official account (20261225000000):
// scripts/db/members-out-of-order-release.mjs (every refusal that needs no
// database; the database refusals are in scripts/db/members-out-of-order-release-test.sh)
// and the proposed workflow (.github/workflows/deploy-db-members-production-out-of-order.yml,
// for stream R), each rule shown to catch a deliberate break.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applySql, functionBody, judge, refuseUrl, RELEASES, rollbackSql, staticPlan } from './db/members-out-of-order-release.mjs'

const V = '20261225000000'
const FILE = `supabase/migrations/${V}_official_account.sql`
const WORKFLOW = '.github/workflows/deploy-db-members-production-out-of-order.yml'
const DOC = 'docs/sp-mvp-ext-001/26-OFFICIAL-ACCOUNT-RELEASE.md'
const read = (p) => readFileSync(p, 'utf8')
const sha = (s) => createHash('sha256').update(s).digest('hex')
const md5 = (s) => createHash('md5').update(s).digest('hex')

// A temporary copy of what the procedure reads (migrations, lists, scripts, approved hashes), with the hold as it
// stood when the procedure runs: at the PR-A commit, before the release recording PR (PR-B) lists the SP-MVP-EXT-001
// migrations as released (docs/sp-mvp-ext-001/40-PRODUCTION-RELEASE-PACKAGE.md, steps 6 and 7). Those lists are kept
// in scripts/fixtures/members-before-release; scripts/members-workflows.test.mjs ties them to the repository's.
const BEFORE_RELEASE = 'scripts/fixtures/members-before-release'
// Migrations written after the member Production release (newer than 20270116000000) were held in the repository's
// list until their own release; the copy of the hold before the release keeps them held too (held migrations must be
// the newest). Read from the hold as it stood before the Wave 2 member Production release (20270117000000), kept in
// scripts/fixtures/members-before-wave2-release; scripts/members-workflows.test.mjs ties it to the repository's lists.
// Migrations written after the Wave 2 release (newer than 20270117000000) are held in the repository's own list until
// their own release, so every older copy of the hold keeps them held as well.
const laterHeld = (root) => [
  ...readFileSync(join(root, 'scripts/fixtures/members-before-wave2-release/members-held-migrations.txt'), 'utf8').split('\n')
    .filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > '20270116000000'),
  // (Kept held in older copies after their own release too: read from the holds before the SP-UX-003 and SP-ACT-001
  // releases, scripts/fixtures/members-before-sp-ux-003-release and scripts/fixtures/members-before-sp-act-001-release,
  // the referral and sample media releases, and the repository's list for anything newer.)
  ...[...new Map(['scripts/fixtures/members-before-sp-ux-003-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-sp-act-001-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-referral-auto-confirm-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-sample-media-release/members-held-migrations.txt', 'scripts/fixtures/members-before-ux13-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-product003-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-sp004a-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-sp005a-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-sp007-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-design-v3-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-v81-release/members-held-migrations.txt',
    'scripts/fixtures/members-before-champions-release/members-held-migrations.txt',
    'supabase/members-held-migrations.txt']
    .flatMap((f) => readFileSync(join(root, f), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > '20270117000000'))
    // The v8.1 Champions and reactions migrations (20270131700000, 20270131800000) were released without ever being held:
    // older copies keep them held.
    .concat(['20270131700000 released later without ever being held (v8.1 Champions; older test copies only)',
      '20270131800000 released later without ever being held (v8.1 reactions; older test copies only)',
      // v8.3 video-only reactions (20270131970000), never held either.
      '20270131970000 released later without ever being held (v8.3 video-only reactions; older test copies only)',
      // Splitpost v8.3 photos in comments (20270131980000), independent from the start: older copies keep it held.
      '20270131980000 independent from the start (v8.3 photos in comments; older test copies only)',
      // Phone notifications (20270131990000), the same.
      '20270131990000 independent from the start (phone notifications; older test copies only)',
      // Test ads in the feed (20270201000000), the same.
      '20270201000000 independent from the start (test ads; older test copies only)',
      // Video measurement (20270202000000), the same.
      '20270202000000 independent from the start (video measurement; older test copies only)',
      // The pilot of longer videos (20270203000000), the same.
      '20270203000000 independent from the start (longer videos pilot; older test copies only)',
      // The ad campaigns (20270204000000), the same.
      '20270204000000 independent from the start (ad campaigns; older test copies only)',
      // The video ads (20270205000000), the same.
      '20270205000000 independent from the start (video ads; older test copies only)',
      // Shared posts (20270206000000), the same.
      '20270206000000 independent from the start (shared posts; older test copies only)',
      // The creator path and active points (20270207000000), the same.
      '20270207000000 independent from the start (creator path; older test copies only)'])
    .sort((x, y) => x.slice(0, 14).localeCompare(y.slice(0, 14)))
    .map((l) => [l.slice(0, 14), l])).values()],
].map((l) => `${l}\n`).join('')
function copy() {
  const t = mkdtempSync(join(tmpdir(), 'oor-test-'))
  for (const d of ['scripts', 'supabase', 'config']) cpSync(d, join(t, d), { recursive: true, filter: (s) => !s.includes('/functions/') })
  for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_RELEASE, f), join(t, 'supabase', f))
  appendFileSync(join(t, 'supabase/members-held-migrations.txt'), laterHeld('.'))
  return t
}
const atReleaseCommit = copy()
process.on('exit', () => rmSync(atReleaseCommit, { recursive: true, force: true }))
const plan = staticPlan(atReleaseCommit, V)
// Adds a migration to the copy (approved), optionally listed as independent (released to member Production).
function addMigration(t, name, sql, { independent = false } = {}) {
  writeFileSync(join(t, 'supabase/migrations', name), sql)
  appendFileSync(join(t, 'supabase/approved-migrations.sha256'), `${sha(sql)}  supabase/migrations/${name}\n`)
  if (independent) appendFileSync(join(t, 'supabase/members-independent-migrations.txt'), `${name.slice(0, 14)} test\n`)
}
// Rewrites the official account migration in the copy, re-approving it unless told not to.
function rewrite(t, f, { approve = true } = {}) {
  const p = join(t, FILE)
  const before = read(p)
  const after = f(before)
  writeFileSync(p, after)
  if (approve) {
    const m = join(t, 'supabase/approved-migrations.sha256')
    writeFileSync(m, read(m).replace(`${sha(before)}  ${FILE}`, `${sha(after)}  ${FILE}`))
  }
}
const refusedWith = (p, re) => assert.ok(p.problems.some((x) => re.test(x)), `expected a refusal matching ${re}, got: ${p.problems.join(' | ') || 'none'}`)

// ---------------------------------------------------------------- the plan on the repository

test('only 20261225000000 may be released this way', () => {
  assert.deepEqual(Object.keys(RELEASES), [V])
})

test('the plan at the release commit: no refusal, and it names what it needs, creates, replaces and touches', () => {
  assert.deepEqual(plan.problems, [])
  assert.equal(plan.sha256, plan.approved)
  assert.equal(plan.state, 'held')
  assert.deepEqual(plan.heldNeeds, [])
  assert.ok(plan.needs.some((n) => n.migration === '20261122000000' && n.objects.includes('ops.member_access')))
  assert.ok(plan.needs.every((n) => n.migration < V))
  assert.ok(plan.creates.includes('social.official_account') && plan.creates.includes('public.app_official_feed'))
  assert.equal(plan.triggers.length, 7)
  assert.deepEqual(plan.replaces.map((r) => [r.object, r.kind, r.baseline, r.laterApplied.length]), [
    ['social.listed_members', 'view', '20261206000000', 0],
    ['social.visible_members', 'view', '20261206000000', 0],
    ['ops.connections', 'function', '20261210000000', 0],
    ['public.app_feed_items_page', 'function', '20261202000000', 0],
    ['public.app_founder_overview', 'function', '20261210000000', 0],
    ['public.app_founder_activation', 'function', '20261219000000', 0],
    ['public.app_set_profile_details', 'function', '20261123000000', 0],
  ])
  // 20270116000000 (O2) redefines it again after the member preferences, and 20270131000000 (first-run interests reach
  // My Interests) after that: all three held.
  assert.deepEqual(plan.replaces.find((r) => r.object === 'public.app_set_profile_details').laterHeld, ['20270108000000', '20270116000000', '20270131000000'])
  assert.ok(plan.touches.length > 0 && plan.touches.every((t) => t.reviewed && t.sameSignature))
  assert.deepEqual(plan.activates.map((a) => a.migration), ['20261231400000', '20261231500000', '20261231700000'])
  assert.deepEqual(plan.releasedProblems, [])
  assert.ok(plan.laterOnProduction.includes('20261228000000') && plan.laterOnProduction.at(-1) === '20261231920000')
  for (const r of plan.replaces.filter((x) => x.kind === 'function')) assert.ok(r.before && r.after && r.before !== r.after, r.object)
})

test('functionBody reads the body exactly as PostgreSQL stores it (the last definition wins)', () => {
  const sql = "create function a.f() returns int language sql as $$ select 1 $$;\ncreate or replace function a.f()\nreturns int\nlanguage plpgsql\nas $q$\nbegin return 2; end;\n$q$;"
  assert.equal(functionBody(sql, 'a.f'), '\nbegin return 2; end;\n')
  assert.equal(functionBody(sql, 'a.g'), null)
})

// ---------------------------------------------------------------- refusals without a database

for (const v of ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270108000000', '20270110000000', '20261231920000', '20261122000000']) {
  test(`refused: ${v} is not a migration this procedure releases`, () => refusedWith(staticPlan('.', v), /not a migration this procedure releases out of order/))
}

test('refused: the file differs from approved-migrations.sha256, or is not approved', () => {
  const t = copy()
  try {
    rewrite(t, (s) => `${s}\n-- changed\n`, { approve: false })
    refusedWith(staticPlan(t, V), /has sha256 [0-9a-f]{64}, not the approved/)
    const m = join(t, 'supabase/approved-migrations.sha256')
    writeFileSync(m, read(m).split('\n').filter((l) => !l.endsWith(FILE)).join('\n'))
    refusedWith(staticPlan(t, V), /is not in supabase\/approved-migrations.sha256/)
  } finally { rmSync(t, { recursive: true, force: true }) }
})

test('refused: transaction control, psql commands and statements that cannot run in a transaction', () => {
  const t = copy()
  try {
    rewrite(t, (s) => `${s}\ncommit;\n`)
    refusedWith(staticPlan(t, V), /contains transaction control/)
    rewrite(t, (s) => s.replace('\ncommit;\n', '\n\\i other.sql\n'))
    refusedWith(staticPlan(t, V), /contains a psql command/)
    rewrite(t, (s) => s.replace('\n\\i other.sql\n', '\ncreate index concurrently x on social.posts (id);\n'))
    refusedWith(staticPlan(t, V), /cannot run inside a transaction/)
  } finally { rmSync(t, { recursive: true, force: true }) }
})

test('refused: a newer applied migration redefines, recreates or uses (unreviewed) what it replaces or creates', () => {
  const t = copy()
  try {
    addMigration(t, '20261231930000_synthetic_later.sql', [
      "create or replace function public.app_founder_overview() returns jsonb language sql as $$ select '{}'::jsonb $$;",
      'create table social.official_posts (post_id uuid primary key);',
      "create function public.app_synthetic() returns void language plpgsql as $$ begin perform public.app_set_profile_details(null, null, null, '{}'); end $$;",
    ].join('\n'), { independent: true })
    const p = staticPlan(t, V)
    refusedWith(p, /replaces public\.app_founder_overview, which the newer 20261231930000 \(applied on member Production\) also defines: applying it out of order would regress/)
    refusedWith(p, /creates social\.official_posts, which the newer 20261231930000 also defines/)
    refusedWith(p, /the newer 20261231930000 uses public\.app_set_profile_details, which it replaces, and the pair is not reviewed/)
  } finally { rmSync(t, { recursive: true, force: true }) }
})

test('refused: it needs an object only another held migration creates', () => {
  const t = copy()
  try {
    rewrite(t, (s) => `${s}\ncreate function social.synthetic_need() returns boolean language sql as $$ select ads.category_is_sensitive('x') $$;\n`)
    refusedWith(staticPlan(t, V), /uses ads\.category_is_sensitive, which only the held 20261226000000 creates/)
  } finally { rmSync(t, { recursive: true, force: true }) }
})

test('refused: the hold lists are invalid (neither held nor released)', () => {
  const t = copy()
  try {
    const h = join(t, 'supabase/members-held-migrations.txt')
    writeFileSync(h, read(h).split('\n').filter((l) => !l.startsWith(`${V} `)).join('\n'))
    refusedWith(staticPlan(t, V), /hold lists are invalid/)
  } finally { rmSync(t, { recursive: true, force: true }) }
})

test('refused: a URL naming staging or the waitlist project, or none', () => {
  assert.match(refuseUrl('postgresql://postgres:x@db.kpudeppgokpjhvaqrprn.supabase.co:5432/postgres'), /names staging or the waitlist project/)
  assert.match(refuseUrl('postgresql://postgres.hmrliwoychnqrbbydorg:x@pooler.supabase.com:5432/postgres'), /names staging or the waitlist project/)
  assert.match(refuseUrl(undefined), /not set/)
  assert.equal(refuseUrl('postgresql://postgres:x@db.membersref.supabase.co:5432/postgres'), null)
})

test('the order is enforced: once the release recording PR lists the SP-MVP-EXT-001 migrations as released, the procedure refuses', () => {
  // This repository records the release (PR-B), so the procedure must already have run (doc 40 finding 1): run now, it
  // would regress app_set_profile_details, which the newer released migrations define again.
  const now = staticPlan('.', V)
  refusedWith(now, /replaces public\.app_set_profile_details, which the newer 20270108000000 \(applied on member Production\) also defines/)
  refusedWith(now, /replaces public\.app_set_profile_details, which the newer 20270116000000 \(applied on member Production\) also defines/)
})

test('the command line: usage, and a wrong phrase is refused before any connection', () => {
  const cli = (args, env = {}) => spawnSync('node', ['scripts/db/members-out-of-order-release.mjs', ...args], { encoding: 'utf8', cwd: atReleaseCommit, env: { ...process.env, ...env } })
  assert.equal(cli(['push', '--version', V]).status, 2)
  assert.equal(cli(['apply']).status, 2)
  // An address nothing listens on: the phrase is checked before it is used.
  const r = cli(['apply', '--version', V, '--confirm', 'RELEASE IT'], { MEMBERS_PRODUCTION_DATABASE_URL: 'postgresql://postgres:x@127.0.0.1:1/postgres' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /apply needs the phrase: RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER/)
  assert.match(r.stderr, /Nothing was changed/)
})

// ---------------------------------------------------------------- judging the target (synthetic facts)

const fns = plan.replaces.filter((r) => r.kind === 'function')
const good = () => ({
  history: true,
  recorded: [...plan.unheldBefore, ...plan.laterOnProduction],
  historyColumns: ['name', 'statements', 'version'],
  present: [], triggers: [], missingNeeds: [],
  bodies: Object.fromEntries(fns.map((r) => [r.object, [md5(r.before)]])),
  views: { 'social.listed_members': true, 'social.visible_members': true },
  data: { members: 40, profiles: 40, posts: 34, follows: 112, onboarded: 2, waitlist: 0, splitpost_taken: false, reads_as_splitpost: 0 },
})
const applied = () => ({ ...good(), recorded: [...plan.unheldBefore, V, ...plan.laterOnProduction].sort(), present: [...plan.creates], bodies: Object.fromEntries(fns.map((r) => [r.object, [md5(r.after)]])) })
const files = [...plan.unheldBefore, V, ...plan.laterOnProduction, ...plan.heldOthers].sort()
const judged = (f) => judge(plan, f, { files })

test('the facts of member Production today: may proceed', () => {
  assert.deepEqual(judged(good()), { state: 'pending', problems: [], warnings: [] })
})

const DB_REFUSALS = [
  ['no migration history', (f) => ({ history: false }), /no migration history/],
  ['an unknown version recorded', (f) => ({ ...f, recorded: [...f.recorded, '19990101000000'] }), /19990101000000 is recorded on the database but is not a migration/],
  ['another held migration recorded', (f) => ({ ...f, recorded: [...f.recorded, '20261227000000'] }), /the held 20261227000000 is recorded/],
  ['a round 2 migration recorded', (f) => ({ ...f, recorded: [...f.recorded, '20270104000000'] }), /the held 20270104000000 is recorded/],
  ['an earlier migration missing', (f) => ({ ...f, recorded: f.recorded.filter((v) => v !== '20261219000000') }), /lacks 1 earlier migration/],
  ['a migration it needs missing', (f) => ({ ...f, recorded: f.recorded.filter((v) => v !== '20261210000000') }), /it needs 20261210000000/],
  ['an object it needs missing', (f) => ({ ...f, missingNeeds: ['ops.member_standing'] }), /objects it needs are missing/],
  ['nothing newer recorded (not out of order)', (f) => ({ ...f, recorded: f.recorded.filter((v) => v < V) }), /not out of order/],
  ['an object it creates already present', (f) => ({ ...f, present: ['social.official_posts'] }), /already exist although 20261225000000 is not recorded/],
  ['a trigger it creates already present', (f) => ({ ...f, triggers: ['profiles_official_names'] }), /triggers it creates already exist/],
  ['drift in a replaced function', (f) => ({ ...f, bodies: { ...f.bodies, 'public.app_founder_overview': [md5('hand-made')] } }), /app_founder_overview on the database is not the definition 20261210000000 wrote/],
  ['two definitions of a replaced function', (f) => ({ ...f, bodies: { ...f.bodies, 'ops.connections': [md5('a'), md5('b')] } }), /ops\.connections has 2 definitions/],
  ['a replaced view missing', (f) => ({ ...f, views: { ...f.views, 'social.listed_members': false } }), /the view social\.listed_members is missing/],
  ['a history without a version column', (f) => ({ ...f, historyColumns: ['name'] }), /has no version column/],
  ['recorded but an object missing', () => ({ ...applied(), present: applied().present.slice(1) }), /is recorded but 1 of its objects are missing/],
  ['recorded but a replaced definition differs', () => ({ ...applied(), bodies: { ...applied().bodies, 'ops.connections': [md5('x')] } }), /is recorded but ops\.connections is not its definition/],
]
for (const [name, f, re] of DB_REFUSALS) {
  test(`refused on the database: ${name}`, () => {
    const j = judged(f(good()))
    assert.ok(j.problems.some((p) => re.test(p)), `${re} not in ${j.problems.join(' | ')}`)
  })
}

test('idempotent: recorded and intact is the no-op state (also once 20270108000000 replaced app_set_profile_details again)', () => {
  assert.deepEqual(judged(applied()), { state: 'applied', problems: [], warnings: [] })
  const r = plan.replaces.find((x) => x.object === 'public.app_set_profile_details')
  const later = { ...applied(), recorded: [...applied().recorded, '20270108000000'], bodies: { ...applied().bodies, [r.object]: [md5(r.laterHeldBodies['20270108000000'])] } }
  assert.deepEqual(judge(plan, later, { files }).problems.filter((p) => !/held 20270108000000 is recorded/.test(p)), [])
  const stale = { ...later, bodies: applied().bodies }
  assert.ok(judge(plan, stale, { files }).problems.some((p) => /is not the definition of 20270108000000, recorded after it/.test(p)))
})

test('existing data: notes, never refusals', () => {
  const j = judged({ ...good(), data: { ...good().data, splitpost_taken: true, reads_as_splitpost: 2, waitlist: 5 } })
  assert.deepEqual(j.problems, [])
  assert.equal(j.warnings.length, 3)
})

// ---------------------------------------------------------------- the transactions

test('the apply transaction: one transaction, serialised, re-checked, compared, recorded', () => {
  const s = applySql(plan, '/tmp/x/20261225000000_official_account.sql', 'select 1;', '20261231920000')
  assert.equal((s.match(/^begin;$/gm) ?? []).length, 1)
  assert.equal((s.match(/^commit;$/gm) ?? []).length, 1)
  assert.ok(s.indexOf('pg_advisory_xact_lock') < s.indexOf('\\i '))
  assert.ok(s.indexOf('lock table supabase_migrations.schema_migrations in exclusive mode') < s.indexOf('\\i '))
  assert.match(s, /was recorded meanwhile/)
  assert.match(s, /is distinct from '20261231920000'/)
  assert.ok(s.indexOf('create temp table oor_before') < s.indexOf('\\i '))
  assert.ok(s.indexOf("\\i '/tmp/x/20261225000000_official_account.sql'") < s.indexOf('only 7 replaced objects may change'))
  assert.ok(s.indexOf('only 7 replaced objects may change') < s.indexOf('insert into supabase_migrations.schema_migrations'))
  for (const r of plan.replaces) assert.ok(s.includes(`'${r.object}'`), r.object)
  assert.doesNotMatch(s, /include-all|db push|injected/)
  assert.match(applySql(plan, '/x', 'select 1;', 'v', { failBeforeCommit: true }), /failure injected before commit/)
})

test('the rollback transaction: guards, the staging rollback section verbatim, the record, check mode rolled back', () => {
  const src = read(RELEASES[V].rollbackSource)
  const section = src.slice(src.indexOf(RELEASES[V].rollbackStart), src.indexOf(RELEASES[V].rollbackEnd))
  assert.ok(section.length > 1000 && section.includes('drop table social.official_account;'))
  const a = rollbackSql('.', plan, 'apply')
  assert.ok(a.includes(section))
  assert.ok(a.indexOf('a migration that may depend on') < a.indexOf(section))
  assert.ok(a.indexOf('the official account was set up or used') < a.indexOf(section))
  for (const t of RELEASES[V].dataTables) assert.ok(a.includes(`'${t}'`), t)
  assert.ok(a.trimEnd().endsWith('commit;'))
  assert.ok(rollbackSql('.', plan, 'check').includes("rollback;\n\\echo 'Rollback rehearsed and rolled back: nothing changed.'"))
  // The later migrations that may stay recorded are exactly the ones member Production had before the release.
  assert.deepEqual(plan.allowedLater, plan.laterOnProduction)
})

// ---------------------------------------------------------------- the proposed workflow

const jobsOf = (text) => {
  const body = text.slice(text.search(/^jobs:$/m))
  const starts = [...body.matchAll(/^ {2}([A-Za-z0-9_-]+):$/gm)]
  return starts.map((m, i) => ({ name: m[1], text: body.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : undefined) }))
}
const noComments = (t) => t.replace(/^\s*#.*$/gm, '')
const OWNER_IF = "    if: github.ref == 'refs/heads/main' && github.actor == github.repository_owner && github.triggering_actor == github.repository_owner"
const WF_RULES = [
  ['started by hand only', (t) => (/^on:\n {2}workflow_dispatch:$/m.test(t) && !/^ {2}(push|pull_request|pull_request_target|schedule|workflow_run|repository_dispatch|workflow_call):/m.test(t) ? null : 'not workflow_dispatch only')],
  ['every job: main only, owner only', (t) => (jobsOf(t).length === 3 && jobsOf(t).every((j) => j.text.split('\n').includes(OWNER_IF)) ? null : 'owner condition missing')],
  ['only read permission', (t) => (/^permissions:\n {2}contents: read\n\n/m.test(t) && (t.match(/permissions:/g) ?? []).length === 1 ? null : 'permissions widened')],
  ['the member Production queue, never cancelled', (t) => (/^concurrency:\n {2}group: deploy-database-members-production\n {2}cancel-in-progress: false$/m.test(t) ? null : 'not the member Production queue')],
  ['the reviewed commit is required and equal to the run commit', (t) => (t.includes('[ "$EXPECTED_COMMIT" = "$RUN_COMMIT" ] ||') && t.includes('^[0-9a-f]{40}$') && t.includes('RUN_COMMIT: ${{ github.sha }}') ? null : 'commit pin missing')],
  ['only the members-production environment, on the database job', (t) => {
    const envs = [...t.matchAll(/^ {4}environment: (.+)$/gm)].map((m) => m[1])
    return envs.length === 1 && envs[0] === 'members-production' && /environment: members-production/.test(jobsOf(t)[2].text) ? null : `environments: ${envs.join(', ')}`
  }],
  ['only member Production secrets and variable', (t) => {
    const secrets = new Set([...t.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))
    const vars = new Set([...t.matchAll(/vars\.([A-Z0-9_]+)/g)].map((m) => m[1]))
    const bad = [...secrets].filter((s) => !['MEMBERS_PRODUCTION_DATABASE_URL', 'MEMBERS_DB_IDENTITY_MARKER', 'MEMBERS_FOUNDER_ACCOUNT_ID'].includes(s)).concat([...vars].filter((v) => v !== 'MEMBERS_PROJECT_REF'))
    return bad.length ? `other secrets: ${bad.join(', ')}` : null
  }],
  ['the first job has no environment and refuses member secrets outside it', (t) => (jobsOf(t)[0].name === 'secret-scope' && !/environment:/.test(jobsOf(t)[0].text) && t.includes('if [ -n "$OUTSIDE_URL$OUTSIDE_MARKER$OUTSIDE_FOUNDER" ]; then') ? null : 'secret scope missing')],
  ['one version only, as a choice, checked again', (t) => (/version:\n(?: {8}.*\n)*? {8}options:\n {10}- '20261225000000'\n {8}default/.test(t) && t.includes('[ "$VERSION" = 20261225000000 ] ||') ? null : 'version not pinned')],
  ['each writing mode needs its phrase and the backup confirmation', (t) => (
    t.includes('apply) [ "$PHRASE" = "RELEASE 20261225000000 TO MEMBER PRODUCTION OUT OF ORDER" ]') && t.includes('rollback) [ "$PHRASE" = "REMOVE 20261225000000 FROM MEMBER PRODUCTION" ]')
    && t.includes('if [ "$MODE" = apply ] || [ "$MODE" = rollback ]; then') && t.includes('[ "$BACKUP" = "true" ]') ? null : 'phrase or backup check missing')],
  ['verify is the default mode', (t) => (/mode:\n(?: {8}.*\n)*? {8}default: verify\n/.test(t) ? null : 'verify not default')],
  ['never db push, never --include-all', (t) => (/db push|include-all/.test(noComments(t)) ? 'db push or --include-all present' : null)],
  ['the rehearsal and the procedure tests run first, on throwaway databases', (t) => {
    const [, verify, db] = jobsOf(t)
    return /needs: secret-scope/.test(verify.text) && verify.text.includes('run: scripts/db/members-out-of-order-release-test.sh')
      && verify.text.includes('run: node --test scripts/members-out-of-order-release.test.mjs') && /needs: verify-migrations\b/.test(db.text) ? null : 'verification chain broken'
  }],
  ['target, then identity, before the release step; verify-full TLS', (t) => {
    const db = jobsOf(t)[2].text
    const a = db.indexOf('run: scripts/db/verify-members-target.sh')
    const b = db.indexOf('run: scripts/db/verify-members-identity.sh')
    const c = db.indexOf('node scripts/db/members-out-of-order-release.mjs')
    return a > 0 && b > a && c > b && db.includes("      PGSSLMODE: verify-full\n") && (t.match(/MEMBERS_DB_IDENTITY_MARKER: \$\{\{ secrets/g) ?? []).length === 1 ? null : 'order or TLS wrong'
  }],
  ['the checks always run afterwards', (t) => (/- name: Member Production checks[^\n]*\n {8}env:/.test(t) && t.trimEnd().endsWith('run: scripts/db/members-run-checks.sh') ? null : 'checks missing or conditional')],
  ['no step continues on error', (t) => (/continue-on-error/.test(noComments(t)) ? 'continue-on-error present' : null)],
]
for (const [name, rule] of WF_RULES) test(`proposed workflow: ${name}`, () => assert.equal(rule(read(WORKFLOW)), null))

const WF_BREAKS = [
  ['started by hand only', (t) => t.replace('on:\n  workflow_dispatch:', 'on:\n  push:\n  workflow_dispatch:')],
  ['every job: main only, owner only', (t) => t.replace(` && github.triggering_actor == github.repository_owner\n    runs-on: ubuntu-latest\n    timeout-minutes: 20`, '\n    runs-on: ubuntu-latest\n    timeout-minutes: 20')],
  ['the member Production queue, never cancelled', (t) => t.replace('group: deploy-database-members-production', 'group: out-of-order')],
  ['the reviewed commit is required and equal to the run commit', (t) => t.replace('[ "$EXPECTED_COMMIT" = "$RUN_COMMIT" ] ||', 'true ||')],
  ['only the members-production environment, on the database job', (t) => t.replace('environment: members-production', 'environment: production')],
  ['one version only, as a choice, checked again', (t) => t.replace("          - '20261225000000'\n", "          - '20261225000000'\n          - '20261227000000'\n")],
  ['each writing mode needs its phrase and the backup confirmation', (t) => t.replace('[ "$BACKUP" = "true" ]', 'true')],
  ['never db push, never --include-all', (t) => t.replace('        run: scripts/db/members-run-checks.sh', '        run: supabase db push --include-all --db-url "$MEMBERS_PRODUCTION_DATABASE_URL"')],
  ['the rehearsal and the procedure tests run first, on throwaway databases', (t) => t.replace('        run: scripts/db/members-out-of-order-release-test.sh\n', '')],
  ['target, then identity, before the release step; verify-full TLS', (t) => t.replace("    environment: members-production\n    env:\n      PGSSLMODE: verify-full\n", "    environment: members-production\n    env:\n      PGSSLMODE: require\n")],
  ['verify is the default mode', (t) => t.replace('        default: verify\n', '        default: apply\n')],
]
for (const [name, brk] of WF_BREAKS) {
  test(`proposed workflow: a deliberate break is caught (${name})`, () => {
    const broken = brk(read(WORKFLOW))
    assert.notEqual(broken, read(WORKFLOW), 'the break did not change the file')
    assert.notEqual(WF_RULES.find(([n]) => n === name)[1](broken), null)
  })
}

test('the release document carries the proposed workflow verbatim, and the phrases', () => {
  const doc = read(DOC)
  assert.ok(doc.includes(read(WORKFLOW)), `${DOC} must include ${WORKFLOW} verbatim`)
  assert.ok(doc.includes(RELEASES[V].applyPhrase) && doc.includes(RELEASES[V].rollbackPhrase))
})
