# SP-UX-002: Repost reversal economics (proposal for founder approval)

**Status: proposal, December 2, 2026. Not approved, not implemented.** The
reversal on undo does **not** exist in the code today: undoing a repost keeps
its points. This document states exactly what the reversal would do, layer by
layer, so Rules 1.2 can describe it precisely and the migration can implement
it. No code, migration or database was changed.

**Naming.** This is the share-reversal decision **D11 of SP-UX-001** (UX-18,
option B, approved in principle Nov 30: "Undoing a share before settlement
reverses its award; settled points aren't clawed back; re-sharing never earns
twice", `docs/SP-UX-001.md:43, 519-560`). "Share with my followers" is now
called **repost**. SP-UX-002 reuses the label D11 for the per-creator limit
(`SP-UX-002.md` section 6a); to avoid confusion this document says
"repost reversal (SP-UX-001 D11)".

## 1. Recommendation in one paragraph

A repost made under rule version **gam2-v2** (Rules 1.2, from its effective
date) earns while it stands. Undoing it **before its award is settled** writes
one compensating reversal through the existing `sim.reverse` path: the
Connection Score, level and qualification progress fall by the awarded amount
(Clique ×5 included), the points leave the open simulated pool, and an open
hold on the award is closed as resolved. Undoing it **after settlement**
changes nothing economic. In both cases the repost itself stays recorded as an
engagement event, marked undone, and the reversed award keeps consuming that
day's limits. Reposting again never earns. Awards made under **gam2-v1** are
never reversed by an undo, whenever the undo happens. Implement it **inside M5
(`20261231800000`), behind a per-rule-version flag that is true only for
gam2-v2**, so it is inert until the founder activates gam2-v2 after Rules 1.2
acceptance.

## 2. What exists today (read from the SQL)

| Object | Behaviour today | Source |
|---|---|---|
| `public.app_repost(p_post)` | Live, visible post, not your own; idempotent; rate limit 60 repost+unrepost an hour; inserts `social.reposts` and `social.content_actions('repost')` | `20261202000000_content.sql:426-454` |
| `public.app_unrepost(p_post)` | Deletes the `social.reposts` row (current-state table), writes `content_actions('unrepost')`. **No reward effect** | `20261202000000_content.sql:456-475`; the only `delete from social.reposts` in the migrations |
| `social.repost_firsts` | First-ever repost time per member and post; append-only; kept on undo | `20261231500000_ux_refinement.sql:973-1005` |
| `analytics.events` | `post_reposted` on insert, `post_unreposted` on delete (trigger `events_reposts`) | `20261202000000_content.sql:239-241, 253` |
| Award on repost | Trigger `rewards_reposts` **after insert only** → `sim.award(member, 'repost', 'repost:<member>:<post>', author, post)` | `20261205000000_rewards.sql:211, 233`; `sim.capture` as replaced in `20261215000000_founder_decisions.sql:27-49` |
| `sim.award` → `sim.award_core` | Policy acceptance check, then: `paused` returns first (l.396); key unused in ledger and `sim.unrewarded`; **once per member, post and action** while any award row with `reverses is null` exists (l.428-432); per-action count (l.435-443), 200 a day (l.452-459), 100 per creator (l.460-467), all counting **award rows with `reverses is null`, whatever their later state**; limit exclusions go to `sim.unrewarded` | `20261230000000_connection_progression.sql:376-492`; renamed and wrapped in `20261231300000:120-142` |
| `sim.points_ledger` | Append-only; `source_key` unique; states `recognized`, `pending_review`, `approved`, `rejected`, `reversal`, `settled`; columns `clique`, `economy`, `redeemable` | `20261205000000:68-84`; `20261230000000:198-204` |
| `sim.award_state(id)` | The latest row that `reverses` the award, else the award's own status | `20261205000000:99-109` |
| `sim.reverse(key, reason_key)` | Writes one `reversal` row (negative points, same rule version, `reverses = award`) unless the award's state is already `reversal`, `rejected` or **`settled`**; idempotent on `reason_key` | `20261205000000:166-183` |
| Settlement | `app_founder_close_month`: advisory lock `splitpost:sim_close`; settles awards `in_pool` (one `settled` row per award, unique index `points_ledger_settled_once`); no funds → nothing settled, points carry forward; unified economy: only members with a line of at least 1 cent | `20261230000000:604-675`, `:204` |
| `sim.in_pool` / `sim.outstanding` | Economy awards in state `recognized` (or approved) and **not on hold**; legacy approved redeemable points | `20261230000000:343-372` |
| Holds | `sim.award_holds` / `sim.award_hold_releases`, **unified-economy awards only**; a held award stays in the score, leaves the pool and settlement | `20261230000000:226-243, 329-338`; `app_founder_hold_award` l.1466 |
| Score | `sim.connection_score`: standing awards (`recognized`, `approved`, `settled`); a reversal removes the award | `:681-696` |
| Qualifying score | Score less held points (the 2,500 counting rule) | `:698-713` |
| Level | Computed on read from the score (`sim.connection_level`), levels of the **active** rule version | `:795-818` |
| Qualification record | `sim.check_connection_qualification`, after each ledger insert with status `recognized`/`approved`, unified economy only; recorded once, never removed by a later fall | `:737-774` |
| Accounting | `sim.member_accounting`: unsettled (in pool), settled, on hold, corrected (reversal/rejected), pending review | `:715-735` |
| Member read | `app_latest_award`: a reversed award reads as `none` | `:1189-1236` |
| Daily display | `app_connection_progress.today` / `this_month` sum award rows with `reverses is null` **without a state filter**, so reversed awards still show in "today" | `:1126-1133` |

**Already true without any change:** never twice (the award row stays after a
reversal, so the once-per-post check and the unique key refuse a redo);
`sim.reverse` never touches a settled award; reversal rows are append-only
history with a reason key.

## 3. The five layers, before and after settlement

"Settled" means precisely: `sim.award_state(award) = 'settled'`, i.e. a month
close wrote its `settled` row. Everything else is "before settlement".

| Layer | Undo **before** settlement | Undo **after** settlement |
|---|---|---|
| **(a) Recognition of the contribution** (the repost action, social record, engagement measurement) | The `social.reposts` row is deleted (removed from the member's Reposts list, Home attribution and the repost lift). **Kept and marked undone:** `social.repost_firsts` (first time), `analytics.events` `post_reposted` then `post_unreposted`, `content_actions` `repost`/`unrepost`, and the ledger award row with its reversal (reason key `repost-undone:<award id>`). "Undone" is derived from these: no new column | Same social effect. Ledger unchanged; the undo is still recorded in `analytics.events` and `content_actions` |
| **(b) Confirmed Connection Points** (ledger) | One `reversal` row for the full awarded amount (5, or 25 with Clique ×5); award state becomes `reversal`. A redo never earns | No ledger row. The award stays `settled` and counted |
| **(c) Financially eligible points** (unified economy: economy awards) | **Unsettled, not held:** leaves `sim.outstanding` / the open pool at once. **Held (under review):** reversed as well; the hold is closed with a release row "resolved: repost undone" so no open hold is left on a dead award. Held points were already outside the qualifying score and the pool, so only the lifetime score falls. Legacy reward-eligible points don't apply (reposts were never redeemable before gam2) | Nothing changes: settled points are final |
| **(d) Pending or simulated allocations** (the month not yet closed) | No allocation row exists before a close (shares are computed on read as open pool ÷ outstanding points), so nothing is corrected: the member's projected share falls and, with a fixed pool, everyone else's rises slightly. If the close for the award's month hasn't run yet, the award simply isn't in it | Not applicable |
| **(e) Finalized settlements** (`sim.settlements`, `settlement_lines`, Locked/Unlocked states) | Not applicable | **Never changed.** No clawback, no allocation correction, no change to Locked/Unlocked |

**Important consequence (pilot).** Recognition-only awards (unified economy
off: `economy = false`, not redeemable) are never settled, and with the
unified economy on but advertising off the open pool is 0, so nothing settles
either (`app_founder_close_month` settles nothing without funds). So during
the pilot **every undo of a gam2-v2 repost is "before settlement"**, however
long after the repost. Recommended: accept this literal rule (it is what
`sim.reverse` already does and what D11 says). Alternative: treat the close
of the award's month as the boundary for awards that can't settle
**[to be confirmed: founder]**.

## 4. Effects on progress, counters and intelligence

| Area | Before settlement | After settlement |
|---|---|---|
| **Connection Score** | Falls by the awarded amount | Unchanged |
| **Level** | Recomputed on read; can drop a level (display only, unlocks nothing). Rules 1.1 §6 "Only verified integrity corrections change your score or level" must name this reversal (edited in the 1.2 draft) | Unchanged |
| **Qualification progress** (2,500, excluding points under review) | Unheld award: the qualifying score falls by the amount. Held award: unchanged (already excluded). A consumer qualification already recorded (`sim.qualifications`) **stays** (Rules §6: falling below later doesn't remove it); the founder's review sees the current qualifying score. With the economy off, M5's derived time-to-qualify uses current standing awards, so a crossing that depended on an undone repost moves later | Unchanged |
| **Daily counters (enforced)**: repost count 3, 200 a day, 100 per creator | **The reversed award keeps counting** for that day (counters count award rows with `reverses is null`, whatever their state). Recommended: keep, so repost-and-undo can't recycle capacity. Stated in Rules 1.2 | Same |
| **Counters in observe mode (M5, D10)** | The 200 and the per-action counts aren't applied; the per-creator 100 still is, and the reversed award still consumes it | Same |
| **Shadow-cap figures (M5)** | The replay mirrors enforcement: a reversed award consumed capacity, so it stays in the running totals. Exceedance **value** is reported both gross (all awards) and net of reversals, labelled | Same |
| **Member display** (`today`, `this_month`) | Today these still include reversed awards. M5 should filter display figures to standing awards (`award_state not in ('reversal', 'rejected')`) while enforcement keeps counting them **[to be confirmed in M5 review]** | Unchanged |
| **Intelligence** | Engagement is measured from `analytics.events` independently of points (both the repost and the undo). Points issued and reversed are separate series (reason key `repost-undone:`). Repeated repost-and-undo by one member is a pattern for the abnormal-volume indicator (D13: observation only, never automatic) | The undo appears in engagement only |
| **Home and Discover** | Home anchoring uses `repost_firsts` (unchanged); the card stops showing the member's attribution. Discover's repost lift counts only current reposts | Same |

## 5. Never twice

Unchanged and sufficient: the award key `repost:<member>:<post>` is unique in
`sim.points_ledger`, and `sim.award_core` refuses a second award while an award
row for the member, post and action exists (`reverses is null`, any state). A
reversal never deletes that row (append-only), so repost → undo → repost earns
once and reverses at most once; the reversal's own key
`repost-undone:<award id>` makes a second reversal a no-op. Concurrent repost
and undo serialise on the `social.reposts` primary key and the member lock.

## 6. Interaction with the month close

* **Locking:** the reversal takes the member lock
  (`sim.award:<member>`, as awards do) and a **shared** advisory lock on
  `splitpost:sim_close`; the close keeps its exclusive lock. An undo during a
  close waits, then sees the award `settled` and writes nothing; a close that
  starts after an undo committed doesn't include the reversed award. Without
  this, an undo racing a close could leave both a `reversal` and a `settled`
  row on one award.
* **Order of states:** `sim.reverse` already refuses `settled`; the close
  already excludes `reversal` (not in pool).
* **Month boundary:** an award earned in November and undone before the
  November close is reversed; after that close (if it settled), it stays.

## 7. Transition rule (no retroactivity)

* The reversal applies **only to awards whose `rule_version` is gam2-v2** (or a
  later version that keeps the flag), i.e. reposts rewarded under Rules 1.2
  after its effective date. gam2-v2 becomes the active version only at that
  date, after the acceptance round.
* Awards under **gam2-v1** (Rules 1.1) and earlier versions are **never**
  reversed by an undo, even an undo made after the effective date. There is
  no approved legal basis to change the terms of points already given (Rules
  1.1 §11: changes apply going forward only).
* A member who hasn't accepted 1.2 earns nothing (`policies_not_accepted`),
  so there is nothing to reverse.
* A repost undone under gam2-v1 that kept its points can't earn again after
  the transition (the key exists).

## 8. Where it belongs: recommendation

**Inside M5 (`20261231800000`), behind gam2-v2.** M5 already creates gam2-v2
(SP-UX-002 section 7, Package B2; `pilot-caps-assessment.md` section 3 step 6),
already replaces `sim.award_core` and the progress reads, and Rules 1.2 bundles
both changes in one acceptance round. Because the flag is per rule version, the
code is inert until gam2-v2 is activated. Fallback, if the founder approves M5
before the reversal wording: a small separate migration (M7) after Rules 1.2
approval with exactly the same contents.

**Contents (design only):**

1. `alter table sim.connection_rules add column repost_undo_reverses boolean not null default false;`
   gam2-v1 stays false (append-only table; adding a column fires no row
   trigger). M5's gam2-v2 row is inserted with `true`, and gam2-v2's
   `sim.point_rules` and `sim.connection_levels` rows copy gam2-v1's values.
2. `sim.reverse_repost(p_member uuid, p_post uuid)` (server only, no grants):
   take the member lock and the shared close lock; find the award
   `repost:<member>:<post>` with `reverses is null`; return unless its rule
   version has `repost_undo_reverses`; return if its state is `reversal`,
   `rejected` or `settled`; `perform sim.reverse(key, 'repost-undone:' || id)`;
   if `sim.award_held(id)`, insert a release row
   (`'Resolved: repost undone and reversed'`, `released_by 'system:repost-undo'`).
   It runs even while rewards are paused (a pause stops issuance, not
   integrity) **[to be confirmed]**.
3. `create or replace public.app_unrepost(uuid)`: same body, then
   `perform sim.reverse_repost(v_uid, p_post)`. Not a trigger on
   `social.reposts`, so account deletion (its own reversal path) and moderation
   hides (`hidden:` reversals, restored on appeal) are unaffected, and a creator
   deleting the original post leaves the reposter's award standing (D11 edge
   cases).
4. Reads: display filters in `app_connection_progress` (section 4);
   optionally `app_latest_award` returns `reversed` for a `repost-undone:`
   reversal so the client can say "Repost undone. 5 CP removed."
5. Founder intelligence: reversals by action and day; repost-undo counts per
   member in the abnormal-volume indicator.
6. Tests: undo before settlement (score −5 / −25, out of pool, hold closed);
   undo after settlement (nothing); gam2-v1 award undone after the switch (no
   reversal); redo never earns; concurrent undo and close; counters still
   consumed; observe mode; paused; held migrations untouched
   (`scripts/db/members-unheld-test.sh`).

No new table. The existing `sim.reverse`, ledger, holds and close are reused.

## 9. Rules 1.2 clause (mirrored in the draft, section 2)

> **Undoing a repost.** This applies to reposts whose points were given under
> these rules (rule version gam2-v2), from [Effective date]. If you undo such
> a repost before its points are settled (section 5), its points are removed
> as a reversal (section 8), including the Clique ×5 amount and points under
> review, whose review then ends. Your Connection Score, level and progress
> toward qualification go down by the same amount; a qualification already
> recorded stays. Once the points are settled, they stay, and undoing removes
> only the repost. A repost you undo still counts toward that day's limits.
> Reposting the same post again never earns a second time. Undoing a repost
> whose points were given before [Effective date] never removes them. Points
> for a share outside Splitpost (above) aren't affected. [To be confirmed: while the
> monthly rewards settle nothing, for example without a funded pool, every
> undo is before settlement.]

## 10. Open points

1. **[to be confirmed: founder]** Literal settlement boundary (recommended)
   or the month close for awards that can't settle (section 3).
2. **[to be confirmed: counsel]** Reversal of points under review and of
   points that reached a level (Rules §6 wording).
3. **[to be confirmed]** Reversal while rewards are paused.
4. **[to be confirmed in M5 review]** Display figures net of reversals.
5. How gam2-v2 is activated at the effective date: today only a migration
   sets `sim.reward_settings.rule_version` (`20261230000000:259`); M5 should
   add an audited owner-only setter.
