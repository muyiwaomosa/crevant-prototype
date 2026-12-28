# SP-PRODUCT-005D: Overall, Top Creators, Top Supporters, Rising Members and My Clique (implemented on Staging, held)

Status: **structure approved by the founder (Dec 18, 2026); implemented for Staging by
`supabase/migrations/20270130100000_sp005_leaderboard_categories.sql` (held from member Production; no switch changed)
and `src/app/champions.tsx`.** No Production activation is authorized. The open questions in §7 remain open; where the
build had to choose, it took the recommended (more private) option and says so. Related: `LEADERBOARD-PRIVACY-ASSESSMENT.md`
§12 (the privacy decisions, `20270129550000`), `LIVE-ENGINE-DESIGN.md` (`20270129300000`) and the revised SP-005I economy
(`20270130000000`, built separately on `claude/sp005-revised-engine`).

## 0. Founder decisions recorded here (Dec 18, 2026)

| Decision | Implementation |
|---|---|
| Five views: Overall, Top Creators, Top Supporters, Rising Members, My Clique, with the Dec 18 safeguards in each and one opt-in. | `public.app_champions_category(p_period, p_category default 'overall')` and `sim.champions_category_board`; the segmented control in `champions.tsx`. |
| **Referral points are excluded from every leaderboard board** (Overall, Top Creators, Top Supporters, Rising, My Clique, and the older Weekly, Monthly and All-time board). The draft privacy notice promises individual referral activity is never shown, and a visible 10 CP step could reveal a referral. | `qualified_referral`, `own_audience_referral` and the revised engine's `referral` are `excluded` in `sim.champions_source_categories`; `sim.champions_counted_entries` now leaves out excluded sources, so **Overall changes**: approved referral points stop counting at the next refresh (they still count in the member's own balance and history). Tested: a new referral award changes no total, position, movement or rising mark (`9991`). |

## Implemented (20270130100000)

* **Source categories as data, fail closed.** `sim.champions_source_categories (earning_source, category in supporter,
  creator, overall, excluded)`, owner-only, changed only by `ops.set_champions_source_category(actor, source, category,
  reason)` (SQL Editor; null unmaps) with the append-only history `sim.champions_source_category_events`. Seeded:
  `view`, `supporter` -> supporter; `creator_share`, `reaction_share`, `creator`, `reaction_original_share`,
  `reaction_author_share` -> creator; `feedback_recognition`, `legacy` -> Overall only (F1); `qualified_referral`,
  `own_audience_referral`, `referral` -> excluded (founder decision). An unmapped source counts on no category board,
  and in Overall exactly as before. Check 130 fails while confirmed loyalty points carry an unmapped earning source and,
  once the revised engine is merged, while its own `sim.loyalty_cp_source_category` disagrees with this table.
* **Overall.** The refresh and the Overall board are not changed. `sim.champions_counted_entries` (whatever migration
  last wrote it) is renamed `sim.champions_counted_entries_all`, unchanged, and the new `sim.champions_counted_entries`
  returns its rows (same result type) without the excluded sources. Apart from referral points, Overall is unchanged:
  `app_champions_category(p, 'overall')` answers exactly `app_champions_period(p)` (tested for every view and caller).
* **Category totals.** `sim.champions_category_totals` and `sim.champions_category_previous_totals` (category, period,
  member, whole CP rounded down at each member's total), recomputed by statement triggers whenever the refresh writes the
  Overall totals and previous totals, from the same ledgers, launch date, exclusions and weekly holds (a held week is
  held in every category until released, F4). The refresh body is not touched, so a later engine's refresh keeps working.
* **The board.** `sim.champions_category_board(uid, period, category)`: Overall delegates to
  `sim.champions_period_board(uid, period)`; Top Creators and Top Supporters (Weekly, Monthly, All-time) apply every Dec 18
  safeguard identically (exact approved privacy version for the caller and every row, opt-in, live access, exclusions,
  18+, blocks both ways, positions within the category from the exact points, others rounded to the nearest 10 half up,
  own exact, movement from stored previous category points, rising within the category only with at least 10 visible
  (F5), no all-time movement, the same output shape, no-store). Top Creators is empty below 5 other visible members (F3).
  My Clique ranks on Overall only (F2; a category with clique is refused).
* **Client.** `api.championsCategory(period, category)` (null when the function is missing or off; registered in
  `config/rpc-ahead-of-production.json`); a three-way segmented control (tabs with icons, arrow keys, tabpanel) above the
  period tabs, shown only once the period board answered; Overall reads `app_champions_period` exactly as before; My Clique
  is offered under Overall only; per-category own-card text and empty states; "How rankings work" says referral points
  count on no board and that one choice covers every board. Design_v2 classic tokens only (light and dark).
* **Tests.** `supabase/tests/130_sp005_leaderboard_categories.sql` (catalog), `supabase/tests-local/9991_sp005_leaderboard_categories.sql`
  (behaviour), `src/app/championsCategories.test.tsx`, `src/app/api.sp005leaderboardCategories.test.ts`; rollback
  `scripts/db/staging-rollback-sp005-leaderboard-categories.sql` (tested by `scripts/db/rollback-sp005-leaderboard-categories-test.sh`).
  Check and local test numbers are provisional (renumbered at merge).
* **Still to do before any release:** the privacy notice must describe the categories (§6); actual mobile screenshots of
  each category, light and dark; the founder's answers to §7.

The sections below are the original plan, kept for the record; where the build differs, the section above wins
(categories `supporter`, `creator`, `overall`, `excluded` instead of `other`; separate category tables instead of a
category column on the Overall totals; referral points excluded from Overall).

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

* F1. Feedback recognition and points under earlier rules (`legacy`): Overall only (built), or also a category board?
  Referral points: **decided by the founder (Dec 18, 2026): on no board at all**, including Overall.
* F2. My Clique ranks on Overall points (recommended; built), or the member on supporter points and the creators on creator
  points?
* F3. A minimum of 5 other visible members for Top Creators (recommended; built), like My Clique? Also for Top Supporters?
* F4. The weekly fraud hold on the overall week, holding it in every category (recommended; built), or per category?
* F5. Rising within the selected category (recommended; built), or only on Overall?
* F6. Should the segmented control hide Top Creators until creator-side points are live (§5)? Built: all three are
  offered once the period board answers, each with its own empty state.
