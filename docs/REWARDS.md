# Contributions and rewards (IP-6): review guide

Migration: `supabase/migrations/20261205000000_rewards.sql` (merged, PR #110). Everything is **simulated**: no money is collected, held or paid, Connection Points have no cash value, and all of it lives in the `sim` schema, apart from `intent` and any future `finance`.

| Capability | How | Requirements |
|---|---|---|
| Connection Points | One append-only ledger (`sim.points_ledger`), one platform-wide balance per member, awarded only by server triggers on the authoritative tables | RWD-01, RWD-05 |
| Approved point table (D6) | Versioned (`sim.point_rules`, `d6-v1`): meaningful comment 2, save 2, repost 5, external share 5, qualified referral 100; follow, Clique, like and advertising 0. Every entry names its rule version | RWD-02 |
| Recognized versus redeemable | Only qualified referrals are redeemable (financially eligible, simulated). Everything else is recognized contribution | RWD-02, founder decision |
| No rewards for consuming ads | `ad_view` is 0 and awards nothing | founder decision |
| Qualified referrals | A member who joined through someone's referral link (first touch), confirmed adult, verified email, then makes their own first follow. Never self, once per referred member. Held for the founder's review | RWD-04, GOV-C07 |
| Integrity | One award per source (dedup key), never for your own content, daily caps per action, monthly budget for redeemable points, a pause switch, reversals as new rows (a deleted comment reverses its points) | RWD-06, RWD-12 |
| Simulated pool | Simulated net revenue: content-associated ads split 40% creator, 20% fan rewards pool, 40% Splitpost (whole cents; the three always add up); general feed ads 100% Splitpost. Recorded by the founder until IP-7 records it from campaigns | RWD-07 |
| Valuation | Open pool divided by approved redeemable points outstanding | RWD-08 |
| Simulated month close | Allocates the open pool to approved redeemable points in whole cents and refuses unless the lines equal the pool exactly; one close per month, only after the month ends | RWD-09, GOV-C08 |
| My Split | Overview: recognized, redeemable (approved and waiting), estimated value marked Simulated, the disclosure. History: newest first, with reversals. Opportunities: the referral link | RWD-10 |
| Creator earnings | The creator's simulated share by month on their profile (Money, marked Simulated) | RWD-11 |
| Founder | My Split, "Founder: review referrals and rewards": approve or reject qualified referrals, the simulated reconciliation, record simulated revenue for a month (content advertising names the creator; feed advertising is Splitpost's), and close a finished month | GOV-C07, GOV-C08 |
| Restorations and caps (20261209000000) | A restoration corrects an earlier entry and is not a new contribution, so restored entries don't count toward daily caps. Duplicate prevention, the monthly redeemable budget and the append-only ledger are unchanged | Founder decision |
| Moderation and rewards | Points earned on hidden content are reversed; when the content is restored (by a moderator or a successful appeal) the legitimate points come back as compensating entries, once (`docs/GOVERNANCE.md`) | RWD-12 |

The allocation percentages are kept out of member-facing text by the existing claims guard (`src/public/landing/claims.test.ts`) until the Rewards Rules are legally reviewed; screens say "creator share" and "fan rewards pool".

## Evidence (local)

* Browser journey `e2e/rewards-journey.e2e.cjs` (29 checks): points from real contributions, likes and own content earn nothing, no double award, My Split and History, a reversal, a referral through a real referral link with email confirmation and the referred member's own first follow, founder review, simulated content and feed revenue with the 40/20/40 reconciliation, the referrer's simulated valuation, the creator's simulated share without percentages, the month close reconciling to the cent and only once.

Database suite with `021_rewards.sql` and `170_rewards.sql` (awards once each, own content and likes earn nothing, reversal, append-only, daily caps, pause, ads earn nothing, qualified referral and review, 40/20/40 split adds up, month close reconciles and runs once, My Split and creator earnings), the rollback test `rollback-rewards-test.sh`, unit tests for My Split, History, the founder review and creator earnings.

## Economic transparency

Members are told everything is simulated and how points become eligible. The allocation rules (40% creator, 20% fan rewards pool, 40% Splitpost for content advertising; feed advertising to Splitpost) are enforced and reconciled by the database but stay off member screens until the Rewards Rules are legally reviewed. Once approved, they are shown in My Split; the claims guard (`src/public/landing/claims.test.ts`) is the switch to change.

## Referrals and creators (founder decision, Nov 25)

One identity: creators earn Connection Points as members, under the same
rules. When someone joins through a member's personal link and first follows
another creator, the member earns the qualified referral (100 redeemable
points after founder review). When the person's first follow is the referrer
themselves (their own profile and content), the referrer earns
**recognition** instead: 20 points, never redeemable, at most 5 a day. Either
way it happens once per referred member, only for the direct referrer (no
downstream recruitment rewards), never for yourself, and only for adults with
a verified email.

The 20 points and the limit of 5 a day are **pilot parameters** (founder,
Nov 26), kept until economic validation. They live in the `sim.point_rules`
row for `own_audience_referral` in the current rule version, not in code, so
changing them is a new rule version (an economic change, which needs founder
approval and a reviewed migration) with no code change. Recognition points and
redeemable referral points stay separate: recognition never enters the
redeemable pool or a settlement.


## SP-GAM-002 / SP-GAM-003: the Splitpost Connection Economy (20261230000000)

Migration: `supabase/migrations/20261230000000_connection_progression.sql`.
It runs in **staging only** and is **held for member Production**
(`supabase/members-held-migrations.txt`) until the founder approves it there.
Everything is simulated, and nothing historical is converted, repriced or
backfilled.

* Checks: `supabase/tests/046_connection_progression.sql` (staging-safe) and
  `supabase/tests-local/400_connection_progression.sql` (behaviour).
* Staging rollback: `scripts/db/staging-rollback-connection-progression.sql`.
  It refuses once anything has been recorded under the migration; fix forward
  instead.
* Principle: make genuine participation easy to reward and artificial
  participation difficult to profit from.

### One currency, behind one setting

`sim.reward_settings.unified_economy` is **off by default**. Only the owner
changes it, in the SQL Editor, by calling
`ops.set_economy_setting(actor, 'unified_economy', true|false, reason)`. Every
change is recorded in `sim.economy_events`.

| | `unified_economy = false` (default, member Production) | `unified_economy = true` (staging acceptance) |
|---|---|---|
| New awards | Recognition, not redeemable | Every award takes part in the revenue-funded economy (`economy = true`), subject to qualification, integrity holds and settlement |
| Qualified referral | The 100 reward-eligible award, as before. When the founder approves it, a **20 CP recognition** is added, and it is reversed if the referral is rejected or reversed | **One 20 CP award**, pending the founder's approval. No 100 award and no separate recognition |
| Original posts in the pool | Not applicable | Only if `original_posts_in_pool` is also true (default false; founder decision) |
| Financial paths | Exactly as before | Monthly settlement, carry-forward, qualification and unlocking, described below |

The target (founder, Nov 29) is one Connection Points system with a single
20 CP referral award. The 100 reward-eligible referral (a rule value in
`sim.point_rules`) remains only for compatibility while the unified economy is
off.

### Schedule (`gam2-v1`, the active rule version; `d6-v1` untouched)

| Action | General | Clique (5x) | Rewarded a day |
|---|---|---|---|
| Like | **0** (founder, Nov 29: interest, not a connection; the rule row stays) | none | 10 (not applicable) |
| Save | 2 | 10 | 5 |
| Meaningful comment (at least 20 visible characters, not a repeat) | 3 | 15 | 5 |
| Qualified video completion | 3 | 15 | 5 |
| Repost | 5 | 25 | 3 |
| Verified external share | 5 | 25 | 3 |
| Qualified referral | 20 | none | 2 |
| Original post | **0** (founder proposal; the rule row stays) | none | 2 |
| Follow, joining a Clique, opening a post, ads | 0 | none | none |

Two further daily limits apply to contributions:

* at most **200 CP a member a day** (`daily_issuance_cap`);
* at most **100 CP a day from one creator's content** (`creator_daily_cap`,
  proposed default). One fully engaged Clique post earns about 95 CP, so a
  member can engage deeply with one creator's post a day, and no single pair
  can take more than half of the daily limit.

Days are America/Toronto days, and every limit resets each day. Past a limit,
the action still happens but isn't rewarded. It is recorded in
`sim.unrewarded` (and never rewarded later), and `app_latest_award` reports
`limit_reached`.

### Integrity

* **Clique 5x.** It applies only while the creator has been in the engaging
  member's Clique **continuously for at least 24 hours**. Removing and
  re-adding restarts the 24 hours. The multiplier is decided at the time of
  the contribution and never applied retroactively.
* **Reposts** point to the original post, so engagement is attributed to the
  original content and its creator.
* **One reward per member, post and action.** Undoing and redoing an action,
  or a second comment on the same post, never earns again. Members never earn
  for their own content.
* **Comments.** The same text (letters and digits only, case-insensitive) by
  the same member within 7 days earns once. Repeats are recorded as
  `duplicate_comment`.
* **Original posts** (if turned on later): only live posts by active members,
  never repeated text.
* **Atomic and idempotent.** Each award takes a per-member lock and a unique
  source key, and the action is validated on the server. Reversals and
  corrections are new rows. Rules, levels, settings, unrewarded records, holds
  and flags are all append-only.
* **Holds and flags.**
  * `app_founder_hold_award` and `app_founder_release_award` hold a single
    unified-economy award. It stays in the displayed lifetime score, but
    counts toward neither qualification (`sim.qualifying_score`) nor
    settlement (`sim.in_pool`) until released. Releasing it re-checks
    qualification.
  * `app_founder_integrity_scan` records deterministic flags for review, never
    penalties: reciprocal engagement, pair concentration, referral lockstep
    and repetitive content. Artificial playback is flagged as it happens.
  * No device fingerprinting and no new personal data.
* **Verified external share.** A share click earns nothing. `app_share_link`
  gives the sharer a token to put in the shared link. When a different
  signed-in member (not the author) opens it (`app_open_shared`) **and then
  engages** with the post (a save, meaningful comment, video completion or
  repost, rewarded or not; a like isn't enough), the sharer earns the share
  once per post.
  * Visitors who aren't signed in don't count: public previews are off in
    member Production.
  * Registration through a shared link is designed but not built.
* **Qualified video completion.** See `docs/VIDEO-COMPLETION.md`. In short:
  server sessions, 90% coverage of the server-known duration, at least 10
  seconds of video, never faster than real time, and once per member and
  video.

### Connection Score, levels and qualification

* **Lifetime Connection Score** = every standing contribution counted once,
  at the value it was awarded (`sim.connection_score`).
  * It covers recognition and unified-economy awards that are recognized,
    approved or settled. Pending, rejected and reversed awards are not
    counted.
  * The legacy 100 reward-eligible referral is not counted beside its
    recognition.
  * It never resets and never expires. Settlement and redemption never reduce
    it, and only verified integrity corrections (reversals) do.
* **Levels:** 1 Member 0, 2 Connector 100, 3 Contributor 500, 4 Influencer
  2500, 5 Ambassador 10000, 6 Champion 25000. Levels are recognition only.
  There are no privileges and no redemption percentages by level.
* **Qualification** (unified economy, founder decision of Nov 29):
  * All legitimate CP takes part from day one and settles monthly, whatever
    the member's qualification. Settled allocations stay **locked**.
  * When the **qualifying score** (the lifetime score less points on
    integrity hold, `sim.qualifying_score`) reaches **2,500 CP**, in good
    standing with active membership, the member is recorded once as
    `eligible_awaiting_review` (a consumer qualification with
    `basis = 'connection_score'`).
  * The founder decides with `app_founder_decide_connection_qualification`
    (manual review, recorded in `sim.qualification_decisions`):
    * Approval unlocks 100% of the accumulated settled allocations that are
      not on hold or corrected (`sim.release_qualified`). Later months unlock
      as they settle.
    * Rejection (evidence and a message to the member are required) keeps
      them locked. It can be restored after an appeal with
      `app_founder_decide_qualification`.
  * Holds and corrections can still lock specific months or the whole
    account.
  * Without the unified economy, the 2,500 target is display only and
    `sim.qualifications` is untouched.
  * The SP-PRG-001 goals path is unchanged. Keep `progression` off while the
    unified economy is accepted.
* The score never affects feed, discovery, search or advertising (check 046).
  There are no leaderboards.

> **Approved direction, not yet implemented (founder, December 9, 2026, formally approved and baselined; R2).** Decision 9 reverses the leaderboard prohibition for an opt-in, prize-free Community Champions board (weekly, monthly, all-time). Until it ships, the sentence above describes current behavior. See the [SP-UX-002 v1.3 decision register](sp-ux-002/v1.3/00-DECISION-REGISTER.md).

### Monthly settlement (the existing month close)

* **Value.** Value = available pool funds / points in the pool. CP has no
  fixed value. The split stays 40/20/40, general feed advertising goes to
  Splitpost, and the fan pool is fully revenue-funded.
* **No funds, nothing settled.** A month without funds settles nothing, and
  every point carries forward unchanged. This was already true before this
  migration: the close settles only when the pool is above 0.
* **Rounding (unified economy).** Lines are whole cents, rounded down. A
  member whose share rounds to 0 keeps their points for the next month, and
  the remainder **stays in the pool** for the next month. The pool never
  allocates more than it holds.
  * Without the unified economy the remainder goes to the largest holder, as
    before.
* **No double settlement.** A month closes once (`already_closed`, nothing
  changes). Each award settles at most once, enforced by the unique index
  `points_ledger_settled_once`, and settled points never return to the pool.
* **Monthly statistics.** "This month" CP (`this_month`) resets each month,
  and the daily limits reset each day. The lifetime score never resets.

### API (members only, never visitors; security definer, empty search path)

#### `app_connection_progress()`

Returns:

* `score`, `today`, `this_month`, `daily_limit` (200)
* `level`, `level_name`, `next_level`, `next_name`, `next_threshold`,
  `remaining`, `progress_pct`, `levels`
* `qualification_target` (2500), `qualifying_score` (the lifetime score less
  held points), `meets_qualification_target` (display, on the qualifying
  score),
  `clique_multiplier` (5), `unified_economy`
* `unsettled`, `settled`, `on_hold` (CP)
* `qualified`, `qualification_state` (one of `not_eligible`,
  `eligible_awaiting_review`, `qualified`, `not_approved`),
  `eligibility_paused`
* `settled_locked_cents`, `settled_unlocked_cents`, `on_hold_cents`
  (simulated)

#### `app_points_schedule()`

Returns `[{action, label, general, clique, daily_limit}]`.

* The actions are save, meaningful_comment, video_completion, repost,
  external_share and qualified_referral.
* Likes and original posts are left out while they earn 0.

#### `app_latest_award(p_post, p_action)`

Returns `{status, points, clique}`, where `status` is one of `recognized`,
`pending_review`, `held`, `limit_reached` or `none` (always `none` for likes,
which earn 0).

* `p_action` is one of like, save, meaningful_comment, repost,
  external_share, original_post or video_completion.

#### `app_video_session_start(p_post)` and `app_video_session_report(p_session, p_intervals, p_final)`

See `docs/VIDEO-COMPLETION.md`.

#### `app_share_link(p_post, p_channel)` and `app_open_shared(p_token)`

* `app_share_link` returns the share token (uuid).
* `app_open_shared` returns `{post}`.

#### `app_member_connection(p_member)`

Returns `{score, level, level_name, next_threshold, progress_pct}`, or null.

* It is behind the `profile_scores` switch (off).
* See `docs/CONNECTION-SCORE-PRIVACY.md`.

#### `app_my_referral_journey()`

Returns counts only.

#### Founder functions

* `app_founder_connection_overview()`
* `app_founder_points_reconciliation()`
* `app_founder_integrity_scan()`, `app_founder_integrity_flags(limit)`
* `app_founder_hold_award(award, reason)`,
  `app_founder_release_award(award, reason)`
* `app_founder_decide_connection_qualification(member, approve, reason, evidence_ref, member_message)`

### Founder analytics and reconciliation

#### `app_founder_connection_overview()`

Test accounts are excluded throughout. It reports:

* settings
* CP by action, and daily CP by activity for 14 days
* general versus Clique points
* video completion awards
* average score per active member
* level distribution
* members at the target without held points (plus those at it only with
  held points), and the median days to reach it (held awards left out)
* members hitting limits today, and unrewarded actions by reason
* the top member's and top creator's share of issuance
* flags, holds and reversals
* the referral share of issuance
* pool dilution (points per simulated pool dollar)
* incentivized versus non-incentivized interactions (ad interactions are
  never incentivized, so advertiser reports can tell them apart)
* WACCC this week

#### `app_founder_points_reconciliation()`

Read only, one row per member:

* historical recognized points
* historical reward-eligible points: pending, approved and settled
* referral recognition
* lifetime score under the new definition
* unified-economy CP: unsettled and settled
* the implication

Legacy reward-eligible points keep their own states. They are not converted
and are counted in the score only through their recognition.

### Qualification under the unified economy (20261231100000)

The earlier SP-PRG-001 goals framework also records supporter ("consumer")
qualifications. Without a guard, under the unified economy a goals-based
approval would unlock settled supporter allocations below 2,500 CP, and with
`progression` on, members could still create such qualifications.
20261231100000 replaces two functions:
* while the unified economy is on, `sim.qualification_status` counts only a
  supporter qualification with basis `connection_score`, so `sim.released`,
  `sim.release_qualified` and `sim.connection_qualification` follow it;
* `sim.check_qualification` records no supporter qualification.

Creator earnings keep the goals framework. Earlier records are untouched and
count again if the economy is switched off. With the economy off (the
default), nothing changes.

Evidence:
* `supabase/tests-local/425_qualification_basis_guard.sql`;
* check `supabase/tests/048_qualification_basis_guard.sql`;
* staging rollback `scripts/db/staging-rollback-qualification-basis-guard.sql`,
  tested by `scripts/db/rollback-qualification-basis-guard-test.sh`.

### Pending founder decisions

* **Defaults.**
  * Per-creator limit: 100 CP a day.
  * Minimum video duration: 10 seconds. A completion must cost real time,
    and 90% of a shorter clip is trivial to farm.
  * Duplicate window: 7 days.
  * Clique minimum age: 24 hours.
  * Overall limit: 200 CP a day.
* **Original posts.** Original posts earn 0, and `original_posts_in_pool` is
  false.
* **Referral award.** Whether the single 20 CP referral award is
  reward-eligible before Production, and retiring the 100 award.
* **Displayed score.** Held CP stays in the displayed lifetime score but never
  counts toward qualification or settlement. Confirm.
* **Approved referrals.** Historical approved referrals receive no
  retrospective 20 CP recognition.
* **Profile scores.** Turning on `profile_scores`.
* **Release.** Releasing 20261230000000 to member Production. Publishing
  Rewards Rules 1.1, which is still a draft.
