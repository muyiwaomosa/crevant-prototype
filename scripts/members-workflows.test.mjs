// Structure tests for the member Production database workflows
// (deploy-db-members-production.yml and members-activate-member-access.yml).
// Each rule is a function over the workflow text, so every rule is also shown
// to catch a deliberate break of the real file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { definedObjects, heldDependencies, heldGuardProblems, REVIEWED_REDEFINITION_USES, REVIEWED_SUPERSEDED_USES, REVIEWED_SUPERSEDING_MIGRATIONS, REVIEWED_VALUE_USES, stripComments } from './db/members-held-guard.mjs'

// Migrations written after the member Production release (newer than 20270116000000) were held in the repository's
// list until their own release; the copy of the hold before the release keeps them held too (held migrations must be
// the newest). They are read from the hold as it stood before the Wave 2 member Production release
// (scripts/fixtures/members-before-wave2-release, tied to the repository's lists below), so the proofs on that copy
// keep describing the state they were written for.
const BEFORE_WAVE2_RELEASE = 'scripts/fixtures/members-before-wave2-release'
// Migrations written after the Wave 2 release (newer than 20270117000000) are held in the repository's own list until
// their own release (NEW_HELD), so every older copy of the hold keeps them held as well.
// After their own release they stay held in those older copies: read from the holds before the SP-UX-003 and SP-ACT-001
// releases (scripts/fixtures/members-before-sp-ux-003-release and scripts/fixtures/members-before-sp-act-001-release,
// each tied to the repository's lists below) and the repository's list.
const BEFORE_SP_UX_003_RELEASE = 'scripts/fixtures/members-before-sp-ux-003-release'
const BEFORE_SP_ACT_001_RELEASE = 'scripts/fixtures/members-before-sp-act-001-release'
const BEFORE_REFERRAL_RELEASE = 'scripts/fixtures/members-before-referral-auto-confirm-release'
const BEFORE_SAMPLE_MEDIA_RELEASE = 'scripts/fixtures/members-before-sample-media-release'
const BEFORE_UX13_RELEASE = 'scripts/fixtures/members-before-ux13-release'
const BEFORE_PRODUCT003_RELEASE = 'scripts/fixtures/members-before-product003-release'
const BEFORE_SP004A_RELEASE = 'scripts/fixtures/members-before-sp004a-release'
const BEFORE_SP005A_RELEASE = 'scripts/fixtures/members-before-sp005a-release'
const BEFORE_SP007_RELEASE = 'scripts/fixtures/members-before-sp007-release'
const BEFORE_DESIGN_V3_RELEASE = 'scripts/fixtures/members-before-design-v3-release'
const BEFORE_V81_RELEASE = 'scripts/fixtures/members-before-v81-release'
// Splitpost v8.1, Community Champions for member Production, prepared, not activated (founder: "Prepare Champions",
// Dec 25, 2026; Production release authorization pending): one new forward migration, 20270131700000, appended as a
// reviewed independent migration without ever being held. It carries the Weekly, Monthly and All-time board of the held
// Champions migrations (20270126500000, and parts of 20270129550000, 20270130100000 and 20270131400000), which cannot
// be released as they are (out of order, or needing the held, economic 20270129300000); they stay held, superseded on
// member Production for exactly the objects REVIEWED_SUPERSEDING_MIGRATIONS names (R5). community_champions stays off.
// Released with it: 20270131800000, the v8 Reactions rail and Top reactions (20270131200000 word for word, superseding it
// the same way; it needs ops.champions_excluded, which 20270131700000 provides).
const CHAMPIONS_RELEASE = ['20270131700000', '20270131800000']
const BEFORE_CHAMPIONS_RELEASE = 'scripts/fixtures/members-before-champions-release'
// Splitpost v8.3, reactions are videos (founder decisions, Dec 27, 2026: "limit reactions to video", "block the written
// reactions on the server too"; Production release authorization pending): one forward migration, 20270131970000,
// appended as a reviewed independent migration without ever being held (it replaces app_create_reaction and
// app_create_sequenced_reaction, both from released migrations, and uses nothing a held migration creates).
const V83_RELEASE = ['20270131970000']
const BEFORE_V83_RELEASE = 'scripts/fixtures/members-before-v83-release'
// Splitpost v8.3 photos in comments (founder approval with the recommended defaults, Dec 27, 2026; Production release
// authorization pending, after Staging): one new forward migration, 20270131980000, appended after 20270131970000 as a
// reviewed independent migration without ever being held (it uses no object of a held migration). Its switch,
// comment_photos, is created off and stays off until the founder's privacy notice 1.6 requirement run is confirmed.
// Awaiting its own member Production apply: every older copy keeps it held, as for CHAMPIONS_RELEASE.
const V83_PHOTOS_RELEASE = ['20270131980000']
// Phone notifications ("Build notifications", Dec 29, 2026; released to member Production Dec 30, 2026): one new
// forward migration, 20270131990000, appended after 20270131980000 as a reviewed independent migration without ever being
// held. Its switch, push_notifications, is created off. Applied by release run 52646177091 and recorded.
const PUSH_RELEASE = ['20270131990000']
// Test ads in the feed ("Build feed ads first", Dec 30, 2026; Production release authorization pending): one new forward
// migration, 20270201000000, appended after 20270131990000 as a reviewed independent migration without ever being held. Its
// switch, ad_test, is created off. Applied by release run 52820649435 (Dec 30, 2026) and recorded.
const AD_TEST_RELEASE = ['20270201000000']
// Video measurement and the Monetization Lab (founder, Dec 30, 2026; Production release authorization pending): one new
// forward migration, 20270202000000, appended after 20270201000000 as a reviewed independent migration without ever being held. Its
// switch, video_measurement, is created off. Applied by release run 52982828460 (Dec 31, 2026) and recorded.
const VIDEO_MEASUREMENT_RELEASE = ['20270202000000']
// The pilot of longer videos (founder, Dec 30, 2026; Production release authorization pending): 20270203000000, after it, the same way.
// Its switch, long_videos, is created off. Applied by release run 52990471919 (Dec 31, 2026) and recorded.
const LONG_VIDEO_RELEASE = ['20270203000000']
// Test advertisers and campaigns (founder, Dec 31, 2026; Production release authorization pending): 20270204000000, after it, the same way. No new
// switch: every ad for a real business and Discover start off. Applied by release run 53018031860 (Dec 31, 2026) and recorded.
const AD_CAMPAIGNS_RELEASE = ['20270204000000']
// Test ads in videos (founder, Dec 31, 2026; Production release authorization pending): 20270205000000, after it, the same way. Its switch,
// ad_test_video, is created off. Applied by the same release run, 53018031860, and recorded.
const VIDEO_ADS_RELEASE = ['20270205000000']
// Shared posts and notification pictures (founder, Jan 2, 2027; Production release authorization pending): 20270206000000, after it, the
// same way. No switch is added; the project-wide preview switch is not touched.
const SHARED_POSTS_RELEASE = ['20270206000000']
// The creator path and active points (founder, Jan 2, 2027; Production release authorization pending): 20270207000000, after it, the same way.
// Its two switches, creator_path and active_points, are created off.
const CREATOR_PATH_RELEASE = ['20270207000000']
// Never held, so every older copy (which predates them) keeps them held, as held lines of their own.
const NEVER_HELD_RELEASES = [...CHAMPIONS_RELEASE, ...V83_RELEASE, ...V83_PHOTOS_RELEASE, ...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE]
const championsHeldInCopies = () => NEVER_HELD_RELEASES.map((v) => `${v} released later without ever being held (${CHAMPIONS_RELEASE.includes(v) ? 'CHAMPIONS_RELEASE' : V83_RELEASE.includes(v) ? 'V83_RELEASE' : V83_PHOTOS_RELEASE.includes(v) ? 'V83_PHOTOS_RELEASE' : PUSH_RELEASE.includes(v) ? 'PUSH_RELEASE' : AD_TEST_RELEASE.includes(v) ? 'AD_TEST_RELEASE' : VIDEO_MEASUREMENT_RELEASE.includes(v) ? 'VIDEO_MEASUREMENT_RELEASE' : LONG_VIDEO_RELEASE.includes(v) ? 'LONG_VIDEO_RELEASE' : AD_CAMPAIGNS_RELEASE.includes(v) ? 'AD_CAMPAIGNS_RELEASE' : VIDEO_ADS_RELEASE.includes(v) ? 'VIDEO_ADS_RELEASE' : CREATOR_PATH_RELEASE.includes(v) ? 'CREATOR_PATH_RELEASE' : 'SHARED_POSTS_RELEASE'}; older test copies only)`)
const newHeldLines = (root) => [...new Map([join(BEFORE_SP_UX_003_RELEASE, 'members-held-migrations.txt'), join(BEFORE_SP_ACT_001_RELEASE, 'members-held-migrations.txt'), join(BEFORE_REFERRAL_RELEASE, 'members-held-migrations.txt'), join(BEFORE_SAMPLE_MEDIA_RELEASE, 'members-held-migrations.txt'), join(BEFORE_UX13_RELEASE, 'members-held-migrations.txt'), join(BEFORE_PRODUCT003_RELEASE, 'members-held-migrations.txt'), join(BEFORE_SP004A_RELEASE, 'members-held-migrations.txt'), join(BEFORE_SP005A_RELEASE, 'members-held-migrations.txt'), join(BEFORE_SP007_RELEASE, 'members-held-migrations.txt'), join(BEFORE_DESIGN_V3_RELEASE, 'members-held-migrations.txt'), join(BEFORE_V81_RELEASE, 'members-held-migrations.txt'), join(BEFORE_CHAMPIONS_RELEASE, 'members-held-migrations.txt'), 'supabase/members-held-migrations.txt']
  .flatMap((f) => readFileSync(join(root, f), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > '20270117000000'))
  .concat(championsHeldInCopies()).sort((x, y) => x.slice(0, 14).localeCompare(y.slice(0, 14))).map((l) => [l.slice(0, 14), l])).values()]
const laterHeld = (root) => [
  ...readFileSync(join(root, BEFORE_WAVE2_RELEASE, 'members-held-migrations.txt'), 'utf8').split('\n')
    .filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > '20270116000000'),
  ...newHeldLines(root),
].map((l) => `${l}\n`).join('')
const LATER_HELD = laterHeld('.').split('\n').filter(Boolean).map((l) => l.slice(0, 14))
const NEW_HELD = newHeldLines('.').map((l) => l.slice(0, 14))
// The Wave 2 member Production release (founder authorization of December 5, 2026, docs/sp-ux-002/STAGING-WAVE2-SESSION.md
// section 4): Wave 2's creator post labels and D4 flag reconciliation, every switch off.
const WAVE2_RELEASE = ['20270117000000']
// The SP-UX-003 member Production release (docs/sp-ux-003/PRODUCTION-VERIFICATION.md section 4): reading-v3 (D1) and
// Discover eligibility (D7), no switch.
const SP_UX_003_RELEASE = ['20270118000000', '20270118100000']
// The SP-ACT-001 member Production release (docs/sp-act-001/ACCEPTANCE-PACKAGE.md sections 3 and 4): the eight
// migrations together in one apply, registration_funnel off and the sample publishing queue created paused.
const SP_ACT_001_RELEASE = ['20270119000000', '20270120000000', '20270121000000', '20270122000000', '20270123000000', '20270124000000', '20270124100000', '20270124200000']
// The referral auto-confirm member Production release, on its own after SP-ACT-001 (founder decision D3, Dec 7, 2026):
// one migration, the switch referral_auto_confirm created off.
const REFERRAL_RELEASE = ['20270124300000']
// The SP-ACT-001 sample media member Production release, on its own after the referral release (founder authorization
// of Gate 4, Dec 8, 2026): one migration; nothing becomes visible until the owner applies reviewed image batches.
const SAMPLE_MEDIA_RELEASE = ['20270125000000']
// The SP-UX-002 v1.3 Groups A and B member Production release (founder acceptance of Dec 10, 2026; Production
// authorization requested in docs/sp-ux-002/v1.3/13-PRODUCTION-AUTHORIZATION-REQUEST.md): four migrations, every switch
// off; the Group D migrations 20270126400000 and 20270126500000 stay held.
const UX13_RELEASE = ['20270126000000', '20270126100000', '20270126300000', '20270126600000']
// The SP-PRODUCT-003 member Production release (founder Staging acceptance and Production release authorization, Dec 13,
// 2026; docs/sp-product-003/PRODUCTION-RELEASE.md): IR-1's registration name guard, Packages A to F, the bell correction
// and the Package A earning rules compatibility fix, every new switch off. PTS-2 (20270126800000) and Group D
// (20270126400000, 20270126500000) stay held.
const PRODUCT003_RELEASE = ['20270126700000', '20270126900000', '20270127000000', '20270127100000', '20270127200000', '20270127300000', '20270127400000', '20270127500000', '20270127600000']
// The SP-PRODUCT-004A member Production release (founder Staging acceptance and Production release authorization pending,
// docs/sp-product-004): the thirteen SP-PRODUCT-004 and 004A migrations in one apply, released together with 004B. Every new
// switch is created off and is activated individually after the apply, the 004A switches and 004B's (take_v2, take_capture,
// take_sequencing, composer_v2, creator_styling, live_camera) alike. PTS-2 (20270126800000) and Group D (20270126400000,
// 20270126500000) stay held.
const SP004A_RELEASE = ['20270127700000', '20270127800000', '20270127900000', '20270128000000', '20270128100000', '20270128200000', '20270128300000', '20270128400000', '20270128500000', '20270128600000', '20270128700000', '20270128800000', '20270128900000']
// SP-PRODUCT-005A (founder scope decision, Dec 19, 2026: Option A): the interface foundations and the program switches only.
const SP005A_RELEASE = ['20270129000000', '20270129200000']
// The SP-PRODUCT-007 visual first member Production release (founder decision, Dec 23, 2026: visual first confirmed for
// Production, without the deferred SP-PRODUCT-005 economics, leaderboards or policies; Production release authorization
// pending): visual first, the video poster backfill, the Clique strip performance, and SP-PRODUCT-005 B3.5 sequenced
// mentions, the newest definition of app_features before visual first (its switch stays off). Every new switch created off.
const SP007_RELEASE = ['20270129800000', '20270130500000', '20270130600000', '20270130700000', '20270130900000']
// The premium redesign (design_v3) member Production release (founder-approved concepts, round 6, Dec 24, 2026; Production
// release authorization pending): SP-UX-002 v1.3 first-run interests reach My Interests (20270131000000, founder decision
// Dec 24: "Include 426"), the design_v3 interface switch, created off, with app_features naming it, and the v8 small reads
// (20270131300000, founder-approved v8 concepts, Dec 25, 2026; read only, behind design_v3). Nothing economic, no
// leaderboard, no policy (docs/design-v3/PRODUCTION-RELEASE.md). The v8 reactions reads (20270131200000) and Champions
// photos (20270131400000) stay held: they use objects only held SP-UX-002 v1.3 Group D and SP-PRODUCT-005 migrations create.
const DESIGN_V3_RELEASE = ['20270131000000', '20270131100000', '20270131300000']
// The Splitpost v8.1 direct Production update (founder instruction, Dec 25, 2026: "Proceed with the following improvements
// directly against main, using a Production-targeted PR"; Production release authorization pending): post colour skins
// and long-form stories (20270131600000). No switch, nothing economic, no policy.
const V81_RELEASE = ['20270131600000']
// Held at the design_v3 release because they depend on held migrations (heldDependencies, checked in its test).
const DESIGN_V3_STAYS_HELD = { '20270131200000': ['20270126500000'], '20270131400000': ['20270126500000', '20270129400000', '20270129550000', '20270130100000'] }
// The newest migration the newest release fixture (the hold before SP-PRODUCT-005A) knows. Migrations written after it are
// held in the repository's list until their own release: the SP-PRODUCT-005A test checks they are exactly those and all
// held. The older release tests reason about the fixtures, so they set the later ones aside: they count only migrations up
// to this one, and every copy they build keeps the later ones held, as the repository does.
const NEWEST_FIXTURE_MIGRATION = '20270130300000'
const fixtureMigrations = () => readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v <= NEWEST_FIXTURE_MIGRATION)
// The newest migration the hold before the SP-PRODUCT-007 visual first release knows.
const NEWEST_SP007_FIXTURE_MIGRATION = '20270130900000'
// The later migrations each older copy keeps held: as the hold before the SP-PRODUCT-007 release had them (those up to
// NEWEST_SP007_FIXTURE_MIGRATION), as the hold before the design_v3 release had the next ones (up to
// NEWEST_DESIGN_V3_FIXTURE_MIGRATION), then the repository's list for migrations written after it.
// The newest migration the hold before the premium redesign (design_v3) release knows.
const NEWEST_DESIGN_V3_FIXTURE_MIGRATION = '20270131400000'
// The newest migration the hold before the v8.1 direct Production update knows.
const NEWEST_V81_FIXTURE_MIGRATION = '20270131600000'
const heldSinceFixtures = () => [
  ...read(`${BEFORE_SP007_RELEASE}/members-held-migrations.txt`).split('\n').filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > NEWEST_FIXTURE_MIGRATION),
  ...read(`${BEFORE_DESIGN_V3_RELEASE}/members-held-migrations.txt`).split('\n').filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > NEWEST_SP007_FIXTURE_MIGRATION && l.slice(0, 14) <= NEWEST_DESIGN_V3_FIXTURE_MIGRATION),
  ...read(`${BEFORE_V81_RELEASE}/members-held-migrations.txt`).split('\n').filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > NEWEST_DESIGN_V3_FIXTURE_MIGRATION && l.slice(0, 14) <= NEWEST_V81_FIXTURE_MIGRATION),
  ...[...read('supabase/members-held-migrations.txt').split('\n').filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > NEWEST_V81_FIXTURE_MIGRATION), ...championsHeldInCopies()].sort(),
]
// The later migrations the repository's own list holds now.
const heldNowSinceFixtures = () => read('supabase/members-held-migrations.txt').split('\n').filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > NEWEST_FIXTURE_MIGRATION)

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
  // Phone notifications (founder approval of December 30, 2026): the deploy only. Nothing is offered or sent while the push_notifications switch is off.
  assert.equal(approvals.pushNotificationsFunctionApproved, true, 'push-notifications may be deployed to member Production')
  // SP-UX-002 UX-47: advertising stays off member Production (no switch, no live campaign) until approved.
  assert.equal(approvals.adsApproved, false, 'advertising is not approved for member Production')
  assert.deepEqual(Object.keys(approvals).filter((k) => !k.startsWith('_')).sort(), ['adsApproved', 'invitationsApproved', 'photosApproved', 'postMediaFunctionApproved', 'pushNotificationsFunctionApproved', 'waitlistBridgeFunctionApproved'])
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
  // SP-MVP-EXT-001 streams A, B and C (foundations, switches off): held until an authorized integrated release (classification: D03).
  // SP-MVP-EXT-001 B2 (20270109000000: correction proposals, hybrid outcomes, real provider gate; switches off): held with them.
  // SP-MVP-EXT-001 C2 (the Clique loyalty engine, switch clique_loyalty off): held until the founder approves a loyalty configuration and an integrated release.
  // SP-MVP-EXT-001 stream D (20270111000000, Discover ranking, switch goal_discover off): held with them.
  // SP-MVP-EXT-001 round 3 stream T (20270112000000, taxonomy review and privacy, switch taxonomy_delegated_review off): held with them.
  // SP-MVP-EXT-001 round 3 stream L (20270113000000, loyalty structure and integrity governance on C2): held with C2.
  // Member Production release (doc 40, founder authorization of December 4, 2026): 20261225000000 out of order, then the fifteen
  // SP-MVP-EXT-001 migrations in one apply, every switch off. Four stay held. The hold as it stood before the release is
  // kept in scripts/fixtures/members-before-release, where the hold rule proofs below still run.
  // Wave 2 member Production release (founder authorization of December 5, 2026): 20270117000000, every switch off. The
  // same four stay held. The hold as it stood before it is kept in scripts/fixtures/members-before-wave2-release.
  const heldNow = run('held').trim().split('\n')
  // After Wave 2, each new migration is held until its own reviewed release (NEW_HELD: SP-UX-003's reading-v3 20270118000000).
  // SP-UX-003 (20270118000000 and 20270118100000) is released on its own; the same four stay held.
  // SP-ACT-001 (20270119000000 to 20270124100000) is released on its own; the same four stay held.
  assert.deepEqual(heldNow, ['20261223000000', '20261224000000', '20261226000000', '20261227000000', ...NEW_HELD.filter((v) => !SP_UX_003_RELEASE.includes(v) && !SP_ACT_001_RELEASE.includes(v) && !REFERRAL_RELEASE.includes(v) && !SAMPLE_MEDIA_RELEASE.includes(v) && !UX13_RELEASE.includes(v) && !PRODUCT003_RELEASE.includes(v) && !SP004A_RELEASE.includes(v) && !SP005A_RELEASE.includes(v) && !SP007_RELEASE.includes(v) && !DESIGN_V3_RELEASE.includes(v) && !V81_RELEASE.includes(v) && !NEVER_HELD_RELEASES.includes(v))])
  // SP-MVP-EXT-001 round 3 stream A (20270114000000, the classification gate fails closed on prices; no switch): held with them.
  // Round 3 release governance (20270115000000, follow source suppression in app_my_audience; no switch): held until an authorized release.
  // Round 3 legacy handover (20270116000000, legacy content issuance retired once clique_loyalty is enabled; replaces app_features): held with C2 and T.
  const unheld = run('unheld').trim().split('\n')
  assert.ok(!unheld.includes('20261223000000') && !unheld.includes('20261224000000') && !unheld.includes('20261226000000') && !unheld.includes('20261227000000') && unheld.includes('20261222000000'))
  assert.ok(unheld.includes('20261225000000'), 'the official account migration is released (out of order)')
  for (const v of WAVE2_RELEASE) assert.ok(unheld.includes(v), `${v} is released (Wave 2)`)
  for (const v of SP_UX_003_RELEASE) assert.ok(unheld.includes(v), `${v} is released (SP-UX-003)`)
  for (const v of SP_ACT_001_RELEASE) assert.ok(unheld.includes(v), `${v} is released (SP-ACT-001)`)
  for (const v of REFERRAL_RELEASE) assert.ok(unheld.includes(v), `${v} is released (referral auto-confirm)`)
  for (const v of SAMPLE_MEDIA_RELEASE) assert.ok(unheld.includes(v), `${v} is released (sample media)`)
  for (const v of UX13_RELEASE) assert.ok(unheld.includes(v), `${v} is released (SP-UX-002 v1.3 Groups A and B)`)
  for (const v of PRODUCT003_RELEASE) assert.ok(unheld.includes(v), `${v} is released (SP-PRODUCT-003)`)
  for (const v of SP004A_RELEASE) assert.ok(unheld.includes(v), `${v} is released (SP-PRODUCT-004A)`)
  for (const v of SP005A_RELEASE) assert.ok(unheld.includes(v), `${v} is released (SP-PRODUCT-005A)`)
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
  // SP-UX-002 M6 (Discover affinity, built inactive behind its switch): independent of the held ones, and pushed (at the founder's gate).
  assert.ok(unheld.includes('20261231900000'))
  // SP-MVP-EXT-001 (streams A to D, round 2 and round 3, every switch off): released together in one apply.
  for (const v of ['20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270106500000', '20270108000000', '20270109000000', '20270110000000', '20270111000000', '20270112000000', '20270113000000', '20270114000000', '20270115000000', '20270116000000']) assert.ok(unheld.includes(v), `${v} is released`)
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
  // Out of order is refused, not forced: neither plan nor apply passes --include-all, so the pinned CLI stops when a
  // pending migration is older than the newest one recorded (releasing 20261223000000 to 20261227000000 after the
  // independent ones, or one SP-MVP-EXT-001 migration after a later stream's). Allowing it is its own reviewed change
  // (docs/sp-mvp-ext-001/17-HELD-RELEASE-PLAN.md section 3).
  assert.ok(!/include-all/.test(noComments(mw)), 'member Production never pushes out of order without a reviewed change')
  assert.equal((noComments(mw).match(/db push --db-url "\$MEMBERS_PRODUCTION_DATABASE_URL"/g) ?? []).length, 3, 'plan, apply-foundation and apply: the same prepared folder')
  // Every migration from 20270104000000 on is in the release; a new one is held until its own reviewed release.
  const ext = readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v >= '20270104000000' && !LATER_HELD.includes(v))
  assert.deepEqual(ext, ['20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270106500000', '20270108000000', '20270109000000', '20270110000000', '20270111000000', '20270112000000', '20270113000000', '20270114000000', '20270115000000', '20270116000000'], 'a migration newer than the release must be added to supabase/members-held-migrations.txt')
  // After it, Wave 2 (20270117000000) is released on its own; any newer migration is held until its own reviewed release.
  for (const v of readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > '20270116000000')) assert.ok(WAVE2_RELEASE.includes(v) || SP_UX_003_RELEASE.includes(v) || SP_ACT_001_RELEASE.includes(v) || REFERRAL_RELEASE.includes(v) || SAMPLE_MEDIA_RELEASE.includes(v) || UX13_RELEASE.includes(v) || PRODUCT003_RELEASE.includes(v) || SP004A_RELEASE.includes(v) || SP005A_RELEASE.includes(v) || SP007_RELEASE.includes(v) || DESIGN_V3_RELEASE.includes(v) || V81_RELEASE.includes(v) || NEVER_HELD_RELEASES.includes(v) || heldNow.includes(v), `${v} is newer than the release and must be held`)
  // Staging receives every approved migration.
  for (const f of ['deploy-db-staging.yml']) assert.ok(!/members-held-migrations|members-subset\.sh/.test(read(`.github/workflows/${f}`)), `${f} must not read the member Production hold`)
})

// definedObjects (the objects a migration creates or replaces: functions, views, tables and triggers,
// by name) lives in scripts/db/members-held-guard.mjs with the full hold rules (R1 to R4).

test('an independent migration redefines nothing and uses nothing that only a held migration creates', () => {
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const held = run('held').trim().split('\n').filter(Boolean)
  const independent = run('independent').trim().split('\n').filter(Boolean)
  // Controlled early access (founder, Nov 29): the early access cohort and pilot baseline, and member
  // policy acceptance, reach member Production without the held migrations.
  // The SP-GAM-003 release (20261230000000, 20261231000000, 20261231100000) joins them.
  // The SP-UX-001 baseline (20261231400000, work package M) joins them, then its refinement (20261231500000, M2)
  // and the viewer counts switch (20261231600000, M3), then SP-UX-002's Home reposts (20261231700000, M4), pilot cap configuration (20261231800000, M5), Discover affinity (20261231900000, M6, inactive), Post Connection Score (20261231910000, M6b) and ads lifecycle (20261231920000, UX-47).
  // The member Production release (doc 40) adds the official account (20261225000000, out of order) and SP-MVP-EXT-001.
  assert.deepEqual(independent, ['20261225000000', '20261228000000', '20261229000000', '20261230000000', '20261231000000', '20261231100000', '20261231200000', '20261231300000', '20261231400000', '20261231500000', '20261231600000', '20261231700000', '20261231800000', '20261231900000', '20261231910000', '20261231920000',
    '20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270106500000', '20270108000000', '20270109000000',
    '20270110000000', '20270111000000', '20270112000000', '20270113000000', '20270114000000', '20270115000000', '20270116000000',
    // The Wave 2 member Production release (founder authorization of December 5, 2026).
    '20270117000000',
    // The SP-UX-003 member Production release.
    '20270118000000', '20270118100000',
    // The SP-ACT-001 member Production release.
    ...SP_ACT_001_RELEASE,
    // The referral auto-confirm member Production release.
    ...REFERRAL_RELEASE, ...SAMPLE_MEDIA_RELEASE, ...UX13_RELEASE, ...PRODUCT003_RELEASE, ...SP004A_RELEASE, ...SP005A_RELEASE, ...SP007_RELEASE, ...DESIGN_V3_RELEASE, ...V81_RELEASE, ...NEVER_HELD_RELEASES])
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  const file = (v) => files.find((f) => f.startsWith(`${v}_`))
  const heldObjects = held.flatMap((v) => definedObjects(read(`supabase/migrations/${file(v)}`)))
  const heldNames = new Set(heldObjects.map((o) => o.name))
  // Objects that only held migrations create (not already created by an unheld one).
  const unheldCreated = new Set(
    files.filter((f) => !held.includes(f.slice(0, 14)) && !independent.includes(f.slice(0, 14))).flatMap((f) => definedObjects(read(`supabase/migrations/${f}`)).map((o) => o.name)),
  )
  const heldOnly = [...heldNames].filter((n) => !unheldCreated.has(n))
  // A held migration newer than an independent one (SP-MVP-EXT-001: 20270106000000 replaces app_features, last defined by the
  // independent 20261231700000) runs after it everywhere, so only the held migrations older than each independent one constrain it.
  const heldNamesBefore = (v) => new Set(held.filter((h) => h < v).flatMap((h) => definedObjects(read(`supabase/migrations/${file(h)}`))).map((o) => o.name))
  // The full rules (R1 to R4, scripts/db/members-held-guard.mjs): held migrations of ANY age, names assembled from
  // pieces, columns, switches and constraint values, redefinitions in use, and static constraint rewrites.
  assert.deepEqual(heldGuardProblems('.'), [])
  // The sixteen migrations of the member Production release (doc 40) are one release unit, not independent
  // migrations pushed ahead of held ones: heldGuardProblems above (R1 to R4) and the release proof below check them.
  // The per-migration shape rules here keep applying to every other independent migration.
  // (Wave 2's 20270117000000, released on its own after that unit, is held to these rules as well.)
  const releaseUnit = new Set(['20261225000000', ...readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((x) => x >= '20270104000000' && x <= '20270116000000')])
  // The one reviewed exception to "only a function may be replaced" (founder decision, Dec 7, 2026, SP-ACT-001 option a):
  // 20270121000000 replaces the two member views to add active sample creators. Only this migration and only these two
  // views; every other rule below still applies to it, and the check after the loop pins what the replacement may be.
  const REVIEWED_VIEW_REPLACEMENTS = { '20270121000000': ['social.listed_members', 'social.visible_members'] }
  const reviewedView = (v, o) => o.kind === 'view' && o.replace && (REVIEWED_VIEW_REPLACEMENTS[v] ?? []).includes(o.name)
  // The one reviewed exception to "drops no function" (referral auto-confirm release, 20270124300000): PostgreSQL changes
  // the columns a function returns only by dropping and creating it, so the founder's referral queue (created by
  // 20261205000000, on member Production, never touched by a held migration) is dropped and created again with two more
  // columns. Only this migration and only this function; the check after the loop pins that it keeps the same
  // arguments, the founder check, security definer with an empty search path, and exactly the original grants.
  const REVIEWED_FUNCTION_REBUILDS = { '20270124300000': ['public.app_founder_referral_queue'] }
  // Rebuilds inside one release (SP-UX-002 v1.3 Groups A and B): 20270126600000 drops and creates again
  // public.app_home_page, which 20270126100000 creates and which goes to member Production in the same apply. It never
  // exists there before that apply, so nothing outside the release can depend on it. Pinned after the loop: created only
  // by the release, the same arguments, and exactly the same grants (signed-in members only).
  const IN_RELEASE_REBUILDS = { '20270126600000': [['public.app_home_page', 'text, timestamptz, uuid, integer', '20270126100000']] }
  // A held migration that redefines a function rebuilt inside a release is a separate matter, not part of that exception:
  // SP-PRODUCT-004's own posts on Home (20270127700000, held, newer than the release) replaces public.app_home_page in
  // place (create or replace, never a drop), with the same arguments and no grant of its own, so who may call it never
  // changes. It reaches member Production only with its own reviewed release. Pinned after the loop. The SP-PRODUCT-004A
  // release is that release: 20270127700000 is now a released redefinition, held to exactly the same in-place checks, and
  // no held migration redefines a rebuilt function.
  const HELD_REDEFINITIONS = {}
  const RELEASED_REDEFINITIONS = { 'public.app_home_page': ['20270127700000'] }
  const reviewedRebuild = (v, o) => o.kind === 'function' && ((REVIEWED_FUNCTION_REBUILDS[v] ?? []).includes(o.name) || (IN_RELEASE_REBUILDS[v] ?? []).some(([n]) => n === o.name))
  // A reviewed superseding migration (REVIEWED_SUPERSEDING_MIGRATIONS, R5 in heldGuardProblems above) carries objects of
  // older held migrations, exactly the ones its entries name: those names are set aside here, nothing else. The v8.1
  // Champions release test pins that every such definition is copied word for word and changes nothing where the held
  // chain ran.
  const supersededBy = (v) => new Set(REVIEWED_SUPERSEDING_MIGRATIONS.filter(([sv]) => sv === v).flatMap(([, , objs]) => objs))
  for (const v of independent.filter((x) => !releaseUnit.has(x))) {
    const heldNames = new Set([...heldNamesBefore(v)].filter((n) => !supersededBy(v).has(n)))
    // What an earlier released superseding migration provides counts as released (20270131800000 reads
    // ops.champions_excluded from 20270131700000).
    const providedBefore = new Set(REVIEWED_SUPERSEDING_MIGRATIONS.filter(([sv]) => sv < v && independent.includes(sv)).flatMap(([, , objs]) => objs))
    const heldOnly = [...heldNames].filter((n) => !unheldCreated.has(n) && !providedBefore.has(n))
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
      assert.ok(!o.replace || o.kind === 'function' || reviewedView(v, o), `${v} replaces the ${o.kind} ${o.name}: only a function may be replaced`)
      assert.ok(!heldNames.has(o.name), `${v} defines ${o.name}, which a held migration defines or replaces`)
      assert.ok(!unheldCreated.has(o.name) || o.replace || o.kind === 'trigger' || renamed.has(o.name) || reviewedRebuild(v, o), `${v} creates ${o.name}, which already exists`)
    }
    // (A reviewed superseded use, REVIEWED_SUPERSEDED_USES, is checked by heldGuardProblems above: the earlier migration's
    // unguarded read and the superseding migration's guarded one, nothing else, so neither is counted here.)
    for (const n of heldOnly) if (n.includes('.') && !REVIEWED_SUPERSEDED_USES.some(([o, uv, , , sv]) => o === n && (uv === v || sv === v))) assert.ok(!code.includes(n), `${v} uses ${n}, which only a held migration creates`)
    const rebuilt = [...(REVIEWED_FUNCTION_REBUILDS[v] ?? []).map((n) => new RegExp(`\\bdrop\\s+function\\s+${n.replace('.', '\\.')}\\(\\);`, 'g')),
      ...(IN_RELEASE_REBUILDS[v] ?? []).map(([n, args]) => new RegExp(`\\bdrop\\s+function\\s+${n.replace('.', '\\.')}\\(${args.replace(/[(),]/g, '\\$&')}\\);`, 'g'))]
    const codeLessRebuilds = rebuilt.reduce((c, r) => c.replace(r, ''), code)
    assert.ok(!/\bdrop\s+(function|view)\b/i.test(codeLessRebuilds) && !/\balter\s+view\b/i.test(code), `${v} drops a function or view, or alters a view`)
  }
  // The reviewed view exception stays exactly as reviewed. Each view in 20270121000000 is the earlier definition
  // (20261225000000) word for word, then one more union branch: active sample creators only (kind 'sample_creator',
  // not retired), the same three columns, and in visible_members the same block and suspension rules as the official
  // account. Nothing grants the views to anyone (members read them only through definer functions) and nothing sets
  // view options, so the replacement keeps the existing access.
  assert.deepEqual(Object.keys(REVIEWED_VIEW_REPLACEMENTS), ['20270121000000'])
  const viewDef = (v, name) => {
    const m = stripComments(read(`supabase/migrations/${file(v)}`)).match(new RegExp(`create or replace view ${name.replace('.', '\\.')} as([\\s\\S]*?);`))
    assert.ok(m, `${v} defines ${name}`)
    return m[1].replace(/\s+/g, ' ').trim()
  }
  const officialBranch = viewDef('20261225000000', 'social.visible_members').split(' union all ')[1]
  const exclusionRules = officialBranch.slice(officialBranch.indexOf(' where ') + ' where '.length)
  for (const name of REVIEWED_VIEW_REPLACEMENTS['20270121000000']) {
    const before = viewDef('20261225000000', name)
    const after = viewDef('20270121000000', name)
    assert.ok(after.startsWith(`${before} union all `), `20270121000000 keeps the earlier ${name} word for word`)
    const added = after.slice(before.length + ' union all '.length)
    assert.ok(!added.includes(' union '), `20270121000000 adds one branch to ${name}`)
    const where = name === 'social.visible_members' ? exclusionRules : 'p.username is not null and p.display_name is not null'
    assert.equal(added, `select p.id, p.username, p.display_name from public.profiles p join ops.managed_accounts m on m.user_id = p.id and m.kind = 'sample_creator' and m.retired_at is null where ${where}`)
  }
  const sampleSql = stripComments(read(`supabase/migrations/${file('20270121000000')}`)).toLowerCase()
  assert.ok(!/\bgrant\b[^;]*\b(listed|visible)_members\b/.test(sampleSql) && !/security_(invoker|barrier)/.test(sampleSql), '20270121000000 grants nothing on the views and sets no view options')
  assert.match(sampleSql, /alter table ops\.managed_accounts enable row level security;\s*revoke all on table ops\.managed_accounts from public, anon, authenticated, service_role;/)
  // The reviewed function rebuild stays exactly as reviewed: dropped once and created again right after, with the same
  // (empty) arguments, the founder check, security definer and an empty search path, and exactly the grants the original
  // (20261205000000) gave it, so who may call it does not change.
  assert.deepEqual(REVIEWED_FUNCTION_REBUILDS, { '20270124300000': ['public.app_founder_referral_queue'] })
  assert.deepEqual(IN_RELEASE_REBUILDS, { '20270126600000': [['public.app_home_page', 'text, timestamptz, uuid, integer', '20270126100000']] })
  for (const [v, list] of Object.entries(IN_RELEASE_REBUILDS)) {
    for (const [n, args, creator] of list) {
      assert.ok(UX13_RELEASE.includes(v) && UX13_RELEASE.includes(creator) && creator < v, `${n}: rebuilt and created inside one release`)
      const creators = readdirSync('supabase/migrations').filter((f) => new RegExp(`\\bcreate\\s+(or\\s+replace\\s+)?function\\s+${n.replace('.', '\\.')}\\s*\\(`).test(stripComments(read(`supabase/migrations/${f}`)).toLowerCase())).map((f) => f.slice(0, 14))
      // Among the migrations member Production receives; a held redefinition is not part of this exception (pinned below).
      assert.deepEqual(creators.filter((x) => !held.includes(x)), [creator, v, ...(RELEASED_REDEFINITIONS[n] ?? [])], `${n} is created only by ${creator}, rebuilt only by ${v} and later replaced in place only by the reviewed released redefinitions`)
      assert.deepEqual(creators.filter((x) => held.includes(x)), HELD_REDEFINITIONS[n] ?? [], `${n}: the held migrations that redefine it are exactly the reviewed ones`)
      const grants = (ver) => [...stripComments(read(`supabase/migrations/${file(ver)}`)).toLowerCase().matchAll(new RegExp(`^(revoke|grant)[^;]*\\b${n.replace('.', '\\.')}\\(${args.replace(/[(),]/g, '\\$&')}\\)[^;]*;`, 'gm'))].map((m) => m[0].replace(/\s+/g, ' '))
      assert.deepEqual(grants(v), grants(creator), `${n} keeps exactly its grants`)
      assert.deepEqual(grants(v), [`revoke all on function ${n}(${args}) from public, anon;`, `grant execute on function ${n}(${args}) to authenticated;`])
      const sig = (ver) => stripComments(read(`supabase/migrations/${file(ver)}`)).toLowerCase().match(new RegExp(`create\\s+function\\s+${n.replace('.', '\\.')}\\(([^)]*)\\)`))[1].replace(/\s+/g, ' ')
      assert.equal(sig(v), sig(creator), `${n} keeps the same arguments`)
      for (const r of RELEASED_REDEFINITIONS[n] ?? []) assert.ok(r > v && SP004A_RELEASE.includes(r) && !held.includes(r), `${r}: released with SP-PRODUCT-004A, newer than the release that rebuilt ${n}`)
      for (const h of [...(HELD_REDEFINITIONS[n] ?? []), ...(RELEASED_REDEFINITIONS[n] ?? [])]) {
        assert.ok(h > v && !UX13_RELEASE.includes(h) && !PRODUCT003_RELEASE.includes(h) && (SP004A_RELEASE.includes(h) ? (RELEASED_REDEFINITIONS[n] ?? []).includes(h) : held.includes(h)), `${h}: newer than the release that rebuilt ${n}, and held or a reviewed released redefinition`)
        const hsql = stripComments(read(`supabase/migrations/${file(h)}`)).toLowerCase()
        assert.ok(!new RegExp(`\\bdrop\\s+function\\s+(if\\s+exists\\s+)?${n.replace('.', '\\.')}\\b`).test(hsql), `${h} replaces ${n} in place, never dropping it`)
        assert.equal(hsql.match(new RegExp(`create\\s+or\\s+replace\\s+function\\s+${n.replace('.', '\\.')}\\(([^)]*)\\)`))?.[1].replace(/\s+/g, ' '), sig(creator), `${h} keeps the same arguments for ${n}`)
        assert.deepEqual(grants(h), [], `${h} changes no grant on ${n}`)
      }
    }
  }
  assert.deepEqual(HELD_REDEFINITIONS, {})
  assert.deepEqual(RELEASED_REDEFINITIONS, { 'public.app_home_page': ['20270127700000'] })
  for (const hs of Object.values(HELD_REDEFINITIONS)) for (const h of hs) assert.ok(held.includes(h), `${h} stays held`)
  for (const rs of Object.values(RELEASED_REDEFINITIONS)) for (const r of rs) assert.ok(!held.includes(r) && SP004A_RELEASE.includes(r), `${r} is released with SP-PRODUCT-004A`)
  {
    const grants = (sql) => [...sql.matchAll(/^(revoke|grant)[^;]*\bpublic\.app_founder_referral_queue\b[^;]*;/gm)].map((m) => m[0].replace(/\s+/g, ' '))
    const original = stripComments(read(`supabase/migrations/${file('20261205000000')}`)).toLowerCase()
    const rebuild = stripComments(read(`supabase/migrations/${file('20270124300000')}`)).toLowerCase()
    assert.deepEqual(grants(rebuild), grants(original))
    assert.deepEqual(grants(original), ['revoke all on function public.app_founder_referral_queue() from public, anon;', 'grant execute on function public.app_founder_referral_queue() to authenticated;'])
    assert.equal(rebuild.match(/\bdrop\s+function\b/g)?.length, 1, '20270124300000 drops one function')
    const m = rebuild.match(/drop function public\.app_founder_referral_queue\(\);\s*create function public\.app_founder_referral_queue\(\)\s*returns table \(([^)]*)\)\s*language plpgsql\s*stable\s*security definer\s*set search_path = ''\s*as \$\$\s*declare\s*v_uid uuid := social\.current_founder\(\);/)
    assert.ok(m, '20270124300000 creates the queue again at once: no arguments, security definer, empty search path, founder check first')
    assert.ok(m[1].replace(/\s+/g, ' ').startsWith('award_id bigint, referrer_username text, referred_username text, first_follow_username text, created_at timestamptz, '), 'the original columns come first, unchanged')
  }
  // No other migration replaces a view.
  for (const v of independent.filter((x) => !releaseUnit.has(x))) for (const o of definedObjects(read(`supabase/migrations/${file(v)}`))) if (o.kind === 'view' && o.replace) assert.ok(reviewedView(v, o), `${v} replaces the view ${o.name}`)
  // The rule itself catches a break: a migration replacing a held migration's function would be refused.
  assert.ok(definedObjects('create or replace function public.app_ad_for() returns jsonb as $$ select 1 $$;').some((o) => o.replace && heldNames.has(o.name)))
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
  // (20261225000000, held when the baseline was pushed, is now released; the baseline still never touches its function.)
  assert.ok(definedObjects(read(`supabase/migrations/${file('20261225000000')}`)).some((o) => o.name === 'public.app_feed_items_page') && !/app_feed_items_page/.test(read(`supabase/migrations/${file('20261231400000')}`).replace(/--.*$/gm, '')))
  // (Only held migrations older than the baseline constrain it: the held SP-PRODUCT-007 20270130500000 replaces it long after.)
  assert.ok(!heldNamesBefore('20261231400000').has('public.app_feed_resurfaced'))
  // The SP-UX-001 refinement (M2) creates its own objects and replaces only three functions no held migration defines:
  // M's app_feed_resurfaced and app_discover_feed (same signatures) and the drain claim of 20261213000000. It never
  // touches app_feed_items_page.
  const m2 = definedObjects(read(`supabase/migrations/${file('20261231500000')}`))
  assert.deepEqual(m2.filter((o) => o.replace).map((o) => `${o.kind} ${o.name}`), ['function public.svc_media_drain_claim', 'function public.app_feed_resurfaced', 'function public.app_discover_feed'])
  // (Only held migrations older than M2 constrain it: the held SP-UX-003 D7 20270118100000 replaces app_discover_feed after it.)
  const heldBeforeM2 = heldNamesBefore('20261231500000')
  assert.ok(!heldBeforeM2.has('public.app_discover_feed'))
  for (const o of m2) assert.ok(!heldBeforeM2.has(o.name), `20261231500000 defines ${o.name}, which a held migration defines or replaces`)
  // (The SP-ACT-001 sample media 20270125000000, now released, replaces the drain claim after M2, keeping every
  // member rule and adding only its exemptions for staged sample images; no held migration defines it.)
  // (SP-PRODUCT-004's held 20270128400000, approved Dec 15, 2026, replaces the drain claim after both, keeping every rule
  // of 20270125000000 and adding the hold for a reported take's pieces; it runs after them everywhere, so, as for every
  // independent migration here, only held migrations older than 20270125000000 constrain it. Its rollback restores
  // 20270125000000's claim exactly: scripts/db/rollback-sp004-take-report-evidence-test.sh.)
  assert.ok(!heldNamesBefore('20270125000000').has('public.svc_media_drain_claim') && !heldBeforeM2.has('public.svc_media_drain_claim'))
  // (20270128400000 is released with SP-PRODUCT-004A: the migrations after 20270125000000 that replace the drain claim are
  // exactly 20270128400000 (released) and SP-PRODUCT-005C's held 20270129580000.)
  // (SP-PRODUCT-005C's held 20270129580000 replaces it again after 20270128400000: that claim word for word plus exactly two
  // additions, the hold for files of originals kept by permanent reactions and the expiry of unused permanence notices.
  // Its rollback restores 20270128400000's claim exactly: scripts/db/rollback-sp005-reaction-permanence-test.sh.)
  assert.deepEqual(held.filter((h) => definedObjects(read(`supabase/migrations/${file(h)}`)).some((o) => o.name === 'public.svc_media_drain_claim')), ['20270129580000'])
  assert.ok(SP004A_RELEASE.includes('20270128400000') && !held.includes('20270128400000'))
  assert.deepEqual(readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql') && f.slice(0, 14) > '20270125000000' && definedObjects(read(`supabase/migrations/${f}`)).some((o) => o.name === 'public.svc_media_drain_claim')).map((f) => f.slice(0, 14)), ['20270128400000', '20270129580000'])
  {
    const claim = (v) => read(`supabase/migrations/${file(v)}`).match(/create or replace function public\.svc_media_drain_claim[\s\S]*?\n\$\$;/)[0].split('\n')
    const before = claim('20270128400000')
    const after = claim('20270129580000')
    const added = after.filter((l, i, all) => all.slice(0, i).filter((x) => x === l).length >= before.filter((x) => x === l).length)
    assert.deepEqual(after.filter((l) => !added.includes(l)), before, '20270129580000 keeps 20270128400000\'s claim word for word, in order')
    assert.deepEqual(added.map((l) => l.trim()), [
      '-- SP-PRODUCT-005C (20270129580000): acceptances of the permanence notice never used within 24 hours.',
      "delete from social.reaction_permanence_acceptances a where a.accepted_at < pg_catalog.now() - interval '24 hours';",
      '-- SP-PRODUCT-005C (20270129580000): never a file of an original kept by permanent reactions.',
      "and not exists (select 1 from social.retained_originals h where h.state = 'retained' and (h.full_path = q.path or h.feed_path = q.path))",
    ])
  }
  assert.ok(definedObjects(read(`supabase/migrations/${file('20270125000000')}`)).some((o) => o.replace && o.name === 'public.svc_media_drain_claim'))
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
  // Held migrations older than M4 only: the held 20270106000000 replaces app_features after it, and the held SP-PRODUCT-003
  // Package A (20270126900000) replaces app_home_feed_page after it, and the held SP-PRODUCT-007 visual first (20270130500000)
  // replaces app_member_shares_page after it (see heldNamesBefore). A newer held replacement
  // can't make M4 depend on it; hold rule R1 refuses any pushed migration that redefines either while they are held.
  const heldBeforeM4 = heldNamesBefore('20261231700000')
  assert.ok(!heldBeforeM4.has('public.app_features') && !heldBeforeM4.has('public.app_member_shares_page') && !heldBeforeM4.has('public.app_home_feed_page') && !heldNames.has('public.app_member_follow_list'))
  // Package A replaced app_home_feed_page among the held migrations and is released with SP-PRODUCT-003; SP-PRODUCT-004's
  // own posts on Home (20270127700000, held, newer than M4) is now the only held migration that replaces it.
  assert.ok(PRODUCT003_RELEASE.includes('20270126900000'))
  // 20270127700000 is released with SP-PRODUCT-004A: no held migration replaces app_home_feed_page any more, and the only
  // migrations after Package A that replace it are exactly 20270127700000 and, since, SP-PRODUCT-007 visual first
  // (20270130500000, which adds its listing rule to the same signature; released with the SP-PRODUCT-007 visual first release).
  assert.deepEqual(held.filter((v) => definedObjects(read(`supabase/migrations/${file(v)}`)).some((o) => o.name === 'public.app_home_feed_page')), [])
  assert.ok(SP007_RELEASE.includes('20270130500000') && !held.includes('20270130500000'))
  assert.ok(SP004A_RELEASE.includes('20270127700000') && !held.includes('20270127700000'))
  assert.deepEqual(readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql') && f.slice(0, 14) > '20270126900000' && definedObjects(read(`supabase/migrations/${f}`)).some((o) => o.name === 'public.app_home_feed_page')).map((f) => f.slice(0, 14)), ['20270127700000', '20270130500000'])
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
  // Held migrations older than M5 only: the held 20270116000000 (the legacy handover) replaces sim.award, sim.award_core and
  // app_features after it (see heldNamesBefore).
  const heldBeforeM5 = heldNamesBefore('20261231800000')
  for (const o of m5) assert.ok(!heldBeforeM5.has(o.name), `20261231800000 defines ${o.name}, which an older held migration defines or replaces`)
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
  for (const o of definedObjects(m6sql)) assert.ok(!heldNamesBefore('20261231900000').has(o.name), `20261231900000 defines ${o.name}, which a held migration defines or replaces`)
  assert.match(m6sql, /insert into ops\.feature_switches \(feature, enabled\) values \('discover_affinity', false\);/)
  assert.ok(!/check \(feature in \('ads'/.test(m6sql), 'M6 must not hard-code the switch list')
  const m2sql = read(`supabase/migrations/${file('20261231500000')}`)
  const m2query = m2sql.slice(m2sql.indexOf('  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);\n  return query\n  -- The eligibility'))
  const m2end = 'limit least(greatest(coalesce(p_limit, 30), 1), 50);'
  assert.ok(m2query.indexOf(m2end) > 3000 && m6sql.includes(m2query.slice(0, m2query.indexOf(m2end) + m2end.length)), 'M6 keeps M2\'s For you query word for word')
  const m6code = m6sql.replace(/--.*$/gm, '')
  assert.ok(!/\bsim\.|\bads\.|app_feed_items_page|app_founder_set_switch|app_features|app_set_profile_details|post_views|post_opens|social\.shares\b/.test(m6code))
  // The member deploy test applies exactly the prepared folder, so the proof runs before every member Production apply.
  assert.match(read('scripts/db/members-workflow-test.sh'), /members-subset\.sh prepare "\$sub\/members" all/)
})

// ---------------------------------------------------------------------------
// The hold rules against synthetic bypasses (docs/sp-mvp-ext-001/17-HELD-RELEASE-PLAN.md section 2). Each case
// works on a temporary copy of the migration folder, the two lists, the approved checksums and members-subset.sh,
// never on the repository: a synthetic migration is approved there, listed as held or independent, and the rules
// must refuse it (or, for the controls, accept it).
// The two lists come from scripts/fixtures/members-before-release: the hold as it stood before the member
// Production release (doc 40), with twenty held, so the rules keep being proved against held SP-MVP-EXT-001
// migrations. The fixture test below ties that copy to the repository's lists.
const BEFORE_RELEASE = 'scripts/fixtures/members-before-release'
function holdFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'held-guard-'))
  cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
  for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    cpSync(f, join(dir, f))
  }
  for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_RELEASE, f), join(dir, 'supabase', f))
  appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), laterHeld('.'))
  const listed = (file, v) => appendFileSync(join(dir, 'supabase', file), `${v} synthetic fixture (test only)\n`)
  return {
    dir,
    add(version, name, sql, list) {
      const f = `${version}_${name}.sql`
      writeFileSync(join(dir, 'supabase/migrations', f), sql)
      appendFileSync(join(dir, 'supabase/approved-migrations.sha256'), `${createHash('sha256').update(sql).digest('hex')}  supabase/migrations/${f}\n`)
      listed(list === 'held' ? 'members-held-migrations.txt' : 'members-independent-migrations.txt', version)
    },
    // A release: the versions leave the held list and, being newer than held ones that stay, become independent.
    release(versions) {
      const p = join(dir, 'supabase/members-held-migrations.txt')
      writeFileSync(p, read(p).split('\n').filter((l) => !versions.includes(l.slice(0, 14))).join('\n'))
      for (const v of versions) listed('members-independent-migrations.txt', v)
    },
    problems: (opts) => heldGuardProblems(dir, opts),
    subset: (...a) => execFileSync('bash', [join(dir, 'scripts/db/members-subset.sh'), ...a], { encoding: 'utf8', cwd: dir }),
    done: () => rmSync(dir, { recursive: true, force: true }),
  }
}
const fn = (name, body) => `create function ${name}() returns integer language plpgsql security definer set search_path = '' as $$\ndeclare n integer;\nbegin\n${body}\n  return n;\nend;\n$$;\n`
const withFixture = (t) => { const fx = holdFixture(); try { t(fx) } finally { fx.done() } }

test('hold rule R2: a pushed migration using an object that only a NEWER held migration creates is refused (the bd5b3db rule alone accepted it)', () => withFixture((fx) => {
  // 20261231930000 is pushed (independent); taxonomy.versions comes from the held 20270104000000, which is newer.
  fx.add('20261231930000', 'synthetic_probe', fn('public.app_synthetic_probe', '  select count(*) into n from taxonomy.versions;'), 'independent')
  assert.ok(fx.subset('independent').includes('20261231930000'), 'members-subset.sh accepts it as independent')
  // The rule bd5b3db introduced looks only at held migrations OLDER than each independent one: it sees nothing.
  const mig = (v) => read(join(fx.dir, 'supabase/migrations', readdirSync(join(fx.dir, 'supabase/migrations')).find((f) => f.startsWith(v))))
  const olderHeld = fx.subset('held').trim().split('\n').filter((h) => h < '20261231930000')
  assert.ok(!olderHeld.some((h) => definedObjects(mig(h)).some((o) => o.name.startsWith('taxonomy.'))))
  const p = fx.problems()
  assert.ok(p.some((x) => x.startsWith('R2 20261231930000 uses taxonomy.versions with no existence guard, which only the held 20270104000000 creates')), p.join('\n'))
  assert.ok(p.some((x) => x.startsWith('R2 20261231930000 uses the schema taxonomy')), p.join('\n'))
}))

test('hold rule R2: a name assembled from pieces is a use unless behind an existence guard on that name', () => {
  withFixture((fx) => {
    fx.add('20261231930000', 'synthetic_pieces', fn('public.app_synthetic_pieces', "  execute 'select count(*) from ' || 'intel.' || 'post_labels' into n;"), 'independent')
    const p = fx.problems()
    assert.ok(p.some((x) => x.startsWith('R2 20261231930000 uses intel.post_labels (assembled from pieces) with no existence guard, which only the held 20270105000000 creates')), p.join('\n'))
  })
  withFixture((fx) => {
    // The accepted pattern (20261231500000 reads the official account this way): it exists only where the held one is applied.
    fx.add('20261231930000', 'synthetic_guarded', fn('public.app_synthetic_guarded', "  if pg_catalog.to_regclass('intel.' || 'post_labels') is not null then\n    execute 'select count(*) from ' || 'intel.' || 'post_labels' into n;\n  end if;"), 'independent')
    assert.deepEqual(fx.problems(), [])
  })
  withFixture((fx) => {
    // A guard counts only in the body it is in: guarded in one function, used plainly in another.
    fx.add('20261231930000', 'synthetic_split', fn('public.app_synthetic_has_labels', "  n := case when pg_catalog.to_regclass('intel.post_labels') is not null then 1 else 0 end;")
      + fn('public.app_synthetic_labels', '  select count(*) into n from intel.post_labels;'), 'independent')
    const p = fx.problems()
    assert.ok(p.some((x) => x.startsWith('R2 20261231930000 uses intel.post_labels with no existence guard')), p.join('\n'))
  })
})

test('hold rule R2: a feature switch or constraint value that only a held migration adds is a use', () => withFixture((fx) => {
  fx.add('20261231930000', 'synthetic_switch', fn('public.app_synthetic_switch', "  n := case when ops.feature_on('reading_sessions') then 1 else 0 end;"), 'independent')
  const p = fx.problems()
  assert.ok(p.some((x) => x.startsWith("R2 20261231930000 uses the value 'reading_sessions', which only the held 20270106000000 adds")), p.join('\n'))
}))

test('hold rule R2: a column that only a held migration adds to an existing table is a use', () => withFixture((fx) => {
  // ads.impressions.matched_category comes from the held 20261226000000.
  fx.add('20261231930000', 'synthetic_column', fn('public.app_synthetic_column', '  select count(*) into n from ads.impressions i where i.matched_category is not null;'), 'independent')
  const p = fx.problems()
  assert.ok(p.some((x) => x.startsWith('R2 20261231930000 uses the column ads.impressions.matched_category, which only the held 20261226000000 adds')), p.join('\n'))
}))

test('hold rule R1: a pushed migration redefining what an older held migration replaces is refused', () => withFixture((fx) => {
  // Newer than all six, pushed: on release, the held 20270106000000 would run after it on member Production and overwrite it.
  fx.add('20270107000000', 'synthetic_features', "create or replace function public.app_features() returns jsonb language sql stable security definer set search_path = '' as $$ select '{}'::jsonb $$;\n", 'independent')
  const p = fx.problems()
  assert.ok(p.includes('R1 20270107000000 redefines public.app_features, which the older held 20270106000000 defines or replaces'), p.join('\n'))
}))

test('hold rule R3: using an existing object an older held migration replaces needs a reviewed entry with the same signature', () => {
  withFixture((fx) => {
    // Staging runs it against 20270106000000's app_features; member Production against 20261231700000's.
    fx.add('20270107000000', 'synthetic_reader', fn('public.app_synthetic_reader', "  n := case when (public.app_features() ->> 'photos')::boolean then 1 else 0 end;"), 'independent')
    const p = fx.problems()
    assert.ok(p.some((x) => x.startsWith('R3 20270107000000 uses public.app_features, which the older held 20270106000000 replaces')), p.join('\n'))
  })
  withFixture((fx) => {
    // A reviewed object (the official account branch only) is accepted.
    assert.ok(REVIEWED_REDEFINITION_USES.some(([o, h]) => o === 'social.visible_members' && h === '20261225000000'))
    fx.add('20270107000000', 'synthetic_visible', fn('public.app_synthetic_visible', '  select count(*) into n from social.visible_members;'), 'independent')
    assert.deepEqual(fx.problems(), [])
  })
  withFixture((fx) => {
    // A reviewed entry does not cover a changed signature.
    fx.add('20270107000000', 'synthetic_held_view', 'create or replace view social.listed_members as\n  select p.id, p.username, p.display_name, p.bio from public.profiles p;\n', 'held')
    fx.add('20270107100000', 'synthetic_listed', fn('public.app_synthetic_listed', '  select count(*) into n from social.listed_members;'), 'independent')
    const p = fx.problems({ reviewed: [...REVIEWED_REDEFINITION_USES, ['social.listed_members', '20270107000000', 'test']] })
    assert.ok(p.some((x) => x.startsWith('R3 20270107100000 uses social.listed_members, whose signature the older held 20270107000000 changes')), p.join('\n'))
  })
})

test('hold rule R4: a shared check constraint an older held migration rewrites statically is refused', () => withFixture((fx) => {
  const widen = read('supabase/migrations/20270104100000_member_focus_store.sql').match(/do \$\$\ndeclare\n {2}v_list text\[\];[\s\S]*?end \$\$;\n/)[0].replace(/focus_areas/g, 'synthetic_switch')
  assert.match(widen, /feature_switches_feature_check/)
  fx.add('20270107000000', 'synthetic_static', "alter table ops.feature_switches drop constraint feature_switches_feature_check;\nalter table ops.feature_switches add constraint feature_switches_feature_check check (feature in ('ads'));\n", 'held')
  fx.add('20270107100000', 'synthetic_widen', widen, 'independent')
  const p = fx.problems()
  assert.ok(p.some((x) => x.startsWith('R4 20270107100000 rewrites the constraint feature_switches_feature_check, which the older held 20270107000000 rewrites statically')), p.join('\n'))
}))

test('a held migration released before a held one it needs is refused, older or newer; only units closed under their needs are accepted', () => {
  const six = ['20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270106500000']
  const round2 = ['20270108000000', '20270109000000', '20270110000000', '20270111000000']
  // Round 3: stream T (taxonomy review and privacy) reads the stores, preferences and Discover ranking; stream L
  // (loyalty structure and governance) redefines C2's functions: never before round 2; stream A's classification
  // gate fails closed on prices (no switch) and replaces intel.gate again.
  const round3 = ['20270112000000', '20270113000000', '20270114000000']
  withFixture((fx) => {
    fx.release(['20270104100000'])
    const p = fx.problems()
    assert.ok(p.some((x) => x.startsWith('R2 20270104100000 uses taxonomy.nodes with no existence guard, which only the held 20270104000000 creates')), p.join('\n'))
  })
  withFixture((fx) => {
    fx.release(['20270106000000'])
    const p = fx.problems()
    for (const v of ['focus_areas', 'creator_profiles', 'content_classification']) assert.ok(p.some((x) => x.startsWith(`R2 20270106000000 uses the value '${v}'`)), p.join('\n'))
  })
  withFixture((fx) => {
    // The integration migration without the creator profile store it reads.
    fx.release(['20270104000000', '20270104100000', '20270105000000', '20270106500000'])
    const p = fx.problems()
    assert.ok(p.some((x) => x.startsWith("R2 20270106500000 uses the value 'creator_profiles', which only the held 20270104200000 adds")), p.join('\n'))
  })
  withFixture((fx) => {
    // Forward dependencies, which the bd5b3db rule cannot see: the taxonomy's app_taxonomy reads the focus_areas and
    // creator_profiles switches of the NEWER 20270104100000 and 20270104200000 ...
    fx.release(['20270104000000'])
    assert.deepEqual(fx.problems(), [
      "R2 20270104000000 uses the value 'focus_areas', which only the held 20270104100000 adds (a feature switch or a widened check constraint value)",
      "R2 20270104000000 uses the value 'creator_profiles', which only the held 20270104200000 adds (a feature switch or a widened check constraint value)",
    ])
  })
  withFixture((fx) => {
    // The classification queue alone is accepted: it reaches taxonomy.classifier_snapshot (created by the NEWER
    // 20270106500000) only behind "to_regprocedure('taxonomy.classifier_snapshot()') is null then return null",
    // in the same function, so without it the worker gets no taxonomy and classifies nothing.
    fx.release(['20270105000000'])
    assert.deepEqual(fx.problems(), [], 'stream B is a release unit')
  })
  withFixture((fx) => {
    fx.release(['20270104000000', '20270104100000', '20270104200000'])
    assert.deepEqual(fx.problems(), [], 'stream A is a release unit')
  })
  withFixture((fx) => {
    fx.release(['20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106500000'])
    assert.deepEqual(fx.problems(), [], 'A and B with the integration migration is a release unit')
  })
  withFixture((fx) => {
    fx.release(six)
    assert.deepEqual(fx.subset('held').trim().split('\n'), ['20261223000000', '20261224000000', '20261225000000', '20261226000000', '20261227000000', ...round2, ...round3, '20270115000000', '20270116000000', ...LATER_HELD])
    assert.deepEqual(fx.problems(), [])
  })
  withFixture((fx) => {
    // Round 2 (member preferences, label proposals, loyalty, Discover ranking) needs the official account of
    // 20261225000000: 08 redefines app_set_profile_details after it and calls social.official_onboarding_follow,
    // 10 calls social.is_official (13 redefines C2's functions with it). Without it the eleven are refused.
    fx.release([...six, ...round2, ...round3])
    assert.deepEqual(fx.problems(), [
      'R1 20270108000000 redefines public.app_set_profile_details, which the older held 20261225000000 defines or replaces',
      'R2 20270108000000 uses social.official_onboarding_follow with no existence guard, which only the held 20261225000000 creates',
      'R2 20270110000000 uses social.is_official with no existence guard, which only the held 20261225000000 creates',
      'R2 20270113000000 uses social.is_official with no existence guard, which only the held 20261225000000 creates',
    ])
  })
  withFixture((fx) => {
    fx.release(['20261225000000', ...six, ...round2, ...round3])
    assert.deepEqual(fx.subset('held').trim().split('\n'), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270115000000', '20270116000000', ...LATER_HELD])
    assert.deepEqual(fx.problems(), [], 'the thirteen with the official account are a release unit')
  })
  withFixture((fx) => {
    fx.release(['20261225000000', ...six, ...round2])
    assert.deepEqual(fx.subset('held').trim().split('\n'), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270112000000', '20270113000000', '20270114000000', '20270115000000', '20270116000000', ...LATER_HELD])
    assert.deepEqual(fx.problems(), [], 'the ten with the official account are a release unit')
  })
  // Integration 3: each round 3 migration released on top of the round 2 unit is itself a unit; T alone is refused.
  for (const v of round3) {
    withFixture((fx) => {
      fx.release(['20261225000000', ...six, ...round2, v])
      assert.deepEqual(fx.problems(), [], `the ten with the official account and ${v} are a release unit`)
    })
  }
  withFixture((fx) => {
    // Stream A with B2's unit only (no switch, no app_features): accepted while T, L and C2 stay held.
    fx.release(['20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106500000', '20270109000000', '20270114000000'])
    assert.deepEqual(fx.problems(), [], 'stream A with the classification unit is a release unit')
  })
  withFixture((fx) => {
    // The follow source suppression alone (a privacy fix with no switch, using nothing held) is a release unit.
    fx.release(['20270115000000'])
    assert.deepEqual(fx.problems(), [], 'the follow source suppression is a release unit')
  })
  withFixture((fx) => {
    // The legacy handover with the thirteen (it replaces T's app_features and reads the clique_loyalty switch) is a release unit.
    fx.release(['20261225000000', ...six, ...round2, ...round3, '20270116000000'])
    assert.deepEqual(fx.problems(), [], 'the thirteen with the official account and the legacy handover are a release unit')
  })
  withFixture((fx) => {
    // The legacy handover alone is refused: it replaces app_features after the older held T and names its switches.
    fx.release(['20270116000000'])
    const p = fx.problems()
    assert.ok(p.some((l) => l.startsWith('R') && l.includes('20270116000000') && l.includes('app_features')), p.join('\n'))
  })
  withFixture((fx) => {
    // Stream T alone: its app_features names every earlier switch and it replaces discover.member_targets.
    fx.release(['20270112000000'])
    const p = fx.problems()
    for (const x of ["uses the value 'clique_loyalty'", "uses the value 'goal_discover'", 'discover.member_targets']) {
      assert.ok(p.some((l) => l.startsWith('R') && l.includes('20270112000000') && l.includes(x)), `${x}\n${p.join('\n')}`)
    }
  })
  withFixture((fx) => {
    // Loyalty alone is refused: it reads the newer Discover ranking and the older preferences and corrections.
    fx.release(['20270110000000'])
    const p = fx.problems()
    assert.ok(p.some((x) => x.startsWith('R2 20270110000000')), p.join('\n'))
  })
  // What each held migration needs released before or with it, older or newer (docs/sp-mvp-ext-001/17-HELD-RELEASE-PLAN.md
  // section 4); the BL-009 and UX-004 ones are a separate unit. Computed on the hold before the release (the fixture).
  let deps
  withFixture((fx) => { deps = heldDependencies(fx.dir) })
  // Migrations held after this release (LATER_HELD) are newer than every entry here and have their own release plan.
  for (const v of LATER_HELD) assert.ok(Array.isArray(deps[v]), `${v} is analysed as held`)
  assert.deepEqual(Object.fromEntries(Object.entries(deps).filter(([v]) => v >= '20270104000000' && !LATER_HELD.includes(v))), {
    20270104000000: ['20270104100000', '20270104200000'],
    20270104100000: ['20270104000000'],
    20270104200000: ['20270104000000'],
    20270105000000: [],
    20270106000000: ['20270104100000', '20270104200000', '20270105000000'],
    20270106500000: ['20270104000000', '20270104200000', '20270105000000'],
    20270108000000: ['20261225000000', '20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106500000'],
    20270109000000: ['20270104000000', '20270105000000', '20270106500000'],
    20270110000000: ['20261225000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270108000000', '20270109000000', '20270111000000'],
    20270111000000: ['20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270108000000'],
    // Integration 3: 20270112000000 replaces app_features (naming every switch) and discover.member_targets.
    20270112000000: ['20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270108000000', '20270109000000', '20270110000000', '20270111000000'],
    20270113000000: ['20261225000000', '20270106000000', '20270110000000'],
    20270114000000: ['20270105000000', '20270109000000'],
    // The follow source suppression uses nothing a held migration creates or replaces.
    20270115000000: [],
    // The legacy handover replaces app_features (naming every switch, after T) and reads the clique_loyalty switch;
    // its integrity signals leave out the official account's posts as the legacy awards did (social.is_official);
    // O2 redefines app_set_profile_details and app_set_creator_topics after 20270108000000 (taxonomy.selection_limit).
    20270116000000: ['20261225000000', '20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270108000000', '20270109000000', '20270110000000', '20270111000000', '20270112000000'],
  })
  const closure = (v, seen = new Set([v])) => { for (const d of deps[v]) if (!seen.has(d)) { seen.add(d); closure(d, seen) } return seen }
  // Release units: stream A (the three need each other); stream B alone; the integration migration and reading
  // sessions each only with A and B.
  const A = ['20270104000000', '20270104100000', '20270104200000']
  for (const v of A) assert.deepEqual([...closure(v)].sort(), A)
  assert.deepEqual([...closure('20270105000000')], ['20270105000000'])
  assert.deepEqual([...closure('20270106500000')].sort(), [...A, '20270105000000', '20270106500000'])
  assert.deepEqual([...closure('20270106000000')].sort(), [...A, '20270105000000', '20270106000000'])
  // Round 2: each of the four closes over all ten plus the official account (20261225000000, which staging holds).
  assert.deepEqual([...closure('20270109000000')].sort(), [...A, '20270105000000', '20270106500000', '20270109000000'])
  assert.deepEqual([...closure('20270108000000')].sort(), ['20261225000000', ...A, '20270105000000', '20270106500000', '20270108000000'])
  assert.deepEqual([...closure('20270110000000')].sort(), ['20261225000000', ...six, ...round2].sort())
  // Round 3 stream L redefines C2's award path and progress: never without C2 (C2 alone stays possible).
  assert.deepEqual([...closure('20270113000000')].sort(), [...closure('20270110000000'), '20270113000000'].sort())
  assert.deepEqual([...closure('20270111000000')].sort(), ['20261225000000', ...A, '20270105000000', '20270106500000', '20270108000000', '20270111000000'])
  // Round 3, stream T: its app_features names every switch (integration 3), so it closes over all ten plus the
  // official account, like the loyalty engine; L closes over C2's; A over B2's only (it names no switch).
  assert.deepEqual([...closure('20270112000000')].sort(), ['20261225000000', ...six, ...round2, '20270112000000'].sort())
  // Round 3 stream A releases only with the classification unit it replaces the gate of (B2's closure).
  assert.deepEqual([...closure('20270114000000')].sort(), [...A, '20270105000000', '20270106500000', '20270109000000', '20270114000000'])
  // The follow source suppression is a release unit on its own.
  assert.deepEqual([...closure('20270115000000')], ['20270115000000'])
  // The legacy handover releases only with T's closure (C2 and the round 2 unit with the official account).
  assert.deepEqual([...closure('20270116000000')].sort(), [...closure('20270112000000'), '20270116000000'].sort())
  assert.equal(six.length, 6)
  assert.deepEqual(deps['20261227000000'], ['20261225000000'])
  for (const v of ['20261223000000', '20261224000000', '20261225000000', '20261226000000']) assert.deepEqual(deps[v], [])
})

// The member Production release (docs/sp-mvp-ext-001/40-PRODUCTION-RELEASE-PACKAGE.md): 20261225000000 out of order
// (deploy-db-members-production-out-of-order.yml), then the release recording PR, then ONE member Production apply
// of the fifteen SP-MVP-EXT-001 migrations. Proved on a copy of the hold before the release (the fixture); the
// repository's own lists record the release (PR-B, merged after the out of order apply, doc 40 section 4).
const PRODUCTION_RELEASE_EXT = ['20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270106500000',
  '20270108000000', '20270109000000', '20270110000000', '20270111000000', '20270112000000', '20270113000000', '20270114000000', '20270115000000', '20270116000000']
test('the member Production release: 20261225000000 out of order, then the fifteen SP-MVP-EXT-001 migrations in one apply; the four others stay held', () => {
  // Every SP-MVP-EXT-001 migration on this branch is in the release: a new one must be added to doc 40 and here, or held apart
  // (those written after the release, such as Wave 2's 20270117000000, are held apart in supabase/members-held-migrations.txt).
  assert.deepEqual(readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v >= '20270104000000' && !LATER_HELD.includes(v)), PRODUCTION_RELEASE_EXT)
  assert.ok(readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > '20270116000000').every((v) => LATER_HELD.includes(v)), 'a migration after the release is held')
  const stayHeld = ['20261223000000', '20261224000000', '20261226000000', '20261227000000', ...LATER_HELD]
  withFixture((fx) => {
    fx.release(['20261225000000', ...PRODUCTION_RELEASE_EXT])
    assert.deepEqual(fx.subset('held').trim().split('\n'), stayHeld)
    assert.deepEqual(fx.problems(), [], 'the release is closed under its needs and passes R1 to R4')
    assert.match(fx.subset('verify'), new RegExp(`held for member Production: ${stayHeld.join(' ')}\.$`, 'm'))
    // What the normal apply pushes after the out of order release: exactly the fifteen, all newer than the newest
    // recorded today (20261231920000), so no --include-all. 20261225000000 is older: only the out of order workflow
    // applies it.
    const unheld = fx.subset('unheld').trim().split('\n')
    assert.deepEqual(unheld.filter((v) => v > '20261231920000'), PRODUCTION_RELEASE_EXT)
    assert.ok(unheld.includes('20261225000000') && '20261225000000' < '20261231920000')
    // The four that stay held need nothing released here except 20261225000000 (20261227000000 needs it), and nothing released needs them.
    const deps = heldDependencies(fx.dir)
    assert.deepEqual(Object.keys(deps).sort(), stayHeld)
    assert.deepEqual(deps['20261227000000'], [])
    for (const v of ['20261223000000', '20261224000000', '20261226000000']) assert.deepEqual(deps[v], [])
  })
  withFixture((fx) => {
    // The fifteen without the official account are refused: it cannot go in the same db push (it is older than what is recorded).
    fx.release(PRODUCTION_RELEASE_EXT)
    const p = fx.problems()
    assert.ok(p.length > 0 && p.every((x) => x.includes('20261225000000')), p.join('\n'))
  })
  // The repository records the release (PR-B) and then the Wave 2 release: only the four stay held; each released
  // migration has its member check (041, 059 to 082).
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  assert.deepEqual(run('held').trim().split('\n'), stayHeld.filter((v) => !WAVE2_RELEASE.includes(v) && !SP_UX_003_RELEASE.includes(v) && !SP_ACT_001_RELEASE.includes(v) && !REFERRAL_RELEASE.includes(v) && !SAMPLE_MEDIA_RELEASE.includes(v) && !UX13_RELEASE.includes(v) && !PRODUCT003_RELEASE.includes(v) && !SP004A_RELEASE.includes(v) && !SP005A_RELEASE.includes(v) && !SP007_RELEASE.includes(v) && !DESIGN_V3_RELEASE.includes(v) && !V81_RELEASE.includes(v) && !NEVER_HELD_RELEASES.includes(v)))
  assert.deepEqual(heldGuardProblems('.'), [])
  // The fixture is the repository's hold before the release: the same lines, with the sixteen still held.
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const released = ['20261225000000', ...PRODUCTION_RELEASE_EXT]
  assert.deepEqual(lines(`${BEFORE_RELEASE}/members-held-migrations.txt`).map((l) => l.slice(0, 14)), [...stayHeld.filter((v) => !LATER_HELD.includes(v)), ...released].sort())
  assert.deepEqual(lines(`${BEFORE_RELEASE}/members-held-migrations.txt`).filter((l) => stayHeld.includes(l.slice(0, 14))),
    lines('supabase/members-held-migrations.txt').filter((l) => l.slice(0, 14) <= '20270116000000'))
  assert.deepEqual(lines(`${BEFORE_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !released.includes(l.slice(0, 14)) && !WAVE2_RELEASE.includes(l.slice(0, 14)) && !SP_UX_003_RELEASE.includes(l.slice(0, 14)) && !SP_ACT_001_RELEASE.includes(l.slice(0, 14)) && !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  const checked = new Set(read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l)).map((l) => l.split(' ')[1]))
  for (const v of ['20261225000000', ...PRODUCTION_RELEASE_EXT]) assert.ok(checked.has(v), `${v} has a member check`)
})

// The Wave 2 member Production release (founder authorization of December 5, 2026): 20270117000000 alone, every switch
// off, after the SP-MVP-EXT-001 release. The hold as it stood before it is kept in scripts/fixtures/members-before-wave2-release.
test('the Wave 2 member Production release: 20270117000000 is released, the same four stay held, and the fixture is the hold before it', () => {
  assert.deepEqual(LATER_HELD.filter((v) => !NEW_HELD.includes(v)), WAVE2_RELEASE, 'before the Wave 2 release, exactly Wave 2 was held after the SP-MVP-EXT-001 release')
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  // The fixture is the repository's hold before the Wave 2 release: the same lines, with 20270117000000 still held.
  const wave2Held = lines(`${BEFORE_WAVE2_RELEASE}/members-held-migrations.txt`).filter((l) => WAVE2_RELEASE.includes(l.slice(0, 14)))
  assert.deepEqual(wave2Held.map((l) => l.slice(0, 14)), WAVE2_RELEASE)
  assert.deepEqual(lines(`${BEFORE_WAVE2_RELEASE}/members-held-migrations.txt`), [...lines('supabase/members-held-migrations.txt').filter((l) => !NEW_HELD.includes(l.slice(0, 14))), ...wave2Held])
  assert.deepEqual(lines(`${BEFORE_WAVE2_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !WAVE2_RELEASE.includes(l.slice(0, 14)) && !SP_UX_003_RELEASE.includes(l.slice(0, 14)) && !SP_ACT_001_RELEASE.includes(l.slice(0, 14)) && !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  // Both states pass the hold rules (R1 to R4): before the release (a copy with the fixture's lists) and the repository's.
  const dir = mkdtempSync(join(tmpdir(), 'wave2-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_WAVE2_RELEASE, f), join(dir, 'supabase', f))
    // Migrations written after Wave 2 stay held in that copy as well.
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), newHeldLines('.').map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    // Before the release, Wave 2 needed no held migration, and no held migration needed it.
    const deps = heldDependencies(dir)
    for (const v of WAVE2_RELEASE) assert.deepEqual(deps[v], [], `${v} needs no held migration`)
    // (A migration written after the release, such as SP-UX-003 D7 20270118100000, may build on it.)
    for (const [v, needs] of Object.entries(deps).filter(([v]) => v < WAVE2_RELEASE[0])) for (const w of WAVE2_RELEASE) assert.ok(!needs.includes(w), `${v} needs ${w}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  assert.deepEqual(heldGuardProblems('.'), [])
  const checked = new Set(read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l)).map((l) => l.split(' ')[1]))
  for (const v of WAVE2_RELEASE) assert.ok(checked.has(v), `${v} has a member check`)
})

// The SP-UX-003 member Production release: 20270118000000 (reading-v3, D1) and 20270118100000 (Discover eligibility,
// D7) together, no switch, after Wave 2. The hold as it stood before it is kept in scripts/fixtures/members-before-sp-ux-003-release.
test('the SP-UX-003 member Production release: both migrations are released together, the same four stay held, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  // The fixture is the repository's hold before the release: the same lines, with the two still held.
  const before = lines(`${BEFORE_SP_UX_003_RELEASE}/members-held-migrations.txt`)
  // Migrations written after the release (SP-ACT-001, 20270119000000 onwards) were held in the repository's list until
  // their own release: read from the hold before the SP-ACT-001 release (scripts/fixtures/members-before-sp-act-001-release)
  // and the repository's list for anything newer.
  const heldLater = lines('supabase/members-held-migrations.txt').filter((l) => l.slice(0, 14) > SP_UX_003_RELEASE[1])
  const laterHeld = [...new Map([...lines(`${BEFORE_SP_ACT_001_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_REFERRAL_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SAMPLE_MEDIA_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_UX13_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_PRODUCT003_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP004A_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP007_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_DESIGN_V3_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_V81_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_CHAMPIONS_RELEASE}/members-held-migrations.txt`), ...heldLater, ...championsHeldInCopies()]
    .filter((l) => l.slice(0, 14) > SP_UX_003_RELEASE[1]).map((l) => [l.slice(0, 14), l])).values()]
  assert.deepEqual(before.filter((l) => l.slice(0, 14) > '20270117000000').map((l) => l.slice(0, 14)), SP_UX_003_RELEASE)
  assert.deepEqual(before.filter((l) => !SP_UX_003_RELEASE.includes(l.slice(0, 14))), lines('supabase/members-held-migrations.txt').filter((l) => !laterHeld.includes(l)))
  assert.deepEqual(lines(`${BEFORE_SP_UX_003_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !SP_UX_003_RELEASE.includes(l.slice(0, 14)) && !SP_ACT_001_RELEASE.includes(l.slice(0, 14)) && !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => !SP_ACT_001_RELEASE.includes(l.slice(0, 14)) && !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))).slice(-2).map((l) => l.slice(0, 14)), SP_UX_003_RELEASE)
  // Nothing newer was waiting: the two were the newest migrations, and everything written since is held.
  const newer = readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > '20270117000000')
  assert.deepEqual(newer.filter((v) => v <= SP_UX_003_RELEASE[1]), SP_UX_003_RELEASE)
  assert.deepEqual(newer.filter((v) => v > SP_UX_003_RELEASE[1]), laterHeld.map((l) => l.slice(0, 14)))
  // Both states pass the hold rules (R1 to R4): before the release (a copy with the fixture's lists) and the repository's.
  const dir = mkdtempSync(join(tmpdir(), 'sp-ux-003-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_SP_UX_003_RELEASE, f), join(dir, 'supabase', f))
    // Migrations written after the release stay held in that copy as well.
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), laterHeld.map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    // Before the release, the two needed no other held migration (20270118100000 may build on 20270118000000: they go
    // in one apply), and no older held migration needed them.
    const deps = heldDependencies(dir)
    for (const v of SP_UX_003_RELEASE) assert.deepEqual(deps[v].filter((w) => !SP_UX_003_RELEASE.includes(w)), [], `${v} needs no other held migration`)
    // (A migration written after the release, such as SP-ACT-001's, may build on it.)
    for (const [v, needs] of Object.entries(deps).filter(([v]) => v < SP_UX_003_RELEASE[0])) for (const w of SP_UX_003_RELEASE) assert.ok(!needs.includes(w), `${v} needs ${w}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  assert.deepEqual(heldGuardProblems('.'), [])
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  assert.deepEqual(run('held').trim().split('\n'), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', ...heldLater.map((l) => l.slice(0, 14))])
  const checked = new Set(read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l)).map((l) => l.split(' ')[1]))
  for (const v of SP_UX_003_RELEASE) assert.ok(checked.has(v), `${v} has a member check`)
})

// The SP-ACT-001 member Production release (docs/sp-act-001/ACCEPTANCE-PACKAGE.md sections 3 and 4): the eight
// migrations 20270119000000 to 20270124100000 together in one apply, after SP-UX-003; registration_funnel stays off and
// the sample publishing queue is created paused. The hold as it stood before it is kept in
// scripts/fixtures/members-before-sp-act-001-release.
test('the SP-ACT-001 member Production release: the eight migrations are released together, the same four stay held, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const n = SP_ACT_001_RELEASE.length
  // The fixture is the repository's hold before the release: the same lines, with the eight still held.
  const before = lines(`${BEFORE_SP_ACT_001_RELEASE}/members-held-migrations.txt`)
  // Migrations written after the release were held in the repository's list until their own release: read from the
  // hold before the referral auto-confirm release (scripts/fixtures/members-before-referral-auto-confirm-release) and
  // the repository's list for anything newer.
  const heldLater = lines('supabase/members-held-migrations.txt').filter((l) => l.slice(0, 14) > SP_ACT_001_RELEASE[n - 1])
  const laterHeld = [...new Map([...lines(`${BEFORE_REFERRAL_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SAMPLE_MEDIA_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_UX13_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_PRODUCT003_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP004A_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP007_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_DESIGN_V3_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_V81_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_CHAMPIONS_RELEASE}/members-held-migrations.txt`), ...heldLater, ...championsHeldInCopies()]
    .filter((l) => l.slice(0, 14) > SP_ACT_001_RELEASE[n - 1]).map((l) => [l.slice(0, 14), l])).values()]
  assert.deepEqual(before.filter((l) => l.slice(0, 14) > SP_UX_003_RELEASE[1]).map((l) => l.slice(0, 14)), SP_ACT_001_RELEASE)
  assert.deepEqual(before.filter((l) => !SP_ACT_001_RELEASE.includes(l.slice(0, 14)) && !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))), lines('supabase/members-held-migrations.txt').filter((l) => !heldLater.includes(l)))
  assert.deepEqual(lines(`${BEFORE_SP_ACT_001_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !SP_ACT_001_RELEASE.includes(l.slice(0, 14)) && !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))).slice(-n).map((l) => l.slice(0, 14)), SP_ACT_001_RELEASE)
  // Nothing newer was waiting: the eight were the newest migrations, and everything written since is held.
  const newer = readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > SP_UX_003_RELEASE[1])
  assert.deepEqual(newer.filter((v) => v <= SP_ACT_001_RELEASE[n - 1]), SP_ACT_001_RELEASE)
  assert.deepEqual(newer.filter((v) => v > SP_ACT_001_RELEASE[n - 1]), laterHeld.map((l) => l.slice(0, 14)))
  // Both states pass the hold rules (R1 to R4): before the release (a copy with the fixture's lists) and the repository's.
  const dir = mkdtempSync(join(tmpdir(), 'sp-act-001-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_SP_ACT_001_RELEASE, f), join(dir, 'supabase', f))
    // Migrations written after the release stay held in that copy as well.
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), laterHeld.map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    // Before the release, the eight needed no other held migration (20270122000000 builds on 20270119000000 and
    // 20270121000000, 20270124000000 and 20270124100000 on 20270122000000, and 20270124200000 on 20270122000000: they go in one apply), and no older held
    // migration needed them.
    const deps = heldDependencies(dir)
    for (const v of SP_ACT_001_RELEASE) assert.deepEqual(deps[v].filter((w) => !SP_ACT_001_RELEASE.includes(w)), [], `${v} needs no other held migration`)
    // (A migration written after the release may build on them.)
    for (const [v, needs] of Object.entries(deps).filter(([v]) => v < SP_ACT_001_RELEASE[0])) for (const w of SP_ACT_001_RELEASE) assert.ok(!needs.includes(w), `${v} needs ${w}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  assert.deepEqual(heldGuardProblems('.'), [])
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  assert.deepEqual(run('held').trim().split('\n'), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', ...heldLater.map((l) => l.slice(0, 14))])
  const checked = new Set(read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l)).map((l) => l.split(' ')[1]))
  for (const v of SP_ACT_001_RELEASE) assert.ok(checked.has(v), `${v} has a member check`)
})

// The referral auto-confirm member Production release (founder decision D3, Dec 7, 2026): 20270124300000 on its own,
// after SP-ACT-001; the switch referral_auto_confirm is created off. The hold before it is kept in
// scripts/fixtures/members-before-referral-auto-confirm-release.
test('the referral auto-confirm member Production release: one migration released on its own, the same four stay held, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const last = REFERRAL_RELEASE[REFERRAL_RELEASE.length - 1]
  const before = lines(`${BEFORE_REFERRAL_RELEASE}/members-held-migrations.txt`)
  // Migrations written after the release were held until their own release: read from the hold before the sample
  // media release (scripts/fixtures/members-before-sample-media-release) and the repository's list for anything newer.
  const heldLater = lines('supabase/members-held-migrations.txt').filter((l) => l.slice(0, 14) > last)
  const laterHeld = [...new Map([...lines(`${BEFORE_SAMPLE_MEDIA_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_UX13_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_PRODUCT003_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP004A_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_SP007_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_DESIGN_V3_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_V81_RELEASE}/members-held-migrations.txt`), ...lines(`${BEFORE_CHAMPIONS_RELEASE}/members-held-migrations.txt`), ...heldLater, ...championsHeldInCopies()]
    .filter((l) => l.slice(0, 14) > last).map((l) => [l.slice(0, 14), l])).values()]
  assert.deepEqual(before.filter((l) => l.slice(0, 14) > SP_ACT_001_RELEASE[SP_ACT_001_RELEASE.length - 1]).map((l) => l.slice(0, 14)), REFERRAL_RELEASE)
  assert.deepEqual(before.filter((l) => !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))), lines('supabase/members-held-migrations.txt').filter((l) => !heldLater.includes(l)))
  assert.deepEqual(lines(`${BEFORE_REFERRAL_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !REFERRAL_RELEASE.includes(l.slice(0, 14)) && !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))).slice(-REFERRAL_RELEASE.length).map((l) => l.slice(0, 14)), REFERRAL_RELEASE)
  const newer = readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > SP_ACT_001_RELEASE[SP_ACT_001_RELEASE.length - 1])
  assert.deepEqual(newer.filter((v) => v <= last), REFERRAL_RELEASE)
  assert.deepEqual(newer.filter((v) => v > last), laterHeld.map((l) => l.slice(0, 14)))
  const dir = mkdtempSync(join(tmpdir(), 'referral-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_REFERRAL_RELEASE, f), join(dir, 'supabase', f))
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), laterHeld.map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of REFERRAL_RELEASE) assert.deepEqual(deps[v].filter((w) => !REFERRAL_RELEASE.includes(w) && !SAMPLE_MEDIA_RELEASE.includes(w)), [], `${v} needs no other held migration`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  assert.deepEqual(heldGuardProblems('.'), [])
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  assert.deepEqual(run('held').trim().split('\n'), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', ...heldLater.map((l) => l.slice(0, 14))])
  const checked = new Set(read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l)).map((l) => l.split(' ')[1]))
  for (const v of REFERRAL_RELEASE) assert.ok(checked.has(v), `${v} has a member check`)
})

// The SP-ACT-001 sample media member Production release (founder authorization of Gate 4, Dec 8, 2026): 20270125000000
// on its own, after the referral release. The hold before it is kept in scripts/fixtures/members-before-sample-media-release.
test('the sample media member Production release: one migration released on its own, the same four stay held, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const last = SAMPLE_MEDIA_RELEASE[SAMPLE_MEDIA_RELEASE.length - 1]
  const before = lines(`${BEFORE_SAMPLE_MEDIA_RELEASE}/members-held-migrations.txt`)
  const laterHeld = lines('supabase/members-held-migrations.txt').filter((l) => l.slice(0, 14) > last && l.slice(0, 14) <= NEWEST_FIXTURE_MIGRATION)
  assert.deepEqual(before.filter((l) => l.slice(0, 14) > REFERRAL_RELEASE[REFERRAL_RELEASE.length - 1]).map((l) => l.slice(0, 14)), SAMPLE_MEDIA_RELEASE)
  assert.deepEqual(before.filter((l) => !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))), lines('supabase/members-held-migrations.txt').filter((l) => !laterHeld.includes(l) && !heldNowSinceFixtures().includes(l)))
  assert.deepEqual(lines(`${BEFORE_SAMPLE_MEDIA_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !SAMPLE_MEDIA_RELEASE.includes(l.slice(0, 14)) && !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  assert.deepEqual(lines(`${BEFORE_UX13_RELEASE}/members-independent-migrations.txt`).slice(-SAMPLE_MEDIA_RELEASE.length).map((l) => l.slice(0, 14)), SAMPLE_MEDIA_RELEASE)
  const newer = fixtureMigrations().filter((v) => v > REFERRAL_RELEASE[REFERRAL_RELEASE.length - 1])
  assert.deepEqual(newer.filter((v) => v <= last), SAMPLE_MEDIA_RELEASE)
  assert.deepEqual(newer.filter((v) => v > last && !UX13_RELEASE.includes(v) && !PRODUCT003_RELEASE.includes(v) && !SP004A_RELEASE.includes(v) && !SP005A_RELEASE.includes(v) && !SP007_RELEASE.includes(v) && !DESIGN_V3_RELEASE.includes(v) && !V81_RELEASE.includes(v) && !NEVER_HELD_RELEASES.includes(v)), laterHeld.map((l) => l.slice(0, 14)))
  // Until the SP-UX-002 v1.3 release, everything after the sample media release was held: the hold kept in its fixture.
  // Migrations written after that release were held until the SP-PRODUCT-003 release: the hold kept in its fixture.
  // Migrations written after the SP-PRODUCT-003 release (SP-PRODUCT-004) were held until the SP-PRODUCT-004A release: the
  // hold kept in its fixture.
  const heldAfter = [...lines(`${BEFORE_UX13_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > last),
    ...lines(`${BEFORE_PRODUCT003_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > UX13_RELEASE[UX13_RELEASE.length - 1]),
    ...lines(`${BEFORE_SP004A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > PRODUCT003_RELEASE[PRODUCT003_RELEASE.length - 1]),
    // (and those written after the SP-PRODUCT-004A release were held until the SP-PRODUCT-005A release: the hold kept in its fixture)
    ...lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > SP004A_RELEASE[SP004A_RELEASE.length - 1])]
  assert.deepEqual(heldAfter.map((l) => l.slice(0, 14)), newer.filter((v) => v > last))
  const dir = mkdtempSync(join(tmpdir(), 'sample-media-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_SAMPLE_MEDIA_RELEASE, f), join(dir, 'supabase', f))
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), [...heldAfter, ...heldSinceFixtures()].map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of SAMPLE_MEDIA_RELEASE) assert.deepEqual(deps[v].filter((w) => !SAMPLE_MEDIA_RELEASE.includes(w)), [], `${v} needs no other held migration`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  assert.deepEqual(heldGuardProblems('.'), [])
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  assert.deepEqual(run('held').trim().split('\n'), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', ...laterHeld.map((l) => l.slice(0, 14)), ...heldNowSinceFixtures().map((l) => l.slice(0, 14))])
  const checked = new Set(read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l)).map((l) => l.split(' ')[1]))
  for (const v of SAMPLE_MEDIA_RELEASE) assert.ok(checked.has(v), `${v} has a member check`)
})

// The SP-UX-002 v1.3 Groups A and B member Production release (founder acceptance of Dec 10, 2026): the four
// migrations behind Groups A, B and C, every switch off; 20270126400000 (feedback recognition, an economic rule) and
// 20270126500000 (Community Champions) stay held for Group D. The hold before it is kept in
// scripts/fixtures/members-before-ux13-release.
test('the SP-UX-002 v1.3 Groups A and B member Production release: four migrations released, Group D stays held, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const before = lines(`${BEFORE_UX13_RELEASE}/members-held-migrations.txt`)
  // The hold right after this release: the hold before the SP-PRODUCT-003 release without the migrations written later.
  const heldLater = lines(`${BEFORE_PRODUCT003_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > '20270126600000')
  const heldNow = lines(`${BEFORE_PRODUCT003_RELEASE}/members-held-migrations.txt`).filter((l) => !heldLater.includes(l))
  // Migrations written after the SP-PRODUCT-003 release (SP-PRODUCT-004) were held until the SP-PRODUCT-004A release (the
  // hold kept in its fixture); any copy of an older hold keeps them held too (held migrations must be the newest).
  const heldAfterProduct003 = lines(`${BEFORE_SP004A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > PRODUCT003_RELEASE[PRODUCT003_RELEASE.length - 1])
  // Those written after the SP-PRODUCT-004A release (SP-PRODUCT-005) were held until the SP-PRODUCT-005A release (its fixture).
  const heldAfterSp004a = lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > SP004A_RELEASE[SP004A_RELEASE.length - 1])
  assert.deepEqual([...heldAfterProduct003, ...heldAfterSp004a].map((l) => l.slice(0, 14)), fixtureMigrations().filter((v) => v > PRODUCT003_RELEASE[PRODUCT003_RELEASE.length - 1]))
  assert.deepEqual(before.filter((l) => !UX13_RELEASE.includes(l.slice(0, 14))), heldNow)
  for (const v of UX13_RELEASE) assert.ok(before.some((l) => l.startsWith(`${v} `)), `${v} was held before the release`)
  assert.deepEqual(heldNow.map((l) => l.slice(0, 14)), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270126400000', '20270126500000'])
  assert.deepEqual(lines(`${BEFORE_UX13_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !UX13_RELEASE.includes(l.slice(0, 14)) && !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))).slice(-UX13_RELEASE.length).map((l) => l.slice(0, 14)), UX13_RELEASE)
  assert.deepEqual(heldGuardProblems('.'), [])
  // This release's one reviewed value use (REVIEWED_VALUE_USES): without it the guard raises exactly that pair, nothing else.
  assert.deepEqual(heldGuardProblems('.', { reviewedValues: REVIEWED_VALUE_USES.filter(([, uv]) => !UX13_RELEASE.includes(uv)) }), ["R2 20270126000000 uses the value 'feedback_recognition', which only the held 20270126400000 adds (a feature switch or a widened check constraint value)"])
  // Before the release (a copy with the fixture's lists) the four needed only each other, never the Group D migrations.
  const dir = mkdtempSync(join(tmpdir(), 'ux13-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_UX13_RELEASE, f), join(dir, 'supabase', f))
    // (the migrations written after it were held then, and those written after the SP-PRODUCT-003 release are held still)
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), [...heldLater, ...heldAfterProduct003, ...heldAfterSp004a, ...heldSinceFixtures()].map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of UX13_RELEASE) assert.deepEqual(deps[v].filter((w) => !UX13_RELEASE.includes(w)), [], `${v} needs no other held migration`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const unheld = run('unheld').trim().split('\n')
  for (const v of UX13_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  for (const v of ['20270126400000', '20270126500000']) assert.ok(!unheld.includes(v), `${v} stays held for Group D`)
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.ok(checks.includes('097_ux13_groups_ab.sql 20270126600000'), 'the release has its member check')
  for (const [c, v] of [['098_ux13_groundwork.sql', '20270126000000'], ['099_ux13_home_measurement.sql', '20270126100000'], ['100_ux13_topics_interests.sql', '20270126300000']]) {
    assert.ok(checks.includes(`${c} ${v}`), `${v} has its own member check`)
  }
  assert.ok(existsSync('supabase/tests/097_ux13_groups_ab.sql'))
})

test('the SP-PRODUCT-003 member Production release: nine migrations released, PTS-2 and Group D stay held, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const before = lines(`${BEFORE_PRODUCT003_RELEASE}/members-held-migrations.txt`)
  const lastReleased = PRODUCT003_RELEASE[PRODUCT003_RELEASE.length - 1]
  // Migrations written after the release (SP-PRODUCT-004, 20270127700000 onwards) were held until their own release
  // (SP-PRODUCT-004A; the hold kept in scripts/fixtures/members-before-sp004a-release): every one of them, and they stay
  // held in every copy below (held migrations must be the newest).
  const heldLater = lines(`${BEFORE_SP004A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > lastReleased)
  assert.deepEqual(heldLater.map((l) => l.slice(0, 14)), readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > lastReleased && v <= SP004A_RELEASE[SP004A_RELEASE.length - 1]))
  assert.deepEqual(heldLater.map((l) => l.slice(0, 14)), ['20270127700000', '20270127800000', '20270127900000', '20270128000000', '20270128100000', '20270128200000', '20270128300000', '20270128400000', '20270128500000', '20270128600000', '20270128700000', '20270128800000', '20270128900000'])
  // The hold right after this release: the hold before the SP-PRODUCT-004A release without the migrations written later.
  const heldNow = lines(`${BEFORE_SP004A_RELEASE}/members-held-migrations.txt`).filter((l) => !heldLater.includes(l))
  assert.deepEqual(before.filter((l) => !PRODUCT003_RELEASE.includes(l.slice(0, 14))), heldNow)
  for (const v of PRODUCT003_RELEASE) assert.ok(before.some((l) => l.startsWith(`${v} `)), `${v} was held before the release`)
  assert.deepEqual(heldNow.map((l) => l.slice(0, 14)), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270126400000', '20270126500000', '20270126800000'])
  assert.deepEqual(lines(`${BEFORE_PRODUCT003_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !PRODUCT003_RELEASE.includes(l.slice(0, 14)) && !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))).slice(-PRODUCT003_RELEASE.length).map((l) => l.slice(0, 14)), PRODUCT003_RELEASE)
  assert.deepEqual(heldGuardProblems('.'), [])
  // This release's reviewed value uses: without them the guard raises exactly those five pairs (the switch name
  // feedback_recognition in app_features), nothing else.
  assert.deepEqual(heldGuardProblems('.', { reviewedValues: REVIEWED_VALUE_USES.filter(([, uv]) => !PRODUCT003_RELEASE.includes(uv)) }),
    ['20270126900000', '20270127100000', '20270127200000', '20270127300000', '20270127400000'].map((v) => `R2 ${v} uses the value 'feedback_recognition', which only the held 20270126400000 adds (a feature switch or a widened check constraint value)`))
  // The reviewed superseded use: Package A's app_earning_rules read the held PTS-2 playback limit without a guard;
  // 20270127600000, released with it, replaces the function with a guarded read. Without the entry the guard raises it.
  assert.deepEqual(REVIEWED_SUPERSEDED_USES.map(([o, uv, hv, f, sv]) => [o, uv, hv, f, sv]), [['sim.video_attention_policy', '20270126900000', '20270126800000', 'public.app_earning_rules', '20270127600000']])
  assert.deepEqual(heldGuardProblems('.', { reviewedSuperseded: [] }), ['R2 20270126900000 uses sim.video_attention_policy with no existence guard, which only the held 20270126800000 creates'])
  // The entry holds only while every condition does: the superseding migration released in the same set...
  const copyAt = (held, independent) => {
    const dir = mkdtempSync(join(tmpdir(), 'product003-release-'))
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    // (and the migrations written after SP-PRODUCT-004A, held in these copies too: the hold before SP-PRODUCT-005A)
    const heldAfter = lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > SP004A_RELEASE[SP004A_RELEASE.length - 1])
    writeFileSync(join(dir, 'supabase/members-held-migrations.txt'), [...held, ...heldLater, ...heldAfter, ...heldSinceFixtures()].map((l) => `${l}\n`).join(''))
    writeFileSync(join(dir, 'supabase/members-independent-migrations.txt'), independent.map((l) => `${l}\n`).join(''))
    return dir
  }
  // (the independent list as it stood then: without the SP-PRODUCT-004A release, which was held in these copies)
  const indep = lines('supabase/members-independent-migrations.txt').filter((l) => !SP004A_RELEASE.includes(l.slice(0, 14)) && !SP005A_RELEASE.includes(l.slice(0, 14)) && !SP007_RELEASE.includes(l.slice(0, 14)) && !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14)))
  const without600 = copyAt([...heldNow, indep.find((l) => l.startsWith('20270127600000 '))], indep.filter((l) => !l.startsWith('20270127600000 ')))
  try {
    assert.deepEqual(heldGuardProblems(without600), ['R2 20270126900000 uses sim.video_attention_policy with no existence guard, which only the held 20270126800000 creates, and the reviewed superseding entry does not hold: 20270127600000 is not released in the same set'])
  } finally { rmSync(without600, { recursive: true, force: true }) }
  // ...the newest definition of the function, and guarded itself.
  // (20270127650000 is a test-only version: no real migration has it, and it falls after the release, before SP-PRODUCT-004.)
  assert.ok(!readdirSync('supabase/migrations').some((f) => f.startsWith('20270127650000')))
  const later = copyAt(heldNow, [...indep, '20270127650000 synthetic fixture (test only)'])
  try {
    const sql = "create or replace function public.app_earning_rules() returns jsonb language sql stable security definer set search_path = '' as $$ select sim.video_attention_policy() $$;\n"
    writeFileSync(join(later, 'supabase/migrations/20270127650000_synthetic_rules.sql'), sql)
    appendFileSync(join(later, 'supabase/approved-migrations.sha256'), `${createHash('sha256').update(sql).digest('hex')}  supabase/migrations/20270127650000_synthetic_rules.sql\n`)
    const p = heldGuardProblems(later)
    assert.ok(p.includes('R2 20270126900000 uses sim.video_attention_policy with no existence guard, which only the held 20270126800000 creates, and the reviewed superseding entry does not hold: the newest migration defining public.app_earning_rules is 20270127650000, not 20270127600000'), p.join('\n'))
    assert.ok(p.some((x) => x.startsWith('R2 20270127650000 uses sim.video_attention_policy with no existence guard')), p.join('\n'))
  } finally { rmSync(later, { recursive: true, force: true }) }
  // Before the release (a copy with the fixture's lists) the nine needed no held migration outside the release, so PTS-2
  // (20270126800000) and Group D stay held without breaking them.
  const dir = copyAt(before, lines(`${BEFORE_PRODUCT003_RELEASE}/members-independent-migrations.txt`))
  try {
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of PRODUCT003_RELEASE) assert.deepEqual(deps[v].filter((w) => !PRODUCT003_RELEASE.includes(w) && w !== '20270126800000'), [], `${v} needs no other held migration`)
    // The one need on PTS-2 is the superseded read in 20270126900000, nothing else in the release.
    for (const v of PRODUCT003_RELEASE) assert.deepEqual(deps[v].includes('20270126800000'), v === '20270126900000', `${v}: need on PTS-2`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const unheld = run('unheld').trim().split('\n')
  for (const v of PRODUCT003_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  for (const v of ['20270126400000', '20270126500000', '20270126800000']) assert.ok(!unheld.includes(v), `${v} stays held`)
  // Those written after it were held until their own release, SP-PRODUCT-004A, exactly.
  assert.deepEqual(heldLater.map((l) => l.slice(0, 14)), SP004A_RELEASE)
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const [c, v] of [['101_ir1_registration_name_guard.sql', '20270126700000'], ['103_pkga_my_split_interest.sql', '20270126900000'], ['104_pkgb_shadow_engine.sql', '20270127000000'], ['105_pkgc_reactions.sql', '20270127100000'], ['106_pkgd_conversations.sql', '20270127200000'], ['107_pkge_activity.sql', '20270127300000'], ['108_pkgf_pilot_split.sql', '20270127400000'], ['109_pkge_bell_count.sql', '20270127500000'], ['110_pkga_earning_rules_compat.sql', '20270127600000']]) {
    assert.ok(checks.includes(`${c} ${v}`), `${v} has its own member check`)
    assert.ok(existsSync(`supabase/tests/${c}`))
  }
  assert.ok(checks.includes('102_pts2_video_attention.sql 20270126800000'), 'the PTS-2 check stays tied to its held migration')
})

test('the SP-PRODUCT-004A member Production release: thirteen migrations released, PTS-2 and Group D stay held, every new switch created off, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const before = lines(`${BEFORE_SP004A_RELEASE}/members-held-migrations.txt`)
  const lastReleased = SP004A_RELEASE[SP004A_RELEASE.length - 1]
  // The hold right after this release: the hold before the SP-PRODUCT-005A release without the migrations written later
  // (SP-PRODUCT-005, 20270129000000 onwards, held until their own release).
  const heldNow = lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) <= lastReleased)
  // Exactly the thirteen leave the hold; the seven older ones stay, word for word.
  assert.deepEqual(before.filter((l) => !SP004A_RELEASE.includes(l.slice(0, 14))), heldNow)
  for (const v of SP004A_RELEASE) assert.ok(before.some((l) => l.startsWith(`${v} `)), `${v} was held before the release`)
  assert.deepEqual(heldNow.map((l) => l.slice(0, 14)), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270126400000', '20270126500000', '20270126800000'])
  // They were the newest migrations then: every migration written after them was held in the next hold.
  assert.deepEqual(readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > PRODUCT003_RELEASE[PRODUCT003_RELEASE.length - 1] && v <= lastReleased), SP004A_RELEASE)
  assert.deepEqual(lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > lastReleased).map((l) => l.slice(0, 14)), fixtureMigrations().filter((v) => v > lastReleased))
  // Newer than the held PTS-2 (20270126800000), so each is a reviewed independent migration, appended in order.
  const indepAfter = lines(`${BEFORE_SP005A_RELEASE}/members-independent-migrations.txt`)
  assert.deepEqual(lines(`${BEFORE_SP004A_RELEASE}/members-independent-migrations.txt`), indepAfter.filter((l) => !SP004A_RELEASE.includes(l.slice(0, 14))))
  assert.deepEqual(indepAfter.slice(-SP004A_RELEASE.length).map((l) => l.slice(0, 14)), SP004A_RELEASE)
  // The app's calls ahead of member Production were unchanged by the release itself; the apply records PR (#360)
  // removed exactly the entries of the released migrations, and nothing else (the hold before SP-PRODUCT-005A, without
  // the entries SP-PRODUCT-005 added later).
  const aheadBefore = JSON.parse(read(`${BEFORE_SP004A_RELEASE}/rpc-ahead-of-production.json`))
  const aheadLater = JSON.parse(read(`${BEFORE_SP005A_RELEASE}/rpc-ahead-of-production.json`))
  const aheadNow = { ...aheadLater, rpcs: Object.fromEntries(Object.entries(aheadLater.rpcs).filter(([, e]) => e.migration.slice(0, 14) <= lastReleased)) }
  const releasedCalls = Object.keys(aheadBefore.rpcs).filter((k) => SP004A_RELEASE.includes(aheadBefore.rpcs[k].migration.slice(0, 14)))
  assert.deepEqual(releasedCalls.sort(), ['app_clique_limit', 'app_create_sequenced_reaction', 'app_mention_suggestions', 'app_post_styles', 'app_set_post_style', 'app_take_segments'])
  assert.deepEqual(aheadNow, { ...aheadBefore, rpcs: Object.fromEntries(Object.entries(aheadBefore.rpcs).filter(([k]) => !releasedCalls.includes(k))) })
  assert.deepEqual(heldGuardProblems('.'), [])
  // This release's reviewed value uses: without them the guard raises exactly those nine pairs (the switch name
  // feedback_recognition in app_features), nothing else.
  assert.deepEqual(heldGuardProblems('.', { reviewedValues: REVIEWED_VALUE_USES.filter(([, uv]) => !SP004A_RELEASE.includes(uv)) }),
    ['20270127700000', '20270127800000', '20270127900000', '20270128000000', '20270128100000', '20270128200000', '20270128300000', '20270128500000', '20270128600000']
      .map((v) => `R2 ${v} uses the value 'feedback_recognition', which only the held 20270126400000 adds (a feature switch or a widened check constraint value)`))
  // Each of those migrations reads the word only as the switch name in app_features, never a point rule or ledger.
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  const file = (v) => files.find((f) => f.startsWith(`${v}_`))
  for (const [, uv] of REVIEWED_VALUE_USES.filter(([, uv]) => SP004A_RELEASE.includes(uv))) {
    const code = stripComments(read(`supabase/migrations/${file(uv)}`))
    assert.deepEqual(code.match(/[^\n]*feedback_recognition[^\n]*/g).map((l) => l.trim()), ["'feedback_recognition', ops.feature_on('feedback_recognition'),"], uv)
    assert.ok(!/sim\.point_rules|sim\.ledger|sim\.awards/.test(code), `${uv} touches no point rule, ledger or award`)
  }
  // Every switch the release adds is created off, never turned on, and only added if absent.
  const added = []
  for (const v of SP004A_RELEASE) {
    const code = stripComments(read(`supabase/migrations/${file(v)}`))
    assert.ok(!/update\s+ops\.feature_switches/i.test(code), `${v} changes no switch`)
    for (const m of code.matchAll(/insert\s+into\s+ops\.feature_switches\s*\(feature,\s*enabled\)\s*values\s*([^;]*?)\s*on\s+conflict\s*\(feature\)\s*do\s+nothing\s*;/gi)) {
      for (const [, name, on] of m[1].matchAll(/\('([a-z0-9_]+)',\s*(true|false)\)/g)) {
        assert.equal(on, 'false', `${v} creates ${name} off`)
        added.push(name)
      }
    }
    assert.equal((code.match(/insert\s+into\s+ops\.feature_switches/gi) ?? []).length, (code.match(/insert\s+into\s+ops\.feature_switches\s*\(feature,\s*enabled\)\s*values[^;]*?on\s+conflict\s*\(feature\)\s*do\s+nothing\s*;/gi) ?? []).length, `${v}: every switch insert checked`)
  }
  assert.deepEqual(added.sort(), ['composer_v2', 'creator_styling', 'design_v2', 'home_own_posts', 'live_camera', 'mentions', 'profile_grid', 'take_capture', 'take_sequencing', 'take_v2', 'video_autoplay'].sort())
  // Before the release (a copy with the fixture's lists) the thirteen needed no held migration outside the release, so
  // PTS-2 (20270126800000) and Group D stay held without breaking them.
  const dir = mkdtempSync(join(tmpdir(), 'sp004a-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_SP004A_RELEASE, f), join(dir, 'supabase', f))
    // (the migrations written after it, SP-PRODUCT-005, are held in that copy too: the hold before the SP-PRODUCT-005A release)
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), [...lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > lastReleased), ...heldSinceFixtures()].map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of SP004A_RELEASE) assert.deepEqual(deps[v].filter((w) => !SP004A_RELEASE.includes(w) && !SP005A_RELEASE.includes(w) && !SP007_RELEASE.includes(w) && !DESIGN_V3_RELEASE.includes(w) && !V81_RELEASE.includes(w) && !NEVER_HELD_RELEASES.includes(w)), [], `${v} needs no held migration outside the release`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const unheld = run('unheld').trim().split('\n')
  for (const v of SP004A_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  for (const v of ['20270126400000', '20270126500000', '20270126800000']) assert.ok(!unheld.includes(v), `${v} stays held`)
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const v of SP004A_RELEASE) {
    const c = checks.find((l) => l.endsWith(` ${v}`))
    assert.ok(c, `${v} has its own member check`)
    assert.ok(existsSync(`supabase/tests/${c.split(' ')[0]}`))
  }
  assert.ok(checks.includes('102_pts2_video_attention.sql 20270126800000'), 'the PTS-2 check stays tied to its held migration')
})

test('the SP-PRODUCT-005A member Production release: the interface foundations and the program switches released, everything else of SP-PRODUCT-005 stays held, every new switch created off, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const before = lines(`${BEFORE_SP005A_RELEASE}/members-held-migrations.txt`)
  const newestBefore = before.map((l) => l.slice(0, 14)).sort().at(-1)
  assert.equal(newestBefore, NEWEST_FIXTURE_MIGRATION, 'the shared bound is the newest migration this fixture knows')
  // Migrations written after this release (SP-PRODUCT-007, 20270130400000 onwards) are held in the repository's list until
  // their own release: exactly these, and every one held (held migrations must be the newest).
  const AFTER = BEFORE_SP007_RELEASE // the hold right after this release (until the SP-PRODUCT-007 visual first release)
  const heldLater = lines(`${AFTER}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > newestBefore)
  assert.deepEqual(heldLater.map((l) => l.slice(0, 14)), readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > newestBefore && v <= NEWEST_SP007_FIXTURE_MIGRATION))
  assert.deepEqual(heldLater.map((l) => l.slice(0, 14)), ['20270130400000', '20270130500000', '20270130600000', '20270130700000', '20270130900000'])
  const heldNow = lines(`${AFTER}/members-held-migrations.txt`).filter((l) => !heldLater.includes(l))
  // Exactly the two leave the hold; every other line stays, word for word.
  assert.deepEqual(before.filter((l) => !SP005A_RELEASE.includes(l.slice(0, 14))), heldNow)
  for (const v of SP005A_RELEASE) assert.ok(before.some((l) => l.startsWith(`${v} `)), `${v} was held before the release`)
  assert.deepEqual(heldNow.map((l) => l.slice(0, 14)), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270126400000', '20270126500000', '20270126800000',
    '20270129100000', '20270129300000', '20270129400000', '20270129550000', '20270129580000', '20270129600000', '20270129700000', '20270129800000', '20270130000000', '20270130100000', '20270130200000', '20270130300000'])
  // Newer than held migrations, so each is a reviewed independent migration, appended in order.
  assert.deepEqual(lines(`${BEFORE_SP005A_RELEASE}/members-independent-migrations.txt`), lines(`${AFTER}/members-independent-migrations.txt`).filter((l) => !SP005A_RELEASE.includes(l.slice(0, 14))))
  assert.deepEqual(lines(`${AFTER}/members-independent-migrations.txt`).slice(-SP005A_RELEASE.length).map((l) => l.slice(0, 14)), SP005A_RELEASE)
  // The release itself left the allowlist as it was; the apply records PR removed exactly the entries of the released
  // migrations (the five of 20270129000000; 20270129200000 had none), and nothing else.
  const aheadBefore = JSON.parse(read(`${BEFORE_SP005A_RELEASE}/rpc-ahead-of-production.json`))
  const aheadNow = JSON.parse(read(`${AFTER}/rpc-ahead-of-production.json`))
  const releasedCalls = Object.keys(aheadBefore.rpcs).filter((k) => SP005A_RELEASE.includes(aheadBefore.rpcs[k].migration.slice(0, 14)))
  assert.deepEqual(releasedCalls.sort(), ['app_activity_feed', 'app_mark_activity_read', 'app_mark_all_activity_read', 'app_member_post_counts', 'app_member_posts_kind_page'])
  // Entries for migrations written after this release (held, like their migrations) are set aside: each is for a held
  // migration newer than this fixture knows.
  const heldVersions = lines(`${AFTER}/members-held-migrations.txt`).map((l) => l.slice(0, 14))
  const laterAhead = Object.keys(aheadNow.rpcs).filter((k) => !(k in aheadBefore.rpcs))
  for (const k of laterAhead) {
    const v = aheadNow.rpcs[k].migration.slice(0, 14)
    assert.ok(v > NEWEST_FIXTURE_MIGRATION && heldVersions.includes(v), `${k} is for a held migration written after this release`)
  }
  assert.deepEqual({ ...aheadNow, rpcs: Object.fromEntries(Object.entries(aheadNow.rpcs).filter(([k]) => !laterAhead.includes(k))) },
    { ...aheadBefore, rpcs: Object.fromEntries(Object.entries(aheadBefore.rpcs).filter(([k]) => !releasedCalls.includes(k))) })
  assert.deepEqual(heldGuardProblems('.'), [])
  // This release's reviewed value uses: without them the guard raises exactly those two pairs (the switch name
  // feedback_recognition in app_features), nothing else.
  assert.deepEqual(heldGuardProblems('.', { reviewedValues: REVIEWED_VALUE_USES.filter(([, uv]) => !SP005A_RELEASE.includes(uv)) }),
    SP005A_RELEASE.map((v) => `R2 ${v} uses the value 'feedback_recognition', which only the held 20270126400000 adds (a feature switch or a widened check constraint value)`))
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  const file = (v) => files.find((f) => f.startsWith(`${v}_`))
  for (const [, uv] of REVIEWED_VALUE_USES.filter(([, uv]) => SP005A_RELEASE.includes(uv))) {
    const code = stripComments(read(`supabase/migrations/${file(uv)}`))
    assert.deepEqual(code.match(/[^\n]*feedback_recognition[^\n]*/g).map((l) => l.trim()), ["'feedback_recognition', ops.feature_on('feedback_recognition'),"], uv)
    assert.ok(!/sim\.point_rules|sim\.ledger|sim\.awards|sim\.loyalty|ops\.set_policy_requirements/.test(code), `${uv} touches no point rule, ledger, award, loyalty setting or policy requirement`)
  }
  // Every switch the release adds is created off, never turned on, and only added if absent: no existing switch changes.
  const added = []
  for (const v of SP005A_RELEASE) {
    const code = stripComments(read(`supabase/migrations/${file(v)}`))
    assert.ok(!/update\s+ops\.feature_switches/i.test(code), `${v} changes no switch`)
    for (const m of code.matchAll(/insert\s+into\s+ops\.feature_switches\s*\(feature,\s*enabled\)\s*values\s*([^;]*?)\s*on\s+conflict\s*\(feature\)\s*do\s+nothing\s*;/gi)) {
      for (const [, name, on] of m[1].matchAll(/\('([a-z0-9_]+)',\s*(true|false)\)/g)) {
        assert.equal(on, 'false', `${v} creates ${name} off`)
        added.push(name)
      }
    }
    assert.equal((code.match(/insert\s+into\s+ops\.feature_switches/gi) ?? []).length, (code.match(/insert\s+into\s+ops\.feature_switches\s*\(feature,\s*enabled\)\s*values[^;]*?on\s+conflict\s*\(feature\)\s*do\s+nothing\s*;/gi) ?? []).length, `${v}: every switch insert checked`)
  }
  assert.deepEqual(added.sort(), ['activity_feed', 'champions_periods', 'founder_intelligence', 'guide_v2', 'live_points', 'profile_reactions', 'reaction_identity', 'reaction_permanence', 'split_journey'])
  // Before the release (a copy with the fixture's lists) the two needed no held migration outside the release. The split
  // journey (20270129400000) and the founder dashboard (20270129600000) need the held Community Champions migration
  // (20270126500000: sim.champions_settings, ops.champions_excluded), so they could not be released without it (Option B
  // refused, Dec 19, 2026); the dormant live engine (20270129300000) stays held with them.
  const dir = mkdtempSync(join(tmpdir(), 'sp005a-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_SP005A_RELEASE, f), join(dir, 'supabase', f))
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), heldSinceFixtures().map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of SP005A_RELEASE) assert.deepEqual(deps[v].filter((w) => !SP005A_RELEASE.includes(w)), [], `${v} needs no held migration outside the release`)
    for (const v of ['20270129400000', '20270129600000']) assert.ok(deps[v].includes('20270126500000'), `${v} needs the held 20270126500000`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const unheld = run('unheld').trim().split('\n')
  for (const v of SP005A_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  for (const v of ['20270126500000', '20270129300000', '20270129400000', '20270129600000', '20270130000000', '20270130400000']) assert.ok(!unheld.includes(v), `${v} stays held`)
  // (20270130500000, 20270130600000, 20270130700000 and 20270130900000 stayed held after this release until the SP-PRODUCT-007
  // visual first release, which releases them: its own test below.)
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const v of SP005A_RELEASE) {
    const c = checks.find((l) => l.endsWith(` ${v}`))
    assert.ok(c, `${v} has its own member check`)
    assert.ok(existsSync(`supabase/tests/${c.split(' ')[0]}`))
  }
})

test('the SP-PRODUCT-007 visual first member Production release: visual first, the poster backfill, the Clique strip performance and B3.5 sequenced mentions released, every SP-PRODUCT-005 economic, leaderboard and policy migration and 20270130400000 stay held, every new switch created off, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const before = lines(`${BEFORE_SP007_RELEASE}/members-held-migrations.txt`)
  assert.equal(before.map((l) => l.slice(0, 14)).sort().at(-1), NEWEST_SP007_FIXTURE_MIGRATION, 'the bound is the newest migration this fixture knows')
  // Migrations written after this release were held until their own release: as the hold right after it stood (until the
  // premium redesign release, scripts/fixtures/members-before-design-v3-release).
  const AFTER = BEFORE_DESIGN_V3_RELEASE
  const heldLater = lines(`${AFTER}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > NEWEST_SP007_FIXTURE_MIGRATION)
  assert.deepEqual(heldLater.map((l) => l.slice(0, 14)), readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > NEWEST_SP007_FIXTURE_MIGRATION && v <= NEWEST_DESIGN_V3_FIXTURE_MIGRATION))
  const heldNow = lines(`${AFTER}/members-held-migrations.txt`).filter((l) => !heldLater.includes(l))
  // Exactly the five leave the hold; every other line stays, word for word.
  assert.deepEqual(before.filter((l) => !SP007_RELEASE.includes(l.slice(0, 14))), heldNow)
  for (const v of SP007_RELEASE) assert.ok(before.some((l) => l.startsWith(`${v} `)), `${v} was held before the release`)
  // What stays held: the BL-009 and UX-004 holds, Group D (feedback recognition, Community Champions), PTS-2, the
  // SP-PRODUCT-005 pilot waitlist, live engine, split journey, leaderboards, reaction permanence, founder dashboard,
  // invitation waves and revised economy, and the Porcelain Conversations view (20270130400000).
  assert.deepEqual(heldNow.map((l) => l.slice(0, 14)), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270126400000', '20270126500000', '20270126800000',
    '20270129100000', '20270129300000', '20270129400000', '20270129550000', '20270129580000', '20270129600000', '20270129700000', '20270130000000', '20270130100000', '20270130200000', '20270130300000', '20270130400000'])
  // Newer than held migrations, so each is a reviewed independent migration, appended in order.
  assert.deepEqual(lines(`${BEFORE_SP007_RELEASE}/members-independent-migrations.txt`), lines(`${AFTER}/members-independent-migrations.txt`).filter((l) => !SP007_RELEASE.includes(l.slice(0, 14))))
  assert.deepEqual(lines(`${AFTER}/members-independent-migrations.txt`).slice(-SP007_RELEASE.length).map((l) => l.slice(0, 14)), SP007_RELEASE)
  // The release leaves the allowlist as it was (the apply records PR removes the released entries). Entries of
  // migrations written after the fixture belong to those migrations, each held in the hold right after it until its own release.
  const allow = JSON.parse(read(`${AFTER}/rpc-ahead-of-production.json`))
  const laterHeld = new Set(heldLater.map((l) => l.slice(0, 14)))
  const laterEntries = Object.entries(allow.rpcs).filter(([, e]) => e.migration.slice(0, 14) > NEWEST_SP007_FIXTURE_MIGRATION)
  for (const [k, e] of laterEntries) assert.ok(laterHeld.has(e.migration.slice(0, 14)), `${k}: ${e.migration} is held`)
  allow.rpcs = Object.fromEntries(Object.entries(allow.rpcs).filter(([, e]) => e.migration.slice(0, 14) <= NEWEST_SP007_FIXTURE_MIGRATION))
  assert.deepEqual(allow, JSON.parse(read(`${BEFORE_SP007_RELEASE}/rpc-ahead-of-production.json`)))
  assert.deepEqual(heldGuardProblems('.'), [])
  // This release's reviewed value uses: without them the guard raises exactly those two pairs (the switch name
  // feedback_recognition in app_features, which both rebuild from its newest definition), nothing else.
  assert.deepEqual(heldGuardProblems('.', { reviewedValues: REVIEWED_VALUE_USES.filter(([, uv]) => !SP007_RELEASE.includes(uv)) }),
    ['20270129800000', '20270130500000'].map((v) => `R2 ${v} uses the value 'feedback_recognition', which only the held 20270126400000 adds (a feature switch or a widened check constraint value)`))
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  const file = (v) => files.find((f) => f.startsWith(`${v}_`))
  for (const [, uv] of REVIEWED_VALUE_USES.filter(([, uv]) => SP007_RELEASE.includes(uv))) {
    const code = stripComments(read(`supabase/migrations/${file(uv)}`))
    assert.deepEqual(code.match(/[^\n]*feedback_recognition[^\n]*/g).map((l) => l.trim()), ["'feedback_recognition', ops.feature_on('feedback_recognition'),"], uv)
  }
  // No released migration touches a point rule, ledger, award, loyalty setting, policy requirement or advertising (app_features
  // reads the rewards pause, sim.reward_settings, as every definition before it did, and writes nothing).
  for (const v of SP007_RELEASE) {
    const code = stripComments(read(`supabase/migrations/${file(v)}`))
    assert.ok(!/sim\.point_rules|sim\.ledger|sim\.awards|sim\.loyalty|ops\.set_policy_requirements|\bads\./.test(code), `${v} touches no point rule, ledger, award, loyalty setting, policy requirement or advertising`)
  }
  // Every switch the release adds is created off, never turned on, and only added if absent: no existing switch changes.
  const added = []
  for (const v of SP007_RELEASE) {
    const code = stripComments(read(`supabase/migrations/${file(v)}`))
    assert.ok(!/update\s+ops\.feature_switches/i.test(code), `${v} changes no switch`)
    for (const m of code.matchAll(/insert\s+into\s+ops\.feature_switches\s*\(feature,\s*enabled\)\s*values\s*([^;]*?)\s*on\s+conflict\s*\(feature\)\s*do\s+nothing\s*;/gi)) {
      for (const [, name, on] of m[1].matchAll(/\('([a-z0-9_]+)',\s*(true|false)\)/g)) {
        assert.equal(on, 'false', `${v} creates ${name} off`)
        added.push(name)
      }
    }
    assert.equal((code.match(/insert\s+into\s+ops\.feature_switches/gi) ?? []).length, (code.match(/insert\s+into\s+ops\.feature_switches\s*\(feature,\s*enabled\)\s*values[^;]*?on\s+conflict\s*\(feature\)\s*do\s+nothing\s*;/gi) ?? []).length, `${v}: every switch insert checked`)
  }
  assert.deepEqual(added.sort(), ['sequenced_mentions', 'visual_first'])
  // Before the release (a copy with the fixture's lists): the five need no held migration outside the release (Group D's
  // 20270126400000 only for the switch name feedback_recognition in app_features, the reviewed value use above).
  // Visual first could not be released alone: it redefines app_features after the held 20270129800000 (R1).
  const dir = mkdtempSync(join(tmpdir(), 'sp007-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_SP007_RELEASE, f), join(dir, 'supabase', f))
    // Held then as well: everything newer than the design_v3 release's fixture (the v8.1 fixture's hold, then the repository's).
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), [...heldLater, ...heldSinceFixtures().filter((l) => l.slice(0, 14) > NEWEST_DESIGN_V3_FIXTURE_MIGRATION)].map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of SP007_RELEASE) assert.deepEqual(deps[v].filter((w) => !SP007_RELEASE.includes(w)), [], `${v} needs no held migration outside the release (the reviewed switch name excepted)`)
    // Visual first alone (20270129800000 still held) is refused by R1.
    const held = read(join(dir, 'supabase/members-held-migrations.txt')).split('\n').filter((l) => !['20270130500000'].includes(l.slice(0, 14))).join('\n')
    writeFileSync(join(dir, 'supabase/members-held-migrations.txt'), held)
    appendFileSync(join(dir, 'supabase/members-independent-migrations.txt'), '20270130500000 probe\n')
    assert.ok(heldGuardProblems(dir).includes('R1 20270130500000 redefines public.app_features, which the older held 20270129800000 defines or replaces'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const unheld = run('unheld').trim().split('\n')
  for (const v of SP007_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  for (const v of ['20270126400000', '20270126500000', '20270126800000', '20270129300000', '20270129400000', '20270129550000', '20270129580000', '20270129600000', '20270130000000', '20270130100000', '20270130400000']) assert.ok(!unheld.includes(v), `${v} stays held`)
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const v of SP007_RELEASE) {
    const c = checks.find((l) => l.endsWith(` ${v}`))
    assert.ok(c, `${v} has its own member check`)
    assert.ok(existsSync(`supabase/tests/${c.split(' ')[0]}`))
  }
})

test('the premium redesign (design_v3, v8) member Production release: first-run interests (20270131000000), the design_v3 switch migration and the v8 small reads (20270131300000) released, the switch created off; the v8 reactions reads and Champions photos, every SP-PRODUCT-005, PTS-2, Group D and Conversations v2 migration stay held, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const before = lines(`${BEFORE_DESIGN_V3_RELEASE}/members-held-migrations.txt`)
  assert.equal(before.map((l) => l.slice(0, 14)).sort().at(-1), NEWEST_DESIGN_V3_FIXTURE_MIGRATION, 'the bound is the newest migration this fixture knows')
  // Migrations written after this release were held until their own release: as the hold right after it stood (until the
  // v8.1 direct Production update, scripts/fixtures/members-before-v81-release).
  const AFTER = BEFORE_V81_RELEASE
  const heldLater = lines(`${AFTER}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > NEWEST_DESIGN_V3_FIXTURE_MIGRATION)
  assert.deepEqual(heldLater.map((l) => l.slice(0, 14)), readdirSync('supabase/migrations').map((f) => f.slice(0, 14)).filter((v) => v > NEWEST_DESIGN_V3_FIXTURE_MIGRATION && v <= NEWEST_V81_FIXTURE_MIGRATION))
  const heldNow = lines(`${AFTER}/members-held-migrations.txt`).filter((l) => !heldLater.includes(l))
  // Exactly the three leave the hold; every other line stays, word for word.
  assert.deepEqual(before.filter((l) => !DESIGN_V3_RELEASE.includes(l.slice(0, 14))), heldNow)
  for (const v of DESIGN_V3_RELEASE) assert.ok(before.some((l) => l.startsWith(`${v} `)), `${v} was held before the release`)
  // What stays held: everything held after the SP-PRODUCT-007 release, and the two v8 migrations with held dependencies.
  assert.deepEqual(heldNow.map((l) => l.slice(0, 14)), ['20261223000000', '20261224000000', '20261226000000', '20261227000000', '20270126400000', '20270126500000', '20270126800000',
    '20270129100000', '20270129300000', '20270129400000', '20270129550000', '20270129580000', '20270129600000', '20270129700000', '20270130000000', '20270130100000', '20270130200000', '20270130300000', '20270130400000',
    ...Object.keys(DESIGN_V3_STAYS_HELD)])
  // Newer than held migrations, so each is a reviewed independent migration, appended in order.
  assert.deepEqual(lines(`${BEFORE_DESIGN_V3_RELEASE}/members-independent-migrations.txt`), lines(`${AFTER}/members-independent-migrations.txt`).filter((l) => !DESIGN_V3_RELEASE.includes(l.slice(0, 14))))
  assert.deepEqual(lines(`${AFTER}/members-independent-migrations.txt`).slice(-DESIGN_V3_RELEASE.length).map((l) => l.slice(0, 14)), DESIGN_V3_RELEASE)
  // The release leaves the allowlist as it was (the apply records PR removes the four entries of 20270131300000).
  // Calls of migrations written after the release (held until their own) may join the allowlist meanwhile.
  const allowAfter = JSON.parse(read(`${AFTER}/rpc-ahead-of-production.json`))
  allowAfter.rpcs = Object.fromEntries(Object.entries(allowAfter.rpcs).filter(([, e]) => e.migration.slice(0, 14) <= NEWEST_DESIGN_V3_FIXTURE_MIGRATION))
  assert.deepEqual(allowAfter, JSON.parse(read(`${BEFORE_DESIGN_V3_RELEASE}/rpc-ahead-of-production.json`)))
  assert.deepEqual(heldGuardProblems('.'), [])
  // This release's reviewed value use: without it the guard raises exactly that pair (the switch name feedback_recognition
  // in app_features), nothing else.
  assert.deepEqual(heldGuardProblems('.', { reviewedValues: REVIEWED_VALUE_USES.filter(([, uv]) => !DESIGN_V3_RELEASE.includes(uv)) }),
    ["R2 20270131100000 uses the value 'feedback_recognition', which only the held 20270126400000 adds (a feature switch or a widened check constraint value)"])
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  const file = (v) => files.find((f) => f.startsWith(`${v}_`))
  for (const [, uv] of REVIEWED_VALUE_USES.filter(([, uv]) => DESIGN_V3_RELEASE.includes(uv))) {
    const code = stripComments(read(`supabase/migrations/${file(uv)}`))
    assert.deepEqual(code.match(/[^\n]*feedback_recognition[^\n]*/g).map((l) => l.trim()), ["'feedback_recognition', ops.feature_on('feedback_recognition'),"], uv)
  }
  // Its app_features is the one member Production runs (20270130500000, released with SP-PRODUCT-007) plus design_v3 only:
  // every switch it names is created by a released migration.
  const appFeatures = (v) => {
    const sql = read(`supabase/migrations/${file(v)}`)
    const i = sql.indexOf('create or replace function public.app_features()')
    return sql.slice(i, sql.indexOf('$$;', i))
  }
  const v3 = appFeatures('20270131100000')
  const vf = appFeatures('20270130500000')
  assert.equal(v3.replace(/\n\s*-- 20270131100000:[^\n]*\n\s*\|\| pg_catalog\.jsonb_build_object\(\n\s*'design_v3', ops\.feature_on\('design_v3'\)\)/, ''), vf)
  // No released migration touches a point rule, ledger, award, loyalty setting, policy requirement or advertising.
  for (const v of DESIGN_V3_RELEASE) {
    const code = stripComments(read(`supabase/migrations/${file(v)}`))
    assert.ok(!/sim\.point_rules|sim\.ledger|sim\.awards|sim\.loyalty|ops\.set_policy_requirements|\bads\./.test(code), `${v} touches no point rule, ledger, award, loyalty setting, policy requirement or advertising`)
    assert.ok(!/update\s+ops\.feature_switches/i.test(code), `${v} changes no switch`)
  }
  // The one switch the release adds (design_v3) is created off, only if absent; 20270131000000 and 20270131300000 add none.
  const added = []
  for (const v of DESIGN_V3_RELEASE) {
    const code = stripComments(read(`supabase/migrations/${file(v)}`))
    for (const m of code.matchAll(/insert\s+into\s+ops\.feature_switches\s*\(feature,\s*enabled\)\s*values\s*([^;]*?)\s*on\s+conflict\s*\(feature\)\s*do\s+nothing\s*;/gi)) {
      for (const [, name, on] of m[1].matchAll(/\('([a-z0-9_]+)',\s*(true|false)\)/g)) {
        assert.equal(on, 'false', `${v} creates ${name} off`)
        added.push(name)
      }
    }
    assert.equal((code.match(/insert\s+into\s+ops\.feature_switches/gi) ?? []).length, (code.match(/insert\s+into\s+ops\.feature_switches\s*\(feature,\s*enabled\)\s*values[^;]*?on\s+conflict\s*\(feature\)\s*do\s+nothing\s*;/gi) ?? []).length, `${v}: every switch insert checked`)
  }
  assert.deepEqual(added, ['design_v3'])
  // Before the release (a copy with the fixture's lists): none needs a held migration (design_v3 only the reviewed switch
  // name), and each would be accepted released alone (20270131300000 reads the design_v3 switch by name only, which reads
  // as off while absent). The two v8 migrations that stay held need held Champions and SP-PRODUCT-005 migrations, so
  // neither may be released.
  const dir = mkdtempSync(join(tmpdir(), 'design-v3-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_DESIGN_V3_RELEASE, f), join(dir, 'supabase', f))
    // The v8.1 Champions migrations were written after this release: not in this copy.
    for (const v of NEVER_HELD_RELEASES) rmSync(join(dir, 'supabase/migrations', readdirSync(join(dir, 'supabase/migrations')).find((f) => f.startsWith(`${v}_`))))
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), heldLater.map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of DESIGN_V3_RELEASE) assert.deepEqual(deps[v], [], `${v} needs no held migration (the reviewed switch name excepted)`)
    for (const [v, needs] of Object.entries(DESIGN_V3_STAYS_HELD)) assert.deepEqual(deps[v], needs, `${v} needs held migrations, so it stays held`)
    const heldBefore = read(join(dir, 'supabase/members-held-migrations.txt'))
    const indepBefore = read(join(dir, 'supabase/members-independent-migrations.txt'))
    for (const alone of DESIGN_V3_RELEASE.map((v) => [v])) {
      writeFileSync(join(dir, 'supabase/members-held-migrations.txt'), heldBefore.split('\n').filter((l) => !alone.includes(l.slice(0, 14))).join('\n'))
      writeFileSync(join(dir, 'supabase/members-independent-migrations.txt'), `${indepBefore}${alone.map((v) => `${v} probe\n`).join('')}`)
      assert.deepEqual(heldGuardProblems(dir), [], `${alone.join(' and ')} released alone`)
    }
    // Releasing either v8 migration that stays held would be refused by the guard (R1 or R2 on a held Champions object).
    for (const v of Object.keys(DESIGN_V3_STAYS_HELD)) {
      writeFileSync(join(dir, 'supabase/members-held-migrations.txt'), heldBefore.split('\n').filter((l) => !DESIGN_V3_RELEASE.includes(l.slice(0, 14)) && l.slice(0, 14) !== v).join('\n'))
      writeFileSync(join(dir, 'supabase/members-independent-migrations.txt'), `${indepBefore}${[...DESIGN_V3_RELEASE, v].map((w) => `${w} probe\n`).join('')}`)
      const problems = heldGuardProblems(dir)
      assert.ok(problems.length > 0 && problems.every((p) => p.includes(` ${v} `)), `${v} released with the others is refused: ${problems.join('; ')}`)
      assert.ok(problems.some((p) => p.includes('ops.champions_excluded')), `${v} uses the held Champions exclusion`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const unheld = run('unheld').trim().split('\n')
  for (const v of DESIGN_V3_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  for (const v of ['20270126400000', '20270126500000', '20270126800000', '20270129300000', '20270129400000', '20270129600000', '20270130000000', '20270130300000', '20270130400000', ...Object.keys(DESIGN_V3_STAYS_HELD)]) assert.ok(!unheld.includes(v), `${v} stays held`)
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const v of DESIGN_V3_RELEASE) {
    const c = checks.find((l) => l.endsWith(` ${v}`))
    assert.ok(c, `${v} has its own member check`)
    assert.ok(existsSync(`supabase/tests/${c.split(' ')[0]}`))
  }
})

test('the Splitpost v8.1 direct Production update: post colour skins and long-form stories (20270131600000) released alone, no switch, nothing economic; every held migration stays held, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const before = lines(`${BEFORE_V81_RELEASE}/members-held-migrations.txt`)
  assert.equal(before.map((l) => l.slice(0, 14)).sort().at(-1), NEWEST_V81_FIXTURE_MIGRATION, 'the bound is the newest migration this fixture knows')
  // The hold right after this release, as it stood until the v8.1 Champions release (scripts/fixtures/members-before-champions-release,
  // released in the same plan, after it). Migrations written after this release were held there until their own release
  // (none were: the Champions migrations were never held).
  const AFTER = BEFORE_CHAMPIONS_RELEASE
  const heldLater = lines(`${AFTER}/members-held-migrations.txt`).filter((l) => l.slice(0, 14) > NEWEST_V81_FIXTURE_MIGRATION)
  assert.deepEqual(heldLater, [])
  const heldNow = lines(`${AFTER}/members-held-migrations.txt`).filter((l) => !heldLater.includes(l))
  // Exactly the one leaves the hold; every other line stays, word for word.
  assert.deepEqual(before.filter((l) => !V81_RELEASE.includes(l.slice(0, 14)) && !NEVER_HELD_RELEASES.includes(l.slice(0, 14))), heldNow)
  for (const v of V81_RELEASE) assert.ok(before.some((l) => l.startsWith(`${v} `)), `${v} was held before the release`)
  // Newer than held migrations, so it is a reviewed independent migration, appended in order.
  assert.deepEqual(lines(`${BEFORE_V81_RELEASE}/members-independent-migrations.txt`), lines(`${AFTER}/members-independent-migrations.txt`).filter((l) => !V81_RELEASE.includes(l.slice(0, 14))))
  assert.deepEqual(lines(`${AFTER}/members-independent-migrations.txt`).slice(-V81_RELEASE.length).map((l) => l.slice(0, 14)), V81_RELEASE)
  // The release leaves the allowlist as it was: its two calls were listed while it was held (the app degrades without
  // them); the apply records PR removes them.
  const allow = JSON.parse(read(`${AFTER}/rpc-ahead-of-production.json`))
  assert.deepEqual(Object.entries(allow.rpcs).filter(([, e]) => V81_RELEASE.includes(e.migration.slice(0, 14))).map(([k]) => k).sort(), ['app_post_extras', 'app_set_post_extras'])
  assert.deepEqual(allow, JSON.parse(read(`${BEFORE_V81_RELEASE}/rpc-ahead-of-production.json`)))
  assert.deepEqual(heldGuardProblems('.'), [])
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  const file = (v) => files.find((f) => f.startsWith(`${v}_`))
  for (const v of V81_RELEASE) {
    const code = stripComments(read(`supabase/migrations/${file(v)}`))
    assert.ok(!/sim\.|ops\.set_policy_requirements|\bads\.|feature_switches|points|ledger|award/i.test(code), `${v} touches no point rule, ledger, award, switch, policy requirement or advertising`)
    // Additive: new tables and functions, and app_report replaced (rolled back to 20270128400000's definition).
    assert.deepEqual([...code.matchAll(/create or replace function ([a-z_.]+)\(/gi)].map((m) => m[1]), ['public.app_report'])
    assert.ok(!/\bdrop\s|alter\s+table\s+social\.posts|update\s+social\.posts|delete\s+from\s+social\.posts/i.test(code), `${v} drops nothing and changes no post`)
  }
  assert.ok(existsSync('scripts/db/staging-rollback-v81-post-extras.sql') && existsSync('scripts/db/rollback-v81-post-extras-test.sh'), 'the rollback and its test')
  // Before the release (a copy with the fixture's lists): it needs no held migration, and is accepted released alone.
  const dir = mkdtempSync(join(tmpdir(), 'v81-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_V81_RELEASE, f), join(dir, 'supabase', f))
    // The v8.1 Champions migrations were written after this release: not in this copy.
    for (const v of NEVER_HELD_RELEASES) rmSync(join(dir, 'supabase/migrations', readdirSync(join(dir, 'supabase/migrations')).find((f) => f.startsWith(`${v}_`))))
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), heldLater.map((l) => `${l}\n`).join(''))
    assert.deepEqual(heldGuardProblems(dir), [])
    const deps = heldDependencies(dir)
    for (const v of V81_RELEASE) assert.deepEqual(deps[v], [], `${v} needs no held migration`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const run = (...a) => execFileSync('bash', ['scripts/db/members-subset.sh', ...a], { encoding: 'utf8' })
  const unheld = run('unheld').trim().split('\n')
  for (const v of V81_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  for (const v of ['20270126400000', '20270126500000', '20270126800000', '20270129300000', '20270129400000', '20270131200000', '20270131400000']) assert.ok(!unheld.includes(v), `${v} stays held`)
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const v of V81_RELEASE) {
    const c = checks.find((l) => l.endsWith(` ${v}`))
    assert.ok(c, `${v} has its own member check`)
    assert.ok(existsSync(`supabase/tests/${c.split(' ')[0]}`))
  }
})

test('the v8.1 Champions member Production release: 20270131700000, never held, appended as a reviewed independent migration superseding the held Champions migrations for the Weekly, Monthly and All-time board only; they, every SP-PRODUCT-005 economic migration, PTS-2 and feedback recognition stay held; community_champions stays off; and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const NEWEST = '20270131400000'
  const before = lines(`${BEFORE_CHAMPIONS_RELEASE}/members-held-migrations.txt`)
  assert.equal(before.map((l) => l.slice(0, 14)).sort().at(-1), NEWEST, 'the bound is the newest held migration this fixture knows')
  // Nothing leaves the hold: every held line stays, word for word (later migrations, held until their own release, aside).
  const heldLater = lines('supabase/members-held-migrations.txt').filter((l) => l.slice(0, 14) > NEWEST)
  assert.deepEqual(lines('supabase/members-held-migrations.txt').filter((l) => !heldLater.includes(l)), before)
  for (const v of CHAMPIONS_RELEASE) {
    assert.ok(!before.some((l) => l.startsWith(`${v} `)) && !heldLater.some((l) => l.startsWith(`${v} `)), `${v} was never held`)
    assert.ok(v > NEWEST, `${v} is newer than every held migration the fixture knows`)
  }
  // Appended as a reviewed independent migration, in order.
  assert.deepEqual(lines(`${BEFORE_CHAMPIONS_RELEASE}/members-independent-migrations.txt`), lines('supabase/members-independent-migrations.txt').filter((l) => !NEVER_HELD_RELEASES.includes(l.slice(0, 14))))
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => CHAMPIONS_RELEASE.includes(l.slice(0, 14))).map((l) => l.slice(0, 14)), CHAMPIONS_RELEASE)
  // The allowlist: the three Board functions the v8 Champions page calls now come from 20270131700000 (each still answers
  // null or not_available while absent); every other entry is as it was. Read as the release left the allowlist, until
  // its apply was recorded (scripts/fixtures/members-before-v81-ledger; release run 51841397146): that record removed the
  // entries of the applied migrations, these five included (scripts/check-rpc-compat.test.mjs).
  const allow = JSON.parse(read('scripts/fixtures/members-before-v81-ledger/rpc-ahead-of-production.json'))
  const now = JSON.parse(read('config/rpc-ahead-of-production.json'))
  // (Entries of migrations written after it, awaiting their own release, aside: V83_PHOTOS_RELEASE.)
  for (const k of Object.keys(now.rpcs)) if (![...V83_PHOTOS_RELEASE, ...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(now.rpcs[k].migration.slice(0, 14))) assert.deepEqual(now.rpcs[k], allow.rpcs[k], k)
  for (const k of ['app_champions', 'app_champions_opt_in', 'app_champions_set_show', 'app_reactions_feed', 'app_top_reactions']) assert.ok(!(k in now.rpcs), `${k}: its apply is recorded`)
  const was = JSON.parse(read(`${BEFORE_CHAMPIONS_RELEASE}/rpc-ahead-of-production.json`))
  const moved = { app_champions: '20270131700000_v81_champions_member.sql', app_champions_opt_in: '20270131700000_v81_champions_member.sql',
    app_champions_set_show: '20270131700000_v81_champions_member.sql', app_reactions_feed: '20270131800000_v81_reactions_member.sql',
    app_top_reactions: '20270131800000_v81_reactions_member.sql' }
  assert.deepEqual(Object.keys(allow.rpcs).sort(), Object.keys(was.rpcs).sort())
  for (const k of Object.keys(allow.rpcs)) {
    if (k in moved) assert.equal(allow.rpcs[k].migration, moved[k], k)
    else assert.deepEqual(allow.rpcs[k], was.rpcs[k], k)
  }
  assert.deepEqual({ ...allow, rpcs: {} }, { ...was, rpcs: {} })
  // The period and category boards stay ahead of Production with their held migrations.
  assert.equal(allow.rpcs.app_champions_period.migration.slice(0, 14), '20270129400000')

  // The guard: clean; without this release's reviewed value use exactly that pair; without its superseding entries exactly
  // the R1 and R2 pairs those entries name, nothing else.
  assert.deepEqual(heldGuardProblems('.'), [])
  assert.deepEqual(heldGuardProblems('.', { reviewedValues: REVIEWED_VALUE_USES.filter(([, uv]) => !CHAMPIONS_RELEASE.includes(uv)) }),
    ["R2 20270131700000 uses the value 'feedback_recognition', which only the held 20270126400000 adds (a feature switch or a widened check constraint value)"])
  const entries = REVIEWED_SUPERSEDING_MIGRATIONS.filter(([sv]) => CHAMPIONS_RELEASE.includes(sv))
  assert.deepEqual(entries.map(([sv, hv]) => `${sv} ${hv}`), ['20270126500000', '20270129400000', '20270129550000', '20270130000000', '20270130100000', '20270131400000'].map((h) => `20270131700000 ${h}`).concat(['20270131800000 20270131200000']))
  const raw = heldGuardProblems('.', { reviewedSuperseding: [] })
  const pairs = raw.map((p) => {
    const m = p.match(/^R1 (2027013[17]800000|20270131700000) redefines (\S+), which the older held (\d{14}) /) ?? p.match(/^R2 (20270131[78]00000) uses (\S+) with no existence guard, which only the held (\d{14}) /)
    assert.ok(m, `only R1 and R2 findings of this release: ${p}`)
    return `${m[1]} ${m[3]} ${m[2]}`
  })
  // Without the entries, 20270131800000 also reads ops.champions_excluded as held-only (20270126500000): what
  // 20270131700000 provides under its own entry counts as released once those entries hold.
  assert.deepEqual([...new Set(pairs)].sort(), [...entries.flatMap(([sv, hv, objs]) => objs.map((n) => `${sv} ${hv} ${n}`)), '20270131800000 20270126500000 ops.champions_excluded'].sort())
  // Every held migration it supersedes stays held (R5), so none of them can be released after it as it is.
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n')
  for (const v of CHAMPIONS_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  for (const v of ['20270126400000', '20270126500000', '20270126800000', '20270129300000', '20270129400000', '20270129550000', '20270130000000', '20270130100000', '20270131200000', '20270131400000']) {
    assert.ok(!unheld.includes(v), `${v} stays held`)
  }
  const dir = mkdtempSync(join(tmpdir(), 'champions-release-'))
  try {
    cpSync('supabase/migrations', join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'supabase/config.toml', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql', 'supabase/members-held-migrations.txt', 'supabase/members-independent-migrations.txt']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(f, join(dir, f))
    }
    assert.deepEqual(heldGuardProblems(dir), [])
    const heldNow = read(join(dir, 'supabase/members-held-migrations.txt'))
    const indepNow = read(join(dir, 'supabase/members-independent-migrations.txt'))
    // Releasing a superseded migration after it is refused (R5), whatever else would hold.
    for (const hv of [...new Set(entries.map(([, h]) => h))]) {
      writeFileSync(join(dir, 'supabase/members-held-migrations.txt'), heldNow.split('\n').filter((l) => l.slice(0, 14) !== hv).join('\n'))
      writeFileSync(join(dir, 'supabase/members-independent-migrations.txt'), `${indepNow}${hv} probe\n`)
      let problems
      try { problems = heldGuardProblems(dir) } catch (e) { problems = [`refused by members-subset.sh: ${e.message}`] }
      assert.ok(problems.some((p) => /^R5 20270131[78]00000 supersedes (\d{14}) /.exec(p)?.[1] === hv) || problems.some((p) => p.startsWith('refused by members-subset.sh')), `releasing ${hv} after this release is refused: ${problems.join('; ')}`)
    }
    writeFileSync(join(dir, 'supabase/members-held-migrations.txt'), heldNow)
    writeFileSync(join(dir, 'supabase/members-independent-migrations.txt'), indepNow)
    // An entry naming an object nobody reports is refused, so the entries cannot grow quietly.
    const extra = entries.map((e, i) => (i === 0 ? [e[0], e[1], [...e[2], 'sim.not_superseded'], e[3]] : e))
    assert.deepEqual(heldGuardProblems(dir, { reviewedSuperseding: [...REVIEWED_SUPERSEDING_MIGRATIONS.filter(([sv]) => !NEVER_HELD_RELEASES.includes(sv)), ...extra] }),
      ['R5 the reviewed superseding entry 20270131700000 20270126500000 names sim.not_superseded, which R1 and R2 do not report'])
    // Before it (the fixture's lists, this migration not yet written): the board migrations cannot be released, the
    // economic ones they need included.
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(BEFORE_CHAMPIONS_RELEASE, f), join(dir, 'supabase', f))
    for (const v of NEVER_HELD_RELEASES) rmSync(join(dir, 'supabase/migrations', readdirSync(join(dir, 'supabase/migrations')).find((f) => f.startsWith(`${v}_`))))
    for (const v of heldLater.map((l) => l.slice(0, 14)).filter((v) => !existsSync(join(dir, 'supabase/migrations')) || readdirSync(join(dir, 'supabase/migrations')).some((f) => f.startsWith(v)))) {
      appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), `${heldLater.find((l) => l.startsWith(v))}\n`)
    }
    const deps = heldDependencies(dir)
    assert.ok(deps['20270129400000'].includes('20270129300000'), '20270129400000 needs the economic 20270129300000')
    assert.ok(deps['20270129550000'].includes('20270129400000') && deps['20270130100000'].includes('20270129400000') && deps['20270131400000'].includes('20270129400000'), 'the board migrations need 20270129400000')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  // Every function it defines is, word for word, one of the held migrations it supersedes; each it replaces outright
  // (create or replace) is exactly the newest definition before it, so where the held chain ran (Staging) nothing changes.
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  const file = (v) => files.find((f) => f.startsWith(`${v}_`))
  const defs = (sql) => [...sql.matchAll(/create\s+(or\s+replace\s+)?function\s+([a-z_]+\.[a-z_]+)\s*\(([^)]*)\)[\s\S]*?\bas\s+(\$[a-z]*\$)[\s\S]*?\4/gi)]
    .map((m) => ({ replace: !!m[1], key: `${m[2].toLowerCase()}(${m[3].replace(/\s+/g, ' ').trim().toLowerCase()})`, text: m[0].replace(/^create\s+(or\s+replace\s+)?/i, '').split('\n').map((l) => l.trim()).join('\n') }))
  const mine = defs(read(`supabase/migrations/${file('20270131700000')}`))
  assert.equal(mine.length, 19)
  const supersededDefs = entries.flatMap(([, hv]) => defs(read(`supabase/migrations/${file(hv)}`)))
  const older = files.filter((f) => f.slice(0, 14) < '20270131700000')
  // The one deliberate change (founder decision Dec 25, 2026): sim.champions_board gains the adult check the period board
  // has, for the caller and for every row; without exactly those two checks it is 20270131400000's text.
  const ADULT_CHECKED = 'sim.champions_board(p_uid uuid, p_period text)'
  const withoutAdultChecks = (t) => t.replace('not ops.champions_excluded(p_uid) and ops.adult_attested(p_uid) and sim.champions_privacy_approved(p_uid) as ok,',
    'not ops.champions_excluded(p_uid) and sim.champions_privacy_approved(p_uid) as ok,').replace('\nand ops.adult_attested(t.member_id)\n', '\n')
  assert.ok(mine.some((d) => d.key === ADULT_CHECKED))
  for (const d of mine) {
    const text = d.key === ADULT_CHECKED ? withoutAdultChecks(d.text) : d.text
    if (d.key === ADULT_CHECKED) assert.equal((d.text.match(/ops\.adult_attested\(/g) ?? []).length, 2, 'the caller and every row')
    if (d.key === ADULT_CHECKED) assert.notEqual(text, d.text)
    assert.ok(supersededDefs.some((h) => h.key === d.key && h.text === text), `${d.key} is copied exactly from a superseded held migration`)
    if (!d.replace) continue
    const newest = older.flatMap((f) => defs(read(`supabase/migrations/${f}`)).filter((h) => h.key === d.key)).at(-1)
    assert.equal(text, newest?.text, `${d.key} replaces the newest definition with identical text`)
  }
  // 20270131800000 is 20270131200000 word for word: the same five functions (create became create or replace), the same
  // comments and grants, nothing else.
  const rxSql = read(`supabase/migrations/${file('20270131800000')}`)
  const rxBody = (sql) => stripComments(sql).replace(/^create or replace function /gm, 'create function ').trim()
  assert.equal(rxBody(rxSql), stripComments(read(`supabase/migrations/${file('20270131200000')}`)).trim())
  assert.deepEqual(defs(rxSql).map((d) => d.key).sort(), defs(read(`supabase/migrations/${file('20270131200000')}`)).map((d) => d.key).sort())
  assert.equal(defs(rxSql).length, 5)
  for (const d of defs(rxSql)) assert.ok(d.replace, `${d.key}: create or replace, so Staging keeps it`)
  // The daily refresh (founder decision Dec 25, 2026): pg_cron at 05:53 UTC as on Staging, only where pg_cron is installed
  // and no job of that name exists (Staging keeps its own); the refresh returns at once while community_champions is off.
  const raw31700 = read(`supabase/migrations/${file('20270131700000')}`)
  assert.equal((raw31700.match(/perform cron\.schedule\(/g) ?? []).length, 1, 'one schedule call')
  assert.match(raw31700, /if to_regnamespace\('cron'\) is null or to_regprocedure\('cron\.schedule\(text, text, text\)'\) is null then\n\s*raise notice [^\n]*\n\s*elsif not exists \(select 1 from cron\.job j where j\.jobname = 'ux13-champions-refresh'\) then\n\s*perform cron\.schedule\('ux13-champions-refresh', '53 5 \* \* \*', 'select sim\.champions_refresh\(\)'\);\n\s*end if;/)
  assert.match(read('docs/sp-ux-002/v1.3/staging/01-staging-v13-activate.sql'), /\('ux13-champions-refresh', '53 5 \* \* \*', 'select sim\.champions_refresh\(\)'\)/, 'the job Staging runs')
  const refresh = mine.find((d) => d.key === 'sim.champions_refresh()')
  assert.match(refresh.text, /if not ops\.feature_on\('community_champions'\) then\n\s*return pg_catalog\.jsonb_build_object\('refreshed', false/)
  assert.match(read('scripts/db/rollback-v81-champions-member.sql'), /perform cron\.unschedule\(j\.jobname\) from cron\.job j where j\.jobname = 'ux13-champions-refresh';/)
  // Both rollbacks sit first in every newest-first rollback chain of the whole-chain local databases (each removes there
  // only what it changed), reactions before Champions, both before the v8.1 post extras.
  for (const [f, key] of [['src/app/api.local-supabase.test.ts', 'version: '], ['scripts/db/rollback-test.sh', '"'], ['scripts/db/staging-acceptance-test.sh', "where version = '"]]) {
    const text = read(f)
    const [rx, ch, px] = ['20270131800000', '20270131700000', '20270131600000'].map((v) => text.indexOf(key === 'version: ' ? `version: '${v}'` : `${key}${v}`))
    assert.ok(rx >= 0 && rx < ch && ch < px, `${f}: 20270131800000, then 20270131700000, then 20270131600000`)
  }
  for (const v of CHAMPIONS_RELEASE) assert.ok(existsSync(`scripts/db/rollback-v81-${v === '20270131700000' ? 'champions' : 'reactions'}-member-test.sh`), `${v}: its rollback test`)
  // Nothing economic, no switch, no policy, no schedule.
  const code = stripComments(read(`supabase/migrations/${file('20270131700000')}`))
  assert.ok(!/(insert\s+into|update|delete\s+from|truncate)\s+sim\.(points_ledger|loyalty_ledger|loyalty_awards|point_rules|loyalty_live)/i.test(code), 'writes no point, ledger, award or rule')
  assert.ok(!/(insert\s+into|update)\s+ops\.feature_switches|ops\.set_policy_requirements|\bads\./i.test(code), 'changes no switch or policy requirement, no advertising')
  assert.ok(!/create\s+trigger[\s\S]{0,200}?\bon\s+sim\.(points_ledger|loyalty_ledger|loyalty_awards)/i.test(code), 'no trigger on a point table')
  // Its own member check.
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const v of CHAMPIONS_RELEASE) {
    const c = checks.find((l) => l.endsWith(` ${v}`))
    assert.ok(c, `${v} has its own member check`)
    assert.ok(existsSync(`supabase/tests/${c.split(' ')[0]}`))
  }
})

test('the v8.3 video-only reactions member Production release: 20270131970000, never held, appended as a reviewed independent migration; it replaces only app_create_reaction and app_create_sequenced_reaction (both from released migrations), every held migration stays held, nothing economic changes, and the fixture is the hold before it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  // Nothing enters or leaves the hold: the held list is the fixture's, word for word.
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`))
  for (const v of V83_RELEASE) {
    assert.ok(!lines('supabase/members-held-migrations.txt').some((l) => l.startsWith(`${v} `)), `${v} was never held`)
    assert.ok(lines('supabase/members-held-migrations.txt').every((l) => l.slice(0, 14) < v), `${v} is newer than every held migration`)
  }
  // Appended as a reviewed independent migration, last (the migrations written after it, awaiting their own release,
  // aside: V83_PHOTOS_RELEASE, appended after it).
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => ![...V83_RELEASE, ...V83_PHOTOS_RELEASE, ...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))), lines(`${BEFORE_V83_RELEASE}/members-independent-migrations.txt`))
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => ![...V83_PHOTOS_RELEASE, ...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))).slice(-V83_RELEASE.length).map((l) => l.slice(0, 14)), V83_RELEASE)
  // No new RPC: the allowlist is unchanged (the entries of migrations written after it aside: V83_PHOTOS_RELEASE).
  const allowNow = JSON.parse(read('config/rpc-ahead-of-production.json'))
  assert.deepEqual({ ...allowNow, rpcs: Object.fromEntries(Object.entries(allowNow.rpcs).filter(([, e]) => ![...V83_PHOTOS_RELEASE, ...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(e.migration.slice(0, 14)))) },
    JSON.parse(read(`${BEFORE_V83_RELEASE}/rpc-ahead-of-production.json`)))
  // What it replaces: exactly the two take functions, each last defined by a released (independent) migration.
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith('20270131970000_'))}`))
  assert.deepEqual([...code.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([a-z_]+\.[a-z_]+)\s*\(/gi)].map((m) => m[1]).sort(),
    ['public.app_create_reaction', 'public.app_create_sequenced_reaction'])
  const independent = lines('supabase/members-independent-migrations.txt').map((l) => l.slice(0, 14))
  assert.ok(independent.includes('20270130500000') && independent.includes('20270128300000'), 'the definitions it replaces are released')
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes('20270131970000')), [], 'the hold guard reports nothing for it')
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n')
  for (const v of V83_RELEASE) assert.ok(unheld.includes(v), `${v} is released`)
  // Nothing economic, no switch, no policy.
  assert.ok(!/(insert\s+into|update|delete\s+from|truncate)\s+sim\./i.test(code), 'writes nothing in sim')
  assert.ok(!/(insert\s+into|update)\s+ops\.feature_switches|feature_switches_feature_check|ops\.set_policy_requirements/i.test(code), 'adds or changes no switch or policy requirement')
  // Its own member check and its rollback.
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const v of V83_RELEASE) {
    const c = checks.find((l) => l.endsWith(` ${v}`))
    assert.ok(c && existsSync(`supabase/tests/${c.split(' ')[0]}`), `${v} has its own member check`)
  }
  assert.ok(existsSync('scripts/db/staging-rollback-v83-video-only-reactions.sql') && existsSync('scripts/db/rollback-v83-video-only-reactions-test.sh'), 'its rollback and the rollback test')
  assert.ok(read('scripts/db/rollback-test.sh').includes('"20270131970000|scripts/db/staging-rollback-v83-video-only-reactions.sql|scripts/db/rollback-v83-video-only-reactions-test.sh|'), 'the rollback test runs newest first')
})

test('the v8.3 photos in comments member Production release: 20270131980000, never held, appended after 20270131970000 as a reviewed independent migration; every held migration stays held, comment_photos is created off, and with member Production applied through 20270131800000 the release plan lists exactly 20270131970000 and 20270131980000', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  // Nothing enters or leaves the hold: the held list is the fixture's (the hold before both v8.3 migrations), word for word.
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`))
  for (const v of V83_PHOTOS_RELEASE) {
    assert.ok(!lines('supabase/members-held-migrations.txt').some((l) => l.startsWith(`${v} `)), `${v} was never held`)
    assert.ok(lines('supabase/members-held-migrations.txt').every((l) => l.slice(0, 14) < v), `${v} is newer than every held migration`)
  }
  // Appended as reviewed independent migrations, in order: the video-only reactions, then photos in comments, last.
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => ![...V83_RELEASE, ...V83_PHOTOS_RELEASE, ...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))), lines(`${BEFORE_V83_RELEASE}/members-independent-migrations.txt`))
  assert.deepEqual(lines('supabase/members-independent-migrations.txt').filter((l) => ![...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))).slice(-2).map((l) => l.slice(0, 14)), [...V83_RELEASE, ...V83_PHOTOS_RELEASE])
  // The release plan from main: member Production was applied through 20270131800000, so the member subset after it is
  // exactly the two v8.3 migrations, oldest first (only 20270131980000 once 20270131970000's apply is recorded). Both
  // were applied together by release run 52185436939 (Dec 27, 2026; plan run 52183131888 listed exactly the two), and
  // that apply is recorded (appliedThrough 20270131980000): nothing after it is left to release.
  const applied = JSON.parse(read('config/member-production-schema.json')).appliedThrough
  // (Written after it and released on its own: PUSH_RELEASE, aside here, below in its own test.)
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n').filter((v) => ![...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(v))
  assert.deepEqual(unheld.filter((v) => v > '20270131800000'), [...V83_RELEASE, ...V83_PHOTOS_RELEASE])
  assert.deepEqual(unheld.filter((v) => v > V83_RELEASE[0]), V83_PHOTOS_RELEASE)
  assert.ok(applied >= V83_PHOTOS_RELEASE[0], 'the v8.3 apply is recorded: member Production is applied through 20270131980000 or later')
  assert.deepEqual(unheld.filter((v) => v > applied), [])
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes('20270131980000')), [], 'the hold guard reports nothing for it')
  // Without its reviewed value use (app_features names the feature switch feedback_recognition, as 20270131100000 does),
  // exactly that pair is reported, nothing else.
  assert.deepEqual(heldGuardProblems('.', { reviewedValues: REVIEWED_VALUE_USES.filter(([, uv]) => !V83_PHOTOS_RELEASE.includes(uv)) }),
    ["R2 20270131980000 uses the value 'feedback_recognition', which only the held 20270126400000 adds (a feature switch or a widened check constraint value)"])
  // The allowlist: the fixture's entries unchanged, plus only entries of this migration (the photo comment RPC, which the
  // app calls only while app_features names comment_photos as on). Read as the release left the allowlist, until its
  // apply was recorded (scripts/fixtures/members-before-v83-ledger; release run 52185436939): that record removed the
  // entries of the applied migration, app_add_comment_photo (scripts/check-rpc-compat.test.mjs).
  const allowNow = JSON.parse(read('scripts/fixtures/members-before-v83-ledger/rpc-ahead-of-production.json'))
  const now = JSON.parse(read('config/rpc-ahead-of-production.json'))
  for (const k of Object.keys(now.rpcs)) if (![...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(now.rpcs[k].migration.slice(0, 14))) assert.deepEqual(now.rpcs[k], allowNow.rpcs[k], k)
  assert.deepEqual(Object.keys(allowNow.rpcs).filter((k) => !(k in now.rpcs)), ['app_add_comment_photo'], 'app_add_comment_photo: its apply is recorded')
  const was = JSON.parse(read(`${BEFORE_V83_RELEASE}/rpc-ahead-of-production.json`))
  for (const k of Object.keys(was.rpcs)) assert.deepEqual(allowNow.rpcs[k], was.rpcs[k], k)
  const added = Object.keys(allowNow.rpcs).filter((k) => !(k in was.rpcs))
  assert.ok(added.includes('app_add_comment_photo'))
  for (const k of added) assert.equal(allowNow.rpcs[k].migration.slice(0, 14), V83_PHOTOS_RELEASE[0], k)
  // The switch is created off; nothing economic, no policy requirement.
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith('20270131980000_'))}`))
  assert.match(code, /'comment_photos'\s*,\s*false/i, 'comment_photos is created off')
  assert.ok(!/(insert\s+into|update|delete\s+from|truncate)\s+sim\./i.test(code), 'writes nothing in sim')
  assert.ok(!/ops\.set_policy_requirements/i.test(code), 'changes no policy requirement')
  // Its own member check, after the video-only check, and its rollback, run before the video-only rollback.
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  for (const v of V83_PHOTOS_RELEASE) {
    const c = checks.find((l) => l.endsWith(` ${v}`))
    assert.ok(c && existsSync(`supabase/tests/${c.split(' ')[0]}`), `${v} has its own member check`)
  }
  assert.deepEqual(checks.filter((l) => ![...PUSH_RELEASE, ...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.split(' ')[1])).slice(-2).map((l) => l.split(' ')[1]), [...V83_RELEASE, ...V83_PHOTOS_RELEASE])
  assert.ok(existsSync('scripts/db/staging-rollback-v83-comment-photos.sql') && existsSync('scripts/db/rollback-v83-comment-photos-test.sh'), 'its rollback and the rollback test')
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const photosAt = rollbackTest.indexOf('"20270131980000|scripts/db/staging-rollback-v83-comment-photos.sql|scripts/db/rollback-v83-comment-photos-test.sh|')
  assert.ok(photosAt >= 0 && photosAt < rollbackTest.indexOf('"20270131970000|'), 'the rollback test runs newest first')
})

test('the phone notifications member Production release: 20270131990000, never held, after every other release of its time; every held migration stays held, push_notifications is created off, and with member Production applied through 20270131980000 the release plan listed exactly it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const [v] = PUSH_RELEASE
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`), 'nothing enters or leaves the hold')
  // (Written after it and released on its own: AD_TEST_RELEASE, aside here, below in its own test.)
  assert.equal(lines('supabase/members-independent-migrations.txt').filter((l) => ![...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))).at(-1).slice(0, 14), v)
  const applied = JSON.parse(read('config/member-production-schema.json')).appliedThrough
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n').filter((u) => ![...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(u))
  // Planned (run 52643922499) and applied (release run 52646177091) alone on Dec 30, 2026, and recorded: nothing after it
  // is left to release.
  assert.deepEqual(unheld.filter((u) => u > '20270131980000'), PUSH_RELEASE)
  assert.ok(applied >= v, 'the phone notifications apply is recorded: member Production is applied through 20270131990000 or later')
  assert.deepEqual(unheld.filter((u) => u > applied), [])
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes(v)), [], 'the hold guard reports nothing for it')
  // The allowlist until the apply was recorded (scripts/fixtures/members-before-push-ledger): exactly the four functions
  // the app calls, each with what the app does without it. The record removed them and nothing else.
  const rpcs = JSON.parse(read('scripts/fixtures/members-before-push-ledger/rpc-ahead-of-production.json')).rpcs
  const now = Object.fromEntries(Object.entries(JSON.parse(read('config/rpc-ahead-of-production.json')).rpcs).filter(([, e]) => ![...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(e.migration.slice(0, 14))))
  assert.deepEqual(now, Object.fromEntries(Object.entries(rpcs).filter(([, e]) => !e.migration.startsWith(v))))
  assert.deepEqual(Object.keys(rpcs).filter((k) => rpcs[k].migration.startsWith(v)).sort(), ['app_push_device_add', 'app_push_device_remove', 'app_push_save', 'app_push_state'])
  // Created off; nothing economic, no policy requirement, nobody's Clique, no schedule and no request from the database.
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith(`${v}_`))}`))
  assert.match(code, /'push_notifications'\s*,\s*false/i, 'push_notifications is created off')
  assert.ok(!/(insert\s+into|update|delete\s+from|truncate)\s+sim\./i.test(code), 'writes nothing in sim')
  assert.ok(!/ops\.set_policy_requirements/i.test(code), 'changes no policy requirement')
  assert.ok(!/clique_(members|choices)|social\.clique/i.test(code.replace(/create or replace function public\.app_features[\s\S]*?\n\$\$;/i, '')), 'reads nobody\'s Clique')
  assert.ok(!/cron\.schedule|net\.http|extensions\.http/i.test(code), 'schedules and requests nothing')
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.equal(checks.filter((l) => ![...AD_TEST_RELEASE, ...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.split(' ')[1])).at(-1), `158_push_notifications.sql ${v}`)
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const at = rollbackTest.indexOf(`"${v}|scripts/db/staging-rollback-push-notifications.sql|scripts/db/rollback-push-notifications-test.sh|`)
  assert.ok(at >= 0 && at < rollbackTest.indexOf('"20270131980000|'), 'the rollback test runs newest first')
})

test('the test ads member Production release: 20270201000000, never held, after every other release of its time; every held migration stays held, ad_test is created off, and with member Production applied through 20270131990000 the release plan listed exactly it', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const [v] = AD_TEST_RELEASE
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`), 'nothing enters or leaves the hold')
  // (Written after it and released on its own: VIDEO_MEASUREMENT_RELEASE, aside here, below in its own test.)
  assert.equal(lines('supabase/members-independent-migrations.txt').filter((l) => ![...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))).at(-1).slice(0, 14), v)
  // Planned and applied alone by release run 52820649435 on Dec 30, 2026, and recorded: nothing after it is left to release.
  const applied = JSON.parse(read('config/member-production-schema.json')).appliedThrough
  assert.ok(applied >= v, 'the test ads apply is recorded: member Production is applied through 20270201000000 or later')
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n').filter((u) => ![...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(u))
  assert.deepEqual(unheld.filter((u) => u > PUSH_RELEASE[0]), AD_TEST_RELEASE)
  assert.deepEqual(unheld.filter((u) => u > applied), [])
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes(v)), [], 'the hold guard reports nothing for it')
  // Exactly the six functions the app calls, each with what the app does without it.
  // (The allowlist as it stood before the apply was recorded; none of them is ahead of member Production now.)
  const rpcs = JSON.parse(read('scripts/fixtures/members-before-ad-test-ledger/rpc-ahead-of-production.json')).rpcs
  assert.deepEqual(Object.values(JSON.parse(read('config/rpc-ahead-of-production.json')).rpcs).filter((e) => e.migration.startsWith(v)), [])
  assert.deepEqual(Object.keys(rpcs).filter((k) => rpcs[k].migration.startsWith(v)).sort(), ['app_ad_test', 'app_ad_test_mark', 'app_ad_test_shown', 'app_ad_test_visit', 'app_founder_ad_test', 'app_founder_ad_test_save'])
  // Created off; nothing economic, no policy requirement, nobody's Clique, no real advertising, no schedule and no request.
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith(`${v}_`))}`)).replace(/create or replace function public\.app_features[\s\S]*?\n\$\$;/i, '')
  assert.match(code, /'ad_test'\s*,\s*false/i, 'ad_test is created off')
  assert.ok(!/\b(sim|ads)\./i.test(code), 'reads and writes nothing in sim or ads')
  assert.ok(!/ops\.set_policy_requirements/i.test(code), 'changes no policy requirement')
  assert.ok(!/clique/i.test(code), 'reads nobody\'s Clique')
  assert.ok(!/cron\.schedule|net\.http|extensions\.http/i.test(code), 'schedules and requests nothing')
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.equal(checks.filter((l) => ![...VIDEO_MEASUREMENT_RELEASE, ...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.split(' ')[1])).at(-1), `159_ad_test.sql ${v}`)
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const at = rollbackTest.indexOf(`"${v}|scripts/db/staging-rollback-ad-test.sql|scripts/db/rollback-ad-test-test.sh|`)
  assert.ok(at >= 0 && at < rollbackTest.indexOf('"20270131990000|'), 'the rollback test runs newest first')
})

test('the video measurement member Production release: 20270202000000, never held, after every other release of its time; every held migration stays held, video_measurement is created off, and with member Production applied through 20270201000000 the release plan listed it next', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const [v] = VIDEO_MEASUREMENT_RELEASE
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`), 'nothing enters or leaves the hold')
  assert.equal(lines('supabase/members-independent-migrations.txt').filter((l) => ![...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))).at(-1).slice(0, 14), v)
  assert.ok(JSON.parse(read('config/member-production-schema.json')).appliedThrough >= v, 'its apply is recorded')
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(unheld.filter((u) => u > AD_TEST_RELEASE[0] && ![...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(u)), VIDEO_MEASUREMENT_RELEASE)
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes(v)), [], 'the hold guard reports nothing for it')
  // Exactly the three functions the app calls, each with what the app does without it.
  // (The allowlist as it stood before the apply was recorded; none of them is ahead of member Production now.)
  const rpcs = JSON.parse(read('scripts/fixtures/members-before-video-ledger/rpc-ahead-of-production.json')).rpcs
  assert.deepEqual(Object.values(JSON.parse(read('config/rpc-ahead-of-production.json')).rpcs).filter((e) => e.migration.startsWith(v)), [])
  assert.deepEqual(Object.keys(rpcs).filter((k) => rpcs[k].migration.startsWith(v)).sort(), ['app_founder_video_lab', 'app_founder_video_lab_save', 'app_video_play'])
  // Created off; nothing economic, no real or test ad, no policy requirement, nobody's Clique, no schedule and no request.
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith(`${v}_`))}`)).replace(/create or replace function public\.app_features[\s\S]*?\n\$\$;/i, '')
  assert.match(code, /'video_measurement'\s*,\s*false/i, 'video_measurement is created off')
  assert.ok(!/\b(sim|ads)\.|ad_test/i.test(code), 'reads and writes nothing in sim, ads or the test ads')
  assert.ok(!/ops\.set_policy_requirements|clique|cron\.schedule|net\.http|extensions\.http/i.test(code), 'changes no policy requirement, reads nobody\'s Clique, schedules and requests nothing')
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.equal(checks.filter((l) => ![...LONG_VIDEO_RELEASE, ...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.split(' ')[1])).at(-1), `160_video_measurement.sql ${v}`)
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const at = rollbackTest.indexOf(`"${v}|scripts/db/staging-rollback-video-measurement.sql|scripts/db/rollback-video-measurement-test.sh|`)
  assert.ok(at >= 0 && at < rollbackTest.indexOf('"20270201000000|'), 'the rollback test runs newest first')
})

test('the longer videos pilot member Production release: 20270203000000, never held, after every other release of its time; every held migration stays held, long_videos is created off, and it follows the video measurement', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const [v] = LONG_VIDEO_RELEASE
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`), 'nothing enters or leaves the hold')
  assert.equal(lines('supabase/members-independent-migrations.txt').filter((l) => ![...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))).at(-1).slice(0, 14), v)
  assert.ok(JSON.parse(read('config/member-production-schema.json')).appliedThrough >= v, 'its apply is recorded')
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(unheld.filter((u) => u > VIDEO_MEASUREMENT_RELEASE[0] && ![...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(u)), LONG_VIDEO_RELEASE)
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes(v)), [], 'the hold guard reports nothing for it')
  // Exactly the two functions the app calls, each with what the app does without it.
  // (The allowlist as it stood before the apply was recorded; none of them is ahead of member Production now.)
  const rpcs = JSON.parse(read('scripts/fixtures/members-before-video-ledger/rpc-ahead-of-production.json')).rpcs
  assert.deepEqual(Object.values(JSON.parse(read('config/rpc-ahead-of-production.json')).rpcs).filter((e) => e.migration.startsWith(v)), [])
  assert.deepEqual(Object.keys(rpcs).filter((k) => rpcs[k].migration.startsWith(v)).sort(), ['app_founder_long_video_member', 'app_founder_long_videos'])
  // Created off; nothing economic, no real or test ad, no policy requirement, nobody's Clique, no schedule and no request.
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith(`${v}_`))}`)).replace(/create or replace function public\.app_features[\s\S]*?\n\$\$;/i, '')
  assert.match(code, /'long_videos'\s*,\s*false/i, 'long_videos is created off')
  assert.ok(!/\b(sim|ads)\.|ad_test/i.test(code), 'reads and writes nothing in sim, ads or the test ads')
  assert.ok(!/ops\.set_policy_requirements|clique|cron\.schedule|net\.http|extensions\.http/i.test(code), 'changes no policy requirement, reads nobody\'s Clique, schedules and requests nothing')
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.equal(checks.filter((l) => ![...AD_CAMPAIGNS_RELEASE, ...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.split(' ')[1])).at(-1), `161_long_video_pilot.sql ${v}`)
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const at = rollbackTest.indexOf(`"${v}|scripts/db/staging-rollback-long-video-pilot.sql|scripts/db/rollback-long-video-pilot-test.sh|`)
  assert.ok(at >= 0 && at < rollbackTest.indexOf('"20270202000000|'), 'the rollback test runs newest first')
})

test('the ad campaigns member Production release: 20270204000000, never held, after every other release of its time; every held migration stays held, no switch is added or changed, every ad for a real business starts off, and it follows the longer videos pilot', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const [v] = AD_CAMPAIGNS_RELEASE
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`), 'nothing enters or leaves the hold')
  assert.equal(lines('supabase/members-independent-migrations.txt').filter((l) => ![...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))).at(-1).slice(0, 14), v)
  assert.ok(JSON.parse(read('config/member-production-schema.json')).appliedThrough >= v, 'its apply is recorded')
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(unheld.filter((u) => u > LONG_VIDEO_RELEASE[0] && ![...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(u)), AD_CAMPAIGNS_RELEASE)
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes(v)), [], 'the hold guard reports nothing for it')
  // Exactly the five functions the app calls, each with what the app does without it.
  // (The allowlist as it stood before the apply was recorded; none of them is ahead of member Production now.)
  const rpcs = JSON.parse(read('scripts/fixtures/members-before-video-ledger/rpc-ahead-of-production.json')).rpcs
  assert.deepEqual(Object.values(JSON.parse(read('config/rpc-ahead-of-production.json')).rpcs).filter((e) => e.migration.startsWith(v)), [])
  assert.deepEqual(Object.keys(rpcs).filter((k) => rpcs[k].migration.startsWith(v)).sort(), ['app_ad_test_placed', 'app_founder_ad_advertiser_save', 'app_founder_ad_campaign_save', 'app_founder_ad_campaigns', 'app_founder_ad_discover'])
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith(`${v}_`))}`))
  assert.ok(!/feature_switches|app_features/i.test(code), 'no switch is added or changed')
  assert.ok(!/\b(sim|ads)\.|ops\.set_policy_requirements|clique|cron\.schedule|net\.http|extensions\.http/i.test(code), 'nothing economic, no real ad, no policy requirement, nobody\'s Clique, no schedule and no request')
  // A real business's ads are in it switched off, to the one address, and the permission is asked for in the database.
  const real = code.split('\n').filter((l) => l.includes("'pesa_"))
  assert.equal(real.length, 6)
  for (const l of real) assert.match(l, /'https:\/\/www\.pesa\.co\/'.*, false\),?$/)
  assert.match(code, /a\.made_up or \(a\.permission is not null and ops\.ad_test_real_notice_accepted\(p_member\)\)/)
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.equal(checks.filter((l) => ![...VIDEO_ADS_RELEASE, ...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.split(' ')[1])).at(-1), `162_ad_campaigns.sql ${v}`)
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const at = rollbackTest.indexOf(`"${v}|scripts/db/staging-rollback-ad-campaigns.sql|scripts/db/rollback-ad-campaigns-test.sh|`)
  assert.ok(at >= 0 && at < rollbackTest.indexOf('"20270203000000|'), 'the rollback test runs newest first')
})

test('the video ads member Production release: 20270205000000, never held, after every other release of its time; every held migration stays held, ad_test_video is created off, and it follows the ad campaigns', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const [v] = VIDEO_ADS_RELEASE
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`), 'nothing enters or leaves the hold')
  assert.equal(lines('supabase/members-independent-migrations.txt').filter((l) => ![...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.slice(0, 14))).at(-1).slice(0, 14), v)
  // Applied with 20270204000000, and recorded: nothing after it is left to release.
  assert.equal(JSON.parse(read('config/member-production-schema.json')).appliedThrough, v, 'its apply is recorded')
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(unheld.filter((u) => u > AD_CAMPAIGNS_RELEASE[0] && ![...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(u)), VIDEO_ADS_RELEASE)
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes(v)), [], 'the hold guard reports nothing for it')
  // Exactly the five functions the app calls, each with what the app does without it.
  // (The allowlist as it stood before the apply was recorded; none of them is ahead of member Production now.)
  const rpcs = JSON.parse(read('scripts/fixtures/members-before-video-ledger/rpc-ahead-of-production.json')).rpcs
  assert.deepEqual(Object.values(JSON.parse(read('config/rpc-ahead-of-production.json')).rpcs).filter((e) => e.migration.startsWith(v)), [])
  assert.deepEqual(Object.keys(rpcs).filter((k) => rpcs[k].migration.startsWith(v)).sort(), ['app_ad_video', 'app_ad_video_mark', 'app_ad_video_shown', 'app_founder_ad_video', 'app_founder_ad_video_save'])
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith(`${v}_`))}`)).replace(/create or replace function public\.app_features[\s\S]*?\n\$\$;/i, '')
  assert.match(code, /'ad_test_video'\s*,\s*false/i, 'ad_test_video is created off')
  assert.ok(!/\b(sim|ads)\.|ops\.set_policy_requirements|clique|cron\.schedule|net\.http|extensions\.http/i.test(code), 'nothing economic, no real ad, no policy requirement, nobody\'s Clique, no schedule and no request')
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.equal(checks.filter((l) => ![...SHARED_POSTS_RELEASE, ...CREATOR_PATH_RELEASE].includes(l.split(' ')[1])).at(-1), `163_video_ads.sql ${v}`)
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const at = rollbackTest.indexOf(`"${v}|scripts/db/staging-rollback-video-ads.sql|scripts/db/rollback-video-ads-test.sh|`)
  assert.ok(at >= 0 && at < rollbackTest.indexOf('"20270204000000|'), 'the rollback test runs newest first')
})

test('the shared posts member Production release: 20270206000000, never held, after every other release of its time; every held migration stays held, no switch is added or changed, previews stay as they are, and it follows the video ads', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const [v] = SHARED_POSTS_RELEASE
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`), 'nothing enters or leaves the hold')
  assert.equal(lines('supabase/members-independent-migrations.txt').filter((l) => !CREATOR_PATH_RELEASE.includes(l.slice(0, 14))).at(-1).slice(0, 14), v)
  assert.ok(JSON.parse(read('config/member-production-schema.json')).appliedThrough < v, 'not applied to member Production yet')
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(unheld.filter((u) => u > VIDEO_ADS_RELEASE[0] && !CREATOR_PATH_RELEASE.includes(u)), SHARED_POSTS_RELEASE)
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes(v)), [], 'the hold guard reports nothing for it')
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith(`${v}_`))}`))
  // Visitors and members can call neither new function; only the Edge Functions can.
  assert.deepEqual([...code.matchAll(/grant execute on function (\S+?)\([^)]*\) to ([a-z_, ]+);/g)].map((m) => [m[1], m[2]]), [['public.svc_public_post', 'service_role'], ['public.svc_push_pictures', 'service_role']])
  assert.ok(!/feature_switches|set_public_previews|(update|insert into|delete from) ops\./i.test(code), 'no switch is added or changed')
  assert.ok(!/\b(sim|ads)\.|ops\.set_policy_requirements|clique|cron\.schedule|net\.http|extensions\.http/i.test(code), 'nothing economic, no policy requirement, nobody\'s Clique, no schedule and no request')
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.equal(checks.filter((l) => !CREATOR_PATH_RELEASE.includes(l.split(' ')[1])).at(-1), `164_shared_posts.sql ${v}`)
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const at = rollbackTest.indexOf(`"${v}|scripts/db/staging-rollback-shared-posts.sql|scripts/db/rollback-shared-posts-test.sh|`)
  assert.ok(at >= 0 && at < rollbackTest.indexOf('"20270205000000|'), 'the rollback test runs newest first')
})

test('the creator path member Production release: 20270207000000, never held, last of the reviewed independent migrations; every held migration stays held, both switches are created off, nothing existing in points is changed, and it follows shared posts', () => {
  const lines = (f) => read(f).split('\n').filter((l) => /^\d{14} /.test(l))
  const [v] = CREATOR_PATH_RELEASE
  assert.deepEqual(lines('supabase/members-held-migrations.txt'), lines(`${BEFORE_V83_RELEASE}/members-held-migrations.txt`), 'nothing enters or leaves the hold')
  assert.equal(lines('supabase/members-independent-migrations.txt').at(-1).slice(0, 14), v)
  assert.ok(JSON.parse(read('config/member-production-schema.json')).appliedThrough < v, 'not applied to member Production yet')
  const unheld = execFileSync('bash', ['scripts/db/members-subset.sh', 'unheld'], { encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(unheld.filter((u) => u > SHARED_POSTS_RELEASE[0]), CREATOR_PATH_RELEASE)
  assert.deepEqual(heldGuardProblems('.').filter((p) => p.includes(v)), [], 'the hold guard reports nothing for it')
  const rpcs = JSON.parse(read('config/rpc-ahead-of-production.json')).rpcs
  assert.deepEqual(Object.keys(rpcs).filter((k) => rpcs[k].migration.startsWith(v)).sort(), ['app_active_points', 'app_my_creator_path'])
  const code = stripComments(read(`supabase/migrations/${readdirSync('supabase/migrations').find((f) => f.startsWith(`${v}_`))}`)).replace(/create or replace function public\.app_features[\s\S]*?\n\$\$;/i, '')
  assert.match(code, /\('creator_path', false\), \('active_points', false\)/, 'both switches are created off')
  // The only points written are its own, and the only existing function replaced is the switch list.
  assert.deepEqual([...new Set([...code.matchAll(/(?:insert into|update|delete from) (sim|social|ads)\.(\w+)/gi)].map((m) => `${m[1]}.${m[2]}`))], ['sim.active_points'])
  assert.ok(!/create or replace/i.test(code), 'no other existing function is replaced')
  assert.ok(!/\bads\.|ops\.set_policy_requirements|cron\.schedule|net\.http|extensions\.http/i.test(code), 'no advertising, no policy requirement, no schedule and no request')
  const checks = read('supabase/members-checks.txt').split('\n').filter((l) => /^\d{3}_\S+\.sql \d{14}$/.test(l))
  assert.equal(checks.at(-1), `165_creator_path.sql ${v}`)
  const rollbackTest = read('scripts/db/rollback-test.sh')
  const at = rollbackTest.indexOf(`"${v}|scripts/db/staging-rollback-creator-path.sql|scripts/db/rollback-creator-path-test.sh|`)
  assert.ok(at >= 0 && at < rollbackTest.indexOf('"20270206000000|'), 'the rollback test runs newest first')
})
