# Daily pilot scorecard

One row a day for the first baseline week (December 11 to 18, 2026), then as the founder decides. Claude fills it from the founder's run of `01-pilot-monitor.sql` plus the two dashboard readings marked *founder*. Every cell is one of four states, never a guess:

* **OK**: confirmed by evidence in today's reading.
* **Defect**: confirmed wrong. Critical ones are escalated at once (registration blocked, members unable to read or post, points to sample accounts, a held group on, data or privacy exposure).
* **Risk**: evidence that something may go wrong; watched, not yet a defect.
* **No data**: not enough evidence yet. *Missing evidence is never counted as a pass.*

## Metrics

| Area | Measured by (monitor field) | OK when |
|---|---|---|
| Registration | `registration.*` | Open, capacity [103, 50, 25], refusals explained (no unexpected `invalid`, `paused` or `closed`) |
| Activation | `activation.*` | Registrants get member access and open Home; first reads and Clique joins appear |
| Engagement | `activation.qualified_a_read`, `posted`, `commented`; `publishing.member_posts_since_start` | Rising with registrations |
| Retention | `retention.*` | `returned_after_signup_day` growing against `eligible_for_return` |
| Connection Points | `connection_points.*` | Earning not paused; 0 to sample accounts; **GX-2 closed** (below) |
| Publishing reliability | `publishing.*` | Queue running, 0 failed, 0 overdue |
| Feedback | `feedback.*` | Every new item triaged the same day |
| Infrastructure health | `home_health.*`; *founder*: Supabase member Production dashboard (CPU, memory, disk, API errors), Vercel `splitpost-app` (errors) | No alerts, fail-safe not acting, no sustained CPU or error spike |
| Expenditure | *founder*: Supabase and Vercel billing pages | No charge above the current plans (Micro compute, no add-ons); no new paid service |
| Feature state | `groups_a_b.*`, `held_groups.*` | A and B: 7 switches on, tx-0.3, 2 Home jobs. C and D: all off |

## GX-2: closing the deferred Connection Points verification

Closed only by genuine Production evidence, all three together:

1. `connection_points.gx2_genuine_member_awards` ≥ 1: a member who registered through a link after the pilot start (not the founder, not a sample account) holds an issued Clique loyalty award;
2. `points_to_sample_accounts` still 0;
3. that member's My Split shows the points (the founder checks with the member, or the member's feedback confirms it).

Until then GX-2 is **No data**, however healthy the rest looks. `gx2_refusals_for_pilot_members` shows why reads did not earn (`not_in_clique`, `posted_before_clique`, `not_new_content`, `beyond_clique_limit`): expected for posts older than the member's Clique join, a defect only if a qualifying read of a new post by a Clique creator is refused.

## Log

| Day | Date | Registration | Activation | Engagement | Retention | Connection Points (GX-2) | Publishing | Feedback | Infrastructure | Expenditure | Feature state | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Dec 11 | | | | | No data | | | | | | Pilot start 11:32 |
