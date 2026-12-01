# UX-41: real-time Connection Points and interactive progress (assessment)

SP-UX-002, read-only assessment, December 1, 2026. Baseline: `origin/main`
`e302159` (what app.splitpost.ca runs). Member Production database: 51
migrations, latest `20261231600000`; rule version `gam2-v1`; rewards
**paused**; unified economy **off**; progression **on**
(docs/SP-UX-001-PRODUCTION-RELEASE.md, release record). Nothing was changed:
no app code, migration, database or economic setting.

Founder observation: engaging in Production, Connection Points (CP) don't
accumulate or update in real time.

## 1. Root cause: the rewards pause (not the economy, a rule or a regression)

Every award goes through `sim.award` (20261231300000), which checks policy
acceptance and then calls `sim.award_core` (the 20261230000000 body, renamed).
Its first statement:

```sql
select * into v_set from sim.reward_settings where id;
if v_set.paused or p_member is null then
  return;
end if;
```

While `paused = true` (SP-GAM-003 step 4, still in force) every save, comment,
repost, verified share, video completion and referral writes **nothing**: no
`sim.points_ledger` row and no `sim.unrewarded` row. So the score cannot move.

* **Unified economy off is not the cause.** With it off, `sim.award_core`
  still writes `recognized`, non-redeemable CP (only the referral path and the
  `economy`/`redeemable` flags differ), and `sim.connection_score` counts
  `not l.redeemable or l.economy`. Unpausing alone makes CP accumulate.
* **No economic rule blocks it.** `gam2-v1` gives positive points to save,
  comment, video, repost, verified share and referral.
* **No frontend regression.** The client reads back exactly what the server
  recorded (`app_latest_award`), which while paused is `{status: 'none'}`.

**What the member sees while paused.** The UI never claims points were
earned, but it also never says why nothing happened:

| Surface | While paused |
|---|---|
| Save / repost / comment / share confirmation (`recognize` in recognition.tsx) | `app_latest_award` → `none` → `awardText` returns null → **nothing** (the save pop and "Reposted" toast still show) |
| Video completion (`app_video_session_report`) | `not_qualified` (no ledger or unrewarded row) → nothing |
| Score chip (connection.tsx) | Unchanged score, "+0 today", **no paused notice** |
| Score sheet, My Split "Ways to earn", tour Earn step | Still list "+2 / +10 Clique" and so on, with **no paused notice** |
| Boost (`app_boost_overview.rewards_paused`) | Only "What to do next" says "Points are paused for everyone right now"; the earn list still shows amounts |

`app_features()` already exposes `rewards: false` while paused to every member,
but the client parses it (`Features.rewards`) and never uses it.

Side effect worth knowing: because a paused award writes no `unrewarded` row,
the source key isn't burned. After unpausing, redoing an action (unsave and
save, a new comment, re-watching a video) can earn for it. That is consistent
with "nothing earns while paused", not a defect.

## 2. Contribution-to-reward matrix (gam2-v1, from 20261230000000)

Values from the `sim.point_rules` and `sim.connection_rules` inserts. Global
limits (all tracked post actions): **200 CP a day** (`daily_issuance_cap`),
**100 CP a day from one creator** (`creator_daily_cap`), America/Toronto day.
Across tracked actions: never your own content (`p_creator = p_member`), and
**once per member, post and action** (a ledger row for the same
member/action/post blocks it; undo and redo never re-award). Past a limit, the
action stands and a `sim.unrewarded` row burns the key. "Clique" means ×5,
only if the creator has been in your Clique continuously ≥ 24 h at the time.

| Action | CP (general / Clique) | Rewarded a day | Further eligibility | How awarded, timing | Server returns amount? | Client today | Proposed immediate feedback |
|---|---|---|---|---|---|---|---|
| Save | 2 / 10 | 5 | Visible, live post | `app_save` (void) → trigger `rewards_saves` → `sim.award`, same transaction: **immediate** | No | `recognize` → `app_latest_award(post,'save')`; bottom toast | Float "+2 CP" (or "+10 CP · Clique") at the save icon; limit or nothing: no number |
| Meaningful comment | 3 / 15 | 5 | ≥ 20 visible characters (`social.meaningful_comment`); same normalized text by you within 7 days earns once; one award per post | `app_add_comment` (returns comment id) → trigger: **immediate**; deleting the comment reverses it | No (id only) | `recognize` silent; shown inline under the comment | Inline "+3 CP" under the comment; if under 20 characters, a quiet "Longer comments earn points" (no number) |
| Repost (share with followers) | 5 / 25 | 3 | Not your own post (`cannot_repost_own`) | `app_repost` (void) → trigger: **immediate** | No | `recognize` silent → earn toast | Float "+5 CP" at the repost button |
| External share: the click | 0 | – | Earns nothing under gam2-v1 (`share:` key returns early) | `app_share_link` returns the token | – | "Sharing earns no points by itself" note | Keep; no number |
| Verified external share | 5 / 25 | 3 | Another signed-in member (not you, not the author) opens your link (`app_open_shared`) **and then** saves, comments meaningfully, completes the video or reposts; once per sharer and post | Trigger on the opener's award/unrewarded row: **delayed**, happens in someone else's session | Never to the sharer | Only seen on the next score refresh (tab regains focus, 20 s throttle) | On the sharer's next read: "Your share was verified: +5 CP" from the new ledger row |
| Video watch-through | 3 / 15 | 5 | Server-known duration ≥ 10 s; 90 % coverage while visible; no more playback than elapsed time; once per member and video; not your own | `app_video_session_report`: **immediate** at 90 % | **Yes**: `{status, points, clique}` | `announce(award)` → toast + refresh | Float "+3 CP" on the player |
| Qualified referral | 20 (no Clique) | 2 | Referred member: confirmed email, age attestation, first follow of someone other than the referrer | Trigger on `follow_events`. Economy off: 100 CP reward-eligible `pending_review` (not in the score), then a 20 CP recognition **on founder approval** (`app_founder_review_referral`). Economy on: one 20 CP `pending_review`. **Delayed, founder review** | No | Referral stages (`app_my_referral_journey`); no toast | "Referral recorded, pending review" (no CP in the score) |
| Own-audience referral | 20 (economy off only) | 5 | Referred member first follows the referrer | Trigger, immediate, `recognized` | No | None | Shown on the next refresh |
| Like | **0** | (10, unused) | `points = 0` → returns before anything is written | – | – | No recognition call | None (founder: stay 0, separate review) |
| Original post | **0** | (2, unused) | Trigger skips while 0 | – | – | `usePublishedRecognition` (progression goal text only) | No CP feedback |
| Follow, Clique add, post open / view, ad view | 0 | – | Rule rows 0 | – | – | None | None (Clique add: optional "×5 starts in 24 h") |

Nothing is awarded in a batch or on a schedule: every award is written by a
trigger or RPC inside the action's transaction, except the verified share
(another member's action) and the referral (another member's follow, plus the
founder's review). Founder holds come later, not at the time of the action.

## 3. The 24-hour Clique rule gates only the multiplier

```sql
v_clique := exists (select 1 from social.clique_members m
                    where m.fan_id = p_member and m.creator_id = p_creator and m.removed_at is null
                      and m.added_at <= pg_catalog.now() - v_conn.clique_min_age);
...
v_points := case when v_clique then v_rule.clique_points else v_rule.points end;
```

During the first 24 hours the member earns the **general** amount (2/3/3/5/5),
not ×5. Base points are never blocked, so there's no business-rule change to
propose. The one gap is in the UX: the member isn't told "×5 applies from
<time>". Boost already returns `clique.ready` / `clique.waiting` counts, but no
per-creator time.

## 4. The live update path today

* **Shared store.** `ConnectionProvider` (connection.tsx) holds
  `app_connection_progress` for the score chip, score sheet, My Split's
  connection sections and Boost. It reads on mount, after a confirmed award
  (`recognize` and `announce` call `connection.refresh()` and
  `progressCtx.refresh()`), and on `visibilitychange` when more than 20 s have
  passed. **There's no polling interval and no Supabase realtime.** Boost
  re-reads `app_boost_overview` whenever `score` or `today` changes.
* **Not shared.** My Split's `useMyPoints` (`app_my_points`) and
  `usePointsHistory` read once on mount. Delayed awards (verified share,
  referral approval, hold or release) appear only when the tab regains focus
  or the page reloads.
* **The reusable recognition system.** `RecognitionProvider` (`useRecognize`,
  `useAnnounceAward`, `awardText`) already shows only what the server
  confirms, deduplicates entries by ledger id, and uses an `aria-live="polite"`
  region with `motion-safe:` animation. It's the right base.

What's missing for UX-41:

1. **A paused state** from `app_features().rewards` or
   `app_boost_overview.rewards_paused`: a chip or sheet note ("Points are
   paused; your score is kept"), earn tables marked "paused", and no "+X"
   ever while paused (already true).
2. **A floating "+X CP" at the action**, from `Confirmed.points` (already
   returned by `recognize`), anchored to the button, with an `aria-live`
   twin; reduced motion: a static badge, no float.
3. **An immediate score and progress update.** After a confirmed award,
   optimistically add the confirmed delta to the shared `progress` (score,
   today, progress %), then reconcile with `refresh()`. Today the chip waits
   for the round trip, which is close to immediate already.
4. **One store for every screen.** Move My Split's `myPoints` and history
   into `ConnectionProvider` (or have them re-read on its `score` and `today`
   change, as Boost does).
5. **A session-earned counter**: the sum of confirmed deltas since sign-in,
   keyed by ledger id (from `app_my_points_history` ids), so retries can't
   double count.
6. **Level and qualification milestones.** `milestoneText` only covers
   progression goals. Add a comparison of `level` and
   `meets_qualification_target` between successive `progress` values
   ("Level up: Connector").
7. **Delayed awards.** While the app is visible, re-read every 60 s, or on
   route change, so a verified share or an approved referral surfaces
   ("Your share was verified: +5 CP") from new ledger ids.
8. **Clique wait hint** (section 3).

**Duplicate prevention is already server-side.** `sim.points_ledger.source_key`
is `UNIQUE` and `sim.unrewarded.source_key` is the primary key; inserts use
`on conflict (source_key) do nothing`; `sim.award` takes a per-member advisory
lock; there's a per-post, per-action ledger check; `app_save` and
`app_repost` return early if already done; video keys are checked at
`app_video_session_start`. Retries, refreshes and second devices can't
create a second award, and because the UI only displays `app_latest_award`
or ledger rows, it can only show what the ledger confirms. The client
deduplicates announcements by ledger id (`announced` set). Multi-device
dedup of the toast itself isn't needed, since each device only announces its
own actions.

## 5. Pending versus confirmed

| State | Where it's stored | In the score? | In qualification? |
|---|---|---|---|
| `recognized` / `approved` / `settled` | Ledger row (state = latest of the row and its `reverses` rows, `sim.award_state`) | Yes | Yes, unless held |
| `pending_review` (qualified referral) | Ledger `status = 'pending_review'` | **No** (`connection_score` requires recognized, approved or settled) | No |
| Held for integrity | `sim.award_holds` without a release (economy awards) | **Yes** (lifetime score) | **No** (`qualifying_score` subtracts it; `on_hold` in progress) |
| Limit or duplicate | `sim.unrewarded` with a reason | No | No |

`app_latest_award` already distinguishes `recognized`, `pending_review`,
`held` and `limit_reached`, and `awardText` already words them differently.
Proposal: confirmed awards float in the earn colour and are added to the
score; pending ones show a neutral "Recorded, pending review" chip with no
"+" on the score and a separate "pending" line in My Split (from
`member_accounting.pending_review`, or the history status), never added to
the score, today or progress optimistically.

## 6. No migration is needed

* **Post actions**: `app_latest_award(post, action)` (existing) returns the
  authoritative `{status, points, clique}` after the action; the client
  already calls it. **Video**: `app_video_session_report` returns it directly.
* **Delayed or post-less awards (verified share, referral, holds)**:
  `app_my_points_history(p_before, p_limit)` (own ledger rows: id, action,
  points, status, created_at, creator); diff against the last seen id.
* **Totals**: `app_connection_progress()` (score, today, this month, level,
  progress %, qualifying score, on hold); `app_my_points()`;
  `app_boost_overview()` (`rewards_paused`, used today, recent).
* **Paused flag**: `app_features()` (`rewards`), available to every member.

The smallest option is client-only: parse `Confirmed.points` into a floating
badge, apply it optimistically to the shared store, then reconcile. A new RPC
returning the amount from `app_save` and the like would save one round trip
(about 100 ms) but would replace existing signatures, which isn't justified.

## 7. Staging test plan (real awards)

**Configuration (staging project `kpudeppgokpjhvaqrprn` only, never member
Production):**
1. Read the state: `select paused, rule_version, unified_economy from sim.reward_settings where id;`
   Expect `gam2-v1`. Staging defaults to not paused (docs/STAGING-REVIEW-FIXTURE.md).
2. If paused, unpause on staging only with the existing founder switch
   `public.app_founder_set_rewards(false)` (founder session), or the audited
   statement from SP-GAM-003 step 11 run in the **staging** SQL Editor. Test
   paused mode with `app_founder_set_rewards(true)`, then restore.
3. Optionally run both economy modes with
   `ops.set_economy_setting('founder', 'unified_economy', true|false, '<reason>')` on staging.
   No rule or `connection_rules` change: those tables are append-only versions,
   and a change would be an economic configuration change.
4. Accounts: A (creator, posts including a video ≥ 10 s), B (engager, doesn't
   follow A), C (opener of B's share link). For Clique: B adds A to the Clique
   at least 24 h before the Clique checks (no time shortcut).

| Founder criterion | Concrete check |
|---|---|
| Feedback matches the ledger | B saves, comments (20+ characters) and reposts A's posts: floats +2, +3, +5; `app_my_points_history` as B shows the same rows and amounts |
| Accumulation in session | Chip score and "today" rise by 10 without a reload; session counter reads +10; Boost and My Split agree with no reload |
| Ineligible shows no points | Like; a short comment; B on own post; skipping to the end of a video; a sixth save in a day (says limit reached, no number); share click ("earns no points by itself") |
| Duplicates refused | Unsave and save, double tap, a network retry, the same action from a second device: one ledger row, one float |
| Clique multiplier correct | Before 24 h: +2 for a save; after 24 h: +10 with the Clique wording; ledger `clique = true` |
| Pending distinct | A referral by B: "pending review", score unchanged; with the unified economy on (holds apply only to economy awards), hold one of B's awards (`app_founder_hold_award`): on hold, out of qualifying; release it: back |
| Delayed award surfaces | C opens B's link and saves: B sees "+5 verified share" within the refresh window, with no reload |
| Refresh and sign-in preserve the balance | Reload, sign out and in, second device: same score as `app_connection_progress` |
| Paused mode never shows awards | `app_founder_set_rewards(true)`: actions succeed, no "+X", a paused note on the chip and earn tables, ledger unchanged |
| Accessible | Screen reader announces "+2 Connection Points" once (polite); reduced motion: no float or rise; contrast and focus unchanged; keyboard-only path |

## 8. Decisions for the founder

1. **The 24-hour rule**: no decision needed. It only gates ×5; base points
   are always awarded.
2. **Likes stay 0** pending a separate review (as directed). No feedback on
   like.
3. **Paused-mode wording**: approve a member-facing "Points are paused" note
   on the chip and the earn tables (copy register).
4. **Delayed-award refresh**: approve a 60-second visible-tab re-read (cheap,
   own data only), or realtime later.

**To see points in Production**, complete SP-GAM-003
(docs/SP-GAM-003-RELEASE.md, section 9) in order:

* **Step 9. Verify the founder and test member journeys.** The founder's is
  done. Outstanding: sign in as test account A, accept Rules 1.1, reload (no
  step), and run the policy check with A's username (outstanding none, feed
  `works`, `rewards 1.1-interim in_app` beside the 1.0 row, A's points as in
  1d).
* **Step 10. Legacy progression off, then the unified economy on.** In the
  Control Center, switch Progression off with the reason "SP-GAM-003:
  supporters qualify by Connection Score; creator goals are reviewed by the
  founder". Then run
  `select ops.set_economy_setting('founder', 'unified_economy', true, 'SP-GAM-003 controlled Production testing authorized');`
  and check `ads false`, `profile_scores false`.
* **Step 11. Resume point issuance.** Run
  `update sim.reward_settings set paused = false, updated_at = now(), updated_by = 'owner:SP-GAM-003 activated' where id;`
  then the verify script: economy `true`, `progression` off, not paused.
  Rollback: pause again (step 4).
* Then **step 12**: the targeted acceptance (section 10, P5 to P13), including
  the end-to-end Connection Points check.

Only step 11 is strictly needed for CP to accumulate (section 1). Steps 9 and
10 come first because the founder ordered the release that way.
