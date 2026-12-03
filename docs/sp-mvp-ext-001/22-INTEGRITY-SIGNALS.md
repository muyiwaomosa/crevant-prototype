# SP-MVP-EXT-001: loyalty integrity signals and emergency governance (22)

Round 3, stream L. Branch `claude/ext-loyalty-r3`, migration 20270113000000
(held with C2, 20270110000000). Everything here describes the engine code as it
is; nothing in it approves a value. Every number below is **illustrative and
not approved**: it lives in a versioned configuration row
(`sim.loyalty_configs`, `sim.reading_rules`, `sim.loyalty_emergency.max_days`)
whose `approved` flag is false, and the founder approves values separately.

## 1. How a hold is decided

`sim.loyalty_integrity(cfg, member, creator, post, canonical, at)` (C2) runs on
every award. It gathers evidence from two places:

* `sim.integrity_flags` rows about the member (or about the creator with the
  member as the other party) created in the last `hold_flag_lookback_days`
  (14, unapproved);
* open `sim.loyalty_review_signals` on the member, the creator or the post
  (canonical or not) that have no resolution yet.

Each evidence kind is weighed by the configuration in force:

| Weight | When | Effect |
| --- | --- | --- |
| strong | kind is in `integrity_strong_kinds` | one is enough to hold |
| corroborating | kind is a key of `integrity_signal_families` | counts once per family; a hold needs `integrity_min_families` (2, unapproved; the column only allows 2 to 10) |
| not evidence | anything else (`consumption_velocity`) | recorded with the award, never holds |

Then, in order: a confirmed finding refuses the award (`integrity_confirmed`,
class `confirmed_duplicate_or_fraud`); a strong kind holds it (`strong_signal`);
two or more families hold it (`corroborated_signals`); a relationship family
alone, or a mutual Clique, is `legitimate_reciprocal`; anything else is
`legitimate_high_volume`. A hold is temporary: `review_due_at` is
`review_hold_days` (7, unapproved) after the award.

## 2. The strong signals

Same list in loyalty-v0 and loyalty-eb2.

| Kind | Definition (from the code) | Data it uses | Illustrative threshold (unapproved) |
| --- | --- | --- | --- |
| `artificial_playback` | A video session reports more played time than real time has passed (`reported + new > elapsed + 2000 ms`); the session ends as `artificial` and a flag is written (20261230000000, `app_video_session_report`) | `sim.video_sessions` timings for the member's own session | 2 seconds of tolerance |
| `automation` | A review signal raised by a server detector or the founder (`app_founder_loyalty_signal`) that the member's activity is scripted | the signal's member, creator or post and its note | none in code: a person raises it |
| `account_integrity` | Same, about the account itself (shared or taken over account, evasion of an enforcement) | signal row | a person raises it |
| `coordinated_farming` | Same, about a group working together to farm points (usually on the creator) | signal row | a person raises it |
| `near_duplicate` | A post that is a near copy of an earlier one, from `sim.loyalty_near_duplicate_signal` (the interface exists; it answers null: no detector yet) or the founder | the post and its canonical post | none yet |
| `fragmented_content` | One piece of content split into many posts to multiply awards; founder or a future detector | signal row | none yet |
| `other` | A founder signal that fits none of the above, with a written note | signal row | a person raises it |

Exact duplicates (same normalized text) are not a signal: they share one
canonical post and earn once (C2 scenario 9).

## 3. The corroborating signals and their families

| Kind | Family | Definition (`sim.integrity_scan`, 20261230000000) | Data | Illustrative threshold (unapproved) |
| --- | --- | --- | --- | --- |
| `reciprocal_engagement` | relationship | Two members each awarded at least N interactions on the other's posts in the last 7 days | legacy `sim.points_ledger` rows (member, creator, time) | N = 5 each way |
| `pair_concentration` | relationship | At least half of a member's points in 7 days, and at least P, came from one creator | legacy ledger, actions like, save, comment, video, repost, share | P = 50, share 50% |
| `referral_lockstep` | referral | Three or more people registered through one referrer within an hour (7 day scan) | `ops.registrations` (referrer, time) | 3 in 1 hour |
| `repetitive_content` | content | Three or more duplicate comments or repeated posts unrewarded in 7 days | `sim.unrewarded` reasons | 3 |

Possible combinations that hold (two families or more): relationship plus
referral, relationship plus content, referral plus content, or all three.
`reciprocal_engagement` with `pair_concentration` is **one** family and never
holds on its own (C2 scenario 10; 580 F).

## 4. Never a hold on their own

**Reciprocity alone.** Both relationship kinds map to the one family
`relationship`, and a hold needs at least two families
(`integrity_min_families` cannot be below 2). So reciprocity, concentration
or both give one family: the class is `legitimate_reciprocal`, rule
`relationship_signal_uncorroborated`. A pair in each other's Clique with no
flag at all is `legitimate_reciprocal`, rule `mutual_clique`.

**Legitimate high volume alone.** `consumption_velocity` (from
`sim.reading_rules.velocity_flag_10_minutes`, 60 qualifications in 10 minutes
in reading-v0, unapproved) is in neither list, so it is weighed
`not_evidence`. Base points have no cap in either configuration
(`base_cap_enabled` false) and ordinary limits are off. A member reading 40
or 70 eligible posts a week earns base on every one.

**No configuration can change this.** 20270113000000 adds the constraint
`loyalty_configs_never_alone`: reciprocal engagement, pair concentration and
consumption velocity can never be strong kinds; consumption velocity can
never be in a family; and reciprocal engagement and pair concentration must
share one family. C2's own constraint keeps a kind from being both strong and
corroborating. A configuration that breaks either is refused when inserted.

## 5. False positive tests

| Test | Case | Result |
| --- | --- | --- |
| 560 scenario 3 | 70 eligible posts in two weeks | all base (280), no limit, no hold |
| 560 scenario 10 | reciprocal and concentrated, alone | issued, `legitimate_reciprocal` |
| 560 false positives | 40 posts in a week with a velocity flag | every point, `legitimate_high_volume` |
| 560 false positives | two creators in each other's Clique, flagged reciprocal and concentrated | no hold, `legitimate_reciprocal` |
| 580 F | four configurations that would make reciprocity, concentration or velocity hold | each refused by a constraint |
| 580 F | mutual Clique pair, reciprocal and concentrated flags both ways, plus a velocity flag on one: 12 readings | 12 of 12 issued, rule `relationship_signal_uncorroborated` |
| journey 6e | the same on a real stack, and 40 posts with a velocity flag | no hold |
| 560 scenario 10, journey 6f | corroborated (relationship plus referral) | held, then released or declined by the founder with a reason |

## 6. Emergency governance

**Who may act.** The founder, under the actor name recorded in
`sim.loyalty_authority_events` (kind `founder`, seeded as `founder`), or a
delegate the founder recorded with `ops.set_loyalty_delegate(founder,
delegate, scope, days, reason)`: scope `config`, `emergency` or `all`, 1 to
90 days, ending early with `ops.set_loyalty_delegate_revoked`. A delegate
cannot delegate. Every control function (`ops.set_loyalty_config`,
`ops.set_loyalty_emergency`, `ops.set_loyalty_emergency_until`,
`ops.set_loyalty_candidate_in_force`, `ops.set_loyalty_fallback_in_force`)
writes a control event, and a trigger on that table refuses an actor without
authority (`not_authorized`). Another trigger refuses any change to the
version in force or the emergency controls that has no matching event in the
same transaction, so a direct update is refused (`loyalty_control_unrecorded`).
All of these run only from the SQL editor (not callable by members or
visitors).

**Audit trail.** `sim.loyalty_control_events` (append-only): setting, value,
actor, `authority` (founder or delegate), reason (3 to 300 characters), time
and transaction. `sim.loyalty_authority_events` (append-only): every
delegation and revocation with who, scope, expiry and reason. The founder
overview (`app_founder_loyalty_overview`) shows the stored and the effective
controls, the active delegates and the last 20 control events.

**Time limits.** Any emergency control that is on carries `review_by`, at
most `max_days` ahead (14, illustrative, changed only by a reviewed
migration); `ops.set_loyalty_emergency` without a date gets the longest. On
that date the control lapses: `sim.loyalty_emergency_effective()` treats it
as off for the award path and the member's summary. Renewing is the same call
with a new date and a reason, recorded again. Review holds end too: a hold
past its due date that nobody decided is released when no finding was
confirmed and declined when one was (`sim.loyalty_expire_holds`, ledger rows
with the actor `engine`), on the member's next award or by the hand-run hourly
step `scripts/db/schedule-loyalty-holds.sql` (not scheduled anywhere yet).
Nothing stays pending forever.

**What the member sees.** An emergency pause is never shown as a review and
leaves nothing pending:

* earning paused: "Earning is paused for now. Points you already have are
  safe, and nothing is waiting to be added later." and, with the review date,
  "We will review this by <date>."
* bonus paused: "Points boosts are paused for now. You are still earning base
  points on every eligible post."
* a hold: "These points are pending a check. Pending points are not in your
  balance yet; we will tell you the outcome." then "These points were
  confirmed after a check." or "These points were not confirmed after
  review."

The member never sees which signal held an award.

## 7. Related round 3 changes

* The weekly consistency bonus is decided on progress made strictly before
  the reading that triggers it, from qualified readings whose awards were not
  held, declined, refused for a confirmed finding or reversed. An open, a
  like or a brief view is never a qualification (580 A).
* The 14 day replacement cooldown (`replacement_cooldown_hours` 336,
  unapproved) waives only safety removals made at the time: the member's
  block or a report within `safety_report_window_hours` (24) of the removal,
  the creator's block, or the creator's suspension. Adding the creator back
  turns it into an ordinary removal, and after `safety_exempt_max` (3)
  member-initiated safety removals in `safety_exempt_window_days` (30) the
  next one cools as well (580 B). A mute is not a removal.
* loyalty-eb2 is the staging candidate and loyalty-v0 the fallback
  (`sim.loyalty_config_roles`). The candidate goes in force only with
  `ops.set_loyalty_candidate_in_force(actor, reason, 'PUT loyalty-eb2 IN
  FORCE')`; the fallback with `ops.set_loyalty_fallback_in_force`. Neither
  approves the values, and the `clique_loyalty` switch stays off (580 C).
