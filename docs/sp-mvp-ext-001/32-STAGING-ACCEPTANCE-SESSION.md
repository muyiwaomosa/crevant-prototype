# SP-MVP-EXT-001: the staging acceptance session (32)

Dec 3, 2026. One consolidated session of about **100 minutes**, built from
21-STAGING-ACCEPTANCE-PLAN.md (every row of 21 is covered here, by automation
or by you). Its result is the input to the Production authorization in
31-PRODUCTION-RELEASE-PLAN.md section 3.0. Staging only
(`kpudeppgokpjhvaqrprn`); nothing touches member Production, money or a paid
API; `classification_real_provider` stays off.

The split: **everything that can be checked by a machine is checked before or
by Claude**; you spend the session on what only you can judge: visual
quality, the real experience on a phone and a laptop, and business
acceptance across the member, creator and founder journeys.

## 1. Preconditions (done before the session)

| # | What | Who | Evidence |
|---|---|---|---|
| P1 | The RC (31 s.0) on `staging` through its promotion PR; Deploy database to staging `plan` then `apply` | Founder (Gate 2, 20 s.5) | **Done Dec 3:** `staging` at 8de0e57 (PR #200); run 47228349878 pushed the 14 EXT migrations 20270104000000 to 20270115000000, all 80 check files (001 to 081) passed (129 PASS, zero failures), migration list 75 on both sides, twelve switches off. **Done Dec 4:** `staging` at fc0363a (PR #202); run #80 (id 47327776121) pushed 20270116000000 (the legacy handover), 76 migrations local and remote match, all 81 check files (001 to 082) passed with 130 PASS including 082. The RC is 15 EXT migrations, 20270104000000 to 20270116000000 |
| P2 | post-media and classify-posts deployed to staging from the tip and verified | Founder | two Verify Edge Functions runs. **post-media done:** v11 at 8de0e57, run 47231174013 passed (454) and names `focus_areas:changed`, `creator_signals:changed` and `discover_settings:changed`. **classify-posts open:** v1 deployed at 8de0e57 with an exact source match; run 47231595021 failed (33 passed, 23 failed) only because the `CLASSIFY_WORKER_KEY` function secret is not set (the function answers 503 while unconfigured); set the secret, no redeploy, and verify again. PR #202 changed no Edge Function, so these builds are still the RC's sources |
| P3 | `node scripts/functions/post-media-ready.mjs live` | Founder | `READY: staging post-media serves <tip>...` |
| P4 | classify-posts worker key and schedule (21 s.S7 preamble: Vault `classify_worker_key`, `scripts/db/schedule-classification.sql` check then apply) | Founder | psql output |
| P4b | Loyalty review hold expiry schedule (`scripts/db/schedule-loyalty-holds.sql`, mode `check`, then `apply` with the phrase `SCHEDULE THE LOYALTY HOLD EXPIRY`), before loyalty-eb2 goes in force (21 s.3) | Founder | psql output |
| P5 | Staging review fixture, mode `seed` | Founder | run log |
| P6 | M2 and C2 registered from your invitations (plus addresses); M1 and C1 are registered in the session | Founder, 5 min the day before | their ids in your notes (21 s.1) |
| P7 | The block scripts (section 3): Claude turns every SQL row of 21 into eight paste-ready blocks, in the order of 21 s.3 (loyalty first), each acting as the test accounts with 21 s.2.2's pattern, each ending in one result table, each rehearsed first on a local stack at the RC with `scripts/e2e/mvp-ext-journey.sh` | Claude | the blocks and the local rehearsal log |

## 2. What is automated, and what produces the evidence

### 2.1 Existing scripts and workflows (no new tooling)

| Evidence | Produced by | Covers 21 rows |
|---|---|---|
| Six CI checks on the RC promotion PR (types, unit tests, build, secret scan; public site; database; integration; Production compatibility; browser) | `.github/workflows/ci.yml` | regressions everywhere; A8 |
| Every migration and check on an empty PostgreSQL 16; guards; approved hashes | `scripts/db/test.sh`, `test-guards.sh`, `check-approved-migrations.sh` (Claude, local) | A1, A2 (shape) |
| The member Production sequence on throwaway databases, held set left out | `scripts/db/members-workflow-test.sh` | Production readiness |
| The out of order release rehearsal | `scripts/db/members-out-of-order-release-test.sh` | Production readiness |
| The full rollback chain | `scripts/db/rollback-test.sh` | Z1 fallbacks |
| The frontend against today's member Production schema | `scripts/e2e/production-schema-compat.sh` | Production readiness |
| Every SP-MVP-EXT journey, twice on the same stack (focus, consent, preferences, creator profile, P18, classification stand-in, proposals, Discover ranking and settings, reading, loyalty awards, holds, pauses, ceilings, reconciliation, register kinds, deletion) | `scripts/e2e/mvp-ext-journey.sh` | C2 to C8, D2 to D7, E3 to E9, G2 to G5, H4 to H12, J1 to J6, K1, K3, K4 |
| Publishing journey | `scripts/e2e/publishing-journey.sh` | P77 to P81 logic |
| Points and feedback journey | `scripts/e2e/points-feedback-journey.sh` | My Split, points |
| RPC compatibility | `node scripts/check-rpc-compat.mjs` | Production readiness |
| Staging database, all checks | Deploy database to staging, mode `check` (founder) | A1, A2 on the real staging database |
| Edge Functions | Verify Edge Functions (founder), `post-media-ready.mjs live` | B1 to B3, E1 |
| Fixture | Staging review fixture `seed`, `remove` | R account, Z2 |
| Staging photo cleanup | Staging photo cleanup check (founder, optional) | K6 photo deletion |
| Unit suites | `npx tsc -b`, `npx vitest run`, `node --test scripts/*.test.mjs` | everything client side |

### 2.2 Claude's checks from your pasted output

You paste each block's result table and the snapshot below; Claude compares
every value with the expected one and answers "pass" or names the row. You
never interpret SQL output yourself.

**Snapshot (read only; run at the start, after block 4 and at the end):**

```sql
-- STAGING ONLY. Read only. Paste the whole result back to Claude.
select 'switch:' || feature as item, enabled::text as value from ops.feature_switches
 where feature in ('focus_areas','creator_profiles','content_classification','reading_sessions','member_preferences',
                   'observed_summary_consent','label_proposals','classification_outcomes','classification_real_provider',
                   'clique_loyalty','goal_discover','taxonomy_delegated_review')
union all select 'migrations>=20270104', count(*)::text from supabase_migrations.schema_migrations where version >= '20270104000000'
union all select 'grants to anon/authenticated', count(*)::text from information_schema.role_table_grants
 where table_schema in ('taxonomy','focus','intel','signals','discover') and grantee in ('anon','authenticated')
union all select 'taxonomy versions active', count(*) filter (where status = 'active')::text from taxonomy.versions
union all select 'jobs:' || status, count(*)::text from intel.classification_jobs group by status
union all select 'awards:' || outcome, count(*)::text from sim.loyalty_awards group by outcome
union all select 'register unreported:' || kind || ':' || event, count(*)::text from ops.deletion_register where reported_at is null group by kind, event
union all select 'switch events', count(*)::text from ops.feature_switch_events
union all select 'legacy handover recorded', (retired_at is not null)::text from sim.legacy_handover
order by 1;
```

Expected at the start: twelve switches `false`; migrations 15; legacy handover recorded `false`; grants 0; no active taxonomy version; no jobs, no awards; no
unreported register rows of the new kinds. Claude keeps each snapshot as the
evidence.

## 3. The session (about 100 minutes)

You need: a phone (about 390 px) signed in as M1, a laptop signed in as C1,
the staging SQL editor open as yourself (F), and this conversation open for
pasting. Switches go on only through the blocks (block 2 prints the
post-media gated statements from `post-media-ready.mjs live --switch ...`).

| Time | Part | You do | Expected (what you judge) |
|---|---|---|---|
| 0:00 | Start | Paste the snapshot | Claude: "baseline passes" (A1, A2) |
| 0:05 | **Member: registration** (phone) | Register M1 from an invitation; finish first-time setup | Cobalt Signature, nothing cut off, no new questions, Home with the five destinations; it feels like an intentional social platform, never coaching (A3, L1) |
| 0:12 | **Creator: registration and publishing** (laptop) | Register C1; publish a career growth post, a birthday post and a photo with no text; while a long video uploads, go to Discover, then try a second post | the publishing line feels native; publishing continues across Home, Discover, Clique, My Split, Profile, Settings; the second post waits with "Your other post is still publishing..."; "Your post is live!" never before View post opens it; each post appears once; Try again ends with one post (A4, P77 to P81) |
| 0:25 | **Member: Discover and Clique** (phone) | As M1: Discover (For you, search), open C1 and C2, Follow, Join Clique; Home; My Split | today's Discover; "New from your Clique" first; My Split simulated and not redeemable (A6, A7, G6 baseline) |
| 0:32 | **Member: points recognition and loyalty boosts** (phone) | Block 1 (loyalty moves first, 21 s.3): with the hold expiry schedule applied (P4b), it turns `reading_sessions` on, puts loyalty-eb2 in force (`ops.set_loyalty_candidate_in_force`, phrase `PUT loyalty-eb2 IN FORCE`), then turns `clique_loyalty` on, which records the legacy handover. As M1 read two C1 Clique posts fully on the site, reopen one; like and comment on another; open Home and My Split | a quiet reading (no interruptions); My Split shows **Boost status** per Clique creator instead of levels, the hint wording ("Enjoy their new posts this week to start a weekly Points boost.") and "Boost status is recognition only. Connection Points are not money and have no cash value."; points activity beside the post; reopening adds nothing; the like and the comment earn nothing and no "Daily points limit reached", legacy schedule or 2,500 bar appears anywhere (H1 to H5, criteria 1 and 9) |
| 0:42 | Block 2 | Weekly boost, balance, reconciliation, overview, reciprocal Clique, a held award, release and decline, pauses and ceilings, controls off (H7 to H12, J1 to J6); the nine mandatory loyalty acceptance criteria and the switch-over rows (21 s.4: LC1 to LC9, X1 to X4) | Claude: pass, reconciliation adds up, every criterion holds, legacy issues nothing after the handover in any state, referral points keep working. On the phone during the earning pause: nothing earned or pending shown, confirmed points unchanged, and the wording reads calm, not alarming (J3) |
| 0:55 | Blocks 3 and 4 | Block 3 (taxonomy tx-0.2 load and activation, B4, B5); block 4 (`content_classification`, wait 2 min, `label_proposals`, `classification_outcomes`: E2 to E9). Snapshot | Claude: pass (labels in shadow; Discover, ads and points unchanged) |
| 1:05 | Blocks 5 and 6 | Block 5 (`focus_areas`, `member_preferences` through the post-media gate; M1's focus, consent, introduction, limits, priorities: C1 to C8); block 6 (`creator_profiles`, `observed_summary_consent`: D1 to D7) | Claude: pass. Then on the phone, Settings and interests as M1, reload: values kept (C9); on the laptop, C1's profile page: unchanged (D4) |
| 1:15 | **Discover ranking** | Block 7 (`goal_discover` through the gate; G2 to G5) | Claude: pass (reasons, no scores; engagement never moves order; settings on, off, cleared, register row). Discover on the phone: today's screen (G6) |
| 1:20 | **Privacy** | Block 8 (K1, K3, K4); as M1, Settings, Your data, ask for a copy; as M2 delete the account; then the post-media log for the next drain | own data only; the copy downloads; the account goes; the log names the three new kinds; Claude: every change reported (K2, K5 to K7) |
| 1:28 | **Founder journey** (laptop as F) | Control Center: the founder overview, campaigns as today; Claude reads you the loyalty overview and reconciliation in plain words | nothing new for members; numbers you would be comfortable explaining to a pilot member |
| 1:33 | Mobile pass | Phone portrait and landscape, reduce motion, a long name and long post; laptop narrowed 1280 to 390 px | no horizontal scroll, wraps, nothing slides (L1 to L4) |
| 1:38 | **Business acceptance and close** | Decide: "accepted" or the rows that fail; which switches stay on in staging; whether loyalty-eb2 stays in force (the handover stays recorded on staging either way) | Z1; fixture `remove` and test account deletion can wait (Z2); Claude records the evidence (Z3) |

Stop rule (21 s.0): a failed row stops that part. Turn its switch off with
the two-line statement Claude gives, Claude investigates, and the part is
repeated in a short follow-up. The rest of the session can continue if it
does not depend on the failed switch (21 s.3 order).

## 4. What acceptance means

"Accepted" covers the RC commit only, with the evidence of section 2 and the
snapshots. It does not approve any value, mapping, wording, policy, reward or
provider (they stay with the activation decisions, 31 s.5). It authorizes
nothing in Production by itself: that is the one text in 31 s.3.0.
