// Tests for the static RPC Production compatibility guard. Run with: node --test scripts/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ALLOWLIST, ROOT, accepts, appliedSet, callsInSource, check, definedFunctions, objectKeys, run } from './check-rpc-compat.mjs'

const realAllowlist = JSON.parse(readFileSync(join(ROOT, ALLOWLIST), 'utf8')).rpcs
// The allowlist as it stood before the SP-PRODUCT-007, v8 and v8.1 member Production applies were recorded (release runs
// 51474235758, 51806574312 and 51841397146; appliedThrough 20270129200000 to 20270131800000):
// scripts/fixtures/members-before-v81-ledger. The scenarios below that replay earlier releases read the entries written
// after the SP-PRODUCT-005A fixture from it, since the repository's allowlist no longer carries the applied ones.
const BEFORE_V81_LEDGER_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-v81-ledger/rpc-ahead-of-production.json'), 'utf8')).rpcs
// The allowlist as it stood before the v8.3 member Production apply was recorded (release run 52185436939 at 5779c237,
// Dec 27, 2026: 20270131970000 and 20270131980000; appliedThrough 20270131800000 to 20270131980000):
// scripts/fixtures/members-before-v83-ledger. The scenarios below that replay earlier releases read the entries written
// after the v8.1 applies from it, since the repository's allowlist no longer carries the applied ones.
const BEFORE_V83_LEDGER_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-v83-ledger/rpc-ahead-of-production.json'), 'utf8')).rpcs
// The allowlist as it stood before the phone notifications apply was recorded (release run 52646177091 at 9fbe7835,
// Dec 30, 2026: 20270131990000; appliedThrough 20270131980000 to 20270131990000):
// scripts/fixtures/members-before-push-ledger. The scenarios below that replay earlier releases read the entries written
// after the v8.3 applies from it, since the repository's allowlist no longer carries the applied ones.
const BEFORE_PUSH_LEDGER_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-push-ledger/rpc-ahead-of-production.json'), 'utf8')).rpcs
// The allowlist as it stood before the test ads apply was recorded (release run 52820649435 at 774482e6, Dec 30, 2026:
// 20270201000000; appliedThrough 20270131990000 to 20270201000000): scripts/fixtures/members-before-ad-test-ledger.
const BEFORE_AD_TEST_LEDGER_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-ad-test-ledger/rpc-ahead-of-production.json'), 'utf8')).rpcs
// The allowlist as it stood before the video measurement, longer videos, ad campaigns and video ads applies were recorded
// together (release runs 52982828460, 52990471919 and 53018031860, Dec 31, 2026; appliedThrough 20270201000000 to
// 20270205000000): scripts/fixtures/members-before-video-ledger.
const BEFORE_VIDEO_LEDGER_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-video-ledger/rpc-ahead-of-production.json'), 'utf8')).rpcs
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
  // and the repository's list for anything newer.)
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
      '20270131800000 released later without ever being held (v8.1 reactions; older test copies only)'])
    // Migrations written after the v8.1 applies and listed as independent for their own release (Splitpost v8.3 video-only
    // reactions, 20270131970000, and photos in comments, 20270131980000, onwards): older copies keep them held too.
    .concat(readFileSync(join(root, 'supabase/members-independent-migrations.txt'), 'utf8').split('\n')
      .filter((l) => /^\d{14} /.test(l) && l.slice(0, 14) > '20270131800000')
      .map((l) => `${l.slice(0, 14)} written after the v8.1 applies, awaiting its own release (older test copies only)`))
    .sort((x, y) => x.slice(0, 14).localeCompare(y.slice(0, 14)))
    .map((l) => [l.slice(0, 14), l])).values()],
].map((l) => `${l}\n`).join('')
const without = (key) => Object.fromEntries(Object.entries(realAllowlist).filter(([k]) => k !== key))
// The allowlist as it stood between the release recording PR (PR-B) and the apply recording PR (PR-C): the
// before-release allowlist without the official account's entries (20261225000000, released out of order).
// Pinned so the pre-G3 scenarios below keep the functions that were still ahead of member Production then,
// whatever the repository's allowlist holds after later applies are recorded.
const BEFORE_RELEASE_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
// Entries for migrations after the member Production release (20270116000000), such as Wave 2's creator post labels
// (20270117000000): ahead of member Production in every scenario below, so each scenario's allowlist carries them.
// Read from the allowlist as it stood before the Wave 2 apply was recorded (scripts/fixtures/members-before-wave2-release).
const BEFORE_WAVE2_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-wave2-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
const LATER = Object.fromEntries(Object.entries(BEFORE_WAVE2_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270116000000'))
// Entries for migrations written after the Wave 2 release (SP-UX-003 D7, 20270118100000, onwards): ahead of member
// Production in every scenario below too. Read from the allowlist as it stood before the SP-UX-003 apply was recorded
// (scripts/fixtures/members-before-sp-ux-003-release).
const BEFORE_SP_UX_003_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-sp-ux-003-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
const AFTER_WAVE2 = Object.fromEntries(Object.entries(BEFORE_SP_UX_003_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270117000000'))
// Entries for migrations written after the SP-UX-003 release (SP-ACT-001, 20270119000000 onwards, held until their own
// release): ahead of member Production in every scenario below too. Read from the allowlist as it stood before the
// SP-ACT-001 apply was recorded (scripts/fixtures/members-before-sp-act-001-release). BASE is the repository's
// allowlist without them, which is what the release history below arrives at.
const BEFORE_SP_ACT_001_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-sp-act-001-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
const AFTER_SP_UX_003 = Object.fromEntries(Object.entries(BEFORE_SP_ACT_001_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270118100000'))
// Entries for SP-UX-002 v1.3 (20270126000000 onwards): written after every release below, so ahead of member Production
// in every scenario too, and not part of the release history the scenarios replay. Read from the allowlist as it stood
// before the v1.3 Groups A and B apply was recorded (scripts/fixtures/members-before-ux13-release): the four released
// migrations' entries and the two held Group D migrations' entries (20270126400000, 20270126500000), which stay in the
// repository's allowlist although they are older than appliedThrough (held, released out of order like 20261225000000).
const BEFORE_UX13_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-ux13-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
// Entries for SP-PRODUCT-003 (IR-1, Packages A to F and their fixes, 20270126700000 onwards, with PTS-2's 20270126800000):
// written after every release below too. Read from the allowlist as it stood before that release was recorded
// (scripts/fixtures/members-before-product003-release).
const BEFORE_PRODUCT003_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-product003-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
const UX13_AHEAD = Object.fromEntries(Object.entries(BEFORE_UX13_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270125000000'))
const PRODUCT003_AHEAD = Object.fromEntries(Object.entries(BEFORE_PRODUCT003_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270126600000'))
// Entries for migrations written after the SP-PRODUCT-003 release (SP-PRODUCT-004, 20270127700000 onwards, held until
// their own release): ahead of member Production in every scenario below too. Read from the allowlist as it stood
// before the SP-PRODUCT-004A/004B apply was recorded (scripts/fixtures/members-before-sp004a-release).
const PRODUCT003_APPLIED_THROUGH = '20270127600000'
const BEFORE_SP004A_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-sp004a-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
const AFTER_PRODUCT003 = Object.fromEntries(Object.entries(BEFORE_SP004A_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > PRODUCT003_APPLIED_THROUGH))
// Entries for migrations written after the SP-PRODUCT-004A/004B release (SP-PRODUCT-005, 20270129000000 onwards): ahead of
// member Production in every scenario below too. Read from the allowlist as it stood before the SP-PRODUCT-005A release
// (scripts/fixtures/members-before-sp005a-release); the release leaves them in the allowlist until its apply is recorded.
const SP004A_APPLIED_THROUGH = '20270128900000'
const BEFORE_SP005A_ALLOWLIST = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-sp005a-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
const AFTER_SP004A = Object.fromEntries(Object.entries(BEFORE_SP005A_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > SP004A_APPLIED_THROUGH))
// Entries for migrations written after the SP-PRODUCT-005A fixture (SP-PRODUCT-007's poster backfill, 20270130600000,
// onwards; held until their own release): read from the allowlist as it stood before the SP-PRODUCT-007, v8 and v8.1
// applies were recorded (scripts/fixtures/members-before-v81-ledger), so ahead of member Production in every scenario
// below too.
const AFTER_SP005A = Object.fromEntries(Object.entries(BEFORE_V81_LEDGER_ALLOWLIST).filter(([k]) => !(k in BEFORE_SP005A_ALLOWLIST)))
// Entries for migrations written after the v8.1 applies (Splitpost v8.3 photos in comments, 20270131980000, onwards;
// ahead of member Production until their own release): read from the allowlist as it stood before the v8.3 apply was
// recorded (scripts/fixtures/members-before-v83-ledger), so ahead of member Production in every scenario below too.
const AFTER_V81 = Object.fromEntries(Object.entries(BEFORE_V83_LEDGER_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270131800000'))
// Entries for migrations written after the v8.3 applies (phone notifications, 20270131990000; ahead of member Production
// until their own release): read from the allowlist as it stood before the notifications apply was recorded
// (scripts/fixtures/members-before-push-ledger), so ahead of member Production in every scenario below too.
const AFTER_V83 = Object.fromEntries(Object.entries(BEFORE_PUSH_LEDGER_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270131980000'))
// Entries for migrations written after the phone notifications apply (test ads in the feed, 20270201000000, onwards): ahead
// of member Production until their own release, so in every scenario below too.
const AFTER_PUSH = Object.fromEntries(Object.entries(BEFORE_AD_TEST_LEDGER_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270131990000'))
// Entries for migrations written after the test ads apply (video measurement, 20270202000000, onwards): ahead of member Production
// until their own release, so in every scenario below too.
const AFTER_AD_TEST = Object.fromEntries(Object.entries(BEFORE_VIDEO_LEDGER_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) > '20270201000000'))
// Entries for migrations written after the video applies (Your path and active points, 20270207000000, onwards): ahead of member
// Production until their own release, so in every scenario below too.
const AFTER_VIDEO = Object.fromEntries(Object.entries(realAllowlist).filter(([, e]) => e.migration.slice(0, 14) > '20270205000000'))
const STILL_HELD = { ...UX13_AHEAD, ...PRODUCT003_AHEAD, ...AFTER_PRODUCT003, ...AFTER_SP004A, ...AFTER_SP005A, ...AFTER_V81, ...AFTER_V83, ...AFTER_PUSH, ...AFTER_AD_TEST, ...AFTER_VIDEO }
const UX13_HELD = ['20270126400000', '20270126500000']
const RELEASED = Object.fromEntries(Object.entries(realAllowlist).filter(([k]) => !(k in STILL_HELD)))
const BASE = Object.fromEntries(Object.entries(RELEASED).filter(([k]) => !(k in AFTER_SP_UX_003)))
const preApplyAllowlist = {
  ...Object.fromEntries(Object.entries(BEFORE_RELEASE_ALLOWLIST).filter(([, e]) => !e.migration.startsWith('20261225000000'))),
  ...LATER,
  ...AFTER_WAVE2,
  ...AFTER_SP_UX_003,
  ...STILL_HELD,
}

// Member Production before G3 (Dec 2, 2026): applied through 20261231600000, with the entries
// that apply resolved. Pinned here so these tests keep exercising a function that is ahead of
// Production, whatever appliedThrough says today.
const PRE_G3 = '20261231600000'
const PRE_G3_ENTRIES = {
  "app_home_feed_page": {
    "migration": "20261231700000_home_feed_reposts.sql",
    "note": "pre-G3 fixture: app_home_feed_page"
  },
  "app_member_follow_list": {
    "migration": "20261231700000_home_feed_reposts.sql",
    "note": "pre-G3 fixture: app_member_follow_list"
  },
  "app_discover_settings": {
    "migration": "20261231900000_discover_affinity.sql",
    "note": "pre-G3 fixture: app_discover_settings"
  },
  "app_set_discover_personalised": {
    "migration": "20261231900000_discover_affinity.sql",
    "note": "pre-G3 fixture: app_set_discover_personalised"
  },
  "app_reset_discover_learning": {
    "migration": "20261231900000_discover_affinity.sql",
    "note": "pre-G3 fixture: app_reset_discover_learning"
  },
  "app_post_connection_scores": {
    "migration": "20261231910000_post_connection_score.sql",
    "note": "pre-G3 fixture: app_post_connection_scores"
  },
  "app_post_connection_score_detail": {
    "migration": "20261231910000_post_connection_score.sql",
    "note": "pre-G3 fixture: app_post_connection_score_detail"
  },
  "app_founder_set_campaign_status(p_campaign, p_reason, p_status)": {
    "migration": "20261231920000_ads_lifecycle.sql",
    "note": "pre-G3 fixture: app_founder_set_campaign_status(p_campaign, p_reason, p_status)"
  },
  "app_founder_ads_lifecycle": {
    "migration": "20261231920000_ads_lifecycle.sql",
    "note": "pre-G3 fixture: app_founder_ads_lifecycle"
  }
}
const preG3Allowlist = { ...preApplyAllowlist, ...PRE_G3_ENTRIES }
const preG3Without = (key) => Object.fromEntries(Object.entries(preG3Allowlist).filter(([k]) => k !== key))

test('entries written after the SP-PRODUCT-005A fixture are exactly the SP-PRODUCT-007 ones, held until the visual first release', () => {
  // As the hold stood before the SP-PRODUCT-007 visual first release (scripts/fixtures/members-before-sp007-release); the
  // release leaves the entries in the allowlist until its apply is recorded.
  const held = readFileSync(join(ROOT, 'scripts/fixtures/members-before-sp007-release/members-held-migrations.txt'), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  // Entries of migrations written after the premium redesign PR A (20270131100000) are their own, each held as the hold
  // stood before the premium redesign (design_v3, v8) release (scripts/fixtures/members-before-design-v3-release): the v8
  // reactions reads (20270131200000), small reads (20270131300000) and Champions photos (20270131400000). That release
  // takes the small reads out of the hold and leaves their entries until its apply is recorded; the other two stay held.
  // Read as the allowlist stood then (scripts/fixtures/members-before-champions-release): the v8.1 Champions release
  // later points app_champions, app_champions_set_show and app_champions_opt_in at 20270131700000, and app_reactions_feed
  // and app_top_reactions at 20270131800000 (both never held; checked below).
  const atChampions = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-champions-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
  const afterSp005aThen = Object.fromEntries(Object.entries(atChampions).filter(([k]) => !(k in BEFORE_SP005A_ALLOWLIST)))
  assert.deepEqual(Object.keys(afterSp005aThen).sort(), Object.keys(AFTER_SP005A).sort())
  // (As the allowlist stood before the SP-PRODUCT-007, v8 and v8.1 applies were recorded: those entries are removed now.)
  for (const [k, e] of Object.entries(BEFORE_V81_LEDGER_ALLOWLIST)) {
    if (['app_champions', 'app_champions_set_show', 'app_champions_opt_in'].includes(k)) assert.equal(e.migration, '20270131700000_v81_champions_member.sql', k)
    else if (['app_reactions_feed', 'app_top_reactions'].includes(k)) assert.equal(e.migration, '20270131800000_v81_reactions_member.sql', k)
    else assert.deepEqual(e, atChampions[k], k)
  }
  // Splitpost v8.1 (20270131600000, post skins and stories) has its own two entries, held until its own release, then
  // released (supabase/members-independent-migrations.txt) and kept until its apply is recorded.
  const v81 = Object.fromEntries(Object.entries(afterSp005aThen).filter(([, e]) => e.migration.slice(0, 14) > '20270131400000'))
  assert.deepEqual(Object.keys(v81).sort(), ['app_post_extras', 'app_set_post_extras'])
  const listed = (f) => readFileSync(join(ROOT, f), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  for (const e of Object.values(v81)) {
    assert.equal(e.migration, '20270131600000_v81_post_extras.sql')
    assert.ok(listed('supabase/members-held-migrations.txt').includes('20270131600000') !== listed('supabase/members-independent-migrations.txt').includes('20270131600000'), 'held or released, never both')
  }
  const afterV3 = Object.fromEntries(Object.entries(afterSp005aThen).filter(([, e]) => e.migration.slice(0, 14) > '20270131100000' && !(e.migration.slice(0, 14) > '20270131400000')))
  assert.deepEqual(Object.keys(afterV3).sort(), ['app_activity_new_posts', 'app_champions_opt_in', 'app_insights_totals', 'app_member_since', 'app_posts_takes', 'app_reactions_feed', 'app_top_reactions'])
  const heldList = (f) => readFileSync(join(ROOT, f), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  const heldBeforeV3 = heldList('scripts/fixtures/members-before-design-v3-release/members-held-migrations.txt')
  const heldNow = heldList('supabase/members-held-migrations.txt')
  for (const e of Object.values(afterV3)) assert.ok(heldBeforeV3.includes(e.migration.slice(0, 14)), `${e.migration} was held before the design_v3 release`)
  for (const e of Object.values(afterV3)) assert.equal(heldNow.includes(e.migration.slice(0, 14)), e.migration.slice(0, 14) !== '20270131300000', `${e.migration}: only the small reads leave the hold`)
  const sp007 = Object.fromEntries(Object.entries(afterSp005aThen).filter(([k]) => !(k in afterV3) && !(k in v81)))
  assert.deepEqual(Object.keys(sp007).sort(), ['app_my_videos_without_poster'])
  for (const e of Object.values(sp007)) {
    assert.ok(e.migration.slice(0, 14) > '20270130300000', `${e.migration} is newer than the fixture`)
    assert.ok(held.includes(e.migration.slice(0, 14)), `${e.migration} is held`)
  }
})

test('the current repository passes: every call member Production lacks is allowlisted, and no entry is stale', () => {
  const r = run()
  assert.deepEqual(r.problems, [])
  assert.ok(r.calls.length > 150, `found only ${r.calls.length} calls`)
  assert.deepEqual(r.ahead, Object.keys(realAllowlist).sort())
})

test('an unlisted call to a function member Production lacks fails', () => {
  const r = run(ROOT, { appliedThrough: PRE_G3, allowlist: preG3Without('app_member_follow_list') })
  assert.equal(r.problems.length, 1, r.problems.join('\n'))
  assert.match(r.problems[0], /^app_member_follow_list is called \(src\/app\/api\.ts:\d+\) but member Production \(applied through 20261231600000\) doesn't have it/)
})

test('an unlisted call whose argument names member Production does not take fails', () => {
  const key = 'app_founder_set_campaign_status(p_campaign, p_reason, p_status)'
  const r = run(ROOT, { appliedThrough: PRE_G3, allowlist: preG3Without(key) })
  assert.equal(r.problems.length, 1, r.problems.join('\n'))
  assert.match(r.problems[0], /has no overload taking those argument names/)
})

test('today: an unlisted call to a held migration function fails', () => {
  const r = run(ROOT, { allowlist: without('app_founder_waitlist_overview') })
  assert.equal(r.problems.length, 1, r.problems.join('\n'))
  assert.match(r.problems[0], /^app_founder_waitlist_overview is called .* but member Production \(applied through 20270205000000\) doesn't have it/)
})

test('a stale entry fails: a function member Production now has, or one the app no longer calls', () => {
  const now = run(ROOT, { allowlist: { ...realAllowlist, app_feed: { migration: '20261231700000_home_feed_reposts.sql', note: 'pretend this were still ahead of Production' } } })
  assert.ok(now.problems.some((p) => /stale entry app_feed: member Production now supports this call/.test(p)), now.problems.join('\n'))
  const gone = run(ROOT, { allowlist: { ...realAllowlist, app_never_called: { migration: '20261231700000_home_feed_reposts.sql', note: 'a function the app stopped calling long ago' } } })
  assert.ok(gone.problems.some((p) => /stale entry app_never_called: the client no longer makes this call/.test(p)), gone.problems.join('\n'))
})

test('recording a member Production apply makes the entries it covers stale', () => {
  // Through the ads lifecycle: M4 to the ads lifecycle are applied, the held migrations still never are.
  const r = run(ROOT, { appliedThrough: '20261231920000', allowlist: preG3Allowlist })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(PRE_G3_ENTRIES).sort())
  assert.equal(stale.length, 9)
  assert.ok(!stale.includes('app_official_account') && !stale.includes('app_founder_waitlist_overview'))
  assert.equal(r.problems.length, stale.length)
})

test('an entry needs its migration and a note; a wrong or already applied migration fails', () => {
  const k = 'app_home_feed_page'
  for (const [entry, re] of [
    [{ migration: '20261231700000_home_feed_reposts.sql' }, /needs "migration".*"note"/],
    [{ migration: '20261231400000_ux_baseline.sql', note: 'applied already, so this entry is wrong' }, /already in member Production's applied set|does not define/],
    [{ migration: '20261231900000_discover_affinity.sql', note: 'this migration does not define the function' }, /does not define public\.app_home_feed_page/],
    [{ migration: '20991231000000_nope.sql', note: 'this migration does not exist anywhere' }, /not in supabase\/migrations/],
  ]) {
    const r = run(ROOT, { appliedThrough: PRE_G3, allowlist: { ...preG3Allowlist, [k]: entry } })
    assert.ok(r.problems.some((p) => re.test(p)), `${JSON.stringify(entry)}\n${r.problems.join('\n')}`)
  }
})

test('the applied set is the member subset through appliedThrough: never a held migration', () => {
  const a = appliedSet(ROOT, '20261231600000').map((f) => f.slice(0, 14))
  assert.equal(a.at(-1), '20261231600000')
  for (const held of ['20261223000000', '20261224000000', '20261226000000', '20261227000000']) assert.ok(!a.includes(held), held)
  // Released out of order (doc 40): applied although older than what was recorded before it.
  assert.ok(a.includes('20261225000000'))
  for (const independent of ['20261228000000', '20261231000000', '20261231600000']) assert.ok(a.includes(independent), independent)
  assert.ok(!a.includes('20261231700000'))
  assert.throws(() => appliedSet(ROOT, '20261231650000'), /not a migration/)
  assert.throws(() => appliedSet(ROOT, 'latest'), /14-digit/)
})

test('client calls: nested type arguments, writeOnce, argument names, and dynamic names', () => {
  const src = `
    const a = await rpc<Array<Record<string, unknown>>>('app_one', { p_a: 1, p_b: x ? 'y' : 'z' })
    await client.rpc('app_two')
    writeOnce('app_three', { p_body: b, p_request_id: id }, { p_body: b })
    rpc<void>('app_four', args)
    rpc('app_five', { ...spread })
    client.rpc(
      'app_six', // a comment
      { p_x: [1, 2], 'p_y': { nested: true }, p_z },
    )
    async function rpc<T>(fn: string) { return client.rpc(fn) }
    const DELETION_REGISTER_RPCS = new Set(['app_x'])
  `
  const { calls, dynamic } = callsInSource(src)
  assert.deepEqual(calls.map((c) => [c.name, c.keys]), [
    ['app_one', ['p_a', 'p_b']],
    ['app_two', []],
    ['app_three', ['p_body', 'p_request_id']],
    ['app_three', ['p_body']],
    ['app_four', null],
    ['app_five', null],
    ['app_six', ['p_x', 'p_y', 'p_z']],
  ])
  assert.deepEqual(dynamic.map((d) => d.expr), ['fn'])
  assert.equal(objectKeys('args'), null)
})

test('migrations: replacements, overloads, defaults and drops are followed in order', () => {
  const { functions, problems } = definedFunctions([
    { name: '1.sql', sql: 'create function public.f(p_a uuid, p_b text default null)\nreturns void as $$ select 1 $$;\ncreate function public.g(p_x integer) returns int as $$ select 1 $$;' },
    { name: '2.sql', sql: "create or replace function public.f(p_a uuid, p_b text default 'x', p_c timestamp with time zone = now()) returns void as $$ $$;\ndrop function public.g(int);\ncreate function ops.h() returns void as $$ $$;" },
    { name: '3.sql', sql: 'drop function if exists public.nothing(uuid);\ndrop function public.f(uuid, text, timestamptz);' },
  ])
  assert.deepEqual(problems, [])
  assert.deepEqual([...functions.keys()], ['f'])
  assert.ok(accepts(functions.get('f'), ['p_a']))
  assert.ok(accepts(functions.get('f'), ['p_a', 'p_b']))
  assert.ok(!accepts(functions.get('f'), ['p_a', 'p_c']), 'the three-argument version was dropped')
  assert.ok(!accepts(functions.get('f'), ['p_b']), 'p_a has no default')
  assert.ok(!accepts(functions.get('f'), ['p_a', 'p_zzz']))
  assert.ok(accepts(functions.get('f'), null))
  assert.ok(!accepts(functions.get('g'), null))
  const bad = definedFunctions([{ name: '4.sql', sql: 'create function public.k(p uuid) returns void as $$ $$;\ndrop function public.k(text);' }])
  assert.match(bad.problems[0], /drops public\.k\(text\), which matches no overload/)
})

test('check: the key is the name when the function is absent, name(arguments) when only the arguments are new', () => {
  const one = '20990101000000_one.sql'
  const two = '20990102000000_two.sql'
  const production = definedFunctions([{ name: one, sql: 'create function public.s(p_id uuid, p_status text) returns void as $$ $$;' }]).functions
  const everywhere = definedFunctions([
    { name: one, sql: 'create function public.s(p_id uuid, p_status text) returns void as $$ $$;' },
    { name: two, sql: 'create function public.s(p_id uuid, p_status text, p_reason text) returns void as $$ $$;\ncreate function public.n() returns void as $$ $$;' },
  ]).functions
  const calls = [
    { name: 's', keys: ['p_id', 'p_status'], file: 'a.ts', line: 1 },
    { name: 's', keys: ['p_id', 'p_reason', 'p_status'], file: 'a.ts', line: 2 },
    { name: 'n', keys: [], file: 'a.ts', line: 3 },
    { name: 'typo', keys: [], file: 'a.ts', line: 4 },
  ]
  const note = 'falls back; covered by a test somewhere'
  const r = check({ calls, production, everywhere, applied: [one], allowlist: { 's(p_id, p_reason, p_status)': { migration: two, note }, n: { migration: two, note } } })
  assert.deepEqual(r.ahead, ['n', 's(p_id, p_reason, p_status)', 'typo'])
  assert.equal(r.problems.length, 2, r.problems.join('\n'))
  assert.match(r.problems[0], /^typo is called .* but no migration defines it/)
  assert.match(r.problems[1], /^typo is called .* doesn't have it/)
})

// The member Production release (docs/sp-mvp-ext-001/40-PRODUCTION-RELEASE-PACKAGE.md section 4), on a copy of the
// lists with this repository's frontend (src) and allowlist: after the out of order release of 20261225000000 and
// the release recording PR (20261225000000 and the fifteen SP-MVP-EXT-001 migrations no longer held,
// appliedThrough unchanged), the guard names exactly the official account's entries; after the apply recording PR
// (appliedThrough 20270116000000) exactly the entries of the sixteen. Every other call is already accepted, and with
// those entries removed nothing is left: the frontend needs nothing else from the release.
test('the member Production release: the recording PRs remove exactly the entries of the released migrations, and nothing else is ahead', () => {
  const released = ['20261225000000', '20270104000000', '20270104100000', '20270104200000', '20270105000000', '20270106000000', '20270106500000',
    '20270108000000', '20270109000000', '20270110000000', '20270111000000', '20270112000000', '20270113000000', '20270114000000', '20270115000000', '20270116000000']
  const dir = mkdtempSync(join(tmpdir(), 'rpc-release-'))
  try {
    cpSync(join(ROOT, 'supabase/migrations'), join(dir, 'supabase/migrations'), { recursive: true })
    for (const f of ['supabase/approved-migrations.sha256', 'scripts/db/members-subset.sh', 'scripts/db/members-activate-member-access.sql', 'config/member-production-schema.json']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      cpSync(join(ROOT, f), join(dir, f))
    }
    // appliedThrough as it stood before the apply of the fifteen (the ads lifecycle, G3).
    const schemaFile = join(dir, 'config/member-production-schema.json')
    writeFileSync(schemaFile, JSON.stringify({ ...JSON.parse(readFileSync(schemaFile, 'utf8')), appliedThrough: '20261231920000' }, null, 2) + '\n')
    // The lists and allowlist as they stood before the release (scripts/fixtures/members-before-release).
    const before = join(ROOT, 'scripts/fixtures/members-before-release')
    for (const f of ['members-held-migrations.txt', 'members-independent-migrations.txt']) cpSync(join(before, f), join(dir, 'supabase', f))
    appendFileSync(join(dir, 'supabase/members-held-migrations.txt'), laterHeld(ROOT))
    mkdirSync(dirname(join(dir, ALLOWLIST)), { recursive: true })
    cpSync(join(before, 'rpc-ahead-of-production.json'), join(dir, ALLOWLIST))
    const fixture = JSON.parse(readFileSync(join(dir, ALLOWLIST), 'utf8'))
    writeFileSync(join(dir, ALLOWLIST), JSON.stringify({ ...fixture, rpcs: { ...fixture.rpcs, ...LATER, ...AFTER_WAVE2, ...AFTER_SP_UX_003, ...STILL_HELD } }, null, 2) + '\n')
    const beforeAllowlist = JSON.parse(readFileSync(join(dir, ALLOWLIST), 'utf8')).rpcs
    symlinkSync(join(ROOT, 'src'), join(dir, 'src'))
    const heldFile = join(dir, 'supabase/members-held-migrations.txt')
    writeFileSync(heldFile, readFileSync(heldFile, 'utf8').split('\n').filter((l) => !released.includes(l.slice(0, 14))).join('\n'))
    writeFileSync(join(dir, 'supabase/members-independent-migrations.txt'), readFileSync(join(dir, 'supabase/members-independent-migrations.txt'), 'utf8')
      + released.map((v) => `${v} released to member Production with the integrated SP-MVP-EXT-001 unit (test copy)\n`).join(''))
    const ofRelease = (versions) => Object.keys(beforeAllowlist).filter((k) => versions.includes(beforeAllowlist[k].migration.slice(0, 14))).sort()
    const named = (problems) => problems.map((p) => p.match(/^config\/rpc-ahead-of-production\.json: (?:stale entry )?([a-z0-9_]+(?:\([^)]*\))?)[: ]/)?.[1] ?? p)
    // After the out of order apply and the release recording PR: appliedThrough unchanged.
    const official = ofRelease(['20261225000000'])
    assert.equal(official.length, 8)
    const b = run(dir)
    // The repository records the release (PR-B): its applied set is the test copy's, 20261225000000 included.
    assert.deepEqual(b.applied, appliedSet(ROOT, '20261231920000'), 'the applied set gains 20261225000000 only')
    assert.ok(b.applied.some((f) => f.startsWith('20261225000000')))
    assert.deepEqual([...new Set(named(b.problems))].sort(), official, b.problems.join('\n'))
    assert.deepEqual(run(dir, { allowlist: Object.fromEntries(Object.entries(beforeAllowlist).filter(([k]) => !official.includes(k))) }).problems, [])
    // After the apply recording PR: appliedThrough 20270116000000.
    const all = ofRelease(released)
    const c = run(dir, { appliedThrough: '20270116000000' })
    assert.equal(c.applied.length, appliedSet(ROOT, '20261231920000').length + released.length - 1)
    // The repository recorded that apply (PR-C): its applied set was the test copy's.
    assert.deepEqual(c.applied, appliedSet(ROOT, '20270116000000'))
    assert.deepEqual([...new Set(named(c.problems))].sort(), all, c.problems.join('\n'))
    const left = Object.fromEntries(Object.entries(beforeAllowlist).filter(([k]) => !all.includes(k)))
    assert.deepEqual(run(dir, { appliedThrough: '20270116000000', allowlist: left }).problems, [])
    // What stays ahead of member Production after the release: only the held waitlist invitations (20261224000000),
    // besides the migrations written after the release (LATER, AFTER_WAVE2).
    assert.deepEqual([...new Set(Object.entries(left).filter(([k]) => !(k in LATER) && !(k in AFTER_WAVE2) && !(k in AFTER_SP_UX_003) && !(k in STILL_HELD)).map(([, e]) => e.migration))], ['20261224000000_waitlist_invitations.sql'])
    // The allowlist left after that apply recording PR, until the Wave 2 apply was recorded.
    assert.deepEqual(Object.keys(BEFORE_WAVE2_ALLOWLIST).sort(), Object.keys(left).filter((k) => !(k in AFTER_WAVE2) && !(k in AFTER_SP_UX_003) && !(k in STILL_HELD)).sort())
    // The repository's allowlist now: that one without the Wave 2 entries (20270117000000, applied Dec 5) and the
    // SP-UX-003 entries (20270118100000, applied Dec 5).
    assert.deepEqual(Object.keys(BASE).sort(), Object.keys(left).filter((k) => !(k in LATER) && !(k in AFTER_WAVE2) && !(k in AFTER_SP_UX_003) && !(k in STILL_HELD)).sort())
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// The Wave 2 member Production apply (20270117000000, Dec 5, 2026; apply #49, check #50): recording it makes exactly
// the creator post label entries stale, and nothing else is ahead of member Production but the held waitlist calls.
test('recording the Wave 2 apply makes exactly its entries stale', () => {
  assert.deepEqual(Object.keys(LATER).sort(), ['app_post_creator_labels', 'app_post_label_options', 'app_set_post_labels'])
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...LATER } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(LATER).sort())
  assert.equal(r.problems.length, stale.length)
  assert.deepEqual([...new Set(Object.values(BASE).filter((e) => !Object.values(AFTER_WAVE2).includes(e)).map((e) => e.migration))], ['20261224000000_waitlist_invitations.sql'])
})

// The SP-UX-003 member Production apply (20270118000000 and 20270118100000, Dec 5, 2026; apply #52, check #53):
// recording it makes exactly the three Discover D7 entries stale, and nothing else is ahead of member Production but
// the held waitlist calls.
test('recording the SP-UX-003 apply makes exactly its entries stale', () => {
  assert.deepEqual(Object.keys(AFTER_WAVE2).sort(), ['app_discover_people_cards', 'app_discover_topic_posts', 'app_discover_topics'])
  assert.deepEqual(Object.keys(BEFORE_SP_UX_003_ALLOWLIST).sort(), [...Object.keys(BASE), ...Object.keys(AFTER_WAVE2)].sort())
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...AFTER_WAVE2 } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(AFTER_WAVE2).sort())
  assert.equal(r.problems.length, stale.length)
  assert.deepEqual(run(ROOT).problems, [])
  assert.deepEqual([...new Set(Object.values(BASE).map((e) => e.migration))], ['20261224000000_waitlist_invitations.sql'])
})

// The SP-ACT-001 member Production apply (20270119000000 to 20270124200000, Dec 7, 2026; plan run 47861140167, apply
// run 47867291578, check run 47873289386): recording it makes exactly the seven SP-ACT-001 entries stale, and nothing
// else is ahead of member Production but the held waitlist calls.
test('recording the SP-ACT-001 apply makes exactly its entries stale', () => {
  assert.deepEqual(Object.keys(AFTER_SP_UX_003).sort(), ['app_finish_joining', 'app_joining_status', 'app_my_referral_visibility',
    'app_record_funnel_event', 'app_registration_link_status', 'app_required_policies', 'app_sample_creators'])
  assert.deepEqual(Object.keys(BEFORE_SP_ACT_001_ALLOWLIST).sort(), [...Object.keys(RELEASED), ...Object.keys(AFTER_SP_UX_003)].sort())
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...AFTER_SP_UX_003 } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(AFTER_SP_UX_003).sort())
  assert.equal(r.problems.length, stale.length)
  assert.deepEqual(run(ROOT).problems, [])
  assert.deepEqual([...new Set(Object.values(RELEASED).map((e) => e.migration))], ['20261224000000_waitlist_invitations.sql'])
})

// The SP-UX-002 v1.3 Groups A and B member Production apply (20270126000000, 20270126100000, 20270126300000 and
// 20270126600000, Dec 11, 2026; apply run 48776429275 at aae3a0a7): recording it makes exactly the released entries
// stale. The held Group D entries (20270126400000, 20270126500000) stay ahead with the held waitlist calls.
test('recording the v1.3 Groups A and B apply makes exactly its entries stale; Group D stays ahead', () => {
  const released = Object.keys(UX13_AHEAD).filter((k) => !UX13_HELD.includes(UX13_AHEAD[k].migration.slice(0, 14))).sort()
  const held = Object.keys(UX13_AHEAD).filter((k) => UX13_HELD.includes(UX13_AHEAD[k].migration.slice(0, 14))).sort()
  assert.equal(released.length, 14)
  assert.deepEqual(held, ['app_champions', 'app_champions_set_show', 'app_founder_feedback_recognise', 'app_founder_feedback_recognition_reverse', 'app_my_feedback_recognition'])
  assert.deepEqual(Object.keys(BEFORE_UX13_ALLOWLIST).sort(), [...Object.keys(RELEASED), ...Object.keys(UX13_AHEAD)].sort())
  // Group D stayed ahead until the v8.1 Champions apply was recorded (its two Champions entries had moved to
  // 20270131700000, applied by release run 51841397146); the feedback recognition entries stay ahead, held.
  for (const k of held) assert.ok(k in BEFORE_V81_LEDGER_ALLOWLIST, `${k} stayed ahead of member Production`)
  for (const k of held) assert.equal(k in realAllowlist, !['app_champions', 'app_champions_set_show'].includes(k), `${k}: only the Champions entries are recorded as applied`)
  for (const k of released) assert.ok(!(k in realAllowlist), `${k} is no longer listed`)
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...Object.fromEntries(released.map((k) => [k, UX13_AHEAD[k]])) } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, released)
  assert.equal(r.problems.length, stale.length)
  assert.deepEqual(run(ROOT).problems, [])
  assert.deepEqual([...new Set(Object.values(RELEASED).map((e) => e.migration))], ['20261224000000_waitlist_invitations.sql'])
})

// The SP-PRODUCT-003 member Production apply (IR-1 and Packages A to F: 20270126700000, 20270126900000, 20270127000000
// to 20270127600000, Dec 13, 2026; apply run 49115501072 at d90f8946): recording it makes exactly its 27 entries stale.
// Group D (20270126400000, 20270126500000) and the waitlist stay ahead; PTS-2 (20270126800000, held) adds no app call.
test('recording the SP-PRODUCT-003 apply makes exactly its entries stale; Group D and the waitlist stay ahead', () => {
  const released = Object.keys(PRODUCT003_AHEAD).sort()
  assert.equal(released.length, 27)
  assert.deepEqual([...new Set(Object.values(PRODUCT003_AHEAD).map((e) => e.migration.slice(0, 14)))].sort(),
    ['20270126900000', '20270127000000', '20270127100000', '20270127200000', '20270127300000', '20270127400000'])
  assert.deepEqual(Object.keys(BEFORE_V81_LEDGER_ALLOWLIST).filter((k) => !(k in AFTER_PRODUCT003) && !(k in AFTER_SP004A) && !(k in AFTER_SP005A)).sort(), Object.keys(BEFORE_PRODUCT003_ALLOWLIST).filter((k) => !(k in PRODUCT003_AHEAD)).sort())
  for (const k of released) assert.ok(!(k in realAllowlist), `${k} is no longer listed`)
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...PRODUCT003_AHEAD } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, released)
  assert.equal(r.problems.length, stale.length)
  assert.deepEqual(run(ROOT).problems, [])
  assert.deepEqual([...new Set(Object.values(realAllowlist).map((e) => e.migration.slice(0, 14)))].filter((v) => v <= PRODUCT003_APPLIED_THROUGH).sort(), ['20261224000000', '20270126400000'])  // 20270126500000's entries moved to 20270131700000 (v8.1 Champions)
})

// The SP-PRODUCT-004A/004B member Production apply (the 13 migrations 20270127700000 to 20270128900000, Dec 17, 2026;
// apply run 50148628215 at 1d3a1f9b, check run 50160292777): recording it makes exactly its 6 entries stale.
// Group D (20270126400000, 20270126500000) and the waitlist stay ahead, held.
test('recording the SP-PRODUCT-004A/004B apply makes exactly its entries stale; Group D and the waitlist stay ahead', () => {
  const released = Object.keys(AFTER_PRODUCT003).sort()
  assert.deepEqual(released, ['app_clique_limit', 'app_create_sequenced_reaction', 'app_mention_suggestions', 'app_post_styles', 'app_set_post_style', 'app_take_segments'])
  assert.deepEqual([...new Set(Object.values(AFTER_PRODUCT003).map((e) => e.migration.slice(0, 14)))].sort(),
    ['20270127900000', '20270128200000', '20270128300000', '20270128700000'])
  assert.deepEqual(Object.keys(BEFORE_V81_LEDGER_ALLOWLIST).filter((k) => !(k in AFTER_SP004A) && !(k in AFTER_SP005A)).sort(), Object.keys(BEFORE_SP004A_ALLOWLIST).filter((k) => !(k in AFTER_PRODUCT003)).sort())
  // What that filter leaves out is exactly the SP-PRODUCT-005 entries, every one for a migration after the applied set
  // (20270129000000 was released by SP-PRODUCT-005A, its entries removed when its apply was recorded; the others are
  // held). The allowlist is the one before SP-PRODUCT-005A without exactly those entries.
  assert.deepEqual([...new Set(Object.values(AFTER_SP004A).map((e) => e.migration.slice(0, 14)))].sort(),
    ['20270129000000', '20270129400000', '20270129580000', '20270129600000', '20270129700000', '20270130000000', '20270130100000', '20270130300000'])
  // (As the allowlist stood before the v8.1 Champions release, which only points three Champions entries at its own
  // migration, 20270131700000: scripts/fixtures/members-before-champions-release.)
  const atChampions = JSON.parse(readFileSync(join(ROOT, 'scripts/fixtures/members-before-champions-release/rpc-ahead-of-production.json'), 'utf8')).rpcs
  assert.deepEqual(Object.fromEntries(Object.entries(atChampions).filter(([k]) => !(k in AFTER_SP005A))), Object.fromEntries(Object.entries(BEFORE_SP005A_ALLOWLIST).filter(([, e]) => !e.migration.startsWith('20270129000000'))))
  for (const k of Object.keys(AFTER_SP004A)) assert.ok(!(k in BEFORE_SP004A_ALLOWLIST) && !(k in AFTER_PRODUCT003), `${k} is an SP-PRODUCT-005 entry`)
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...AFTER_PRODUCT003 } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, released)
  assert.equal(r.problems.length, stale.length)
  assert.deepEqual(run(ROOT).problems, [])
  assert.deepEqual([...new Set(Object.values(realAllowlist).map((e) => e.migration.slice(0, 14)))].filter((v) => v <= SP004A_APPLIED_THROUGH).sort(), ['20261224000000', '20270126400000'])  // 20270126500000's entries moved to 20270131700000 (v8.1 Champions)
})

// The SP-PRODUCT-005A member Production apply (20270129000000 and 20270129200000, Dec 20, 2026; release run
// 50672434432 at d0cd2aad): recording it makes exactly the 5 entries of 20270129000000 stale (20270129200000 adds
// only switches, no function the app calls). Group D, the waitlist and every other SP-PRODUCT-005 entry stay ahead, held.
test('recording the SP-PRODUCT-005A apply makes exactly its entries stale; everything held stays ahead', () => {
  const SP005A = Object.fromEntries(Object.entries(BEFORE_SP005A_ALLOWLIST).filter(([, e]) => e.migration.slice(0, 14) === '20270129000000'))
  const released = Object.keys(SP005A).sort()
  assert.deepEqual(released, ['app_activity_feed', 'app_mark_activity_read', 'app_mark_all_activity_read', 'app_member_post_counts', 'app_member_posts_kind_page'])
  assert.ok(!Object.values(BEFORE_SP005A_ALLOWLIST).some((e) => e.migration.startsWith('20270129200000')), '20270129200000 had no allowlist entry')
  assert.deepEqual(Object.keys(BEFORE_V81_LEDGER_ALLOWLIST).filter((k) => !(k in AFTER_SP005A)).sort(), Object.keys(BEFORE_SP005A_ALLOWLIST).filter((k) => !(k in SP005A)).sort())
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...SP005A } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, released)
  assert.equal(r.problems.length, stale.length)
  assert.deepEqual(run(ROOT).problems, [])
  // Nothing left in the allowlist is for an applied migration other than the long-held ones below appliedThrough.
  assert.deepEqual([...new Set(Object.values(realAllowlist).map((e) => e.migration.slice(0, 14)))].filter((v) => v <= '20270129200000').sort(), ['20261224000000', '20270126400000'])  // 20270126500000's entries moved to 20270131700000 (v8.1 Champions)
})

// The SP-PRODUCT-007, premium redesign (design_v3, v8) and v8.1 member Production applies (release runs 51474235758 at
// 6b6e589c, Dec 24, 2026: 20270129800000, 20270130500000, 20270130600000, 20270130700000, 20270130900000; 51806574312
// at 242925fd, Dec 25: 20270131000000, 20270131100000, 20270131300000; 51841397146 at f1c86a95, Dec 25: 20270131600000,
// 20270131700000, 20270131800000), recorded together (appliedThrough 20270131800000): exactly the 12 entries of those
// migrations become stale. Every entry left is for a migration still held from member Production.
test('recording the SP-PRODUCT-007, v8 and v8.1 applies makes exactly their entries stale; everything held stays ahead', () => {
  const recorded = Object.fromEntries(Object.entries(BEFORE_V81_LEDGER_ALLOWLIST).filter(([k]) => !(k in realAllowlist)))
  assert.deepEqual(Object.keys(recorded).sort(), ['app_activity_new_posts', 'app_champions', 'app_champions_opt_in', 'app_champions_set_show', 'app_insights_totals',
    'app_member_since', 'app_my_videos_without_poster', 'app_post_extras', 'app_posts_takes', 'app_reactions_feed', 'app_set_post_extras', 'app_top_reactions'])
  assert.deepEqual([...new Set(Object.values(recorded).map((e) => e.migration.slice(0, 14)))].sort(),
    ['20270130600000', '20270131300000', '20270131600000', '20270131700000', '20270131800000'])
  // Nothing else changed: every entry left is as it was (entries written after the v8.1 applies aside, AFTER_V81).
  for (const [k, e] of Object.entries(realAllowlist)) if (!(k in AFTER_V81) && !(k in AFTER_V83) && !(k in AFTER_PUSH) && !(k in AFTER_AD_TEST) && !(k in AFTER_VIDEO)) assert.deepEqual(e, BEFORE_V81_LEDGER_ALLOWLIST[k], k)
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...recorded } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(recorded).sort())
  assert.equal(r.problems.length, stale.length)
  // Before the record (appliedThrough 20270129200000) the same entries were all ahead and none stale.
  assert.deepEqual(run(ROOT, { appliedThrough: '20270129200000', allowlist: { ...BEFORE_V81_LEDGER_ALLOWLIST, ...AFTER_V81, ...AFTER_V83, ...AFTER_PUSH, ...AFTER_AD_TEST, ...AFTER_VIDEO } }).problems, [])
  assert.deepEqual(run(ROOT).problems, [])
  const held = readFileSync(join(ROOT, 'supabase/members-held-migrations.txt'), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  // Every entry is for a held migration, or for one written after the v8.1 applies that awaits its own release (listed
  // as independent: Splitpost v8.3 photos in comments, 20270131980000).
  const independent = readFileSync(join(ROOT, 'supabase/members-independent-migrations.txt'), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  for (const e of Object.values(realAllowlist)) {
    const v = e.migration.slice(0, 14)
    assert.ok(held.includes(v) || (v > '20270131800000' && independent.includes(v)), `${e.migration} is held from member Production, or awaits its own release`)
  }
  assert.deepEqual(Object.keys(AFTER_V81).sort(), ['app_add_comment_photo'])
})

// The v8.3 member Production apply (release run 52185436939 at 5779c237, Dec 27, 2026: 20270131970000, reactions are
// videos, and 20270131980000, photos in comments; plan run 52183131888, check run 52187669907), recorded with
// appliedThrough 20270131980000: exactly the one entry of those migrations becomes stale (20270131970000 added no
// function the app calls). Every entry left is for a migration still held from member Production.
test('recording the v8.3 apply makes exactly its entries stale; everything held stays ahead', () => {
  const recorded = Object.fromEntries(Object.entries(BEFORE_V83_LEDGER_ALLOWLIST).filter(([k]) => !(k in realAllowlist)))
  assert.deepEqual(Object.keys(recorded).sort(), ['app_add_comment_photo'])
  assert.deepEqual([...new Set(Object.values(recorded).map((e) => e.migration.slice(0, 14)))].sort(), ['20270131980000'])
  assert.ok(!Object.values(BEFORE_V83_LEDGER_ALLOWLIST).some((e) => e.migration.startsWith('20270131970000')), '20270131970000 had no allowlist entry')
  // Nothing else changed: every entry left is as it was, and none was added (entries written after it aside, AFTER_V83).
  for (const [k, e] of Object.entries(realAllowlist)) if (!(k in AFTER_V83) && !(k in AFTER_PUSH) && !(k in AFTER_AD_TEST) && !(k in AFTER_VIDEO)) assert.deepEqual(e, BEFORE_V83_LEDGER_ALLOWLIST[k], k)
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...recorded } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(recorded).sort())
  assert.equal(r.problems.length, stale.length)
  // Before the record (appliedThrough 20270131800000) the same entries were all ahead and none stale.
  assert.deepEqual(run(ROOT, { appliedThrough: '20270131800000', allowlist: { ...BEFORE_V83_LEDGER_ALLOWLIST, ...AFTER_V83, ...AFTER_PUSH, ...AFTER_AD_TEST, ...AFTER_VIDEO } }).problems, [])
  assert.deepEqual(run(ROOT).problems, [])
  const held = readFileSync(join(ROOT, 'supabase/members-held-migrations.txt'), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  for (const [k, e] of Object.entries(realAllowlist)) assert.ok(k in AFTER_V83 || k in AFTER_PUSH || k in AFTER_AD_TEST || k in AFTER_VIDEO || held.includes(e.migration.slice(0, 14)), `${e.migration} is held from member Production`)
  assert.deepEqual(Object.keys(AFTER_V83).sort(), ['app_push_device_add', 'app_push_device_remove', 'app_push_save', 'app_push_state'])
})

// The phone notifications member Production apply (release run 52646177091 at 9fbe7835, Dec 30, 2026: 20270131990000; plan
// run 52643922499, check run 52648820293 at 4497a1cc), recorded with appliedThrough 20270131990000: exactly its four
// entries become stale. Every entry left is for a migration still held from member Production.
test('recording the phone notifications apply makes exactly its entries stale; everything held stays ahead', () => {
  const recorded = Object.fromEntries(Object.entries(BEFORE_PUSH_LEDGER_ALLOWLIST).filter(([k]) => !(k in realAllowlist)))
  assert.deepEqual(Object.keys(recorded).sort(), ['app_push_device_add', 'app_push_device_remove', 'app_push_save', 'app_push_state'])
  assert.deepEqual([...new Set(Object.values(recorded).map((e) => e.migration.slice(0, 14)))], ['20270131990000'])
  // Nothing else changed: every entry left is as it was, and none was added.
  for (const [k, e] of Object.entries(realAllowlist)) if (!(k in AFTER_PUSH) && !(k in AFTER_AD_TEST) && !(k in AFTER_VIDEO)) assert.deepEqual(e, BEFORE_PUSH_LEDGER_ALLOWLIST[k], k)
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...recorded } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(recorded).sort())
  assert.equal(r.problems.length, stale.length)
  // Before the record (appliedThrough 20270131980000) the same entries were all ahead and none stale.
  assert.deepEqual(run(ROOT, { appliedThrough: '20270131980000', allowlist: { ...BEFORE_PUSH_LEDGER_ALLOWLIST, ...AFTER_PUSH, ...AFTER_AD_TEST, ...AFTER_VIDEO } }).problems, [])
  assert.deepEqual(run(ROOT).problems, [])
  const held = readFileSync(join(ROOT, 'supabase/members-held-migrations.txt'), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  for (const [k, e] of Object.entries(realAllowlist)) assert.ok(k in AFTER_PUSH || k in AFTER_AD_TEST || k in AFTER_VIDEO || held.includes(e.migration.slice(0, 14)), `${e.migration} is held from member Production`)
  assert.deepEqual(Object.keys(AFTER_PUSH).sort(), ['app_ad_test', 'app_ad_test_mark', 'app_ad_test_shown', 'app_ad_test_visit', 'app_founder_ad_test', 'app_founder_ad_test_save'])
})

// The test ads member Production apply (release run 52820649435 at 774482e6, Dec 30, 2026: 20270201000000), recorded with
// appliedThrough 20270201000000: exactly its six entries become stale. Every entry left is for a migration still held.
test('recording the test ads apply makes exactly its entries stale; everything held stays ahead', () => {
  const recorded = Object.fromEntries(Object.entries(BEFORE_AD_TEST_LEDGER_ALLOWLIST).filter(([k]) => !(k in BEFORE_VIDEO_LEDGER_ALLOWLIST)))
  assert.deepEqual(Object.keys(recorded).sort(), ['app_ad_test', 'app_ad_test_mark', 'app_ad_test_shown', 'app_ad_test_visit', 'app_founder_ad_test', 'app_founder_ad_test_save'])
  assert.deepEqual([...new Set(Object.values(recorded).map((e) => e.migration.slice(0, 14)))], ['20270201000000'])
  // Nothing else changed: every entry left is as it was, and none was added.
  for (const [k, e] of Object.entries(realAllowlist)) if (!(k in AFTER_AD_TEST) && !(k in AFTER_VIDEO)) assert.deepEqual(e, BEFORE_AD_TEST_LEDGER_ALLOWLIST[k], k)
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...recorded } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(recorded).sort())
  assert.equal(r.problems.length, stale.length)
  // Before the record (appliedThrough 20270131990000) the same entries were all ahead and none stale.
  assert.deepEqual(run(ROOT, { appliedThrough: '20270131990000', allowlist: { ...BEFORE_AD_TEST_LEDGER_ALLOWLIST, ...AFTER_AD_TEST, ...AFTER_VIDEO } }).problems, [])
  assert.deepEqual(run(ROOT).problems, [])
  const held = readFileSync(join(ROOT, 'supabase/members-held-migrations.txt'), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  for (const [k, e] of Object.entries(realAllowlist)) assert.ok(k in AFTER_AD_TEST || k in AFTER_VIDEO || held.includes(e.migration.slice(0, 14)), `${e.migration} is held from member Production`)
  assert.deepEqual(Object.keys(AFTER_AD_TEST).sort(), ['app_ad_test_placed', 'app_ad_video', 'app_ad_video_mark', 'app_ad_video_shown', 'app_founder_ad_advertiser_save', 'app_founder_ad_campaign_save', 'app_founder_ad_campaigns', 'app_founder_ad_discover', 'app_founder_ad_video', 'app_founder_ad_video_save', 'app_founder_long_video_member', 'app_founder_long_videos', 'app_founder_video_lab', 'app_founder_video_lab_save', 'app_video_play'])
})

// The member Production applies of Dec 31, 2026 (release runs 52982828460, 52990471919 and 53018031860: 20270202000000 to
// 20270205000000), recorded with appliedThrough 20270205000000: exactly their 15 entries become stale. Every entry left is
// for a migration still held.
test('recording the video measurement, longer videos, ad campaigns and video ads applies makes exactly their entries stale; everything held stays ahead', () => {
  const recorded = Object.fromEntries(Object.entries(BEFORE_VIDEO_LEDGER_ALLOWLIST).filter(([k]) => !(k in realAllowlist)))
  assert.deepEqual(recorded, AFTER_AD_TEST)
  assert.deepEqual([...new Set(Object.values(recorded).map((e) => e.migration.slice(0, 14)))].sort(), ['20270202000000', '20270203000000', '20270204000000', '20270205000000'])
  // Nothing else changed: every entry left is as it was, and none was added.
  for (const [k, e] of Object.entries(realAllowlist)) if (!(k in AFTER_VIDEO)) assert.deepEqual(e, BEFORE_VIDEO_LEDGER_ALLOWLIST[k], k)
  const r = run(ROOT, { allowlist: { ...realAllowlist, ...recorded } })
  const stale = r.problems.map((p) => /stale entry ([^:]+):/.exec(p)?.[1]).filter(Boolean).sort()
  assert.deepEqual(stale, Object.keys(recorded).sort())
  assert.equal(r.problems.length, stale.length)
  // Before the record (appliedThrough 20270201000000) the same entries were all ahead and none stale.
  assert.deepEqual(run(ROOT, { appliedThrough: '20270201000000', allowlist: { ...BEFORE_VIDEO_LEDGER_ALLOWLIST, ...AFTER_VIDEO } }).problems, [])
  assert.deepEqual(run(ROOT).problems, [])
  const held = readFileSync(join(ROOT, 'supabase/members-held-migrations.txt'), 'utf8').split('\n').filter((l) => /^\d{14} /.test(l)).map((l) => l.slice(0, 14))
  assert.deepEqual(Object.keys(AFTER_VIDEO).sort(), ['app_active_points', 'app_my_creator_path'])
  for (const [k, e] of Object.entries(realAllowlist)) assert.ok(k in AFTER_VIDEO || held.includes(e.migration.slice(0, 14)), `${e.migration} is held from member Production`)
})
