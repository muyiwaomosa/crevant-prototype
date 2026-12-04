# SP-MVP-EXT-001: integrated staging acceptance plan (21)

Founder direction of Dec 3, section 9. Runs on staging only
(`kpudeppgokpjhvaqrprn`, the staging site), after Gate 2 of
20-STAGING-RELEASE-STRUCTURE.md has put the round 3 integrated head
(`claude/ext-integration-3` at 08517e3, promoted by
`claude/ext-integration-3-promote`, which supersedes
`claude/ext-staging-release-promote`) on `staging` and the held migrations
on the staging database (fifteen since PR #202, fc0363a: 20270104000000 to
20270116000000).
Nothing here touches member Production, the waitlist project, money or a paid
API.

## 0. Rules for the whole plan

* **Controlled accounts only** (section 1). No real member is involved.
* **Simulated economics only.** Points live in the `sim` schema, are marked
  not redeemable, and no money moves. Every configuration value is
  illustrative and unapproved (loyalty-v0 in force until S12 puts loyalty-eb2 in force, reading rule
  v1, ranking dr-0.1, eligibility elig-0.1, proposal limits prop-0.1).
* **One switch at a time**, in the order of section 3, each followed by its
  rows. A failed row stops the plan: switch that switch off (section 2.3),
  Claude investigates, and the step repeats.
* **post-media first.** `focus_areas`, `member_preferences` and
  `goal_discover` stay off until `post-media-ready.mjs live` says READY
  (step S1, and again right before each of them). The ready check requires
  post-media to report all three deletion register kinds those switches lead
  to: `focus_areas:changed` (20270104100000), `creator_signals:changed`
  (20270108000000) and `discover_settings:changed` (20270112000000, written
  when a member turns behavioural Discover off or clears it, which needs
  `goal_discover` to have been on). post-media at 08517e3 lists all three in
  `REPORTED_CHANGES` (checked against an export of that commit); the
  `discover_settings` requirement itself was added to the ready check and the
  verify step on `claude/ext-r3-followups`, so it reaches staging with the
  next promotion. Until that promotion is on `staging`, run the B1 and B2
  checks from `claude/ext-r3-followups` (or later) and keep `goal_discover`
  off if they do not name `discover_settings:changed`.
* **`classification_real_provider` stays off** for the whole plan (final
  provider activation is reserved; the stand-in provider is used).
* **Who does what.** F = the founder (every action on staging: the site, the
  staging SQL editor, Actions runs, deploys from your computer). C = Claude
  (prepares each statement, rehearses each step first on a local stack with
  `scripts/e2e/mvp-ext-journey.sh`, reads the run logs and outputs you paste,
  records the evidence in 18-INTEGRATED-STATUS.md). Claude never connects to
  staging.
* **Rollback note.** Turning a switch on (or off) records a row in
  `ops.feature_switch_events`, and from then on that migration's staging
  rollback script refuses (it only removes a migration nobody has used). That
  is intended: after acceptance starts, a problem is handled by switching off,
  not by rolling back. Rolling a migration back would need its own reviewed
  change.

## 1. Controlled test accounts

| Label | What | Created by | How |
| --- | --- | --- | --- |
| F | your staging founder account | exists | `STAGING_FOUNDER_ACCOUNT_ID` |
| R | the review fixture supporter | F | Actions, Staging review fixture, branch `staging`, mode `seed` (removed at the end with `remove`) |
| M1 | a new member (fan) | F | an invitation from F, registered on the staging site with an address you control (a plus address of your own mailbox) |
| M2 | a second member | F | as M1 |
| C1 | a creator with a career theme | F | as M1, then posts as in section 4 |
| C2 | a second creator (personal growth) | F | as M1 |

Write the five account ids into your notes once (`select id, email from
auth.users where email like '<your plus prefix>%';` in the staging SQL
editor). They are used in the statements below as `<M1>`, `<C1>` and so on.

## 2. How each step is done

### 2.1 Screens

Most SP-MVP-EXT features have API code in the app but **no screen yet**
(onboarding, preferences, creator profile, label proposals, For you ranking,
loyalty activity: 18-INTEGRATED-STATUS.md section 7, direction section 7).
Those rows are checked as the account, in the SQL editor (2.2). Rows on
existing screens (registration, Discover, Clique, publishing, My Split,
privacy, mobile) are done on the staging site, on a phone (about 390 px) and
a laptop.

### 2.2 Acting as a test account in the staging SQL editor (F)

```sql
-- STAGING ONLY. Acts as one test account for one transaction.
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<account id>', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_features();            -- the call of the row
rollback;                                -- or commit; for a row that records something
```

### 2.3 Turning a switch on or off (F)

For `focus_areas`, `member_preferences` and `goal_discover`, only the statement printed by
`node scripts/functions/post-media-ready.mjs live --switch <name>` (it prints
nothing unless staging's post-media is verified READY). For any other switch
(and to switch anything off), Claude gives you the same two-line form:

```sql
begin;
update ops.feature_switches set enabled = <true|false>, updated_at = pg_catalog.now(), updated_by = 'founder:staging-sql-editor' where feature = '<switch>';
insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('<switch>', <true|false>, 'staging acceptance step S<n>', 'founder:staging-sql-editor');
commit;
```

Check after every change: `select feature, enabled from ops.feature_switches order by 1;`

## 3. Order of switches

| Step | Switch or action | Needs first | Rows |
| --- | --- | --- | --- |
| S0 | none: baseline, all twelve off | Gate 2 | A1 to A8 |
| S11 | `reading_sessions` | S0 (the applied migrations) | H1, H2 |
| S12 | the loyalty hold expiry schedule applied, loyalty-eb2 put in force with `ops.set_loyalty_candidate_in_force`, then `clique_loyalty` | S11 | H3 to H12, J1 to J6, LC1 to LC9, X1 to X4 |
| S1 | post-media verified READY | Gate 2 step 6 | B1 to B3 |
| S2 | taxonomy tx-0.2 loaded and activated | S0 | B4, B5 |
| S7 | `content_classification` (stand-in) | S2, classify-posts deployed and scheduled | E1 to E5 |
| S8 | `label_proposals` | S7 | E6 to E8 |
| S9 | `classification_outcomes` | S8 | E9 |
| S3 | `focus_areas` | S1, S2 | C1 to C4 |
| S4 | `member_preferences` | S3, READY again | C5 to C9 |
| S5 | `creator_profiles` | S2 | D1 to D4 |
| S6 | `observed_summary_consent` | S5 | D5 to D7 |
| S10 | `goal_discover` | S1, S3, S4, S7, READY again | G1 to G6 |
| S13 | none: privacy, mobile, publishing | S10, S12 | K1 to K7, L1 to L4, P77 to P81 |
| S14 | close: everything off, fixtures removed | all | Z1 to Z3 |

**Loyalty moves first.** S11 and S12 come right after the baseline: their
only real dependency is the applied migrations (the earlier "S2" was
sequencing only; reading and loyalty use no taxonomy version). Before S12,
apply the loyalty review hold expiry schedule (`scripts/db/schedule-loyalty-holds.sql`
with psql, mode `check`, then `apply` with the phrase `SCHEDULE THE LOYALTY
HOLD EXPIRY`), then put loyalty-eb2 in force (H3), and only then turn
`clique_loyalty` on. Then taxonomy and classification (S1, S2, S7 to S9),
focus, preferences and creator (S3 to S6), `goal_discover` (S10), then S13
and S14. The step names are kept so the rows below still match.

`classification_real_provider` is not in the list: it stays off.

## 4. The rows

### S0. Baseline: nothing changes for members (registration, Clique, existing journeys)

| # | Who | Do | Expect |
|---|---|---|---|
| A1 | F | `select feature, enabled from ops.feature_switches where feature in ('focus_areas','creator_profiles','content_classification','reading_sessions','member_preferences','observed_summary_consent','label_proposals','classification_outcomes','classification_real_provider','clique_loyalty','goal_discover','taxonomy_delegated_review') order by 1;` | twelve rows, all false |
| A2 | F | `select count(*) from supabase_migrations.schema_migrations where version >= '20270104000000';` | 15 |
| A3 | F | Register M1, M2, C1, C2 from your invitations (STAGING-ACCEPTANCE.md rows 1 to 4) | each reaches Home with the five destinations; nothing new is asked |
| A4 | F as C1 | Create three text posts: one about career growth, one about a birthday, one photo with no text | each posted once; Home shows them |
| A5 | F as C2 | Two posts about personal growth | posted once |
| A6 | F as M1 | Discover (For you, search), open C1, Follow, Join Clique; same for C2 | as STAGING-ACCEPTANCE.md rows 6 to 8; today's Discover (not the new ranking) |
| A7 | F as M1 | Home, then My Split | "New from your Clique" first; My Split as before, simulated and not redeemable |
| A8 | C | Compare with the STAGING-ACCEPTANCE.md results of Nov 26 | no difference anywhere |

### S1, S2. post-media and the taxonomy

| # | Who | Do | Expect |
|---|---|---|---|
| B1 | F | Verify Edge Functions, branch `staging`, target `staging`, `post-media`, `deployed` (Gate 2 step 6) | passes, last step "post-media reports the register kinds focus_areas, member_preferences and goal_discover need", printing "post-media reports focus_areas:changed, creator_signals:changed and discover_settings:changed." |
| B2 | F | On your computer, at the staging tip: `node scripts/functions/post-media-ready.mjs live` | `READY: staging post-media serves <commit>.<digest>, which reports all three kinds ...` |
| B3 | C | Check the commit printed is the staging tip, or an earlier `staging` commit with the same post-media source | same commit, or one whose `supabase/functions` equals the tip's (8de0e57 for fc0363a: PR #202 changed no function) |
| B4 | F | `node scripts/taxonomy/load.mjs --sql --reason "staging acceptance: tx-0.2 draft" docs/sp-mvp-ext-001/taxonomy` and paste its one statement into the staging SQL editor | a draft version id; withheld mappings listed in its source |
| B5 | F as F | `select public.app_founder_taxonomy_activate(<version>, 'staging acceptance: tx-0.2 for evaluation, values unapproved');` then `select * from public.app_founder_taxonomy_versions();` | tx-0.2 active, nothing else changed |

### S3, S4. Registration and preferences

| # | Who | Do | Expect |
|---|---|---|---|
| C1 | F | `post-media-ready.mjs live --switch focus_areas`, paste the statement | READY, then `focus_areas` on, with the build in its audit row |
| C2 | F as M1 | `select public.app_set_focus_areas(...)` with career and personal growth (statement from C) | recorded; `app_my_focus()` shows them |
| C3 | F as M1 | the same with a relationships (high sensitivity) area and no consent, then after `app_grant_focus_consent` | refused, then recorded |
| C4 | F as M2 | `select public.app_my_focus();` for M1's id is not possible; M2 sees only its own | own data only |
| C5 | F | `post-media-ready.mjs live --switch member_preferences`, paste | READY, then on |
| C6 | F as M1 | the optional introduction with two of the three choices (`app_set_member_introduction`) | stored; in M1's own copy |
| C7 | F as M1 | 6 interests and 4 posting topics | accepted (no low limits) |
| C8 | F as M1 | three current priorities, then a fourth | three kept; the fourth refused |
| C9 | F as M1 | Settings, interests on the site; reload | unchanged screens, values kept; nothing new shown to the member |

### S5, S6. Creator onboarding

| # | Who | Do | Expect |
|---|---|---|---|
| D1 | F | switch `creator_profiles` on | on |
| D2 | F as C1 | declare purposes, subjects and a self-declared background (`app_set_creator_profile`) | recorded; marked self-declared, unverified |
| D3 | F as M1 | read C1's public profile data | the subjects C1 chose to show only; purposes and description not displayable |
| D4 | F as C1 | the existing profile page | unchanged |
| D5 | F | switch `observed_summary_consent` on | on |
| D6 | F as C1 | opt in with `app_set_observed_summary_consent` (wording observed-signal-v1), then `app_my_observed_summary_consent()` | recorded with wording and time |
| D7 | F as C1 | withdraw, then read again | off at once; history keeps the opt-in and the withdrawal. Opt in again for S10 |

### S7 to S9. Content classification (stand-in, shadow)

Before S7 (F, once): set the `CLASSIFY_WORKER_KEY` Edge Function secret for
classify-posts on staging (32 or more random characters), store the same value
in staging Vault as `classify_worker_key`, then run
`scripts/db/schedule-classification.sql` with psql, mode `check`, then
`apply` with its phrase. With `content_classification` off, every scheduled
run returns at once with no request.

| # | Who | Do | Expect |
|---|---|---|---|
| E1 | F | Verify Edge Functions, `classify-posts`, `deployed` | passes: no CORS, 401 without or with a wrong key, 404 or 405 elsewhere |
| E2 | F | switch `content_classification` on; wait two minutes | jobs claimed and completed by the stub |
| E3 | F as F | `select * from public.app_founder_outcome_comparison(20);` | C1's career post: career growth, problem career stagnation; birthday: celebrations, no problem; the photo with no text: unclassified (no_text), no provider call |
| E4 | C | from E3 and the job table counts | labels in shadow mode; Discover, ads, points unchanged (same counts as before E2) |
| E5 | F as C1 | edit a post by one word, then materially | one word: not re-queued; material: re-queued, then relabelled |
| E6 | F | switch `label_proposals` on | on |
| E7 | F as C1 | propose a topic for C1's own post; then past the hourly limit | pending; then `rate_limited` |
| E8 | F as F | `app_founder_label_proposals()`, then accept one with a reason | one confirmed creator label; Discover, points and the post topic unchanged |
| E9 | F | switch `classification_outcomes` on; repeat E3 | direct outcomes shown beside the shadow labels; nothing member-facing |

### S10. Discovery and Clique relationships

| # | Who | Do | Expect |
|---|---|---|---|
| G1 | F | `post-media-ready.mjs live --switch goal_discover`, paste the statement (dr-0.1, seeded active, unapproved) | READY, then `goal_discover` on, with the build in its audit row |
| G2 | F as M1 | `select * from public.app_discover_for_you(30);` | ranked posts from C1 and C2 with a reason each; no score reaches the member |
| G3 | F as M1 | change the first priority to personal growth; G2 again | C2's posts lead; career not excluded |
| G4 | F as M1 | like, save and comment on a low ranked post; G2 again | order unchanged (engagement never moves it) |
| G5 | F as M1 | `app_set_discover_ranking_settings(true, '{}')`, then `app_set_discover_ranking_settings(false, '{}')`, then `app_clear_discover_ranking_settings()` | on, then off and cleared at once; the register records `discover_settings:changed` for M1 (member id only) |
| G6 | F as M1 | Discover and Clique on the site | today's screens, working as in A6 (no screen uses the ranking yet) |

### S11, S12. Base and bonus points, reconciliation, holds and pauses

| # | Who | Do | Expect |
|---|---|---|---|
| H1 | F | switch `reading_sessions` on | on |
| H2 | F as M1 | on the site, open a C1 Clique post and read it for the reading rule's time | one reading qualification; no points yet (`clique_loyalty` off) |
| H3 | F | with the hold expiry schedule applied (section 3): `select ops.set_loyalty_candidate_in_force('founder', 'staging acceptance: EB2, illustrative', 'PUT loyalty-eb2 IN FORCE');`, then switch `clique_loyalty` on (loyalty-eb2 in force) | loyalty-eb2 in force, recorded in `sim.loyalty_control_events`; then on; `select retired_at from sim.legacy_handover;` is set (the handover is recorded) |
| H4 | F as M1 | read a second C1 post | one award, base points; `app_points_activity()` shows it beside the post |
| H5 | F as M1 | the same post again | the same award answered; nothing added |
| H6 | C | Note: loyalty-eb2 is already in force since H3; nothing to run | n/a |
| H7 | F as M1 | read C2 posts over two weeks (or Claude's backdated fixture statements, as in the journey) | the weekly boost is its own activity entry; base continues when the bonus budget is used up |
| H8 | F as M1 | `app_points_balance()` and `app_loyalty_summary()` | one balance: legacy plus loyalty, simulated, not redeemable; activity adds up to it |
| H9 | F as F | `select * from public.app_founder_loyalty_reconciliation();` | displayed total = legacy + loyalty, no double count |
| H10 | F as F | `select * from public.app_founder_loyalty_overview();` | the awards, by base and bonus, matching H4 to H8 |
| H11 | F as C1, C2 | each joins the other's Clique and reads the other's posts | earns, no hold (legitimate reciprocal) |
| H12 | F as F | `app_founder_loyalty_signal` for a corroborated case (statement from C); M2 then reads | the award is held: pending, not earned |
| J1 | F as F | `app_founder_loyalty_resolve_hold(<award>, 'release', '<reason>')`, another with `'decline'` | issued, then not confirmed, each with its reason |
| J2 | F | `select ops.set_loyalty_emergency('founder', 'staging acceptance: pause test', true, false, null, null);` | recorded |
| J3 | F as M1 | read a post; `app_loyalty_summary()` | earning paused; nothing earned, nothing pending; confirmed points unchanged |
| J4 | F | bonus pause only: `(..., false, true, null, null)`; M1 reads | base earned, no bonus |
| J5 | F | daily ceilings: `(..., false, false, 10, 5)`; M1 reads past them | stops at the ceiling; nothing pending |
| J6 | F | `select ops.set_loyalty_emergency('founder', 'staging acceptance: controls off', false, false, null, null);` then H9 | earning resumes; reconciliation still adds up |

### Mandatory loyalty acceptance criteria (before any Production activation)

`clique_loyalty` may not be activated in member Production until all nine
pass here, on top of H1 to J6. Turning it on retires legacy content issuance
(20270116000000), so that activation also needs its own founder
authorization (31 section 2.5). Claude prepares the statements and any
backdated fixture rows, as in the journey.

| # | Criterion | Do | Expect |
|---|---|---|---|
| LC1 | Only Clique consumption earns | F as M2 (in no Clique): read a C1 post fully. F as M1: like, save and comment on a C1 post, then read a C1 Clique post | M2: no award (refused, not a Clique creator). M1: nothing for the like, save or comment from either engine; one base award for the reading |
| LC2 | No daily or weekly base limits | with the emergency ceilings off (J6), F as M1 reads more new C1 and C2 Clique posts than the old legacy daily limit allowed | every one earns base points: each row in `sim.loyalty_awards` is `issued` (or held only for an integrity reason), none `not_awarded` for a limit |
| LC3 | Every eligible new canonical post is an earning opportunity | F as C1 publishes two new posts; F as M1 reads each | one base award per post, none missing |
| LC4 | No duplicate base points | F as C1 reposts one of those posts and publishes the same text again as a new post; F as M1 reads both | answered `already_counted` (with the canonical post); no new base points |
| LC5 | Quiet consumers can qualify | F as M2 joins C1's Clique and only reads (no like, comment or save) | M2 earns base points from reading alone |
| LC6 | Bonuses are separate entries | after H7, `app_points_activity()` as M1 and `select component, points from sim.loyalty_ledger where member_id = '<M1>' order by id;` | the weekly boost is its own `bonus` entry; the `base` entries are unchanged by it |
| LC7 | Legacy balances preserved | `app_points_balance()` as M1, taken at S0 and again after H3 and at the end | the legacy (gam2-v1) source of the balance is the same number each time; only loyalty and referral parts grow |
| LC8 | No overlapping engines | `select * from sim.legacy_handover;` and the Deploy database to staging `check` run (check 082) | `retired_at` set (`sim.legacy_handover` recorded); check 082 passes: no legacy content award or refusal since the handover, no post earning in both engines |
| LC9 | Obsolete daily-limit messaging removed | on the phone as M1 after the handover: like, comment, watch a video to the end, open Home, My Split and the tour | no "Daily points limit reached", no legacy daily limits, schedules or 2,500 bar anywhere in the app |

### S12 switch-over rows

| # | Who | Do | Expect |
|---|---|---|---|
| X1 | F | with `clique_loyalty` on: `select ops.restore_legacy_content_awards('founder', 'staging acceptance: restore test', 'RESTORE LEGACY CONTENT AWARDS');` | refused `clique_loyalty_on`; nothing changes. A restore is possible only through this function with its phrase, owner only, and only with the switch off (not run here) |
| X2 | F, then M1 | during J2 (earning paused with `ops.set_loyalty_emergency`): M1 likes, comments and reads | no loyalty award and no legacy award; `retired_at` still set (the pause does not revive legacy) |
| X3 | F | in each state (on, earning paused, off after the handover): `select sim.legacy_content_stopped('qualified_referral'), sim.legacy_content_stopped('like');` | `false`, `true` every time: referral points keep working, legacy content stays stopped |
| X4 | F, then M1 | switch `clique_loyalty` off (2.3); M1 likes, comments and watches a video; C1 publishes a post; then switch it on again | legacy issues nothing (no new non-referral `sim.points_ledger` row, `app_latest_award` reports none); `retired_at` unchanged; `app_features` still names `legacy_content_retired` true; back on, the same handover record stands |

### S13. Privacy and consent, mobile, publishing

| # | Who | Do | Expect |
|---|---|---|---|
| K1 | F as M2 | try C1's observed profile and M1's focus areas | refused or empty: own data only |
| K2 | F as M1 | the site: Your data and privacy, ask for a copy | as today; C checks the copy holds focus areas and preferences (the Discover settings gap is known: 18 section 7) |
| K3 | F as C1 | withdraw P18 (D7); then G2 as M1 | C1's observed topics no longer count |
| K4 | F as M1 | change focus areas, then remove one (`app_remove_focus_area`) | the register records `focus_areas:changed` |
| K5 | F | the staging post-media log for the next drain (Supabase, Edge Functions, post-media, Logs) | the `focus_areas:changed`, `creator_signals:changed` and `discover_settings:changed` (from G5) entries are reported |
| K6 | F as M2 | Settings, delete account | the account goes; its rows and labels go; the register records it |
| K7 | C | read K5 and K6 evidence | every change reported, none unreported |
| L1 | F | on a phone (390 px): register, Home, Discover, Clique, Create, My Split, Profile, Settings as M1 | no horizontal scroll, nothing cut off, the Cobalt Signature design unchanged |
| L2 | F | the same with a long name and long post text | wraps, no overflow |
| L3 | F | the same in landscape and with reduce motion | usable; nothing slides |
| L4 | F | the laptop, narrowed from 1280 to 390 px | layout follows without breaking |
| P77 to P81 | F | STAGING-ACCEPTANCE.md rows 77 to 81 exactly (they rely on rows 65 to 76), phone and laptop | as written there |

Rows 77 to 81, for reference: the compact publishing line feels native to
Cobalt Signature (77); publishing continues across Home, Discover, Clique, My
Split, Profile and Settings (78); a second post during an upload waits with
"Your other post is still publishing..." and each appears once (79); a long
video upload does not slow the app (80); "Your post is live!" never appears
before View post opens the post, and every Try again ends with exactly one
post (81).

### S14. Close

| # | Who | Do | Expect |
|---|---|---|---|
| Z1 | F | switch off whatever should not stay on (your choice; acceptance leaves them on unless you say), loyalty back to loyalty-v0 | recorded |
| Z2 | F | Staging review fixture, mode `remove`; delete M1, M2, C1, C2 if not kept | gone |
| Z3 | C | record the results in 18-INTEGRATED-STATUS.md | complete |

## 5. What acceptance decides

Staging acceptance is the input to member Production. Nothing here authorizes
it: member Production needs the official account (20261225000000, out of
order, 17 section 2.4), post-media redeployed there first, and your explicit
authorization through the unchanged `main` workflows.
