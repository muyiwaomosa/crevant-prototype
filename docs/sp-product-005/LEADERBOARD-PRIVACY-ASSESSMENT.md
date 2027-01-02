# SP-PRODUCT-005D: Champions leaderboard privacy assessment

Status: **the founder decided the open questions on Dec 18, 2026 (§12); implemented on Staging by
`20270129550000_sp005_leaderboard_decisions.sql`, held from member Production. No privacy notice version is approved
for the leaderboard yet, so every view is empty until the founder records one (§12).** The original assessment
follows, as written for founder review. It covers the 005D
Champions views (Weekly, Monthly, All-time, My Clique, movement and rising members) served by the planned
`public.app_champions_period(p_period)` in migration `20270129400000_sp005_split_journey.sql`, which does not exist
yet. It must be settled before that migration is written and before anything reaches Production. Docs only: no
code, migration or test changed.

Sources read: `src/app/champions.tsx`, `src/app/splitJourney.tsx`, `src/app/splitJourneyModel.ts`, `src/app/api.ts`
(`toChampionsBoard`, `toChampionsPeriodBoard`, the `champions`, `setShowInChampions` and `championsPeriod` calls),
`supabase/migrations/20270126500000_ux13_champions.sql`, `docs/sp-ux-002/v1.3/06-FINAL-APPROVAL-PACK.md` §3 and §5,
`07-TRACEABILITY.md` §7.3, `docs/policies/interim-1.0/MEMBER-PRIVACY-NOTICE.md` (1.4-interim),
`docs/sp-product-004/MENTIONS.md` (Clique privacy) and `supabase/migrations/20261130000000_foundation_v2.sql` (age).

## 1. Confirmed facts from the code

These are true on branch `claude/sp005-split-journey` (754de5b7).

**Existing board (`app_champions`, 20270126500000, held from Production):**

* F1. Opt-in is stored in `social.champion_preferences (member_id, show_in_champions default false, updated_at)`.
  No row means not shown. Members cannot read the table; only `app_champions_set_show` writes it.
* F2. Totals live in `sim.champions_totals (period, period_start, member_id, points, computed_at)`, written by the
  nightly `sim.champions_refresh`, which **deletes every row and rewrites only the current week, month and
  all-time**. No previous period and no positions are stored today. Members and visitors cannot read it.
* F3. `app_champions` is the only read path. On every call it applies, live: the caller's eligibility, each row's
  current opt-in, `ops.member_access_active`, `ops.champions_excluded`, and blocks in both directions. Positions are
  numbered over the rows this caller may see, so a hidden member leaves no gap. It returns display name, position
  and points (top 50), the caller's own place, and the caller's own opt-in only. It sets `Cache-Control: no-store`.
* F4. `ops.champions_excluded` covers sample, synthetic and managed accounts, the official account, any member
  standing (restricted, suspended), the `founder` and `tester` cohorts, admins, and an open account hold. The refresh
  and the read both call it.
* F5. Preference, totals and hold rows reference `auth.users` with `on delete cascade`.
* F6. A week far above the member's median is held for founder review before it counts (`sim.champions_week_holds`).
* F7. Points are mostly Clique points at **4 per qualified view** (plus Boost, approved referrals, feedback
  recognition at 50 per award). A weekly total therefore tracks a member's viewing activity closely.

**005D client (behind `champions_periods`, off, and `community_champions`, off):**

* F8. `toChampionsPeriodBoard` keeps only position, display name, points, movement and the rising mark per row, the
  caller's `me`, and up to 3 rising entries of display name and `gained`. Anything else the server sends (username,
  id) is dropped. The type comment says `gained` is **places**, and `movement` is previous position minus current.
* F9. Every Champions load uses `cache: false`; `rpc` is a POST. `clearChampionsCache` runs after an opt-in change.
  The `champions.tsx` header says it also runs on block and unblock; no block or unblock path calls it. With nothing
  cached this has no effect, but the comment is inaccurate.
* F10. Without `app_champions_period` the client falls back to `app_champions` and does not offer My Clique.
* F11. The client's "How rankings work" defines My Clique as "the creators in your Clique **and the members who share
  them**". The opt-in switch still says "Only your display name and points are shown", which is no longer complete
  once movement and rising are shown.
* F12. "Progressing alongside you" on My Split shows the caller's place and movement, the weekly top three and the
  rising names.

**Policy and age:**

* F13. Member Privacy Notice **1.4-interim** (in force) does not mention Champions, and says points are not visible to
  other members. The approved but unpublished **1.5-interim** wording (pack §5) adds Champions: display name,
  position and points for this week, this month and all time; never "who follows you or who is in your Clique".
* F14. SP-PRODUCT-004A decided that whether someone keeps you in their Clique is private to them
  (`MENTIONS.md`, Suggestions and Clique privacy).
* F15. Splitpost is 18+. `social.current_access` refuses any caller without `ops.age_attestations`
  (`adult_attestation_required`); no date of birth is collected. `app_champions` does not check attestation on the
  ranked rows, but a member can only opt in through `social.current_member`, which requires it.

## 2. Data shown and to whom

Only to signed-in eligible members (attested adults with current policies accepted, active access, not excluded).
Never to visitors, never in a public preview.

| Element | Whose | Shown to | Condition |
|---|---|---|---|
| Display name | Opted-in member | Other eligible members who can see them (no block either way) | In the top 50 of the view, or in rising |
| Position | Same | Same | Numbered over the rows the caller may see |
| Points in the period | Same | Same | Counted categories only, never money |
| Movement (places) | Same | Same | Week, month, all-time and My Clique |
| Rising mark and places gained | Same | Same | Up to 3 per view |
| Own position, points, movement | Caller | Caller only | Only while the caller is opted in |
| Own opt-in state | Caller | Caller only | Always |
| My Clique membership of the list | See §5 R1 | Caller | Depends on the founder's choice in §8 Q1 |

## 3. Lawful basis and opt-in

* Basis: express, opt-in consent to disclose a points total and ranking to other members (PIPEDA meaningful consent).
  It is not needed to run Splitpost, so it cannot rest on the account contract.
* Default off (F1). Reversible at any time from My Split, and from Champions itself.
* The consent screen must describe everything 005D discloses: position, points, movement, rising and, if chosen,
  appearance in other members' My Clique views. Today's switch copy (F11) is not enough.
* No opt-in has been collected on Production (20270126500000 is held). Any Staging opt-in given under the old copy
  must not carry over to Production.
* **Opting out takes effect on the next read of every view**, for every caller: Weekly, Monthly, All-time, My Clique,
  rising, the My Split card, and the movement of other members (positions close up). Nothing is cached in the
  browser (F9), the response is `no-store` (F3), and no stored total decides who is shown. Stored totals stay as
  numbers only and are deleted by the normal refresh and retention rules (§7).
* Opting back in must not reveal the hidden interval: movement is null until the member has been opted in for a whole
  previous period (§9 S7).

## 4. Never shown

Usernames, member ids, avatars or profile links from the board, exact timestamps (`computed_at`, `updated_at`,
confirmation times), location or country, point categories or sources, earnings or simulated amounts, referral
detail, viewing signals, holds or review state, other members' opt-in status (absence never says why), which
creator links a member to the caller in My Clique, and the board's total size when it would be small.

## 5. Inference risks and mitigations

| # | Risk | Mitigation |
|---|---|---|
| R1 | **My Clique reveals private Clique membership.** If the view includes "members who share" the caller's creators, everyone listed is known to keep at least one of them in their Clique. With a one creator Clique, the link is exact. This conflicts with F13 and F14. | Recommended: My Clique ranks the caller only with the opted-in **creators in the caller's own Clique** (no other fans). If the founder keeps fans: a separate notice line (§10 B), a minimum of 5 other visible opted-in members, the shared creator never named, and the member set fixed at the start of the period. |
| R2 | **Differencing in My Clique.** A caller edits their Clique and compares lists to learn who follows a given creator. | Fix the My Clique member set at period start (from the Clique as it was then), so edits only show next period. The 14 day Clique cooldown and 25 creator limit add friction. |
| R3 | **Small sets expose one person's activity.** In a small view, weekly points at 4 per qualified view show roughly how many posts a named member read. | Minimum group: My Clique returns no rows (and says so) below 5 other visible members. Founder choice (Q4): show other members' weekly and My Clique points rounded down to the nearest 10, or positions only. |
| R4 | **Movement over time.** Week to week movement shows when a member became more or less active, and nightly refresh shows day to day change. | Compute previous and current positions over the **same** set the caller may see now, so a hidden or blocked member never shifts anyone's movement. Store points, never positions. Movement is null for new or recently rejoined members. |
| R5 | **Rising shows bursts of activity** and can surface a member far below the top 50. | Places gained only, never points gained. Minimum gain 3 places. Only when the caller's visible view has at least 10 members. Rising members must be within the rows returned. At most 3. Held weeks (F6) never count. |
| R6 | **Blocking.** A blocked member could still be inferred through gaps, movement or rising. | Blocks both ways applied to rows, `me`, rising, the My Clique set and the previous period ranking, on every read. |
| R7 | **Excluded accounts shape positions.** | Exclusion applied before numbering in both periods (F4). |
| R8 | **Display name as identifier.** A real name chosen as display name is shown. | Accepted by opt-in; the switch copy says display name is shown. |
| R9 | **Stale views.** Cached answers keep an opted-out member visible. | `no-store`, `cache: false`, live checks (F3, F9). Correct the block comment (F9). |

## 6. Minors and age

Confirmed: 18+ only, attestation required for every caller (F15), no date of birth. Under-18 accounts are closed and
deleted (notice §9). Risk is low. Requirement: `app_champions_period` also checks `ops.adult_attested` on every
ranked row and rising entry, so an unattested legacy account can never appear even if it holds an old opt-in.

## 7. Founder and sample exclusion, and retention

**Exclusion** is server side only, never by the client: `ops.champions_excluded` (F4) is applied in the refresh,
again live in the read, in the previous period ranking, in the My Clique set (sample creators in a member's Clique
never appear as rows) and in rising. The caller is excluded too: a founder, tester or sample session gets an empty
board. The client never receives an excluded row to filter.

**Retention of period snapshots.** Today nothing older than the current periods is kept (F2). 005D needs one
previous value each:

* previous week's and previous month's final totals, and the all-time total as at the start of the current week;
* **points only, never positions, names or who was shown**;
* replaced at every refresh, so at most the current and the immediately previous period exist;
* deleted with the account (`on delete cascade`), closed to members and visitors like `sim.champions_totals`;
* recomputed from the counted entries at each refresh rather than copied forward, so reversals and kept hidden
  weeks also correct the previous period;
* database backups keep them 7 days, as for all data.

## 8. Open questions for the founder

* **Q1. My Clique membership.** (A, recommended) the caller and the creators in their own Clique only, or (B) also
  members who share those creators, with the safeguards in R1 and R2 and the extra notice line. The client copy
  (F11) currently describes B.
* **Q2. Minimum group size.** 5 other visible members for My Clique (matches the existing "at least 5" thresholds for
  view counts and follower sources) and 10 for rising. Higher?
* **Q3. Reciprocity.** Today a member who has not opted in still sees the board. Keep, or show the board only to
  participants?
* **Q4. Rounding.** Exact points everywhere (as approved on Dec 9), or other members' weekly and My Clique points
  rounded down to the nearest 10?
* **Q5. Notice vehicle.** Fold §10 into the unpublished 1.5-interim before it is published, or publish 1.5 as
  approved and add 005D in 1.6-interim. Either way members accept before `champions_periods` is on.
* **Q6. All-time movement.** Compare with the all-time position at the start of this week (proposed), or show no
  movement on All-time.
* **Q7. Client copy.** Approve updated switch wording, for example: "Other members see your display name, place,
  points and how your place changes. Turn this off any time." (a client change, not made here).

## 9. Server requirements for 20270129400000

* [ ] S1. `public.app_champions_period(p_period text)`: `security definer`, `set search_path = ''`, granted to
  `authenticated` only; `not_available` unless both `community_champions` and `champions_periods` are on;
  `invalid_request` unless `p_period` is `week`, `month`, `all` or `clique`.
* [ ] S2. Sets `Cache-Control: no-store` on every answer.
* [ ] S3. Returns exactly `{ scope, show_in_champions, me {position, points, movement} | null, rows [{position,
  display_name, points, movement, rising}], rising [{display_name, gained}] }`. No username, id, avatar, timestamp,
  category, location or other member's opt-in.
* [ ] S4. Every check live in the same query, for rows, `me`, rising, the previous period ranking and the My Clique
  set: current opt-in, `ops.member_access_active`, `not ops.champions_excluded`, `ops.adult_attested`, username and
  display name present, blocks in both directions. An excluded caller gets an empty board.
* [ ] S5. Positions numbered over the caller's visible set only (no gaps), top 50; `me` only while the caller is
  opted in.
* [ ] S6. Movement = previous position minus current position, both computed now over the same visible set, from
  stored previous points. No position is ever stored.
* [ ] S7. Movement null when the member has no previous total, or their `champion_preferences.updated_at` is after the
  start of the previous period (joined or rejoined recently).
* [ ] S8. Rising: places gained, at least 3, at most 3 entries, members within the returned rows, only when the
  visible set has at least 10 members (Q2); `gained` never in points.
* [ ] S9. My Clique per Q1; set fixed at the start of the week; no rows below the minimum group (Q2); the linking
  creator never returned; ranked on this week's totals.
* [ ] S10. Rounding per Q4, applied server side, never to the caller's own `me.points`.
* [ ] S11. Refresh extended to compute the previous week, previous month and all-time at week start, points only,
  replaced each run, held weeks excluded; new rows `on delete cascade`, RLS on, all privileges revoked from
  `public`, `anon`, `authenticated`, `service_role`.
* [ ] S12. Privacy notice gate: rows and rising only for members who accepted the privacy version that describes
  005D (pattern of `ops.record_mentions`, `MENTIONS.md`), decided under Q5.
* [ ] S13. Rollback script that drops only the new function and objects, leaving `app_champions` as it is.
* [ ] S14. Tests in the style of AC-7.3-P1 to P7, each on the very next read with stale totals left in place: opt-out
  removes a member from every scope and from rising and shifts no one's movement; block hides both ways in every
  scope; rejoining gives null movement; below the minimum My Clique returns no rows; excluded and unattested
  accounts never appear; direct selects on every new table are refused; the answer carries no extra keys.

## 10. Proposed Member Privacy Notice wording (for founder approval, not published)

Applied to the 1.5-interim text approved in pack §5 (Q5 decides the version).

**Replace pack §5.5, the Community Champions bullet, with:**

> * **Community Champions** is off unless you turn it on. If you choose to appear, other eligible signed-in members
>   can see your display name, your ranking position, your approximate Connection Points that count toward the
>   ranking (rounded to the nearest 10; you see your own exactly), and how your position changed since the previous
>   week or month, for this week, this month and all time. If your position rises
>   a lot, you may be shown as rising (by places, never by points). In **My Clique**, you're ranked with the creators
>   in your Clique who also chose to appear. They never see your earnings or any simulated financial amount, your
>   individual referral activity, your viewing signals, your private interests or your private relationship
>   information, such as who you follow or who is in your Clique. You can leave at any time in My Split. **Leaving,
>   blocking and deleting your account take effect straight away** in every view: from the moment you leave, no
>   other member sees you there; from the moment you block someone, or someone blocks you, neither of you sees the
>   other there; and if you delete your account, you're removed at once. Our daily ranking calculation never
>   overrides these choices. Splitpost's own, sample, test and team accounts never appear.

**Only if the founder chooses Q1 option B,** replace the My Clique sentence with:

> In **My Clique**, members who keep at least one of the same creators in their Clique can see you, and you them, if
> you both chose to appear. We never say which creator you share, and My Clique only shows when at least 5 other
> members are in it.

and remove "or who is in your Clique" from the list of what members never see.

**Replace pack §5.8, the retention row, with:**

> | Community Champions choice and ranking totals | Your choice: until you change it or delete your account. Ranking totals for the current and the previous week, month and all time: recalculated every day and replaced; older totals aren't kept. Totals never decide who is shown, because leaving, blocks and account deletion apply straight away. On account deletion your ranking records are deleted with your account |

**"What changed" line:**

> * **Community Champions:** if you choose to appear, other members see your display name, position, points and how
>   your position changes, including in My Clique. If you don't, nothing changes (section 5).

## 11. Server implementation (20270129400000, Staging, switches off)

`supabase/migrations/20270129400000_sp005_split_journey.sql` implements S1 to S14 with the choices below, pending the
founder's decisions (each can be changed later by a migration). **Correction (Dec 18):** its header, and this section
as first written, said every choice was the most private option. That was not accurate: Q3 (members who have not
opted in still see the board) and Q4 (exact points for everyone) kept the existing behaviour, which is not the most
private option (participants-only viewing, and rounded or no points, would have been). The founder's decisions are in
§12.

| Question | Applied pending decision |
|---|---|
| Q1 My Clique | Option A: the caller and the opted-in creators in the caller's own Clique only, the set fixed at the start of the Toronto week (Clique rows current then). Never other fans. |
| Q2 Minimums | My Clique: at least 5 other visible members, else no rows (and no `me`). Rising: at least 10 visible members, at least 3 places, at most 3 names. |
| Q3 Reciprocity | Unchanged: a member who has not opted in still sees the board. |
| Q4 Rounding | None: exact points. |
| Q5 Notice | No privacy version describes 005D yet (1.4-interim is in force; 1.5-interim does not describe movement, rising or My Clique). The period views are **empty** unless the newest required privacy version is newer than 1.4 and both the caller and each listed member accepted at least that version. The founder must require a version that describes 005D (§10) before turning `champions_periods` on. |
| Q6 All-time movement | None (`movement` null), so no rising on All-time. |
| Q7 Client copy | Switch and "How rankings work" copy updated in `src/app/champions.tsx`, marked as pending founder approval. |

Movement (S6, S7) uses `sim.champions_previous_totals` (previous week and month points only, replaced at each
refresh while `champions_periods` is on, removed with the account, closed to members). A member whose choice changed
after the previous period began has no movement and takes no part in the previous ranking. Tests:
`supabase/tests/128_sp005_split_journey.sql` (catalog) and `supabase/tests-local/999_sp005_split_journey.sql`
(behaviour); rollback `scripts/db/staging-rollback-sp005-split-journey.sql`.

## 12. Founder decisions (Dec 18, 2026) and their implementation

Decided by the founder on Dec 18, 2026, for Staging. Implemented by
`supabase/migrations/20270129550000_sp005_leaderboard_decisions.sql` (held from member Production; no switch changed)
and `src/app/champions.tsx`. No Production activation is authorized by these decisions.

| Question | Decision | Implementation |
|---|---|---|
| Q1 My Clique | The member and the opted-in creators in their own Clique only. Never other members who happen to support the same creators. | Unchanged from 20270129400000 (option A). |
| Q2 Minimums | 5 other eligible members for My Clique, 10 for rising. | Unchanged. |
| Q3 Viewing | Members who accepted the applicable (approved) privacy notice may view the leaderboard without opting in. | Unchanged, now behind the approved-version gate (Q5). |
| Q4 Points | The member's own points exact; other members' points rounded to the nearest 10 CP. Rankings use the actual points. | Changed. The server rounds half up from the exact amount (`round(points / 10.0) * 10`, so it stays right if points become fixed precision), so other members' exact totals never leave the database (`app_champions_period` and `app_champions`); positions, movement and rising come from the exact points; the caller's own row and `me` are exact. The client shows "≈ 1,230 CP" (read as "about 1,230 Connection Points"), and "Under 10 CP" for a rounded 0. |
| Q5 Notice | Fold the leaderboard disclosures into the upcoming privacy notice. Require an explicitly approved version covering these features; a generic "newer than 1.4" check is not enough. | Changed. `ops.champions_privacy_versions` lists the exact versions the founder approved as covering the leaderboard (empty everywhere). The caller and every listed member must have an `ops.policy_acceptances` row for `privacy` whose version is exactly one of them; no version is compared as a number (`sim.champions_privacy_minimum` and `sim.champions_privacy_accepted` are dropped). Empty list: every view answers an empty board. |
| Q6 All-time movement | None initially. | Unchanged. |
| Q7 Copy | **Show me on the Splitpost leaderboard**: "Let other members see your display name, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime." Plus a meaningful empty state. | Client: the switch label and text in both boards; "How rankings work" says other members' points are rounded; the empty state says how to take part, using only the member's own choice (not joined, or not enough members yet, or My Clique not yet filled), never why any other member is missing. |

**One leaderboard behind one notice.** The same approved-version gate and rounding apply to the older
`app_champions` board (Weekly, Monthly, All-time; 20270126500000), which the client uses while `champions_periods` is
off. On Staging, where `community_champions` was turned on for acceptance (Dec 9), that board is therefore **empty
until the founder approves a privacy version and members accept it**.

**How the founder approves a version** (SQL Editor, after the notice text is approved and published):

```sql
select ops.set_champions_privacy_versions('founder:<label>', array['1.6-interim'], '<why this version covers the leaderboard>');
```

An empty or null list withdraws every approval. Each change is recorded in `ops.champions_privacy_version_events`
(append-only). Members must then accept that exact version (registration or in-app re-acceptance) to appear or to
read the board.

**Update (December 27, 2026).** Member Privacy Notice 1.5-interim (published December 25, 2026) carries the Community
Champions disclosures, and 1.6-interim (photos in comments, published December 27, 2026) keeps that section unchanged,
so the versions that disclose Champions are **1.5-interim and 1.6-interim**. The founder's member Production step,
with both in the list, is in `docs/MEMBER-PRODUCTION.md` (Pending founder step: Member Privacy Notice 1.6-interim).
1.7-interim (phone notifications, December 30, 2026) keeps the section unchanged too and joins the list (same document).
1.8-interim (test ads, December 30, 2026) keeps it unchanged as well and joins the list (same document).
1.9-interim (test ads for real businesses, on Discover and in videos, December 31, 2026) keeps it unchanged too and joins the list (same document).
The `array['1.6-interim']` above is the example as written on Dec 18; no migration or function changes.

**Still to do before any release:** the notice text in §10 (now with approximate points) must be folded into the
upcoming privacy notice and approved; the founder records that version with the setter; then `champions_periods` can
be considered. The founder has since approved the structure Overall, Top Creators, Top Supporters, Rising Members and
My Clique under these same safeguards; it is implemented on Staging by the held migration `20270130100000`
(`docs/sp-product-005/TOP-CREATORS-SUPPORTERS-ASSESSMENT.md`). The founder also decided (Dec 18) that **referral points
count on no leaderboard board**, including Overall, so a visible step cannot reveal a referral.

Tests: `supabase/tests/129_sp005_leaderboard_decisions.sql` (catalog), `supabase/tests-local/995_sp005_leaderboard_decisions.sql`
(behaviour), `src/app/splitJourney.test.tsx` and `src/app/champions.test.tsx` (client); rollback
`scripts/db/staging-rollback-sp005-leaderboard-decisions.sql` (tested by `scripts/db/rollback-sp005-leaderboard-decisions-test.sh`).
