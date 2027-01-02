# Your path and active points

Status: **built, off.** Migration 20270207000000, switches `creator_path` and `active_points`. Founder decision, January 2, 2027.

## Your path (`creator_path`)

The first tab in My Split. Five steps: show up (4 weeks with at least one post, one missed week forgiven), earn trust (25 people who saw something new in at least 3 of the last 4 weeks), first supporters, steady side income, full time. The last three say Planned and carry no amounts.

* **This week:** posts shared against the rhythm they chose, comments with no reply, one way to connect.
* **Your community:** followers, people who come back most weeks, people who have them in their Clique. Totals only, and "under 5" for a small number of returning people. Only the creator sees their own.
* **The goal and rhythm stay on the device.** Nothing is sent.
* The founder sees the tab while the switch is off. Everyone else sees it once it is on.

## Active points (`active_points`)

| What | Points | Counted |
|---|---|---|
| Someone sees your post for the first time | 1 | 10 a day from the same person, 500 a day in all |
| You add a creator to your Clique | 10 | once per creator, ever; 5 a day |
| You leave a real comment (20 characters or more) on a Clique creator's post | 2 | once per post; 10 a day |
| You come back on another day to something new from a Clique creator | 2 | once a day per creator; 10 a day |

Never your own posts, and never for the official account or sample creators. Simulated, like every Connection Point. They are in the balance a member sees, and in **no** settlement, level, qualification or Champions place. The existing 4 points for a qualified Clique view, Boost and referrals are unchanged.

While the app is open the total is read every 12 seconds (45 once it has been still for a while, never in the background).

**Nothing counts until all of these hold:** the switch is on, members must accept Rewards Rules 1.6 **and** Privacy Notice 1.11 or later, and rewards aren't paused. Turning it on early is harmless.

**Counting a view twice: not on member Production today.** Checked by the founder in Supabase on January 2, 2027: the engine in use is `loyalty-eb2-a` (4 points and bonuses), and migration 20270130000000 is absent. That engine pays the viewer only, so a creator's point for a view is the only one the creator gets. The `live_points` switch is on there, but the engine it belongs to (20270129300000 and 20270130000000, `supabase/members-held-migrations.txt`) is held back, and nothing that awards points reads the switch.

A creator would be paid twice for one view only if all three hold: 20270129300000 or 20270130000000 is applied to the database, `live_points` is on, and active points are counting. It would happen for a qualified view of a new post by someone who has the creator in their Clique. So before releasing either migration to member Production, decide how the two fit together and change the Rewards Rules with it. Staging has both migrations: keep `live_points` off there while trying active points.

A supporter can earn for the view (4, and any bonus) and for coming back (2) in one visit. That is intended, and Rewards Rules 1.6 says so.

## Turning it on (founder, member Production, in this order)

1. **Database:** the "Production database release" workflow. The plan must list exactly 20270207000000.
2. **Look at Your path** yourself: it shows for you while the switch is off.
3. **Creator path switch** in Control Center. It needs no new document: it shows a member their own totals.
4. **The documents:** require Rewards Rules 1.6 and Privacy Notice 1.11 together, with the queries in docs/MEMBER-PRODUCTION.md (after those for 1.10 and Terms 1.2).
5. **Active points switch** in Control Center.

## Turning it off

Switch either off in Control Center. Points already earned stay and the app says nothing new counts. To remove the database part: `scripts/db/staging-rollback-creator-path.sql`, with both switches off.

## What to look at after four weeks (SQL editor, totals only)

Creators who posted in each of the last 4 full weeks:

```sql
select count(*) from (
  select author_id from social.posts
  where deleted_at is null and created_at >= ops.week_start(now(), -4) and created_at < ops.week_start(now())
  group by author_id having count(distinct ops.week_start(created_at)) = 4) x;
```

Creators with 25 people who come back:

```sql
select count(*) from (
  select author_id from (
    select s.author_id, v.viewer_id from social.posts s join social.post_views v on v.post_id = s.id
    where v.viewer_id <> s.author_id and v.viewed_at >= ops.week_start(now(), -3)
    group by 1, 2 having count(distinct ops.week_start(v.viewed_at)) >= 3) r
  group by author_id having count(*) >= 25) x;
```

Points given, by kind:

```sql
select kind, sum(points) as points, count(distinct member_id) as members from sim.active_points group by kind order by kind;
```

## The documents

Rewards Rules 1.6-interim and Privacy Notice 1.11-interim (`docs/policies/interim-1.0`), wording approved by the founder on January 2, 2027.
