# Splitpost feature activation plan (after R5)

Dec 5, 2026. R5 is closed (final check run 47452907530 at `main` 7a1ee2e).
Member Production today: every SP-MVP-EXT-001 switch off, rewards paused,
legacy handover not recorded, unified economy off, ads off, registration
closed. **Nothing below runs until the founder authorizes that wave in
writing.** Claude never connects to staging or Production; the founder runs
every step.

## 1. Founder direction, Dec 5 (founder's words, summarized)

| # | Direction | Where it lands |
|---|---|---|
| 1 | EB2 for simulated rewards: 4 base points per qualifying post, consistency boost 4, weekly bonus limit 100, no ordinary base cap, provisional 14 day replacement cooldown with safety exceptions | Wave 1, D1 |
| 2 | Existing member points and qualified referral rewards preserved; no real redemption or settlement | Wave 1 (the handover keeps balances; referrals keep earning) |
| 3 | Legacy handover approved in principle, executed with the loyalty activation once prerequisites are met | Wave 1, step W1.6 |
| 4 | Consolidated Rewards Rules 1.2 and Privacy Notice 1.1 covering both waves | `policy-drafts/` |
| 5 | Reading rule v1 thresholds for final approval | section 3 |
| 6 | Establish what the stored approval flags do before relying on them | section 4 |
| 7 | No taxonomy blocker for loyalty unless real | section 5: none |
| 8 | Accept post-media run 47398402856 if it meets the requirement | section 5: it does |
| 9 | Official Splitpost account in parallel | section 8 |
| 10 | Goal-based Discover stays a priority | Wave 2 |

## 1a. Founder decisions, Dec 5 (second message)

Founder approvals in the founder's own message (not delegated decisions):

| # | Decision |
|---|---|
| D1 | EB2 approved in full for simulated rewards: 4 base points, +4 Boost, +10 Boost Plus, 100 point weekly bonus limit, no ordinary base cap, provisional 14 day replacement cooldown with safety exceptions |
| D2 | Reading thresholds (section 3) approved provisionally for the simulated pilot. They are qualified consumption signals, not proof of meaningful impact, and will be refined from pilot evidence |
| D3 | Simulated rewards resume in Wave 1, strictly after the legacy content handover; qualified referral rewards and historical balances preserved; no settlement or redemption |
| D4 | Audited written approval for the informational flags; stored flags reconciled in the next necessary reviewed migration; no standalone migration |
| | Taxonomy dependency reconciliation and post-media evidence (section 5) accepted |

## 1b. Founder decisions, Dec 5 (content taxonomy alignment)

Step A (composer subjects from tx-0.2, no migration) and Step B (creator post
labels, one consolidated Wave 2 migration) approved as alignment with the
existing content strategy (`CONTENT-TAXONOMY-ALIGNMENT.md`). Step A ships with
the Discover screen in the Wave 2 frontend release. The Wave 2 migration also
carries the D4 reconciliation (an approved reading rule version put in force by
the migration; an approved EB2 copy that the founder puts in force with
`ops.set_loyalty_config`). Creator topic and purpose labels are accepted
without individual approval, under server validation, ownership, moderation
and abuse controls. All 22 subjects are selectable on their own.
Registration preferences suggest, never restrict or auto assign.
Categorization stays optional. Manual labels feed goal Discover without
classification or paid AI. Existing posts, metadata, ad categories and edit
history are preserved; no backfill. Labels never expose member aspirations,
infer sensitive member attributes or touch reward eligibility. Development and
staging testing authorized; Production deployment and activation stay under
the existing controls. Wave 1 is not affected.

## 2. Finding that changes Wave 1: the rewards pause

The loyalty engine refuses every award while `sim.reward_settings.paused` is
true (`sim.loyalty_award`, 20270113000000: `rewards_paused`, nothing recorded,
nothing owed later), and members see "points paused". Production rewards are
paused today under the standing safeguard. So Wave 1 delivers nothing to
members unless the founder also resumes simulated rewards (decision D3).

Order matters: switch `clique_loyalty` on first (the handover is recorded at
that moment), then resume rewards. Legacy content awards (likes, saves,
comments, video completions, reposts, shares, original posts) therefore never
restart, and only loyalty and qualified referral points can be earned. Unified
economy stays off, nothing is redeemable, and settlement remains a manual
founder action that is not taken.

## 3. Reading rule v1 (reading-v0 as tested on staging)

Values from `sim.reading_rules` (20270106000000) and the eligibility checks of
`sim.loyalty_award` with EB2 (20270110000000, 20270113000000).

| Area | Rule |
|---|---|
| Text post | On screen for words ÷ 5 seconds, at least 3 s and at most 10 s |
| Photo post | On screen 2 s (several photos in one post count as one post) |
| Video post | 50% of the duration watched, capped at 30 s, at least 5 s. A video shorter than 5 s qualifies when watched in full: the requirement is never more than the video's own length (`least(duration, greatest(5 s, least(30 s, 50% of duration)))`, `sim.reading_required_ms`) |
| On screen means | At least 50% of the post visible while the app is active; the app reports every 5 s and the server decides |
| Repeat consumption | One qualification per member and post, ever; an exact duplicate of a post counts once |
| Own content | Never qualifies |
| Pre-Clique content | A post published before the creator joined the member's Clique earns nothing (`posted_before_clique`) |
| Expiry | A post earns only if qualified within 7 days (168 h) of publication (`not_new_content`); a reading session lasts at most 30 minutes |
| Not counted | Likes, comments, saves, reposts, opens, views, follower counts |
| Excluded creators | The official account, blocked creators either way, suspended or hidden authors |
| Anti farming: server timing | No interval may end after the server's elapsed time (2 s tolerance), so no future timestamps and never more visible time than real time |
| Anti farming: limits | At most 3 open sessions (oldest superseded), 600 session starts an hour, 400 reports and 50 intervals a session, 12 qualifications a minute (refused, not qualified); retries and replays change nothing |
| Anti farming: observation | 60 qualifications in 10 minutes raises `consumption_velocity`, observation only, never a hold on its own |
| Integrity holds | One strong signal, or signals from 2 independent families, within 14 days; a hold lasts at most 7 days; reciprocal engagement and pair concentration are one family |
| Earning slots | The earliest 25 Clique creators earn; each ordinary removal cools one slot for 14 days; safety removals are exempt (creator blocked or suspended; member block or report within 24 h, up to 3 in 30 days) |

EB2 also pays **+10 at Boost Plus** (4 credited weeks). The Dec 5 direction
names the +4 boost only: confirm +10 (D1).

## 4. The stored approval flags

| Flag | What reads it | Effect |
|---|---|---|
| `sim.reading_rules.approved` | founder reading telemetry | label only |
| `sim.loyalty_configs.approved` | each award's detail, the member summary (no screen shows it), the founder overview | label only |
| `sim.loyalty_emergency.thresholds_approved` | founder overview | label only; concerns the emergency thresholds, not EB2 |
| `discover.ranking_config.approved` | Discover answers, founder config | label only |

No code path refuses, limits or changes behaviour on any of them. They exist
so the records say honestly whether values are provisional. Reconciliation:

* Discover: the existing audited mechanism records approval
  (`app_founder_discover_ranking_propose`, then
  `app_founder_discover_ranking_activate(version, true, reason)`). Use it in
  Wave 2. No migration.
* Reading rules and loyalty configurations: append-only, and no function adds
  a version; `thresholds_approved` changes only by a reviewed migration (an
  explicit guard). No existing mechanism can set them.
* Recommendation: no migration for this. The founder's written approval is
  recorded here and in the audited reason of
  `ops.set_loyalty_candidate_in_force` and the switch events. An approved
  version row (`reading-v1`, `loyalty-eb2` approved) rides along with the next
  reviewed migration that is needed anyway (for example 20261227000000 before
  ads). Until then, the founder overview shows "not approved", which is
  accurate as far as the database knows.

## 5. Dependencies reconciled

* **Taxonomy and loyalty:** none. The loyalty engine never reads `intel`,
  `taxonomy` or `focus` (20270110000000 header and the `sim.loyalty_award`
  comment; test 072). The only taxonomy call in 20270116000000 is
  `taxonomy.selection_limit`, a constant (5 interests, 3 topics while
  `member_preferences` is off) that needs no loaded taxonomy. The taxonomy load
  moves to Wave 2. My earlier plan listed it for Wave 1; that was wrong.
* **post-media:** the substantive requirement is that the deployed post-media
  reports `focus_areas:changed`, `creator_signals:changed` and
  `discover_settings:changed` so account deletion covers the new data. Run
  47398402856 verified that member Production runs the 9b1ab72 source exactly;
  `post-media-ready.mjs check` on that source (rerun Dec 5) names all three; the
  source is unchanged at 7a1ee2e. Accepted as the evidence; no new gate.

## 6. Wave 1: Connection, loyalty, My Split and rewards feedback

Screens are all on `main` (Connection, Boost status, reading tracker, loyalty
reading, My Split). Switches: `reading_sessions`, `clique_loyalty`.

### Blockers

| # | Blocker | Owner |
|---|---|---|
| D1 to D4 | Decided Dec 5 (section 1a) | done |
| D5 | Rules 1.2 markers: whether Clique points count toward the Connection Score, levels and the 2,500 qualification, and whether they take part in the monthly simulated rewards. As built they do neither (the score reads only the legacy ledger; loyalty entries are `unfunded_simulated` and never settled), so after the handover supporters move toward qualification only through referrals. Confirming "as built" needs no development | Founder |
| P1 | Rewards Rules 1.2 and Privacy Notice 1.1: founder and counsel clear the drafts | Founder, counsel |
| P2 | Publication PR (the texts into `docs/policies/` and the registry, plus the final check evidence row in `docs/MEMBER-PRODUCTION.md`). Merging deploys the frontend, so it is a Production deployment | Claude prepares, founder authorizes and merges |
| A1 | Written Wave 1 activation authorization | Founder |

Mandatory: the privacy notice covering reading signals and loyalty records is
published and required before `reading_sessions` goes on.

### Commands, in order (member Production)

Switches go through **Control Center > Feature switches** (signed in as the
founder; `app_founder_set_switch`, which records the reason and the founder's
id in `ops.feature_switch_events`). SQL runs in the member Production SQL
editor.

W1.1 Merge the publication PR (P2). Check the published versions at
`/rewards-rules` and `/privacy`.

W1.2 Require the new texts (members re-accept on next visit; the versions must
match the published headers):

```sql
select ops.set_policy_requirements('founder', '1.0-interim', '1.1-interim', '1.0-interim', '1.2-interim',
  'Rewards Rules 1.2 and Privacy Notice 1.1 published (Wave 1 activation)');
```

W1.3 Put EB2 in force:

```sql
select ops.set_loyalty_candidate_in_force('founder',
  'EB2 approved by the founder Dec 5 (ACTIVATION-PLAN.md D1)', 'PUT loyalty-eb2 IN FORCE');
```

W1.4 Control Center: `reading_sessions` on. Reason: "Wave 1: reading rule v1
approved (D2), notice 1.1 required".

W1.5 Control Center: `clique_loyalty` on. Reason: "Wave 1: EB2 in force, legacy
handover executed (founder direction Dec 5 item 3)". This records the handover.

W1.6 Resume simulated rewards (D3), right after W1.5, through the existing
founder function, acting as the founder's account:

```sql
begin;
select set_config('request.jwt.claims', json_build_object('sub', '<founder account id>', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_founder_set_rewards(false);
commit;
```

W1.7 One confirmation:

```sql
select feature, enabled from ops.feature_switches order by feature;
select retired_at, retired_by from sim.legacy_handover;
select paused, unified_economy from sim.reward_settings;
select config_version from sim.loyalty_settings;
```

Expected: `reading_sessions` and `clique_loyalty` true, the other ten false;
`retired_at` set; paused false, unified_economy false; `loyalty-eb2`.

### Rollback levers

* Loyalty earning only: `ops.set_loyalty_emergency_until('founder', '<reason>', true, false, null, null, null)` (pauses new loyalty earning; referrals untouched; confirmed points kept).
* Everything: `app_founder_set_rewards(true)` as above.
* Switches off in Control Center. The handover stays recorded: legacy content awards do not return unless the owner runs `ops.restore_legacy_content_awards` with its phrase while `clique_loyalty` is off.

## 7. Wave 2: member preferences, creator profiles, personalised discovery

Switches in order: `creator_profiles`, `focus_areas`, `member_preferences`,
`goal_discover`. `observed_summary_consent` moves to Wave 3: the observed
summary is built from classification labels, which stay off until then, so the
switch would offer members nothing.

| # | Blocker | Owner | Notes |
|---|---|---|---|
| C1 | Consent wording (24-CONSENT-WORDING.md), P18 line, cultural and high sensitivity tier | Counsel | Placeholders marked [COUNSEL] in the Notice 1.1 draft |
| M1 | A1 to A3: the 149 pending mappings, pilot batches first (25-TAXONOMY-REVIEW-BATCHES.md) | Founder | Before `focus_areas` |
| G1 | Discover "For you" screen: the API client (`src/app/api/discoverRanking.ts`) and database are built, no screen calls them | Claude builds on approval | Within the approved FR-01 scope; ships behind `goal_discover` (off), so it is inert at deployment |
| G2 | dr-0.1 ranking values and the Discover activity wording | Founder | Recorded with the audited activate function (section 4) |
| A2 | Written Wave 2 activation authorization | Founder | |

If counsel clears the Wave 2 sections in the same pass, Wave 2 needs no second
publication.

Commands, in order:

1. Taxonomy, on your computer then the SQL editor:
   ```bash
   node scripts/taxonomy/load.mjs --sql --reason "Production load of tx-0.2 (Wave 2)" docs/sp-mvp-ext-001/taxonomy
   ```
   Paste the printed statement. Then, acting as the founder as in W1.6:
   `select public.app_founder_taxonomy_activate(<version>, 'Wave 2: tx-0.2');`
   and `select * from public.app_founder_taxonomy_versions();`
2. Control Center: `creator_profiles`, then `focus_areas`, then `member_preferences`, each with a reason.
3. Discover values, acting as the founder: `app_founder_discover_ranking_propose(...)` with the approved values, then `select public.app_founder_discover_ranking_activate('<version>', true, 'Wave 2: dr values approved');`
4. After the G1 screen is deployed: Control Center `goal_discover` on.

## 8. Official Splitpost account (parallel, ready now)

20261225000000 is applied; only setup remains. Ads are off, so the held
20261227000000 (no content ads on official posts, revenue backstop, bio) is not
needed until advertising (FR-05). The account never earns loyalty points
(`creator_unavailable`) and cannot be a Clique member or hold points (guard
triggers). Setup is not reversible by rollback (fix forward only).

1. Supabase dashboard (member Production) > Authentication > Users > Add user:
   an address used only for the official account, a long random password not
   kept, Auto Confirm on. Copy the id.
2. SQL editor: `select ops.setup_official_account('<user id>', 'founder');`
3. Check: `select action, occurred_at from ops.official_actions order by id;`
   shows `published` and `account_set_up`.

Needs only the founder's go (it publishes the welcome post and new members
will follow the account). Under Production's closed registration this reaches
only members the founder admits.

**Welcome post.** Setup publishes the founder-approved text stored in
20261225000000:

> Welcome to Splitpost. Here is how it works:
>
> Discover: Find valuable content and people who share your interests.
> Connect: Build meaningful relationships through following and your Clique.
> Create: Share your knowledge, creativity and experiences.
> Contribute: Help others grow through meaningful engagement, sharing and genuine referrals.
> Earn: Understand how eligible contributions, qualification, review and rewards allocation work together.
>
> You follow Splitpost for updates. You can unfollow any time.

It is accurate today, so the account can be set up before Wave 1. Once Wave 1
is on, the Connect and Earn lines describe the old model. Proposed text for
your approval, applied in Control Center > Official announcements > Edit (the
existing `app_founder_official_edit`, no migration) right after W1.6:

> Welcome to Splitpost. Here is how it works:
>
> Discover: Find valuable content and people who share your interests.
> Connect: Add the creators you value most to your Clique.
> Create: Share your knowledge, creativity and experiences.
> Contribute: Help others grow through meaningful engagement and genuine referrals.
> Earn: Enjoy new posts from your Clique creators to earn simulated Connection Points. Points are not money and can't be redeemed.
>
> You follow Splitpost for updates. You can unfollow any time.

## 9. Wave 3: classification and intelligence (not planned now)

`content_classification`, `label_proposals`, `classification_outcomes`,
`observed_summary_consent`, `taxonomy_delegated_review`,
`classification_real_provider`. They need a
reviewed classify-posts deploy guard change, a worker key, a schedule, the
mappings, a named delegate and D03. `classification_real_provider` and paid AI
stay off.

## 10. Deferred, not blocking any wave

FR-05 ads (with 20261227000000), L8, P20, P23, FR-03, FR-07, FR-08, the
reconciliation page, the staging CLASSIFY_WORKER_KEY, Gate 1 settings, the
loyalty browser journeys for the paused and pending chips, signed commits, the
publishing journey in CI, approved version rows for reading and loyalty
(section 4).

## 11. Safeguards that hold through every wave

No paid AI, no real redemption or settlement, unified economy off, ads off,
registration closed, no policy published without founder approval and counsel,
no Production migration, nothing activated without written authorization,
every switch change recorded with a reason.
