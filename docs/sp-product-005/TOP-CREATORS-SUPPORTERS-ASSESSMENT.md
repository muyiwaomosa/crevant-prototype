# SP-PRODUCT-005D: Overall, Top Creators, Top Supporters, Rising Members and My Clique (implementation plan)

Status: **structure approved by the founder (Dec 18, 2026); this is the implementation plan. Not built yet.** The
founder approved five leaderboard views: **Overall** (combined eligible points), **Top Creators** (creator-side
sources), **Top Supporters** (supporter sources), **Rising Members** and **My Clique**, with the same privacy
safeguards, opt-in, minimum group sizes and exclusions as the Dec 18 privacy decisions. Docs only: no code, migration
or test is changed by this document. Related: `LEADERBOARD-PRIVACY-ASSESSMENT.md` §12 (the privacy decisions,
implemented by `20270129550000`), `LIVE-ENGINE-DESIGN.md` (`20270129300000`) and the revised SP-005I economy
(1 CP base per qualified engagement for viewer and creator, 50/50 creator and supporter allocation, monthly relationship
multipliers, exact fixed-precision accounting).

**Why it is not in `20270129550000`.** The privacy gate, rounding, wording and empty state are done there and stay
independent. The categories need a category on the stored totals and a change to the nightly refresh and the counted
entries (all owned by earlier migrations), and the revised engine is about to change the earning sources and the
points' precision. Building categories now would delay the privacy work and would hard-code today's sources. They
follow in their own held migration, after the revised engine's earning sources are settled.

## 1. The views

| View | Ranked by | Notes |
|---|---|---|
| **Overall** | Combined eligible points (supporter + creator + other eligible) | The board shown today, with creator-side points once they are live. |
| **Top Creators** | Creator-side eligible points only | Offered only once creator-side points exist (the live engine on). |
| **Top Supporters** | Supporter eligible points only | |
| **Rising Members** | Places gained, as today (at least 3, at most 3 names, only with at least 10 visible members) | Computed within whichever category is selected (recommended), so rising supporters are not hidden behind creators. |
| **My Clique** | The member and the opted-in creators in their own Clique only (Dec 18) | Ranked on Overall points (see §6, F2). |

Nobody chooses a permanent role: a member with both kinds of points appears in Top Creators and Top Supporters, each
on that category's points, and in Overall on the combined total.

## 2. What the code does today (confirmed)

* `sim.champions_totals` and `sim.champions_previous_totals` hold one `bigint` number per member and period (no
  category). `sim.champions_refresh` writes them from `sim.champions_counted_entries`.
* `sim.champions_counted_entries` counts every positive confirmed `sim.loyalty_ledger` row, labelling `base` as
  `clique` and **every other component as `boost`**, plus approved current-rule referrals and issued feedback
  recognition. Since `20270129300000` the ledger has `creator_share` and `reaction_share` rows (only while
  `live_points` is on), so once creator-side points are live they enter today's single board **labelled `boost`**,
  and the "How rankings work" text (Clique, Boost, referral and recognition points) would be wrong. The category
  migration fixes this; until then `live_points` and `champions_periods` should not both be on (founder gate).
* `sim.loyalty_ledger.earning_source` (generated from the component: `view`, `creator_share`, `reaction_share`) and
  `app_my_points_by_source` (sides `audience`, `creator`, `other`) already classify a member's own points.
* `20270129550000` rounds other members' points with `round(points / 10.0) * 10` from the exact amount, so it stays
  correct if totals become fixed precision (`numeric`); positions use the exact amount.

## 3. Classifying sources without hard-coding today's engine

The revised engine will add or rename sources (relationship multipliers, reaction splits, withheld shares). The
category must come from **data, not a CASE over today's component names**:

* New owner-only table `sim.champions_source_categories (earning_source text primary key, category text check
  (category in ('supporter', 'creator', 'other')), counted boolean, set_by, set_at, reason)`, changed only through an
  owner-only setter with its own append-only history (the same pattern as `ops.set_champions_privacy_versions`).
* Seeded for today's sources: `view` -> supporter; `creator_share` -> creator; `reaction_share` -> creator;
  legacy-ledger `qualified_referral` and `own_audience_referral` -> other (Overall only; F1); `feedback_recognition`
  -> other (Overall only; F1).
* **Fail closed:** a ledger row whose `earning_source` has no row in the table counts in **no** view, and the staging
  check (like `129`) fails while any confirmed points carry an unclassified source, so a new engine source cannot
  silently enter or leave a ranking. The revised engine's migration then adds its sources to the table explicitly.
* The legacy ledger keeps its own action-to-category mapping in the same table (keyed by action name).

## 4. Server plan (one held migration, Staging only)

1. `sim.champions_totals` and `sim.champions_previous_totals`: add `category text not null default 'overall' check
   (category in ('overall', 'supporter', 'creator'))` to the primary key (existing rows become `overall`); change
   `points` to `numeric(20, 4)` (or the precision the revised engine fixes), still `check (points > 0)`.
2. `sim.champions_counted_entries`: return `earning_source` (or legacy action) and the category from §3, the amount
   exact; drop the `clique`/`boost` labels.
3. `sim.champions_refresh`: write `overall`, `supporter` and `creator` totals for the week, month and all-time, and the
   previous week and month (while `champions_periods` is on), from the same counted entries. The weekly fraud hold
   stays on the member's overall week and holds that week in every category (simpler and stricter than per-category
   holds; F4).
4. Board: `sim.champions_period_board(p_uid, p_period, p_category)` (and `sim.champions_board` for the fallback), the
   same function as today with a `t.category = p_category` filter. **Every Dec 18 safeguard unchanged and applied in
   every category:** the exact approved privacy version for the caller and every row, opt-in, active access,
   exclusions (founder, tester, sample, team, restricted, held), 18+, blocks both ways, positions over the visible
   members from the exact points, other members rounded to the nearest 10 from the exact amount and the caller exact,
   My Clique option A with at least 5 others, rising only with at least 10 visible, no all-time movement, no-store.
   Recommended extra: Top Creators returns no rows below 5 other visible members, so a tiny list cannot expose one
   creator's audience size (F3).
5. Member function: `public.app_champions_category(p_period text, p_category text)` (new, `authenticated` only),
   keeping `app_champions_period(p_period)` as Overall so an older client keeps working;
   `config/rpc-ahead-of-production.json` entry with its fallback (missing: the page shows Overall only).
6. Tests: a `tests-local` file in the style of 995 and 999 for each category (classification, fail-closed unknown
   source, creator and supporter totals separate, both appearing for a dual member, every safeguard per category,
   fixed-precision rounding such as 1234.5 -> 1230 and 1235.0 -> 1240 with ranks by exact amounts); a staging-safe
   check; the rollback script and its test; registrations as for `20270129550000`.

Estimated size: about twice `20270129550000`; 1 to 2 days of build and test on Staging once the revised engine's
sources are fixed. Data: at most three rows per member per period instead of one; negligible at pilot scale.

## 5. Interface plan

Keep it visual, motivational and uncluttered (Cobalt Signature tokens, light and dark):

* A small segmented control above the period tabs: **Overall | Supporters | Creators**. Overall is the default.
  Creators appears only once creator-side points exist (no empty tab before).
* The period tabs stay: Weekly, Monthly, All-time, My Clique. My Clique is offered under Overall only (F2).
* The member's own card names the category ("#12 of supporters this week · 1,237 CP"). A member with no points in
  the selected category sees a friendly line instead of an empty card ("Post and earn when members in their Clique
  view your posts", or "Support creators in your Clique to climb").
* Rising stays one highlighted strip, within the selected category.
* Approximate points ("≈ 1,230 CP", "Under 10 CP"), the opt-in switch and the empty states stay exactly as built for
  Dec 18; one opt-in covers every category.
* Actual mobile screenshots (light and dark) of each category before visual acceptance.

## 6. Privacy

No new data is collected. Showing creator-side and supporter totals separately is a **new disclosure** (it shows
more precisely how much a member's posts are viewed and how much they view), so the privacy notice version the
founder approves for the leaderboard (`ops.champions_privacy_versions`) must describe the categories. Recommended:
fold this into the same upcoming notice as the Dec 18 disclosures, so a single approved version covers everything.

## 7. Questions still open (implementation details, not the approved structure)

* F1. Referrals and feedback recognition: count in Overall only (recommended), or referrals also in Top Supporters?
* F2. My Clique ranks on Overall points (recommended), or the member on supporter points and the creators on creator
  points?
* F3. A minimum of 5 other visible members for Top Creators (recommended), like My Clique?
* F4. The weekly fraud hold on the overall week, holding it in every category (recommended), or per category?
* F5. Rising within the selected category (recommended), or only on Overall?
