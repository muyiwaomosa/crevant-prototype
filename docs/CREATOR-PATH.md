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

**Never together with `live_points`.** That held engine also gives creators points for views, so creators would be counted twice.

## Turning it on (founder, member Production, in this order)

1. **Database:** the "Production database release" workflow. The plan must list exactly 20270207000000.
2. **Look at Your path** yourself: it shows for you while the switch is off.
3. **Creator path switch** in Control Center. It needs no new document: it shows a member their own totals.
4. **The documents:** approve, publish and require Rewards Rules 1.6 and Privacy Notice 1.11 together (docs/MEMBER-PRODUCTION.md).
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

## Draft wording, for the founder's approval

Not published and not in force. Nothing below applies until the founder approves it.

### Rewards Rules 1.6

**Section 2, new part: "Active points".**

> You also earn points as your community grows:
>
> * **As a creator, 1 point** each time someone sees one of your posts for the first time. At most 10 a day count from the same person, and at most 500 a day in all.
> * **10 points** when you add a creator to your Clique. Once for each creator, ever, and for at most 5 a day.
> * **2 points** for a real comment (20 characters or more, not a copy of one you already wrote) on a post by a creator in your Clique. Once for each post, and at most 10 a day.
> * **2 points** when you come back on another day, within a week, to see something new from a creator in your Clique. Once a day for each creator, and at most 10 a day.
>
> Your own posts never count, and neither do the official Splitpost account or sample creators. These points are simulated and have no cash value. They are part of your total. They don't take part in simulated rewards (section 9), qualification or Community Champions.

**Section 2, "What doesn't earn"** becomes:

> liking, saving, reposting or sharing a post; following; publishing; viewing or clicking an ad; how many followers anyone has.

**Section 9, added to "What takes part in the fan pool":**

> Active points (section 2) don't.

### Privacy Notice 1.11

**Section 2, added to "Connection Points and simulated earnings":**

> **Active points:** for views of your posts, how many people saw each post for the first time each day, never who. For adding creators to your Clique, comments and coming back, which creator or post the points were for, and the day.

**Section 4, added:**

> * **To award active points** under the Rewards Rules. The first time you see someone's post counts toward that creator's points, and adding to your Clique, commenting and coming back count toward yours. They aren't used for ads, Discover or Home.
> * **To show creators their own path** in My Split: how regularly they post, and how many people follow them, come back and have them in their Clique.

**Section 5, added after "Nobody sees who viewed a post":**

> A creator's points go up by one when someone sees a post for the first time, so they can tell that someone did, but never who or which post. Your path shows creators totals only, and "under 5" when few people come back.

**Section 9 (how long we keep things):**

> Active points: while your account exists; deleted with your account.
