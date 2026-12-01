# Pilot amendment to UX-41: uncapped Connection Points accumulation (assessment)

SP-UX-002, read-only assessment, December 1, 2026. Baseline: Production `main`
`e302159`; rule version `gam2-v1`; rewards **paused**; unified economy **off**;
Rewards Rules 1.1-interim in force. Companion to
[points-feedback-assessment.md](points-feedback-assessment.md) (the gam2-v1
matrix). Nothing was changed: no app code, migration, database or economic
setting. Line numbers below refer to
`supabase/migrations/20261230000000_connection_progression.sql` (the
`sim.award` body, renamed to `sim.award_core` unchanged by `20261231300000`)
unless stated otherwise.

## 1. Summary

* **Only one aggregate cap applies across all actions: 200 CP a day.** There
  are no weekly, monthly or lifetime CP caps. The other limits are a
  per-creator daily limit (100), per-action "rewarded a day" counts, and
  hourly action rate limits.
* **The per-action counts are what really limit earning, not the 200.** At general rates they cap a member at
  **70 CP a day** (5×2 + 5×3 + 5×3 + 3×5 + 3×5), so the 200 binds only through
  the Clique ×5 (theoretical maximum 350). Lifting only the 200 would change
  almost nothing for most members. A real "uncapped" pilot also means
  observing the five post-action counts (decision D1).
* **Smallest implementation:** one migration with a boolean
  `aggregate_caps_enforced` on `sim.reward_settings`, switched and audited
  through the existing `ops.set_economy_setting` / `sim.economy_events`. Also
  in that migration: a `sim.award_core` that skips the observed checks when the
  boolean is false, three member read functions that return `null` limits in
  observe mode, and two founder read functions. The shadow cap is
  **derived on read** from `sim.points_ledger`, with no new table and no new
  tracking. None of these objects is defined by a held migration
  (20261223000000 to 20261227000000).
* **Financially, nothing can exceed the pool.** With the unified economy
  off (today), contribution CP is non-redeemable and never enters the pool, so
  uncapping has **no** simulated-money effect at all. With the economy on, the
  pool is fixed and each point's value goes down: in the illustrative model the
  top 10% go from 39% to 52% of the pool, and casual members lose about 43% of
  their simulated share.
* **The main abuse gap is volume farming across many creators** (for example,
  mass saves). Before, only the daily caps stopped it. The proposed answer is a
  derived abnormal-volume indicator (founder review, never automatic). The
  per-creator limit and the existing integrity flags cover rings.
* **Rules 1.1 states the limits in four places.** By its own section 11, a change
  to limits needs a new rule version, published before it takes effect.
  Recommendation: bundle this into **Rules 1.2** together with D11, in a single
  acceptance cycle, and adopt `gam2-v2` with values identical to gam2-v1.

## 2. Restriction inventory

Categories: **AGG** aggregate earning cap · **ELIG** contribution eligibility
rule · **RATE** abuse-prevention rate limit · **FIN** financial restriction ·
**INT** integrity safeguard.

| # | Restriction | Value (gam2-v1) | Purpose | Where enforced | Cat. | Impact on legitimate engagement | Pilot recommendation |
|---|---|---|---|---|---|---|---|
| 1 | Daily issuance cap (all tracked post actions; Toronto day; all-or-nothing: an award that would cross it is refused whole) | 200 CP | Limit total daily earning | `sim.award_core` 452–459 (`connection_rules.daily_issuance_cap`) | AGG | Binds only with Clique (general max is 70) | **Remove enforcement; shadow** |
| 2 | Per-action "rewarded a day" counts, post actions | save 5, comment 5, video 5, repost 3, verified share 3 | Limit earning per action type | 435–445 (`point_rules.daily_cap`), counts ledger rows only | AGG (in effect), see below | **High**: a 6th save or comment earns nothing; this is the dominant ceiling | **D1: shadow (recommended)** or keep |
| 3 | Per-creator daily cap | 100 CP from one creator | Concentration and collusion within a pair | 460–467 (`creator_daily_cap`) | INT (pair limit) | Low: binds only on a Clique creator (e.g. 5 Clique saves + 3 Clique comments + 1 Clique repost) | **D2: keep enforced (recommended)**; its exclusions are already recorded in `sim.unrewarded` |
| 4 | Referral daily counts | qualified referral 2 (economy on) / 5 legacy (economy off); own-audience 5 | Referral farming | 435–445 (not "tracked", outside the 200) | INT | Negligible (25-registration early access limit) | **Keep** |
| 5 | Legacy referral monthly budget | `monthly_redeemable_cap` 20,000 | Simulated budget for the reward-eligible referral (economy off) | 482–489 | FIN | None for CP | **Keep** |
| 6 | Like 10/day, original post 2/day | 0 CP rows | Inert (return at `points = 0`) | 408–410 | – | None | Keep as is (likes stay 0) |
| 7 | Rewards paused | `paused` | Global stop | 396 | FIN / ops | Total | **Keep**; must still win over observe mode |
| 8 | Policy acceptance | outstanding versions | No CP before the Rules are accepted | `sim.award` (20261231300000) | ELIG | Until accepted | Keep |
| 9 | Own content | `p_creator = p_member` | Self-dealing | 412 | ELIG | None | Keep |
| 10 | Once per source key; once per member, post and action | unique `source_key`; ledger check | Duplicates, undo and redo | 415, 429–433; per-member advisory lock 424 | ELIG | None | Keep |
| 11 | Share needs verification | click 0; verified by another member's engagement | Fake shares | 420; `sim.share_verification` 1058 | ELIG | Delay only | Keep |
| 12 | Meaningful comment, duplicate text | ≥ 20 chars (`social.meaningful_comment`); same text once in 7 days | Spam | 20261201 l.111; `capture_connection` 545–556 | ELIG | Low | Keep |
| 13 | Video completion | ≥ 90 % visible, ≥ 10 s, no more playback than elapsed time, once per video | Artificial playback | `app_video_session_report` 884, 950, 960 | ELIG / INT | Low | Keep |
| 14 | Clique multiplier gate | ×5 after 24 h continuous; ≤ 25 open Clique memberships; 120 Clique changes an hour | Multiplier gaming | 446–451; `clique_members_guard`, `rate_check` (20261120) | ELIG / RATE | Low | Keep |
| 15 | Action rate limits | comments 60/h; saves+unsaves 200/h; reposts+unreposts 60/h; posts 20/h; follows 120/h; opens 600/h | Block the action itself | `social.rate_check` (20261120 l.65), `social.content_rate_check` (20261202 l.84) | RATE | None in normal use | **Keep** (now the only volume brake) |
| 16 | Integrity holds | per award, founder | Suspicious activity | `app_founder_hold_award` 1454 (**economy awards only**) | INT | Held CP out of the pool and qualification | Keep |
| 17 | Integrity flags | reciprocal ≥5 each way, pair ≥50 % (≥50 CP), referral lockstep, repetitive content, artificial playback | Review prompts (founder runs the scan; no schedule) | `sim.integrity_scan` 1309 | INT | None | Keep; add a volume indicator (section 6) |
| 18 | Moderation reversal and restoration | `sim.reverse`; `restored:` rows | Removed content loses CP | 20261207 l.80 | INT | – | Keep |
| 19 | Qualification target, levels | 2,500; 6 levels | Display and review threshold | `connection_rules`, `connection_levels` | ELIG (threshold) | Reached faster | Keep (unchanged) |

**Are the per-action counts aggregate caps or rate limits?** In effect they are
**aggregate earning caps per action**. An abuse-prevention rate limit (row 15)
refuses the *action* over a short window. Row 2 never refuses anything: the
save stands and only the reward is withheld, with a calendar-day reset that
doesn't depend on behaviour. Rules 1.1 also presents them to members as earning
limits ("Rewarded a day"). They do slow down cheap-action farming, which is why
D1 offers the choice. The 100 per creator is formally an aggregate cap, but in
practice it is the main **pair-collusion** safeguard, so keeping it is
recommended.

**Clique and restored points.** The per-action check runs *before* the Clique
test: once refused, Clique isn't even evaluated. The 200 and 100 sums use the
multiplied points, so in Clique-heavy use those limits are reached five times
sooner. Uncapping leaves the multiplier itself unchanged. Restorations
(`restored:` keys) are written directly by moderation, never through
`sim.award`, and every cap sum excludes them. That rule holds in either mode,
and the shadow replay must exclude them too.

**Private messages:** no messaging exists (no table, RPC or client code). A
future one couldn't earn by accident, because `point_rules.action` is a CHECK
list and adding an action requires a migration.

## 3. How caps are configured, and the smallest reversible implementation

**Today:** the values are in versioned, append-only tables
(`sim.connection_rules.daily_issuance_cap`/`creator_daily_cap`,
`sim.point_rules.daily_cap`). Enforcement is unconditional code in
`sim.award_core`. There is no enforce/observe mode, and the values can't be
set to "none" (`daily_issuance_cap > 0`, not null). A new rule version with huge
values would avoid code changes, but it would destroy the shadow reference and
display "2,147,483,647 a day", so it isn't recommended.

**Proposed migration** (`2026123x_pilot_cap_observation`, the next free
version after M4; listed in `supabase/members-independent-migrations.txt`):

1. `alter table sim.reward_settings add column aggregate_caps_enforced boolean not null default true` (Production behaviour unchanged on apply).
2. Widen the `sim.economy_events.setting` check, and `create or replace ops.set_economy_setting` (same signature) to accept `'aggregate_caps_enforced'`. Switching is then the existing audited path:
   `select ops.set_economy_setting('founder', 'aggregate_caps_enforced', false, 'Pilot: caps observation-only (Rules 1.2)');` with actor, reason and time in `sim.economy_events` (append-only). Reinstatement uses the same call with `true`, prospectively. Nothing is deleted.
3. `create or replace sim.award_core`, an identical body except:
   * line 435: `... and (v_set.aggregate_caps_enforced or not v_tracked)` (referral counts stay enforced);
   * lines 452–459: the 200 check only `if v_set.aggregate_caps_enforced`;
   * lines 460–467 (per creator) unchanged, unless D2 says otherwise.
   The `paused` return at 396 stays first. Its comment ("unchanged") is updated.
4. Return `null` for observed limits from `app_connection_progress.daily_limit`,
   `app_points_schedule.daily_limit` and `app_boost_overview` (`daily_limit`,
   `left_today`, `daily_issuance`), while keeping `creator_daily_limit`. The
   client already hides limit text when these are null or 0 (section 7).
5. Two founder read functions (section 6). `app_founder_connection_overview` is not changed.
6. Optionally (D3), `gam2-v2`: `insert … select` from gam2-v1 (identical values, the caps kept as the shadow reference).

**Shadow recording: derived on read, no table.** In observe mode every award
is written as usual. "Would have been excluded" is recomputed by replaying
each member's Toronto day in ledger `id` order: the per-action count first,
then the 200, then the 100, exactly as in `sim.award_core`, with excluded rows
not adding to the running totals. Mode periods come from `sim.economy_events`.
An exact replay needs a sequential pass (a loop in the founder function; the
data is tiny). A window-function version, `row_number() > daily_cap` then a
running sum over 200, slightly overstates exclusions and is labelled as such.

## 4. Rule version and Rules document

Rules 1.1 text that states limits (`docs/policies/interim-1.0/REWARDS-RULES.md`):

* l.35, the table column **"Rewarded a day"** (5/5/5/3/3/2);
* l.46: "**Daily limits.** You can earn at most **200 points a day**, and at most **100 points a day** from one creator's content. After a limit, you can keep taking part; it just doesn't earn points that day. Limits reset each day (Toronto time)."
* l.119 (§11): "Changes to the point table, limits, levels or calculations get a new rule version, apply going forward only, and are published before they take effect."

Member-facing places: the score sheet (`connection.tsx` 249 "Points today, of
200", 259–271 limit notices, 90 `LIMIT_REACHED`); Boost (`boost.tsx` 203
"Counted up to N times a day", 209, 360 "x of y left", 397 "Daily limit
reached", 444/569 "left today", 465 "Up to 200 points a day", 523); the tour
(`tour.tsx` 138 and 190 "up to N a day"); the repost composer (`content.tsx` 374);
My Split (`split.tsx` 461, 515; `splitNarrative.tsx` 758 "within your daily
limits"); the copy register (docs/SP-UX-001.md).

**Recommendation:** §11 requires both a new version and publication. Adopt
**gam2-v2** (identical values, so every ledger row's `rule_version` shows
whether it was earned under the pilot terms). Publish it in **Rules 1.2**,
bundled with D11 in a **single** acceptance cycle. Rules 1.2 should say that
during the pilot the daily and per-action limits are observed rather than
applied, that the per-creator limit stays, and that limits may be reinstated
going forward with notice and without touching points already earned.
Caution: `sim.award` refuses every CP (`policies_not_accepted`) for a member
who hasn't accepted the required version. Publish and collect acceptance
**before** the pilot start, then switch.

## 5. Financial consequences

* **Economy off (today):** contribution CP is `redeemable = false`.
  `sim.outstanding()`/`sim.in_pool` contain only the approved legacy referral,
  so uncapping changes the score and levels but **no** simulated allocation.
* **Economy on:** all contribution CP is in the pool. The pool is fixed by
  `sim.open_pool_cents()` (20% of simulated content-ad revenue, minus
  settlements and corrections; 0 while ads are off, in which case nothing
  settles), and `app_founder_close_month` raises an error on overspend. So
  uncapping **cannot** increase what is paid out; it only moves shares around.

Illustrative model: 50 members, a $100 simulated pool, 30 days. 40 casual
members at 15 CP a day (never capped), 8 engaged members (70 capped / 140
uncapped), and 2 Clique-heavy members (200 capped / 500 uncapped).

| | Points in pool | Value per point | Casual member | Engaged | Heavy | Top 10% share | Gini |
|---|---|---|---|---|---|---|---|
| Capped | 46,800 | 0.214¢ | $0.96 | $4.48 | $12.82 | 39.1% | 0.44 |
| Uncapped | 81,600 | 0.123¢ | $0.55 | $5.14 | $18.38 | 52.2% | 0.62 |

What stays within budget: the fixed pool and reconciliation in the month
close; integrity holds (economy awards only) that remove CP from the pool; the
per-creator limit; and founder review before any qualification. **There is no
per-member financial ceiling** today: the only FIN limit is the legacy
referral budget, and no ceiling is proposed for the pilot. If concentration
crosses a reinstatement trigger (D6), restore enforcement prospectively rather
than adding a settlement ceiling, which would be a financial change.
Qualification comes sooner (2,500 at 140 a day is 18 days, against 36 at 70),
so the founder's review load goes up.

## 6. Abuse risk and pilot intelligence

**Remaining safeguards:** rows 7–18 above. Holds work only with the economy on;
with it off, inflation affects only the score and levels, which have no
financial effect. Early access is invitation-only (25 registrations), which
limits multiple accounts.
**Gaps that only the daily caps covered:** (a) **volume farming across many
creators**, e.g. 200 saves an hour (400 CP an hour) or 60 short-but-valid
comments an hour from many authors; (b) a **ring** of k accounts can earn up to
100 × (k−1) CP a day each, rings being caught only by the reciprocal and pair
flags, which run only when the founder triggers the scan. Proposed fix (not a
cap): a derived **abnormal-volume indicator**: member-days above the cohort's
p99, or more than 3× the shadow cap, or more than 60 awards in an hour.
Optionally (D5), a new `integrity_flags` kind `volume_anomaly` written by
`sim.integrity_scan`. Either way it is for review only.

**Founder functions in the same migration:** `app_founder_pilot_caps(p_from, p_to)`
and `app_founder_pilot_engagement(p_from, p_to)`, defaulting to
`ops.pilot_baseline.starts_at`, testers excluded, aggregates (usernames only in
the exceedance list, as `app_founder_integrity_flags` already does).

| Founder metric | Source | Status |
|---|---|---|
| Daily / weekly CP per member; median, mean | ledger by member and Toronto day or week; `percentile_cont` | Derivable (only the average exists today) |
| CP per session | No session concept. Estimate sessions as runs of `analytics.events` per actor separated by gaps ≥ 30 min | Derivable, **labelled estimate** |
| Contribution frequency and distribution by type | ledger by action; overview `actions` | Partly exists; derivable |
| Shadow exceedance: who, how much, which caps, which types | Replay (section 3) | Derivable |
| Engagement after crossing | ledger + `analytics.events` after the shadow crossing time, against before. Baseline: gam2-v1 period `sim.unrewarded` limit rows | Derivable |
| Points vs retention | CP quartile in week *n* against active (events or `ops.connections`) in week *n+1* | Derivable, **correlation only** |
| Creator distribution | ledger by `creator_id`; `top_creator_share_pct` exists | Derivable |
| Concentration (Gini, top-10%) | ledger per member; only the top-1 share exists | Derivable |
| Abnormal patterns | `sim.integrity_flags` + the volume indicator | Exists + derivable |
| Pool dilution, effect on allocation | overview `pool.points_per_dollar`; counterfactual pool / (points − shadow-excluded), per-member share capped against uncapped | Derivable |

Nothing needs a tracking table.

## 7. UX-41 integration

* When the server returns null limits (observe mode), the client already hides
  "Points today, of 200", the at-limit notices, "x of y left today", "Counted up
  to N a day" and the tour's "up to N a day" (`> 0`/`!== null` guards). Static
  copy to edit: `boost.tsx` 523, `content.tsx` 374, `split.tsx` 461/515,
  `splitNarrative.tsx` 758. `LIMIT_REACHED` becomes "today's limit for this
  creator" if D2 keeps the per-creator limit.
* Keep the per-action eligibility explanations (20 characters, once per post,
  own content, 90% video, a share needs engagement, Clique after 24 h).
* The UX-41 states don't change: confirmed (score), pending review (not in
  score), held (in score, not qualifying or pool), and "Simulated" on any
  value. Never show a CP value in money terms per member.

## 8. Decisions, risks, acceptance

**Decisions.** D1 which caps to observe: (a) the 200 + the five post-action
counts *(recommended)*, (b) the 200 only (little effect), (c) also the
per-creator limit. D2 keep the 100 per creator enforced *(recommended)*. D3
gam2-v2 *(recommended)* or stay on gam2-v1. D4 Rules 1.2 bundled with D11, one
required-acceptance cycle before the pilot start. D5 the volume indicator
derived on read only, or also a flag kind. D6 reinstatement triggers (e.g. top
10% > 60% of pool points, or volume flags confirmed). D7 whether the unified
economy is on during the pilot: if off, uncapping has no financial effect.

**Risks.** Dilution for casual members (economy on); farming across many
creators; a higher qualification review load; members missing the Rules 1.2
acceptance earn nothing; and reinstating mid-pilot could be read as a
take-back. Mitigation for the last: prospective only, with notice.

| Founder criterion (Dec 1 wording) | Staging check (`kpudeppgokpjhvaqrprn` only) |
|---|---|
| 1. Legitimate contributions continue earning points beyond the previous aggregate cap | Observe mode: a 6th save and 250+ CP in one day (Clique) are all recorded in the ledger; no new `daily_limit` / `daily_issuance_limit` rows |
| 2. The member receives immediate and accurate points feedback | Each of those awards shows "+X CP" equal to its ledger row; score, bar, My Split and Boost agree without refresh; no "left today" text |
| 3. Duplicate and fraudulent contributions remain ineligible | Own post, a repeated save, a short comment, the same text twice, a skipped video, a share click: no award; a 101st CP from one creator gives `creator_daily_limit`; 201 saves in an hour gives `rate_limited`; referral count 2 still refuses a 3rd; Clique +2 before 24 h, +10 after |
| 4. Shadow cap measurements are accurate | `app_founder_pilot_caps` reports the exact CP a scripted day would have excluded, matching a manual replay in the award function's order |
| 5. Financially eligible points remain correctly distinguished | Held and under-review CP excluded from qualification and the pool; Connection Score vs eligible points shown separately as today |
| 6. Simulated reward pools remain within approved budgets | Economy on, simulated revenue, `app_founder_close_month`: allocation never exceeds the pool and reconciles |
| 7. Existing cap enforcement can be restored prospectively through authorized configuration | `ops.set_economy_setting(... 'aggregate_caps_enforced', true, reason)`: the next 6th save is refused; earlier awards unchanged; `sim.economy_events` rows with actor and reason |
| 8. Production rewards-paused mode remains effective | `app_founder_set_rewards(true)` in observe mode: no ledger rows, no CP shown |