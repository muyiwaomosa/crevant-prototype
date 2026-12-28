# SP-PRODUCT-005I revised: Connection Points engine (Staging)

Founder instruction SP-PRODUCT-005I revision, Dec 18, 2026: "one qualified connection, one base point per
participant, with greater rewards for deeper relationships". The economic analysis's recommendations
(`SP005I-REVISED-ECONOMY-ANALYSIS.md`, decisions D3 to D15) were adopted by the founder the same day. They are
implemented as **founder-adopted Staging defaults, Dec 18, 2026; Production economic activation is a separate
founder gate.**

Status: **built on Staging, switch off.** The migration is `20270130000000_sp005_revised_engine.sql`. It is held
from member Production until a separate release approval. It supersedes 20270129300000's 4 / 6 / 8 / 10 / 15 CP
weekly progression, its `creator_share` 1.000 and the CA$3 per 1,000 CP valuation (`LIVE-ENGINE-DESIGN.md` is
kept for the superseded engine). The migration adds no payment, redemption, settlement, valuation shown to
members, email or Production change.

## 1. Gating

| `live_points` | `sim.loyalty_cp_settings.engine` | What runs |
|---|---|---|
| off (as created) | any | Exactly the engine in force: loyalty-eb2-a with reading-v3. The viewer gets 4 CP plus Boost and Boost Plus, a referral gets 10, and creators get nothing. Balances and histories print exactly as before. |
| on | `revised` (default) | The rules below, inside the same award path (`sim.loyalty_award`), with every existing safeguard. |
| on | `weekly_superseded` | 20270129300000's engine, kept for comparison and its tests. |

Switching off again resumes EB2 from the next award. Earlier awards and ledger rows never change. Every value below
is configurable, by the founder only, through `ops.set_loyalty_cp_settings(jsonb)`. Each change is recorded in
`sim.loyalty_cp_setting_events` with a new version, and each award records the version it used.

## 2. Representation: exact thousandths

Ledger points (`sim.loyalty_ledger.points`) and award points (`sim.loyalty_awards.base_points`) change from integer
to `numeric`. A check enforces at most three decimals (`loyalty_ledger_points_exact`), and values are never rounded
on the way in. The engine computes in integer thousandths (milli-CP, `bigint`). Existing integers are stored as the
same exact numbers, and whole numbers still print without decimals (`trim_scale`).

Every multiplier in the table times 1 CP is exact in thousandths, and so is each reaction half: 3.75 splits into
1.875 + 1.875, which is tested. For an odd thousandth, the original creator gets floor(half) and the reaction author
gets the rest. The analysis used eighths, which are also exact for these multipliers. Floating point is used nowhere.

## 3. Base award and eligibility

One qualified engagement earns `base_points` (1 CP) times the pair's multiplier for the viewer. It earns the same
amount for the creator side. No Boost or weekly level applies, and nothing stacks. Referrals earn exactly 10 CP once
per qualified referral (the existing legacy ledger guard). Referral points are never multiplied and have no
milestone. Reposts, likes, saves and scrolling earn 0.

**Eligibility is not expanded (D13).** Only these earn:

| Engagement | Earns? |
|---|---|
| A qualified view of a post by a creator in the viewer's own Clique | Yes, both sides |
| A qualified view of a reaction whose author is in the viewer's Clique | Yes. The creator side is split as in section 6. |
| A view of a creator outside the viewer's Clique (Discover, a shared link, a profile visit) | No |
| A view of the viewer's own post | No (self-reward) |
| A repeat view of the same post by the same viewer | No (duplicate) |

Before the member promise "earn points when people meaningfully engage with it" is published, the founder must
decide whether engagement from outside the Clique should earn.

## 4. Relationship progression

| Relationship | Active months | Multiplier |
|---|---:|---:|
| New connection | 1 | 1x |
| Growing | 2 to 3 | 1.5x |
| Connected | 4 to 7 | 2x |
| Loyal | 8 to 11 | 2.5x |
| Deep connection | 12+ | 3.75x |

`active_months` = credited periods + 1. The period in progress counts as the next month, so a new relationship
starts at 1x at once.

- **Periods (D3).** Periods are rolling 30-day windows (`period_days`) from the pair's first counted engagement, and
  they are never re-anchored. Calendar months are available as `period_basis = 'calendar_month'`. Rolling periods
  are used because calendar boundaries let a pair cluster engagement around month ends (the analysis found 1.5%
  less CP than calendar months overall). They also make every relationship's months the same length.
- **Active period.** A period is active if it has qualified engagement on at least `active_day_minimum` (3) distinct
  days in `America/Toronto`.
- **Adaptive rule for infrequent posters (D3).** When `adaptive_infrequent` is on (the default), a period is also
  active if the creator published on 1 or 2 distinct days in it and the viewer engaged on at least that many
  days. A creator who posts once a month therefore does not keep their audience at 1x.
- **Pair-keyed history and cooldown (D4).** History belongs to the viewer and creator pair, not to the Clique
  membership. Removal pauses it, and rejoining resumes the same anchor and credits. Engagement in the first
  `rejoin_cooldown_days` (14) after a re-add that follows a removal never counts toward an active month. Removing
  and rejoining therefore gains nothing.
- **Pause, not reset (D5).** Inactive periods credit nothing and erase nothing. After 12 inactive periods, the
  later option of resuming one tier lower is not implemented.
- **Existing history (D14).** Active months are recomputed from the existing award history with the same rule
  (counted awards are issued or held, never rejected or reversed, from `history_since`, which defaults to all).
  The recomputed months set future multipliers only. **Earlier awards are never multiplied.**

## 5. Reaction multiplier (D6)

On a reaction, **the viewer's relationship with the reaction author** sets the multiplier for the whole engagement.
One multiplier per engagement keeps the viewer side exactly equal to the creator side, which makes the 50/50 split
exact.

## 6. Reaction attribution

Attribution is decided at each award from the original's state at that time (`sim.loyalty_live_attribution`).
Earlier awards never change.

| Original's state | Original creator / reaction author |
|---|---|
| active | 50 / 50 |
| voluntarily deleted | 0 / 100 |
| account deleted | 0 / 100 |
| removed by moderation | 50 withheld (recorded, paid to nobody) / 50 |
| moderation removal reversed | 50 / 50, for later awards only |

Ledger components and earning sources are `supporter`, `creator`, `reaction_author_share` and
`reaction_original_share`. They share one ledger, one balance and one transaction history with the earlier
components and referrals.

## 7. Issuance controls, counted in qualified engagements (D10)

Every count is of revised awards made in a Toronto day, issued or held. Counting engagements rather than CP means
maturing multipliers never trip a limit. A null value turns a control off.

| Control | Kind | Default | Effect |
|---|---|---:|---|
| `ceiling_viewer_daily` | Emergency ceiling | 150 | The award is refused (`not_awarded`, `emergency_limit`, `integrity.issuance.ceiling = viewer_daily`) |
| `ceiling_pair_daily` | Emergency ceiling | 50 | The same, `pair_daily` |
| `ceiling_platform_multiple` / `_floor` | Emergency ceiling | 3x the trailing 28-day daily average, at least 1,000 | The same, `platform_daily` |
| `review_viewer_daily` | Review alert | 40 | One row in `sim.loyalty_cp_alerts` per day. Nothing is held. |
| `review_pair_daily` | Review alert | 12 | The same |
| `review_creator_multiple` / `_floor` | Review alert | 3x the creator's own trailing 28-day average, at least 20 | The same. The engagements a creator receives have no ceiling. |

The floors (1,000 for the platform and 20 for a creator) are implementation choices. They keep a quiet start from
tripping a multiple of a near-zero average, so they are listed as open decisions. Ceilings are emergency brakes,
not fraud detection.

## 8. Fraud rules

**View ring rule.** 20270129300000's `sim.loyalty_live_ring` is kept unchanged and also applies under the revised
engine. It holds an award for the founder's review.

**Closed cluster rule (D9, analysis section 8.2).** It is on by default (`cluster_enabled`). For each award, it
evaluates the viewer and the creator over the stored revised awards in the last `cluster_lookback_days` (14):

1. The account must have given at least `cluster_min_engagements` (20) qualified engagements.
2. Its partners are the creators it engaged with who engaged back with its posts at least `cluster_min_return`
   (3) times.
3. Reciprocal share = engagements to partners / all of its engagements. This must be at least 0.6.
4. Closure = of all engagements received by the account and its partners, the share from inside that group. This
   must be at least 0.6.

If all of these hold, the account gets a flag in `sim.loyalty_cp_cluster_flags` with the evidence. While the flag
is open, every further award the account takes part in, on both sides, is held (`closed_cluster`). These holds never
release on their due date (`sim.loyalty_expire_holds` skips them). Only the founder clears a flag, with a reason
(`ops.clear_loyalty_cp_cluster_flag`). A cleared account is not flagged again within the lookback window. The held
awards then go through the existing founder release or decline. **A false positive goes to the founder queue and is
never reversed automatically.** Confirmed fraud is reversed by the founder through the existing linked reversal,
which moves both sides together. These cases are tested: a five-account mutual group (flagged), a three-account
group that also views an outside creator (flagged, and the outside creator is not), and a genuine friend group of
eight accounts with outside engagement (not flagged).

What the rule does not catch:

- a pure directed loop with no back-engagement;
- groups that send at least 40% of their engagement outside, or draw at least 40% from outside;
- one-sided secondary accounts (about 1,800 CP each over 24 months in the analysis).

These need identity measures and the pair concentration signal.

## 9. Qualification (D7, D8)

One framework applies to creators and supporters: `qualification_threshold` 500 CP, provisional. It is measured
over the **whole membership** by default (`qualify_within_window_only = false`). The member's own first 60 days
(`qualification_window_days`) are reported alongside. The other checks are unchanged: 30 days of account age, 8
active days in 30, verification, accepted policies, good standing and integrity. The 60-day figure is in
`app_my_qualification.window` and in the founder risk report.

## 10. Founder-only tools (owner, SQL editor)

| Function | Purpose |
|---|---|
| `sim.loyalty_cp_reconcile()` | Shadow recomputation of every revised award from the settings, history and attribution, independent of the award path, including the adaptive rule. Returns `{ok, first_differences}`. |
| `sim.loyalty_cp_risk_report(p_days)` | Holds by kind (view ring, closed cluster and the earlier kinds) with released, declined, reversed and open; the false positive rate (released over decided), genuine members apart; the open queue with evidence; cluster flags; review alerts; emergency ceiling refusals by ceiling |
| `sim.loyalty_cp_category_totals()`, `sim.loyalty_cp_leaderboard_totals()` | Creator, supporter and overall totals for Top Creators, Top Supporters and Overall |
| `sim.loyalty_cp_pool_simulation(...)` | Research only: CA$3 per 1,000 qualified engagements, split 50/50 |

### Leaderboard categories (explicit, fail closed)

Every source key maps to exactly one category through one owner-only function,
`sim.loyalty_cp_source_category(text)`. Source keys are the ledger's `earning_source`, the split journey's source keys
and the Champions counted categories.

| Category | Sources | Boards |
|---|---|---|
| supporter | `view`, `clique`, `clique_views`, `progression`, `boost`, `supporter` | Top Supporters and Overall |
| creator | `creator_share`, `reaction_share`, `creator_views`, `reaction_attribution`, `creator`, `reaction_author_share`, `reaction_original_share` | Top Creators and Overall |
| other | `feedback_recognition`, `legacy` | Overall only |
| excluded | `qualified_referral`, `own_audience_referral`, `referral` | **no board**, Overall included (founder decision Dec 18, 2026). They still count in the member's own balance, history and qualification. |
| none | anything else | **counted nowhere**, in no category and no total |

- `sim.champions_counted_entries` previously sent every loyalty component other than `base` to `boost`. It now names
  each component explicitly and drops an unknown component.
- Its amounts are exact. `sim.champions_refresh` keeps Champions totals as whole CP, rounded down at each member's
  period total and never per entry; a total below 1 CP gives no row. While every entry is a whole number, this is
  identical to before.
- Check 135 reads the values the generated `earning_source` column can produce, the Champions categories and the
  split journey keys from the live schema. It fails if any of them has no category, or if a ledger row's category
  disagrees with its component.
- Test 9996 checks every key and an unknown key. It proves that a confirmed referral award changes no board total while
  it still reaches the member's balance and history. It also checks Champions entries and totals with fractional
  amounts.
- `sim.champions_counted_entries` keeps its result type and still returns referral rows, so every earlier source is
  unchanged. The Champions boards drop them through 20270130100000 (leaderboard workstream). That migration renames
  this function to `sim.champions_counted_entries_all` and filters the excluded sources using
  `sim.champions_source_categories`, which holds the same map as data. Until that migration is applied, Champions
  Overall still counts referrals as before.

## 11. Member views (behind `split_journey`)

- `app_my_connections()` returns the member's own relationships: tier, multiplier, active months, the current
  period and the next tier.
- `app_my_qualification()` returns progress toward the provisional 500 CP and the 60-day figure.
- `app_my_points_by_source()` adds `supporter`, `creator`, `reaction_author_share` and `reaction_original_share`.

**No member view returns a monetary value** (`redeemable: false`, `valuation: 'none'`).

## 12. Money side: simulation only

The following are **not implemented**:

- two sub-pools per settlement;
- the CA$3 per 1,000 engagements ceiling, with no carry forward;
- referrals funded from the supporter sub-pool;
- replacing the creator and fan advertising lines.

They exist only in the founder's simulation. There is no settlement, redemption, payout or valuation, and nothing in
this migration spends anything.

## 13. Open founder decisions

1. Engagement outside the Clique (D13), before the member promise is published.
2. Whether a long inactivity should resume one tier lower (D5, review after 6 months of data).
3. The ceiling floors (platform 1,000, creator review 20) and the review queue's target time.
4. The final qualification threshold (500 CP is provisional).
5. Every money-side decision (D1, D2, D11, D12). These stay simulation only.
6. Production economic activation, a separate founder gate. `live_points` stays off.

## 14. Known limits

- Champions stores one overall total per member. The per-category board (Top Creators and Top Supporters) is the
  leaderboard workstream's change. It should read `sim.loyalty_cp_source_category`, or an equivalent table seeded
  from it, so the two never disagree.
- The cluster and issuance checks run per award over 14 and 28 days of stored awards. This is fine at pilot scale.
  At larger scale it needs a daily batch or summary tables.
- `app_my_connections.period.days_needed` reports the 3-day rule. It does not lower the figure when the adaptive
  rule would credit the period with fewer days.

Rollback: `scripts/db/staging-rollback-sp005-revised-engine.sql`, tested by
`scripts/db/rollback-sp005-revised-engine-test.sh`. The rollback refuses once the revised engine has recorded
anything.
