# 06 Clique loyalty and rewards: assessment, proposed model and simulation

SP-MVP-EXT-001, work package WP5 (requirements LR-01 to LR-08, RI-01 to RI-04,
EC-01 to EC-03; founder decisions D04, D05, D06). Prepared December 3, 2026 on
branch `claude/mvp-ext-loyalty`.

**Status: proposal for founder review. Nothing here is approved.** Every point
value, multiplier, window, cap and cooldown below is illustrative. Connection
Points (CP) stay simulated, have no money value and cannot be redeemed. No
migration, setting, switch, policy or hosted database was changed for this
document. The simulation is a model of behaviour, not a forecast.

Simulation code: `scripts/loyalty-sim/` (plain Node, no dependencies).
Run it with `node scripts/loyalty-sim/run.mjs`; test it with
`node --test scripts/loyalty-sim/*.test.mjs`.

## 1. Summary for the founder

1. **The existing reward machinery is reusable.** The append-only ledger, the
   one-award-per-source rule, the pause switch, rule versions, the
   "unrewarded" record, holds, reversals, integrity flags, the 40:20:40
   split and the simulated month close all fit the loyalty model. What changes
   is *what earns*: a qualified view of a new Clique post, instead of saves,
   comments, reposts and shares.
2. **The source's illustrative numbers (base 4; x1, x1.5, x2, x3 at 0, 2, 4, 8
   weeks; 14 day cooldown) do not work on their own.** Without caps and
   cadence normalization, in the simulation:
   * a creator posting 12 times a day makes one Clique slot worth about
     **110 times** a once-a-week creator's slot, so members are pushed to fill
     their Clique with the busiest posters;
   * a coordinated group of 10 accounts and 3 creators earns **more per
     account than a genuine loyal fan** (6,624 against 5,360 CP in 60 days);
   * farmers, slot cyclers and the coordinated group take about **27%** of all
     CP issued;
   * fans of a once-a-week creator can never advance a tier if consistency is
     a raw weekly count.
3. **Two alternatives tested in the simulation fix most of this.** Both keep
   the base of 4 and the 14 day cooldown, judge consistency as the
   **share of a creator's latest posts a member viewed** (that week's posts, or
   the last 3 if the creator posts less often),
   and cap rewarded posts per creator per week. Abusive accounts' share falls
   to 8 to 10%, the busy-versus-weekly slot gap falls to between 4 and 7 to 1,
   and 58 to 67% of a weekly creator's fans advance a tier (as many as the
   busy poster's fans).
4. **Recommendation for D04: approve the structure, not the numbers.** Build
   the engine with a versioned configuration table, start staging with the
   simpler configuration C (two tiers, x1 then x2 after 4 consistent weeks,
   3 rewarded posts per creator per week, 250 CP a week in all), and set final
   values after a staging run with real telemetry. Implementation can start
   before the decision.
5. **Caps do more than tiers.** Removing the caps from configuration B multiplies
   the farmer's CP by 3.6 and lifts abusive accounts' share from 10% to 26%.
   Caps are not optional.
6. **Viewing telemetry never proves attention.** A member who opens every post
   of 25 busy creators earns 2 to 3 times a genuine fan under every
   configuration, and no rule can tell enthusiasm from farming. Caps bound it;
   review signals find the coordinated cases; nothing removes it.
7. **D05 (goal-aligned content outside the Clique): agree with the source: no CP.**
   It would make AI classification a financial decision, reward keyword
   stuffing, and leak private goals through reward history. Show private
   growth insights instead.
8. **D06 (legacy gam2-v1 points): keep them exactly as they are,** labelled as
   earned under Rules 1.1, with no conversion, repricing or reset. Do not
   publish Rules 1.2 / gam2-v2 as drafted: it tunes a model that is being
   replaced.
9. **Loyalty CP should not take a share of the fan pool during the MVP.** Keep
   the unified economy off. If CP later shares the pool, each CP must end in
   exactly one of two ways: settled as a pool share, or spent in a
   marketplace funded separately. Never both from the same 20%.
10. **UX-48 (resuming gam2-v1 on member Production to demonstrate points)
    conflicts with the revised strategy and is superseded by it: not
    completed, not abandoned.** Its requirement, immediate server-confirmed
    points recognition, stays mandatory in the new model (W8, item E3). It would demonstrate the model being
    retired and create more legacy rows to explain later. Keep Production
    paused; demonstrate the new loyalty model on staging once built
    (section 9).

## Worked examples for founder review

**All values in this section are illustrative and not approved.** They use
configuration C (base 4 CP; x1, then x2 after 4 consistent weeks; at most
3 rewarded posts per creator per week; at most 250 CP per member per week;
14 day slot cooldown), with configuration B noted where it differs (x1.25,
x1.5, x2 at 2, 4, 8 weeks; at most 2 a day and 5 a week per creator; 60 CP a
day; 2 free swaps a month). Every table is produced by the same engine as the
simulation: `node scripts/loyalty-sim/examples.mjs` (scripted, no randomness).
Creator and member names are invented.

**Founder position recorded (December 3):** Production stays paused; values are
set after simulation and staging tests; the structure is reviewed before it
is approved. **UX-48 is superseded by the revised loyalty strategy: not
completed and not abandoned.** Its requirement, **immediate,
server-confirmed points recognition, stays mandatory** in the new model
(item E3 in W8).

### W1. A genuine loyal fan, one week

Jordan has three creators in their Clique: Maya posts every day, Theo on
Monday, Wednesday and Friday, Ada once a week on Wednesday. Jordan has viewed
nearly everything for six weeks, so Maya and Theo are at x2; Ada was added two
weeks ago and is still at x1.

* **What counts:** viewing a new post from a Clique creator (section 4.1).
  Likes, comments and saves are welcome but earn nothing extra.
* **"Shown at once"** is the server's answer to the view report: the award is
  written to the ledger in the same request, and the app shows exactly the
  number the server recorded. **"Confirmed balance"** is the ledger total
  after that row. Nothing is estimated on the phone.
* Maya's 4th post of the week still counts toward Jordan's loyalty with Maya
  but earns nothing, because of the weekly limit per creator (3 under C).
  Under B, Maya's 4th and 5th posts would earn, with at most 2 on any one day.

##### Example 1 data: Jordan, a genuine loyal fan, one week under C

Starting balance 176 CP (earned in weeks 1 to 6). Maya and Theo: x2. Ada (added 2 weeks ago): x1.

| Day | What Jordan does | Shown at once | Confirmed balance | Why |
| --- | --- | --- | --- | --- |
| Mon | Views Maya's new post | +8 | 184 | x2 tier |
| Mon | Likes Maya's post | 0 | 184 | not a loyalty action |
| Mon | Views Theo's new post | +8 | 192 | x2 tier |
| Tue | Views Maya's new post | +8 | 200 | x2 tier |
| Tue | Writes a comment on it | 0 | 200 | not a loyalty action |
| Tue | Opens Monday's Maya post again | 0 | 200 | no: already counted |
| Wed | Views Maya's new post | +8 | 208 | x2 tier |
| Wed | Views Theo's new post | +8 | 216 | x2 tier |
| Wed | Views Ada's weekly post | +4 | 220 | x1 tier |
| Thu | Views Maya's new post (her 4th this week) | 0 | 220 | no: weekly limit for this creator reached (still counts toward loyalty) |
| Fri | Views Theo's new post | +8 | 228 | x2 tier |
| Fri | Saves it | 0 | 228 | not a loyalty action |
| Sat | Does not open the app | 0 | 228 | not a loyalty action |
| Sun | Catches up on Maya's Friday post | 0 | 228 | no: weekly limit for this creator reached (still counts toward loyalty) |
| Sun | The app resends that view after a network retry | 0 | 228 | no: repeated event |

Week total: +52 CP.

### W2. A quiet but consistent consumer

Sam never likes, comments or shares. Sam has Theo (3 posts a week) and Ada
(1 a week) in their Clique, views every post on the days they open the app,
and misses one of Theo's three posts every other week. Sam still reaches x2
with both creators from week 6, the same week as a member who views
everything: two posts in three is still "at least half".

##### Example 2 data: Sam, a quiet consumer under C (views only; no likes or comments)

| Week | Theo (3 a week): CP | Theo multiplier next week | Ada (weekly): CP | Ada multiplier next week |
| --- | --- | --- | --- | --- |
| 1 | 12 | x1 | 4 | x1 |
| 2 | 8 | x1 | 4 | x1 |
| 3 | 12 | x1 | 4 | x1 |
| 4 | 8 | x1 | 4 | x1 |
| 5 | 12 | x2 | 4 | x2 |
| 6 | 16 | x2 | 8 | x2 |
| 7 | 24 | x2 | 8 | x2 |
| 8 | 16 | x2 | 8 | x2 |

Total after 8 weeks: 152 CP from 2 creators.

### W3. Loyalty over 12 weeks: coverage, grace and decay

One member and Theo (3 posts a week). Weeks 1 to 4 steady; a 2 week break
(weeks 5 and 6); back, with one week at 2 of 3 posts; then a 3 week absence
(weeks 9 to 11); back in week 12.

How to read it: each week is judged at the end of the **following** week, so
every post has had its full 7 days. A week is **consistent** when the member
viewed at least half of the creator's latest posts (that week's posts; for a
creator who posts fewer than 3 times a week, the last 3 posts). Each
consistent week adds 1 credit; x2 needs 4 credits.

* **Under C**, the 2 week break costs nothing: two misses within 6 weeks are
  forgiven, and the member is still x2 when they come back. The 3 week
  absence brings further misses, each removing 2 credits, so the relationship
  falls back to x1 and climbs again from there. It is never reset by a single
  bad week.
* **Under B**, only one miss in 4 weeks is forgiven, so the 2 week break
  already costs one step (x1.5 to x1.25), and the 3 week absence ends at x1.
* Earning never stops: on return the member earns at once, at whatever
  multiplier they still hold.

##### Example 3 data (C): one member and one creator who posts 3 times a week, 12 weeks

| Week | Posts viewed | CP earned | Week judged at the end of this week | Share of latest posts viewed | Result | Credit | Multiplier next week |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3 of 3 | 12 | none yet |  |  | 0 | x1 |
| 2 | 3 of 3 | 12 | week 1 | 100% | consistent | 1 | x1 |
| 3 | 3 of 3 | 12 | week 2 | 100% | consistent | 2 | x1 |
| 4 | 3 of 3 | 12 | week 3 | 100% | consistent | 3 | x1 |
| 5 | 0 of 3 | 0 | week 4 | 100% | consistent | 4 | x2 |
| 6 | 0 of 3 | 0 | week 5 | 0% | missed | 4 | x2 |
| 7 | 3 of 3 | 24 | week 6 | 0% | missed | 4 | x2 |
| 8 | 2 of 3 | 16 | week 7 | 100% | consistent | 5 | x2 |
| 9 | 0 of 3 | 0 | week 8 | 67% | consistent | 6 | x2 |
| 10 | 0 of 3 | 0 | week 9 | 0% | missed | 4 | x2 |
| 11 | 0 of 3 | 0 | week 10 | 0% | missed | 2 | x1 |
| 12 | 3 of 3 | 12 | week 11 | 0% | missed | 0 | x1 |

##### Example 3 data (B): one member and one creator who posts 3 times a week, 12 weeks

| Week | Posts viewed | CP earned | Week judged at the end of this week | Share of latest posts viewed | Result | Credit | Multiplier next week |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 3 of 3 | 12 | none yet |  |  | 0 | x1 |
| 2 | 3 of 3 | 12 | week 1 | 100% | consistent | 1 | x1 |
| 3 | 3 of 3 | 12 | week 2 | 100% | consistent | 2 | x1.25 |
| 4 | 3 of 3 | 15 | week 3 | 100% | consistent | 3 | x1.25 |
| 5 | 0 of 3 | 0 | week 4 | 100% | consistent | 4 | x1.5 |
| 6 | 0 of 3 | 0 | week 5 | 0% | missed | 4 | x1.5 |
| 7 | 3 of 3 | 18 | week 6 | 0% | missed | 2 | x1.25 |
| 8 | 2 of 3 | 10 | week 7 | 100% | consistent | 3 | x1.25 |
| 9 | 0 of 3 | 0 | week 8 | 67% | consistent | 4 | x1.5 |
| 10 | 0 of 3 | 0 | week 9 | 0% | missed | 2 | x1.25 |
| 11 | 0 of 3 | 0 | week 10 | 0% | missed | 0 | x1 |
| 12 | 3 of 3 | 12 | week 11 | 0% | missed | 0 | x1 |

### W4. Fairness across publishing frequencies

One fan views every new post of three creators: one posting daily, one
3 times a week, one weekly.

* **Under C**, the fans of the daily and the 3 a week creator earn the same
  (12 CP a week at x1, 24 at x2), because only 3 posts per creator per week
  earn. The weekly creator's fan earns 4, then 8. All three relationships
  reach x2 in the same week (week 6): **how fast loyalty grows does not depend
  on how often the creator posts.**
* **Under the source's values (A-norm)**, the daily creator's fan earns 7 times
  the weekly creator's fan every week, which pushes members to fill their
  Clique with the most prolific posters.
* The weekly creator's fans still earn less per week, because there is less to
  view. Equalizing completely would mean paying for posts that were never
  made; the weekly cap narrows the gap from 7 to 1 to 3 to 1 instead.

##### Example 4 data: one fan who views every new post of three creators, 8 weeks

| Config | Creator | CP in week 1 | CP in week 8 | CP in 8 weeks | First step up from | Top tier from |
| --- | --- | --- | --- | --- | --- | --- |
| A-norm | Daily | 28 | 56 | 336 | week 4 | not in 8 weeks (x3) |
| A-norm | 3 a week | 12 | 24 | 144 | week 4 | not in 8 weeks (x3) |
| A-norm | Weekly | 4 | 8 | 48 | week 4 | not in 8 weeks (x3) |
| B | Daily | 20 | 30 | 200 | week 4 | not in 8 weeks (x2) |
| B | 3 a week | 12 | 18 | 120 | week 4 | not in 8 weeks (x2) |
| B | Weekly | 4 | 6 | 40 | week 4 | not in 8 weeks (x2) |
| C | Daily | 12 | 24 | 132 | week 6 | week 6 (x2) |
| C | 3 a week | 12 | 24 | 132 | week 6 | week 6 (x2) |
| C | Weekly | 4 | 8 | 44 | week 6 | week 6 (x2) |

### W5. Exploit attempts

Figures are from the 60 day simulation (section 5, tables T1 to T9) unless
stated. "Without safeguards" is configuration A read literally.

| Attempt | What the attacker tries | Gain without safeguards | Safeguard that stops it (C) | Result with safeguards | Residual risk |
|---|---|---|---|---|---|
| Fake accounts | Open several accounts and farm with each | Each account earns without limit; a full-time farming account made 15,614 CP in 60 days | Existing membership gates (invitation, adult confirmation, verified email, policy acceptance; registration closed); one award per account and post; 250 CP a week per account; closed-audience and completionist signals; CP is recognition only, so there is nothing to cash out | At most about 1,070 CP a month per account; the farming account made 2,232 in 60 days | Each extra verified account can still earn up to the member cap. Detection depends on review; there is no device fingerprinting, by design |
| Coordinated group with creators | 10 accounts and 3 creators view each other's frequent posts | 6,624 CP per account, more than a genuine loyal fan (5,360) | 3 rewarded posts per creator per week; member cap; closed-audience and reciprocal signals; holds after review | 468 CP per account (the loyal fan: 1,128); all 13 accounts flagged for review | A group that mixes in ordinary creators and members is harder to flag |
| Creator over-posting | Post 12 low-effort items a day so their fans earn more and farmers add them | One Clique slot for that creator is worth 257.5 CP a week, against 2.3 for a weekly creator | 3 rewarded posts per creator per week; high-volume posting signal | 13.2 against 3.0 a week | Three low-effort posts a week look like any ordinary creator |
| Open-and-scroll farming | Scroll through every post of 25 busy creators just long enough to qualify | 15,614 CP, 2.9 times the loyal fan | Visible, active-view thresholds; page visible with recent interaction; rate limit; only Clique creators, only new posts, only within 7 days; per creator and member caps; completionist signal | 2,232 CP, 2.0 times the loyal fan | **Cannot be eliminated**: telemetry cannot tell enthusiasm from farming. Caps bound it |
| Replay or retry | Send the same view again, or resend it with a new event id | Every resend would award | Unique key per member and post; event ids remembered; refused awards recorded and never granted later | 7,647 resends refused; 0 second awards | None in the ledger. Fabricating a first view is the open-and-scroll case |
| Slot cycling | Keep swapping Clique creators to harvest fresh backlogs | 3,856 CP; under B's rules with no cooldown, 3,584 | Only posts published after joining count; 14 day lock on a freed slot; tier restarts | 1,248 CP; the naive cycler ends with 5 creators in its Clique | B's 2 free swaps a month allow a little cycling by design |
| Leave and rejoin | Remove a creator and add them back to restore or keep a multiplier | The multiplier would come back at once | The tier belongs to that membership; rejoining starts at x1; an ordinary removal locks the slot for 14 days (W6) | Back to x1, at least 5 weeks to regain x2 | None for the multiplier; the member only loses |

### W6. Clique replacement

A member with a full Clique of 25 (creators c1 to c29, invented):

* **Removing always works**, at any time, with or without a reason.
* An ordinary removal **locks the freed slot for 14 days**. The member keeps
  every other creator and can still see the removed creator's posts; they just
  cannot fill that slot yet. (Under B, the first 2 removals in 30 days are free
  swaps with no lock.)
* **No tier transfer:** a tier belongs to that member and that creator. It
  never moves to the replacement, and re-adding the same creator starts at x1.
* **Safety exceptions:** blocking or reporting a creator, or a creator removed
  by moderation for harming members (or leaving), frees the slot at once with
  no cooldown.

##### Example 6 data: Clique replacement under C

| When | What the member does | Result |
| --- | --- | --- |
| Day 42 | Clique is full (25). c1 is at x2 | x2 |
| Day 42 | Removes c2 (changed their mind) | allowed; freed slot locked until day 56 |
| Day 43 | Tries to add c26 | refused: slot cooling down until day 56 |
| Day 56 | Tries to add c26 again | added, starts at x1 |
| Day 57 | Removes c1 (was x2) | allowed; slot locked until day 71 |
| Day 60 | Tries to re-add c1 | refused: slot cooling down |
| Day 71 | Re-adds c1 | added at x1: tier restarts, nothing transferred |
| Day 72 | Blocks c3 | allowed; no cooldown |
| Day 72 | Adds c27 in that slot | added at once |
| Day 73 | Reports c4 | allowed; no cooldown |
| Day 74 | c5 is removed by moderation for harming members | no cooldown |
| Day 74 | Adds c28 and c29 | both added at once |

### W7. Weaknesses found in the initial simulation, and the fixes

"Before" is the source's illustrative configuration read literally (A-raw or
A-norm); "after" is C, with B in brackets.

| Weakness found | How the recommended model fixes it | Before | After: C (B) |
|---|---|---|---|
| Busy posters make Clique slots unequal | At most 3 rewarded posts per creator per week (B: 5) | Slot value 110 to 1, busy poster against weekly creator (A-raw) | 4.4 to 1 (6.6 to 1) |
| Coordinated groups out-earn genuine fans | Per creator and per member caps; closed-audience and reciprocal signals | 6,624 CP per group account against 5,360 for the loyal fan | 468 against 1,128 (690 against 1,398) |
| Abusive accounts take a large share of all CP | Caps, published-after-joining rule, cooldown, signals | 26.6% to 27.7% | 7.8% (10.3%) |
| Fans of a weekly creator can never advance with a raw weekly count | Consistency as the share of the creator's latest posts viewed; weeks without posts are neutral | 0% above the first tier (A-raw) | 58% (67%); the busy poster's fans: 54% (56%) |
| One missed week resets the streak | Grace for 2 misses in 6 weeks (B: 1 in 4), then 2 credits of decay per further miss | The 2 week break cost 36% of the loyal fan's CP (A-norm), for an absence of 23% of the days | 16% (21%) |
| Backlog harvesting by cycling the Clique | Only posts published after joining; 14 day slot lock; tier restarts | Cycler 3,856 CP | 1,248 (1,848) |
| Issuance about 2.5 times today's level | Caps and a flatter top tier | 1,055 to 1,152 CP per active ordinary member a month | 449 (449), close to a casual gam2-v1 member (about 450) |
| CP concentrated at the top | Same | Top 10% hold 32.6% to 34.3%; Gini 0.47 to 0.49 | 23.4%, 0.35 (24.6%, 0.36) |
| The top tier is invisible in a 60 day pilot | Two tiers, the top one after 4 consistent weeks | x3 never reached in 60 days | x2 from week 6 (B: x2 only after 8 weeks) |
| Found while preparing these examples: a fixed 4 week window hid an absence for weeks, then kept marking a returning member who viewed everything as "missed" for two more weeks | Judge each week on the creator's latest posts (that week's, or the last 3 if fewer), so an absence and a return both show at once, and the rule is one sentence a member can understand | First draft (B, fixed 4 weeks): 79% of the weekly creator's fans above the first tier; break member lost 17% | 58% (67%), still level with the busy poster's fans; break member lost 16% (21%) |

### W8. Structure for approval (one page)

Approve, change or reject each item. Numbers in brackets are illustrative
placeholders, set after staging tests; they are not part of the approval.

| # | Item | Decision |
|---|---|---|
| | **Qualified engagement, per format** | |
| Q1 | Text: the post is at least half visible (or fills at least half the screen when taller), the page is visible, the member interacted in the last (30) seconds, for at least (3) seconds, a little longer for long posts, capped at (10) | |
| Q2 | Photo: the same visibility rule, at least (2) seconds; several photos in one post are one post | |
| Q3 | Video: unique, non-overlapping playback while visible, at least (half the video or 30 seconds, whichever is shorter) and at least (5) seconds; muted counts; autoplay counts only after the member interacts | |
| Q4 | Accessibility: screen reader or keyboard focus counts as visible; zoomed screens use the "fills half the screen" rule; never a forced like, comment or quiz | |
| Q5 | Never qualifies: own posts, creators outside the Clique, background tabs, fast scrolling past, more views per minute than a person can make | |
| Q6 | Member text says "viewed" or "watched", never "read"; the Rules say viewing data does not prove attention | |
| | **Eligibility and awards** | |
| E1 | Only posts published after the creator joined the member's Clique, viewed within (7) days of publication | |
| E2 | One award per member and post: base (4) CP times the tier, whole points; likes, comments, saves, follows, Clique joins and logins earn nothing extra; raw reposts and shares earn nothing | |
| E3 | **Immediate, server-confirmed recognition (mandatory):** the server decides and writes the award in the same request as the view report; the app shows the server's "+N" and confirmed balance at once; nothing is estimated on the device; pending or held points are shown apart and are not confirmed CP | |
| | **Consistency** | |
| C1 | Tiers belong to one member and one creator | |
| C2 | A consistent week: the creator posted that week and the member viewed at least (half) of the creator's latest posts (that week's, or the last (3) if fewer) | |
| C3 | A week with no new posts is neutral: no credit, no penalty | |
| C4 | Each week is judged one week later, so every post has had its full window; tiers change at most weekly | |
| C5 | Tiers (C: x1, then x2 after 4 consistent weeks; B: x1, x1.25, x1.5, x2 after 2, 4, 8) | |
| C6 | Grace: (2 misses in 6 weeks) forgiven; then each miss removes (2) credits; never a full reset for one miss | |
| C7 | No loss-framed reminders (such as "your x2 expires tomorrow") | |
| | **Clique** | |
| K1 | Capacity 25 (unchanged) | |
| K2 | Removing, unfollowing and blocking are always allowed | |
| K3 | An ordinary removal locks the freed slot for (14) days; optionally (2) free swaps a month | |
| K4 | No cooldown after a block, a report, a creator removed for harm, or a creator who leaves | |
| K5 | No tier transfer; rejoining starts at the first tier | |
| | **Anti-farming safeguards** | |
| F1 | One award per member and post; replayed or resent events refused; refused awards recorded and never granted later | |
| F2 | At most (3) rewarded posts per creator per week (B: 2 a day, 5 a week) | |
| F3 | At most (250) CP per member per week (B: 60 a day) | |
| F4 | No cap on the total a creator's fans earn together | |
| F5 | Review signals: slot cycling, closed audience, reciprocal ring, high-volume posting, completionist pattern; for a person's review only, never automatic | |
| F6 | Reversals for removed content or confirmed fraud, as new ledger rows, appealable | |
| F7 | Existing membership gates stay (invitation, adult confirmation, verified email, policy acceptance) | |
| | **Economics** | |
| M1 | CP stays simulated recognition for the MVP; unified economy off; no fixed value | |
| M2 | If CP ever shares the fan pool, each CP is either settled as a pool share or spent in a separately funded marketplace, never both | |
| M3 | Creators' 40% share never depends on loyalty CP | |
| M4 | gam2-v1 points kept as earned, labelled, not converted (D06) | |
| M5 | No CP for goal-aligned content outside the Clique; private insights instead (D05) | |

**Where E3 is met.** The pieces exist and are reused: the view report calls
`sim.award` and returns the award in the same response, as
`app_video_session_report` already does for video (status and points);
`app_latest_award` (`20261230000000`) reads back the server's own award; the
UX-41 store (`src/app/pointsStore.ts`) and recognition message
(`src/app/recognition.tsx`) add an award only once the server has confirmed
it, by exactly the recorded amount, and keep pending or held points apart.
The "Shown at once" column in W1 is the engine's synchronous award.

## 2. What exists today (gam2-v1), read from the migrations

| Piece | Where (migration) | What it does today |
|---|---|---|
| `sim` schema, `sim.points_ledger` | `20261205000000_rewards.sql` | One append-only ledger for every award, review, reversal and settlement. `source_key` is unique, so each source awards at most once. Updates and deletes are refused by trigger. |
| `sim.point_rules` | `20261205000000`, extended in `20261230000000` | Versioned point table. gam2-v1: like 0, save 2 (Clique 10), meaningful comment 3 (15), video completion 3 (15), repost 5 (25), verified external share 5 (25), original post 0, qualified referral 20; follow, Clique, post open and ad view 0. Per-action daily counts 5/5/5/3/3/2. |
| `sim.connection_rules` | `20261230000000` | Per version: Clique multiplier 5, minimum Clique age 24 hours, 200 CP a day, 100 CP a day from one creator, qualification target 2,500, video 90% and 10 seconds, share verification, 7 day duplicate window, Toronto day. Append-only. |
| `sim.reward_settings` | `20261205000000`, `20261230000000`, `20261231800000` | `paused` (true on Production), `rule_version` (gam2-v1), `unified_economy` (false), `original_posts_in_pool` (false), and the M5 settings `aggregate_caps_enforced` and `creator_cap_enforced` (both true), changed only through `ops.set_economy_setting` with an actor and reason recorded in `sim.economy_events`. |
| `sim.award` and `sim.award_core` | `20261230000000` (body), renamed in `20261231300000`, revised in `20261231800000` | Every CP passes `sim.award`: pause first, then policy acceptance (otherwise recorded as `policies_not_accepted`), then `sim.award_core`: rule lookup, own content refused, source key unused, share verification, per-member advisory lock, once per member, post and action, per-action count, Clique x5 if the creator has been in the Clique for 24 hours continuously, 200 a day, 100 per creator a day, insert. |
| `sim.unrewarded` | `20261230000000`, extended later | Actions that happened but earned nothing, with the reason and (M5) the points they would have earned. The source key is taken, so they are never rewarded later. |
| Capture triggers | `sim.capture` (`20261205000000`), `sim.capture_connection` (`20261230000000`) | Award from authoritative tables: comments (with reversal on delete), saves, reposts, shares, follow events (referrals), likes, posts. |
| Video completion | `sim.video_sessions`, `app_video_session_start/report` (`20261230000000`) | Server-issued session; the client reports visible playback intervals; the server merges them, refuses more playback than real elapsed time, and awards once at 90% coverage. Documented as "never proof of attention". |
| Verified external share | `sim.share_links`, `app_share_link`, `app_open_shared` | A share earns only when another signed-in member opens the link and then engages. |
| Viewed state | `social.post_views`, `app_mark_viewed` (`20261121000000`), `src/app/ViewTracker.tsx` | Records the first view of a post (50% visible for 2 seconds, or 3 seconds of video). Its table comment says: **"never used for Connection Points or monetary rewards."** |
| Clique | `social.clique_members` (`20261117000000`, cap 25 since `20261120000000_inner_clique.sql`) | Follow required, at most 25 open memberships, history append-only, 120 Clique changes an hour. No cooldown and no removal reason today. |
| Connection Score and levels | `sim.connection_levels`, `sim.qualifying_score` (`20261230000000`) | Lifetime CP; levels at 0, 100, 500, 2,500, 10,000, 25,000 (display only). |
| Qualification and release | `sim.qualifications`, `sim.release_qualified`, `sim.released`, financial holds (`20261217000000`, `20261218000000`, `20261231100000`) | Under the unified economy a supporter qualifies at 2,500 CP plus founder approval; settled allocations stay Locked until then. Progression switch off. |
| Unified economy | `sim.in_pool`, `sim.outstanding` (`20261230000000`) | Off: contribution CP is recognition only and never enters the pool. On: every economy award not on hold shares the pool. |
| Revenue split and fan pool | `sim.split`, `sim.revenue_entries`, `sim.open_pool_cents`, `app_founder_close_month` (`20261205000000`) | Content-associated advertising: 40% creator, 20% fan pool, 40% Splitpost; feed advertising 100% Splitpost. The fan pool is **one platform-wide pot**, valued at pool divided by points taking part, allocated at a monthly close that must reconcile to the cent. Advertising is off, so the pool is 0. |
| Reversals and restorations | `sim.reverse`, moderation (`20261207000000`), `sim.reverse_repost` (`20261231800000`) | A reversal is a new negative row; a restoration is a `restored:` row; neither counts toward caps. The repost undo reversal applies only to versions with `repost_undo_reverses` (none active). |
| Integrity | `sim.award_holds`, `sim.integrity_flags`, `sim.integrity_scan` (`20261230000000`) | Founder holds on single awards (economy awards only); deterministic flags: reciprocal engagement, pair concentration, referral lockstep, repetitive content, artificial playback. Review prompts, never automatic penalties. |
| Rule version switch | `ops.set_rule_version`, `sim.rule_version_events` (`20261231800000`) | Owner-only version change with actor and reason. |
| Pending drafts | `docs/sp-ux-002/policy-drafts/REWARDS-RULES-1.2-*` and `pilot-caps-assessment.md` on `origin/claude/sp-ux-002-assessment` | gam2-v2 with values identical to gam2-v1, the 200 and per-action counts observed rather than enforced during the pilot, the 100 per creator kept, repost undo reversal, a fixed pool disclosure. Not published. |

## 3. Reuse, extend, refactor, retire (proposed only)

| Component | Proposal | Why |
|---|---|---|
| Append-only ledger, unique `source_key`, `sim.award_state` | **Reuse** unchanged | Already gives one award per source, replay safety and an audit trail (LR-06, RI-01). |
| `sim.point_rules` | **Extend**: a new action (for example `clique_post`) with the base value, in a new rule version (for example `loy-v1`); every existing action set to 0 in that version | Old versions stay reproducible; history keeps its version label. |
| `sim.connection_rules` | **Extend** with a companion append-only table (for example `sim.loyalty_rules`) holding tiers, coverage threshold, latest-posts window, grace, decay, eligibility window, cooldown, free swaps and caps per version | Values change without code; D04 can stay open while the engine is built. |
| Clique x5 after 24 hours | **Retire** for the new version (kept for gam2-v1 history) | Replaced by relationship tiers. The 24 hour wait is no longer needed because only posts published after joining are eligible. |
| `sim.award` gate order (pause, policy acceptance, own content, source key, lock) | **Reuse** | Same safety order. |
| `sim.award_core` | **Refactor**: call a separate `sim.award_loyalty` from `sim.award` for the new action rather than growing `award_core` further | `award_core` is already long and carries three generations of rules; a separate function is easier to review and test. |
| Capture triggers on saves, comments, reposts, shares, likes | **Retire as earning** under the new version (the triggers stay; the rule rows are 0) | LR-02: likes, saves, follows, joins, logins and repeats do not stack base rewards. LR-08: raw reposts and shares no longer earn. |
| Video completion sessions | **Reuse** as "unique qualified playback", with a loyalty threshold in the new config | Server intervals and the elapsed-time check already exist. |
| `social.post_views` and `ViewTracker` | **Extend**: a stricter, server-recorded qualified view (section 4.1) in its own table; `post_views` stays a UX signal | Its comment promises it is never used for CP; that promise should stay true for that table. Using viewing for CP is a **privacy notice and Rules change**. |
| Verified external share | **Retire from earning**; keep the verification for the separate advocacy path (LR-08) | Reviewed separately. |
| Qualified referral (20 CP, founder review) | **Reuse** unchanged as a separate path | Not part of loyalty. |
| `sim.unrewarded` | **Extend** reasons: `outside_window`, `published_before_join`, `pair_weekly_cap`, `member_weekly_cap`, `already_counted` | Members and the founder can see why something did not earn. |
| 200 a day, 100 per creator a day, per-action counts | **Refactor** into per relationship and per member caps (section 4.8); reuse the M5 enforce or observe pattern and `ops.set_economy_setting` | The old caps were calibrated for cheap actions, not views. |
| `ops.set_rule_version`, `sim.rule_version_events` | **Reuse** to switch to the loyalty version | Audited already. |
| gam2-v2, Rules 1.2 draft, `repost_undo_reverses` | **Retire** (do not publish); carry over the general clauses (prospective changes, fixed pool disclosure, reviews) into a Rules 1.3 draft | Reposts no longer earn; tuning gam2-v1 is wasted effort. |
| Holds, flags, `sim.integrity_scan` | **Extend** with new flag kinds: slot cycling, closed audience, high volume posting, completionist pattern | Section 4.9; simulated in T7. |
| `sim.reverse`, moderation reversal and restoration | **Reuse** | Hidden or removed posts reverse their loyalty awards; restoration brings them back. |
| Connection Score, levels, 2,500 qualification target | **Refactor (recalibrate)** in a new version, prospectively | Thresholds were set for gam2-v1 issuance. At the simulated issuance of configurations B and C, an ordinary member needs about 6 to 7 months to reach 2,500 (section 6). |
| Progression, qualification records, Locked and Unlocked, financial holds | **Reuse** unchanged, switch off | Not affected unless loyalty CP enters the pool. |
| 40:20:40 split, pool, valuation, month close | **Reuse** unchanged | Whether loyalty CP shares the pool is a separate decision (section 4.12). |
| `social.clique_members` | **Extend**: removal reason, slot lock (cooldown), safety exceptions | LR-05. |
| UX-41 live points, My Split, Boost, schedule, tour | **Refactor** copy and screens | They describe gam2-v1 actions and limits. |
| Discover affinity (M6), Post Connection Score (M6b) | **Unchanged**; must never read CP | DI-05: no ranking based on reward balance. |
| Founder Control Center and reconciliation functions | **Extend** with the loyalty config view and signals | Observation only. |

## 4. Proposed loyalty model

"Choose your Clique. Engage consistently. Earn points." The model below is a
proposal; the simulated configurations in section 5 fill in illustrative
numbers.

### 4.1 Qualified engagement, by format

The server decides what qualifies; the app only reports what it observed.

| Format | Proposed qualified engagement (thresholds to be validated) |
|---|---|
| Text | The post is at least half visible, or fills at least half the screen if it is taller than the screen, for a minimum time while the page is visible and the member has interacted in the last 30 seconds (scroll, tap or key). The minimum could grow with length, for example 3 seconds plus a little per 50 words, capped at about 10 seconds. |
| Photo | The same visibility rule with a shorter minimum (for example 2 seconds). Several photos in one post are one post. |
| Video | Unique, non-overlapping playback while the page is visible, reusing `sim.video_sessions`: for example at least half the video or 30 seconds, whichever is shorter, and at least 5 seconds. Muted playback counts (captions users), but autoplay counts only after the member has interacted with the video or page. |
| Never qualifies | A background tab or locked phone; a post scrolled past quickly; your own post; a post from a creator not in your Clique; more qualified views per minute than a person can do (a rate limit, refused not rewarded). |

**Accessibility.** Screen reader or keyboard focus on a post counts as
visible. Zoomed or magnified screens use the "fills half the screen" rule. If
playback speed controls are ever added, the existing "no more playback than
elapsed time" check would wrongly flag 1.5x or 2x viewers as artificial, so it
must measure content covered rather than wall time. There is no forced
comment, like or quiz.

**What telemetry can and cannot show.** These signals show that a post was on
screen while someone used the app. They never prove attention, reading or
benefit. Member text should say "viewed" or "watched", never "read" or
"engaged with", and the Rules should say so plainly (RI-04).

### 4.2 New content eligibility

* Only **posts published after the creator joined the member's Clique** are
  eligible. This removes the "add, harvest the backlog, remove" trick and
  makes the 24 hour Clique wait unnecessary.
* A post must qualify **within 7 days of publication**. Older posts stay
  visible and enjoyable; they just do not earn.
* Reposts point to the original post (as today). A repost earns only if the
  original's creator is in the member's Clique, and the original is the post
  that counts.
* Editing a post does not make it new. A hidden or removed post reverses its
  awards; a restored one brings them back (existing path).

### 4.3 One base award per unique qualified post per member

One award per member and post, ever, keyed by member and post. The base is
multiplied by the relationship's current tier and rounded to whole points.
Likes, saves, comments, follows, Clique joins and logins earn nothing extra
(LR-02). A second view, a replayed event, or the same view sent with a new
event id is refused (`already_counted`, `replayed_event`).

### 4.4 Relationship tiers, normalized for creator cadence

Tiers belong to one member and one creator. They advance on **consistency**,
not on elapsed time and not on raw counts.

* **A consistent week** is a week in which the creator published at least one
  eligible post and the member viewed, within 7 days, **at least half of the
  creator's latest posts**: that week's posts, or the last 3 posts if the
  creator posted fewer than 3 that week. A creator who posts once a week is
  therefore judged on their last 3 posts, not on one (T9: 52% of their fans
  advance when each week stands alone, 67% with this rule).
* A first draft pooled a fixed 4 weeks instead. It let slightly more weekly
  creators' fans advance (79%), but it hid an absence for weeks and then kept
  marking a returning member who viewed everything as "missed" (found while
  preparing the worked examples, W7). The latest-posts rule reacts at once and
  fits in one sentence.
* **A week with no new posts is neutral**: no credit, no penalty. A creator
  who posts rarely never costs their fans a tier.
* Each consistent week adds one **credit**. Tiers unlock at credit thresholds.
* Week w is judged at the end of week w+1, so every post has had its full
  7 days. Tiers therefore change at most once a week. They can be computed
  when the next award is made, from stored qualified views, so **no scheduled
  job is needed** (the project has no pg_cron today).

Why not raw counts: with "3 posts consumed this week", fans of a once-a-week
creator can never advance (0% in T2 and T9), and a quiet member who reads
every post of a slow creator is treated as disloyal.

### 4.5 Grace and decay

* **Grace:** one missed week (B) or two (C) within a rolling window costs
  nothing.
* **Decay, not reset:** a further miss removes 2 credits (about one tier).
  A member is never thrown back to the start by one bad fortnight.
* The literal reading of the source (a streak that resets on any miss) is
  harsh: the member who took a 2 week break lost 36% of the loyal fan's CP
  under A-norm, against 21% (B) and 16% (C), while the break itself was 23% of
  the days.
* **Simpler alternative worth considering:** a member-declared "break" (for
  example up to 14 days a quarter) that freezes every tier. It is easier to
  explain than grace windows, but needs a small UI.
* **No loss-framed nudges.** No notifications such as "your x2 expires
  tomorrow". Streak anxiety is a known manipulation pattern and conflicts
  with "never trapping members".

### 4.6 Clique capacity, replacement and safety

* **Capacity 25** (unchanged).
* **Removal is always allowed**, as are unfollow and block.
* **Replacement cooldown:** a slot freed by an ordinary removal cannot be
  refilled for 14 days. Configuration B also allows 2 free swaps per 30 days,
  so a member who simply changes their mind is not punished.
* **No multiplier transfer:** the tier belongs to the relationship. Rejoining
  starts at the first tier. There is no restoration on rejoining.
* **Safety exceptions: no cooldown** when the member blocks or reports the
  creator, when the creator is found to have caused harm (moderation), or
  when the creator leaves or is suspended.
* T6: with no cooldown, the slot cycler earns 3,584 CP; with 14 days, 1,848;
  with 30, 1,200. The loyal fan, who never swaps, is unaffected at every
  value. A cooldown longer than 14 days adds little protection and more
  friction.

### 4.7 Duplicate and replay protection

Reuse what exists: a deterministic source key per member and post, a unique
index, a per-member advisory lock, the event id seen-set, and
`sim.unrewarded` so a refused award is never granted later. Qualified views
should be recorded server-side with the server's time; client timestamps are
never trusted. In the simulation, 7,647 replayed or resent events were all
refused (T5).

### 4.8 Caps

| Cap | B | C | Why |
|---|---|---|---|
| Rewarded posts per creator per day | 2 | none | Smooths bursts. |
| Rewarded posts per creator per week | 5 | 3 | The main fairness tool: stops a 12-posts-a-day creator being worth 100 times a weekly creator. |
| CP per member per day | 60 | none | Bounds volume farming across many creators. |
| CP per member per week | none | 250 | One number members can understand. |

Recommendation: per relationship and per member caps only. **Do not cap the
total CP a creator's fans can earn together**; that would penalize popular
creators' fans for the creator's popularity. Keep the M5 pattern (enforce or
observe, audited) so caps can be observed on staging before being enforced.

### 4.9 Anti-farming signals (review only, never automatic)

| Signal | Proposed rule (illustrative) | Simulated result (T7) |
|---|---|---|
| Slot cycling | 8 or more Clique removals within 30 days | Flags the replacer only. |
| Closed audience (collusion) | A creator with 15 or fewer qualified fans, each of whom depends on that cluster for 60% or more of their CP | Flags all 10 group accounts and all 3 group creators. |
| Reciprocal ring | Two accounts that each earn from the other's posts | Flags the group creators. |
| Low effort, high volume posting | More than 6 posts a day on average | Flags the excessive poster (a question, not a verdict: posting a lot is allowed). |
| Completionist pattern | 97% or more of eligible posts qualified across 10 or more creators | Flags the farmer and the replacer; not the genuine loyal fan. |

No false positives among 150 ordinary members and 40 ordinary creators in the
simulation. Real groups are less tidy than the simulated one (they would mix
in ordinary creators), so expect both misses and false positives in practice.
Signals are inputs to a person's review, with holds as the only tool, as in
Rules 1.1 section 8.

### 4.10 Reversals and appeals

Reuse `sim.reverse`: a hidden or removed post reverses its loyalty awards for
every member; a restoration returns them; a confirmed fraud finding reverses
the affected awards after review. Each reversal is a new row with a reason,
shown in the member's history, and appealable through the existing appeal
path. Reversals lower tier credit only when the qualified view itself is
found invalid, never because a creator's post was later removed (the fan did
nothing wrong).

### 4.11 Previously accumulated gam2-v1 points

See D06 (section 8). Recommended: keep them exactly as earned, labelled
"earned under Rules 1.1 (gam2-v1)" in the history; no conversion, repricing or
reset; they stay in the one CP balance and lifetime score, but no
relationship tier is seeded from them (everyone starts loyalty tiers at the
first tier on launch day).

### 4.12 Economics: 40:20:40 and the fan pool

* **Today the fan pool is one platform-wide pot**: 20% of net revenue from
  advertising shown with creators' content, shared at the monthly close
  across the points taking part. With the unified economy off (Production),
  contribution CP never enters it.
* **If loyalty CP shared the pool**, a member's share of every creator's ad
  revenue would follow how many Clique posts they view. That rewards volume
  and moves money towards members who follow busy creators. It also creates a
  money-like incentive to farm views, which telemetry cannot police (point 6
  of the summary).
* **Recommendation for the MVP: loyalty CP is recognition only; unified
  economy stays off.** Use the pilot to measure behaviour without a cash-like
  incentive.
* **Later options** (each a separate founder decision): (a) the existing
  pool-share model with loyalty CP, floating value, monthly settlement;
  (b) per-creator fan pools, where 20% of the revenue on one creator's content
  goes to that creator's Clique fans in proportion to their CP on that
  creator (aligned with "fans share in their creator's success", but small
  amounts and more complexity); (c) keep the pool separate from CP and fund
  a future marketplace from it.
* **No double funding.** Each CP can end in exactly one way: settled as a pool
  share (the existing `settled` row, unique per award) **or** spent in a
  marketplace, never both. A marketplace funded from the fan pool must spend
  the member's *settled allocation*, not issue a second claim on the same
  20%. A marketplace funded by merchants or by Splitpost's 40% is a different
  budget and must be shown as such.
* **Creators' 40% is unaffected.** Loyalty CP must never change a creator's
  share; otherwise creators would be paid per view and the incentive to post
  low-effort volume returns.

### 4.13 Future marketplace liability

* **Points are not money.** No fixed value, no cash conversion, no promise of
  partners (EC-01). Balances and mock offers are labelled Simulated.
* **Floating value bounds liability.** The existing design values a point at
  pool divided by points, so total value can never exceed the pool. A fixed
  redemption rate (for example "1,000 CP = $1") creates a liability equal to
  outstanding CP times the rate times the share members are expected to
  redeem. That needs a reserve, accounting review of breakage (points never
  redeemed may only be recognized as such with reliable history), and
  counsel review of expiry and consumer protection rules, which vary by
  province.
* **Scale check, hypothetical only:** at a hypothetical 0.1 cent per CP,
  configuration A's issuance (about 1,050 to 1,150 CP per active ordinary
  member a month) would be about $1.10 per member per month; B or C (about
  450 CP) about $0.45. If funded from a 20% fan pool, $0.45 needs about
  $2.25 of content advertising net revenue per active member per month. These
  are not proposals; they show why issuance should be fixed before any rate
  is ever discussed.

### 4.14 D05: should goal-aligned content outside the Clique earn CP?

The source recommends no extra award, private growth insights only.
**Assessed honestly, that is right for the MVP.**

| For awarding it | Against |
|---|---|
| Encourages members to explore content that serves their goals. | Eligibility would depend on AI labels; the source itself forbids AI-only financial eligibility (LR-07). Classification errors would become reward errors and appeals. |
| Helps new creators with no Clique fans yet (cold start). | Creators would be rewarded for keyword stuffing and goal-tagging ordinary posts; DI-05 forbids ranking on rewards, but rewards would still steer production. |
| | A reward history that shows "goal-aligned" earnings reveals private goals (PS-01) to anyone who sees the history, and to the member's own sense of being watched. |
| | It adds a second earning path to explain, cap and police, and dilutes "choose your Clique". |

Better tools for the same aims: private growth insights ("you explored 3
creators on your priorities this week"), Discover recommendations, and the
creator supply plan in WP4. Revisit after the pilot with real data.

### 4.15 Where the proposal adds unnecessary complexity or risk

1. **Four tiers per relationship times 25 relationships** gives a member up to
   25 different multipliers. Two or three tiers are enough to feel progress.
   The top tier at 8 weeks is invisible in a 60 day pilot anyway: nobody
   reached x3 in 60 days under A (T2), because week 8 is judged in week 9.
2. **Tiers without cadence normalization are unfair and gameable.** If the
   founder does not want the normalization logic, the honest alternative is
   no tiers at all: a flat base with a weekly per-creator cap.
3. **Paying for views** turns a private UX signal into a reward input: a
   privacy notice change, a Rules change (Rules 1.1 lists "opening a post" as
   0 CP), and an incentive to auto-scroll. Caps and review are the
   mitigation; there is no technical fix.
4. **Real-time CP plus weekly tiers** is fine; real-time *tier* changes are not
   needed and would cost more.
5. **The qualification target (2,500) and levels** were tuned to gam2-v1. Any
   new configuration changes how long they take; recalibrate prospectively in
   the same version rather than leaving a hidden schedule change.
6. **Streak mechanics and loss-framed messages** would be manipulative. Use
   grace and decay, and never notify about a tier at risk.

## 5. Simulation

### 5.1 Method

* **Deterministic.** The community is built from a seeded generator; every
  behavioural choice (does this member visit today, would they view this post)
  is a hash of the seed, member and post, so every configuration sees the
  same people making the same choices. Only the rules differ. The default
  seed is 20261203; `--seed` changes it.
* **Community:** 40 ordinary creators (cadence 1 to 14 posts a week), 150
  ordinary members (Clique of 3 to 15 creators, visiting on 15% to 90% of
  days, viewing 30% to 90% of eligible posts, 15% stop using the app at some
  point), plus the eight personas below. 168 member accounts hold a Clique.
* **Personas:**

| # | Persona | How it behaves |
|---|---|---|
| 1 | Genuine loyal fan | 10 creators (including the excessive poster and the once-a-week creator), visits 85% of days, views 80% of posts. |
| 2 | Quiet but consistent consumer | 5 creators (including the once-a-week creator), visits 3 fixed days a week, views 70% of posts. Never comments. |
| 3 | High volume farmer | The 25 busiest creators, visits daily, views every post at the minimum, replays each event 3 times and resends it once with a new id. |
| 4 | Frequent Clique replacer | Starts with the 25 busiest creators; every 3 days removes the 5 longest held and tries to add 5 others. Views every post. |
| 5 | Creator posting excessively | 12 posts a day. In the Clique of persona 1, persona 3 and a quarter of ordinary members. |
| 6 | Once-a-week creator | 1 post a week. In the Clique of personas 1, 2, 8 and 30% of ordinary members. |
| 7 | Coordinated group | 10 accounts whose Clique is 3 group creators (6 posts a day each); the 3 creators also hold each other in their Cliques; everyone views everything. |
| 8 | Member taking a 2 week break | Same Clique and habits as persona 1, absent on days 25 to 38. |

* **Configurations:** A-raw and A-norm are the source's illustrative values
  read literally (no caps, no grace, older posts eligible), with consistency
  as a raw count (3 posts viewed in a week) or as week-by-week coverage. B and
  C are the two alternatives (`scripts/loyalty-sim/configs.mjs`):

| Setting | A (source) | B (balanced) | C (simple) |
|---|---|---|---|
| Base | 4 | 4 | 4 |
| Tiers (credit weeks: multiplier) | 0: x1, 2: x1.5, 4: x2, 8: x3 | 0: x1, 2: x1.25, 4: x1.5, 8: x2 | 0: x1, 4: x2 |
| Consistency | raw (3 a week) or coverage per week | at least half of the latest posts (that week's, or the last 3) | at least half of the latest posts (that week's, or the last 3) |
| Grace and decay | none: a miss resets | 1 miss per 4 weeks free, then minus 2 credits | 2 misses per 6 weeks free, then minus 2 credits |
| Eligible posts | any within 7 days | published after joining, within 7 days | published after joining, within 7 days |
| Cooldown | 14 days, no free swaps | 14 days, 2 free swaps a month | 14 days, no free swaps |
| Caps | none | 2 a day and 5 a week per creator; 60 CP a day per member | 3 a week per creator; 250 CP a week per member |

### 5.2 Results

The tables below are the unedited output of `node scripts/loyalty-sim/run.mjs`.

Seed 20261203, 60 days, 168 member accounts holding a Clique, 45 creators.

#### T1. CP per persona over 60 days

| Persona | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| 1 Genuine loyal fan (10 creators, 85% of days, 80% of posts) | 5,360 | 5,476 | 1,398 | 1,128 |
| 2 Quiet consistent consumer (5 creators, 3 days a week, 70%) | 902 | 926 | 579 | 492 |
| 3 High volume farmer (25 busiest creators, every post, replays) | 15,614 | 15,648 | 3,584 | 2,232 |
| 4 Frequent Clique replacer (swaps 5 every 3 days) | 3,856 | 3,856 | 1,848 | 1,248 |
| 7 Coordinated group, per account (10 accounts, 3 creators) | 6,624 | 6,624 | 690 | 468 |
| 7 Coordinated group, per ring creator acting as fan | 4,416 | 4,416 | 460 | 312 |
| 8 Member taking a 2 week break (same Clique as 1) | 4,774 | 3,512 | 1,099 | 944 |
| Ordinary member, median of active background members | 1,278 | 1,151 | 656 | 584 |

#### T2. Multipliers on day 60 (open relationships)

| Measure | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| Loyal fan's best multiplier | x2 | x2 | x1.5 | x2 |
| Loyal fan, on the once a week creator | x1 | x1 | x1.25 | x2 |
| Quiet consumer's best multiplier | x2 | x2 | x1.5 | x2 |
| Quiet consumer, on the once a week creator | x1 | x2 | x1.5 | x2 |
| Break member's best multiplier | x2 | x2 | x1.5 | x2 |
| Fans of the once a week creator above the first tier | 0% | 27.1% | 66.7% | 58.3% |
| Fans of the once a week creator, average multiplier | x1.00 | x1.22 | x1.28 | x1.58 |
| Fans of the excessive poster above the first tier | 76.9% | 48.7% | 56.4% | 53.8% |

#### T3. CP received by creators (earned by their fans on their posts)

| Creator | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| 5 Excessive poster (12 posts a day), total | 86,076 | 77,562 | 6,097 | 4,416 |
| 6 Once a week creator, total | 960 | 1,156 | 1,131 | 1,228 |
| 7 Ring creator (6 posts a day), average total | 26,496 | 26,496 | 2,760 | 1,872 |
| Ordinary creator, median total | 4,199 | 4,014 | 2,467 | 2,342 |
| Value of one Clique slot a week: excessive poster | 257.5 | 232.0 | 18.2 | 13.2 |
| Value of one Clique slot a week: once a week creator | 2.3 | 2.8 | 2.7 | 3.0 |
| Value of one Clique slot a week: ordinary creator (median) | 15.7 | 15.9 | 11.5 | 10.8 |
| Ratio, excessive to once a week slot | 110.4 to 1 | 82.6 to 1 | 6.6 to 1 | 4.4 to 1 |

#### T4. Concentration and issuance

| Measure | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| Total CP issued in 60 days | 372,602 | 356,832 | 133,017 | 117,232 |
| Top 10% share, all accounts | 32.6% | 34.3% | 24.6% | 23.4% |
| Gini, all accounts | 0.47 | 0.49 | 0.36 | 0.35 |
| Top 10% share, ordinary members only | 29.3% | 31.1% | 23.5% | 22.5% |
| Gini, ordinary members only | 0.43 | 0.45 | 0.36 | 0.35 |
| Active members in the last 30 days | 149 | 149 | 149 | 149 |
| CP per active member per 30 days, mean (all) | 1,471 | 1,379 | 454 | 439 |
| CP per active ordinary member per 30 days, mean | 1,152 | 1,055 | 449 | 449 |
| CP per active ordinary member per 30 days, median | 844 | 646 | 373 | 380 |

#### T5. How much farming each configuration permits

| Measure | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| Farmer CP as a multiple of the loyal fan | 2.9x | 2.9x | 2.6x | 2.0x |
| Coordinated group, total CP (13 accounts) | 79,488 | 79,488 | 8,280 | 5,616 |
| Share of all CP taken by farmer, replacer and group | 26.6% | 27.7% | 10.3% | 7.8% |
| Replacer: removals made | 80 | 80 | 82 | 80 |
| Replacer: additions refused by cooldown | 7 | 7 | 11 | 7 |
| Replacer: Clique size on the last day | 5 | 5 | 5 | 5 |
| Second awards for the same member and post | 0 | 0 | 0 | 0 |
| Replayed or resent events refused | 7,647 | 7,647 | 7,647 | 7,647 |

#### T6. Cooldown sensitivity (configuration B, other values unchanged)

| Cooldown days | 0 | 7 | 14 | 30 |
| --- | --- | --- | --- | --- |
| Replacer CP | 3,584 | 2,748 | 1,848 | 1,200 |
| Replacer additions refused | 0 | 4 | 11 | 15 |
| Replacer Clique size on the last day | 25 | 10 | 5 | 0 |
| Loyal fan CP (never swaps) | 1,398 | 1,398 | 1,398 | 1,398 |

#### T9. One safeguard at a time (configuration B with a single change)

| Variant | Once a week creator: fans above first tier | Quiet consumer on once a week creator | Loyal fan CP | Farmer CP | Replacer CP | Excessive to once a week slot | Farmer, replacer and group share |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B as specified | 66.7% | x1.5 | 1,398 | 3,584 | 1,848 | 6.6 to 1 | 10.3% |
| B, raw count (3 posts a week) | 0% | x1 | 1,346 | 3,576 | 1,848 | 8.5 to 1 | 10.2% |
| B, coverage judged week by week | 52.1% | x1.5 | 1,395 | 3,584 | 1,848 | 6.8 to 1 | 10.3% |
| B, coverage over a fixed 4 weeks (first draft) | 79.2% | x1.5 | 1,399 | 3,584 | 1,848 | 6.6 to 1 | 10.2% |
| B, no caps | 66.7% | x1.5 | 4,555 | 12,922 | 2,248 | 73.9 to 1 | 25.9% |
| B, older posts count after joining | 66.7% | x1.5 | 1,398 | 3,584 | 1,908 | 6.6 to 1 | 10.3% |

#### T7. Review signals raised (configuration B; for a person to review, never automatic)

| Account | Signals |
| --- | --- |
| 1 Genuine loyal fan | none |
| 2 Quiet consumer | none |
| 3 Farmer | S5 completionist |
| 4 Replacer | S1 slot cycling, S5 completionist |
| 5 Excessive poster | S4 high volume posting |
| 6 Once a week creator | none |
| 7 Group accounts flagged | 10 of 10 |
| 7 Group creators flagged | 3 of 3 |
| 8 Break member | none |
| Ordinary members flagged (false positives) | 0 of 150 |
| Ordinary creators flagged (false positives) | 0 of 40 |

#### T8. Longer horizon: 120 days, last 30 days only (steady state)

| Measure | A-raw | A-norm | B | C |
| --- | --- | --- | --- | --- |
| CP per active ordinary member per 30 days, mean | 1,668 | 1,417 | 524 | 511 |
| CP per active ordinary member per 30 days, median | 1,191 | 762 | 446 | 394 |
| Loyal fan's best multiplier | x3 | x3 | x2 | x2 |
| Fans of the once a week creator above the first tier | 0% | 41.7% | 60.4% | 52.1% |
| Top 10% share, all accounts | 35.5% | 39% | 25.2% | 24.1% |
| Share of all CP taken by farmer, replacer and group | 28.8% | 31.3% | 10.9% | 7.8% |

### 5.3 What the results show

* **Persona CP (T1).** Under A, the coordinated group's accounts out-earn the
  genuine loyal fan and the farmer earns about 3 times the loyal fan. Under
  B and C the group's accounts earn about half the loyal fan, and the
  farmer 2 to 2.6 times. The quiet consumer earns 41 to 44% of the loyal fan
  under B and C, against 17% under A: B and C reward consistency more and
  volume less.
* **Creator fairness (T3).** The excessive poster's fans earned 86,076 CP
  under A-raw against 960 for the once-a-week creator's fans. A Clique slot
  given to the excessive poster was worth 110 times a weekly creator's slot
  (A-raw), 83 times (A-norm), 6.6 times (B) and 4.4 times (C). The per
  creator weekly cap does most of this work (T9: without caps, B's ratio is
  73 to 1).
* **Cadence normalization (T2, T9).** With a raw count, 0% of the weekly
  creator's fans advance a tier. Week-by-week coverage lifts this to 27%
  (A-norm) or 52% (B variant), and the latest-posts rule to 67% (B) and 58%
  (C). The once-a-week creator's fans now progress as reliably as the
  excessive poster's (54 to 56% above the first tier).
* **Concentration (T4).** Top 10% share 33 to 34% and Gini 0.47 to 0.49
  under A; 23 to 25% and 0.35 to 0.36 under B and C.
* **Issuance and sustainability (T4, T8).** Ordinary active members receive
  about 1,050 to 1,150 CP a month under A, rising to 1,400 to 1,700 once tiers
  mature (120 days), and about 450 CP under B and C, rising only to
  about 510 to 525. For comparison, the pilot caps assessment modelled a
  casual gam2-v1 member at about 450 CP a month. B and C keep issuance at
  today's order of magnitude; A roughly triples it.
* **Farming (T5, T6, T9).** Caps matter more than tiers. Replays never award.
  The cooldown makes slot cycling self-defeating (the naive replacer ends with
  5 creators in its Clique), and the "published after joining" rule removes
  backlog harvesting.
* **Breaks (T1).** The break member lost 11% (A-raw), 36% (A-norm), 21% (B)
  and 16% (C) against the loyal fan; the absence was 23% of the days, but
  members catch up on posts still inside their 7 day window.
* **Time to qualification.** At the median ordinary member's simulated rate,
  2,500 CP takes about 3 months under A-raw and 6 to 7 months under B and C.
  The target needs a decision with the configuration.

### 5.4 Limitations

* Behaviour is assumed, not observed; members in the model do not change
  behaviour in response to rewards (except the scripted personas). Real
  members would.
* Views are modelled as a yes or no per post; the model cannot test the
  visibility thresholds in section 4.1. Those need staging telemetry.
* The coordinated group is deliberately simple. Real groups blend in ordinary
  activity and would be harder to flag.
* The 60 day horizon cannot show the 8 week tier; T8 adds a 120 day run.
* CP is not money in any of this; the fan pool is not modelled except as
  shares of CP.

## 6. Recommendation

1. Adopt the **structure** in section 4: relationship tiers on cadence
   normalized coverage of each creator's latest posts, credit with grace and decay,
   only posts published after joining, one award per member and post, a slot
   cooldown with safety exceptions and no transfer, per relationship and per
   member caps, review-only signals.
2. Start staging with **configuration C** (simplest, lowest farming share,
   fairest to low-frequency creators), keeping B's gentler ladder as the
   alternative if the founder wants members to see a first step within
   2 to 3 weeks.
3. Keep loyalty CP **recognition only** (unified economy off) for the MVP;
   decide pool participation after the pilot.
4. Do not publish Rules 1.2 / gam2-v2. Draft Rules 1.3 for the loyalty model
   together with the privacy notice change that views now count for CP.
5. Keep Production rewards paused until the loyalty model is accepted on
   staging and Rules 1.3 is published.

## 7. Cost and schedule (estimate)

| Work | Estimate (engineering days) |
|---|---|
| Versioned loyalty config table, new rule version, action row | 2 to 3 |
| Server-recorded qualified views (text and photo) and client reporting on top of `ViewTracker` | 3 to 4 |
| Video: loyalty threshold on existing sessions | 1 |
| `sim.award_loyalty`: eligibility, tiers computed on award, caps, unrewarded reasons | 3 to 4 |
| Clique cooldown, removal reasons, safety exceptions | 2 |
| Member screens: per-creator tier, cooldown and caps copy, UX-41 feedback reuse | 3 to 5 |
| Founder view: config, issuance, concentration, signals (extend `sim.integrity_scan`) | 2 to 3 |
| Database tests, unit tests, browser journey, staging acceptance evidence | 3 to 4 |
| **Total** | **about 19 to 26 days**, 4 to 6 calendar weeks with review |

Not included: counsel review of Rules 1.3 and the privacy notice, and any
marketplace work (deferred by the source).

## 8. Founder decisions

### D04 Loyalty values (base, tiers, cadence, grace, caps, cooldown, reversals)

| Option | Effect |
|---|---|
| 1. Approve the source's illustrative values as written (A) | Simplest to state; in simulation: abusive share 27%, issuance about 2.5 times B or C, group accounts out-earn genuine fans, weekly creators' fans cannot advance on raw counts. |
| 2. Approve configuration B | Balanced; visible first step at 2 weeks; more settings to explain. |
| 3. Approve configuration C | Simplest of the safe options; first step at 4 weeks. |
| 4. **Approve the structure now, values after a staging run (recommended)**, starting staging with C | Engine and tests proceed; values tuned with real telemetry. |

* **Rationale:** the structure, not the exact numbers, determines fairness and
  abuse resistance (T9).
* **Risks:** tuning drags on; mitigate with a fixed 2 to 4 week staging window
  and a decision date.
* **Cost and schedule:** section 7; values change by inserting a config row,
  no code.
* **Can implementation proceed before the decision?** Yes. Build the engine
  with the config table and C as the default staging row, behind a switch,
  on staging only.

### D05 Goal-aligned content outside the Clique

| Option | Effect |
|---|---|
| 1. **No CP; private growth insights only (recommended, as the source proposes)** | No AI-based financial eligibility; no goal leakage through rewards. |
| 2. A small flat CP for goal-aligned Discover views, capped | Adds an earning path driven by classification; keyword stuffing incentive. |
| 3. A multiplier for goal-aligned Clique posts | Same problems, inside the Clique. |

* **Rationale and risks:** section 4.14.
* **Cost:** option 1 needs only the insights in WP6; options 2 and 3 add about
  3 to 5 days plus classification appeals.
* **Can implementation proceed?** Yes; option 1 needs nothing in WP5.

### D06 Legacy transition (gam2-v1, gam2-v2, existing points, qualification, revenue obligations)

| Option | Effect |
|---|---|
| 1. **Keep legacy CP as earned, labelled by rule version, in the one balance; no conversion; tiers start fresh (recommended)** | No retroactive change (Rules 1.1 section 11: changes apply going forward only). |
| 2. Show legacy CP as a separate "earlier points" figure | Clear, but two numbers against "one currency". |
| 3. Convert legacy CP at a published ratio, with notice | Complex, invites disputes, no benefit. |
| 4. Reset legacy CP | Retroactive; conflicts with Rules 1.1 and EC-03 ("preserve existing ledger history"). Not recommended. |

Also under D06:
* **gam2-v2 and Rules 1.2:** do not publish; supersede with Rules 1.3.
* **Qualification (2,500) and levels:** recalibrate in the loyalty version,
  prospectively; qualifications already recorded stay.
* **Creator and fan revenue obligations:** none exist (everything is
  simulated, advertising is off, the pool is 0); the 40:20:40 split stays the
  baseline.
* **Risks:** small. At the last record only the founder and test accounts hold
  membership, so legacy balances are small; the UX-48 preflight shows exact
  counts.
* **Cost:** about 1 day (history labels and copy).
* **Can implementation proceed?** Yes; option 1 needs no data change.

## 9. UX-48: resuming gam2-v1 on member Production to demonstrate points

**Plainly: yes, it conflicts with the revised strategy. UX-48 is recorded as
superseded by the revised loyalty strategy: not completed and not
abandoned.** Its underlying requirement, immediate, server-confirmed points
recognition, carries over as a mandatory requirement of the loyalty model
(W8, item E3, which also shows where it is met). The UX-48 plan
(`docs/sp-ux-002/UX-48-POINTS-ACTIVATION.md` on
`origin/claude/sp-ux-002-points-activation`) would resume issuance under
gam2-v1, which rewards saves, comments, reposts and shares with a Clique x5
after 24 hours. SP-MVP-EXT-001 replaces exactly that: LR-02 stops those actions
stacking rewards, and LR-08 stops raw reposts and shares earning. Resuming it:

* demonstrates and trains expectations on the model being retired;
* creates new gam2-v1 ledger rows that D06 then has to explain;
* would need Rules 1.2 work (or a decision to run under 1.1) that is now moot;
* is low financial risk (economy off, members limited to founder and testers),
  but gives evidence about the wrong product.

**Recommended instead:** keep Production paused. If the founder wants to see
the live points feedback (UX-41) now, use staging, where gam2-v1 already runs.
Then build the loyalty engine behind a switch on staging and run the release
acceptance journeys there (quiet fan earning, duplicate rejection, tier
advancement, low-frequency creator fairness, cooldown, immediate balance
update), with the simulation as the reference for expected behaviour.
Production activation follows founder acceptance of those journeys and
Rules 1.3.

## Appendix: running the simulation

```sh
node scripts/loyalty-sim/run.mjs                 # the tables above (seed 20261203)
node scripts/loyalty-sim/run.mjs --seed 42       # another community, same rules
node scripts/loyalty-sim/examples.mjs            # the worked examples
node --test scripts/loyalty-sim/*.test.mjs       # engine tests
```

Files: `engine.mjs` (award engine), `configs.mjs` (A-raw, A-norm, B, C),
`world.mjs` (community and behaviour), `metrics.mjs` (Gini, top 10%, signals),
`run.mjs` (tables), `examples.mjs` (the worked examples),
`loyalty-sim.test.mjs` (15 tests: reproducibility,
one award per post, replays, own content, eligibility window, published
after joining, capacity 25, cooldown, safety exceptions, free swaps, cadence
normalization, neutral weeks, grace and decay, no transfer on rejoining,
caps, rounding, concentration measures, the latest-posts window, reproducible
worked examples).
