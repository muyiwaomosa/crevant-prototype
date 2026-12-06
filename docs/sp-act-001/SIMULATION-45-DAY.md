# SP-ACT-001: 45-day live creator ecosystem simulation

Design and assessment for the founder requirement of 2026-12-06. Implementation lands in Release 2; the start date is a founder decision.

## 1. Volume

| | Per creator | All 22 |
|---|---|---|
| Initial posts (before day 1) | 6 | 132 |
| Daily posts | 2 | 44 |
| Scheduled over 45 days | 90 | 1,980 |
| Inventory | 96 | 2,112 |

## 2. Publishing mechanism (leanest secure option)

Reuses what member Production already runs: Postgres, `pg_cron` (already scheduling loyalty holds and the media drain through audited scripts in `scripts/db/`), the normal post tables and their validation.

* **Queue table** `ops.sample_post_queue`: creator, body, topic and optional media reference, `scheduled_at`, status (`approved`, `published`, `failed`, `cancelled`), attempts, last error, the published post id, and who approved it. Only approved rows publish. Rows are inserted by an owner-only loader that takes a reviewed batch file.
* **Worker** `ops.publish_due_sample_posts()`: run every minute by one `pg_cron` job. Picks due approved rows with `for update skip locked`, publishes each through the same internal path and checks as a member's post (length, topic, moderation hooks, media readiness), records the post id. Each row has a fixed request id, so a retry can never create a second post (the existing `request_id` idempotency).
* **Retries and recovery:** a failed row is retried up to 3 times with backoff, then marked `failed` and shown in the log view; the founder can requeue it.
* **Controls (owner-only SQL functions, audited):** pause and resume the whole queue or one creator; cancel or replace a row that has not published; requeue a failed row. No UI is built for this release.
* **Visibility:** a read-only view of today's schedule, published, failed and remaining buffer per creator, plus an alert line when any creator has fewer than 7 days of approved posts left.
* **Guarantee of exactly two a day:** the loader refuses a batch that does not give each creator exactly two rows per scheduled day. The daily check flags any creator who ended a day with fewer than two published rows; a missed row is republished late the same day rather than skipped, with its genuine time.
* **No uncontrolled AI publication:** the worker can only publish rows a person approved; nothing generates text in the database or at publish time.

## 3. Natural schedules

Each creator gets a schedule profile, kept in the content files and expanded into timestamps by the loader:

* two daily windows matched to the persona's audience (for example the food creator posts late morning and early evening, the fitness creator early morning and lunchtime);
* separate weekday and weekend windows;
* a deterministic random offset of up to plus or minus 40 minutes inside each window, different every day, and a minimum gap of 4 hours between a creator's two posts;
* a time zone per creator (defaults to America/Toronto, configurable);
* a guard that no two creators are scheduled within 3 minutes of each other.

Timestamps are the real publish time. Nothing is backdated; the 132 initial posts publish over the days before the start, through the same queue.

## 4. Content production

* Per creator: a persona sheet, a 45-day editorial plan with 2 to 3 recurring series and evolving themes, and a mix of educational, inspirational, entertaining, practical, conversational and relatable posts.
* Drafted with AI assistance outside the product, then reviewed by a person against the Community Standards and the topic guardrails; high and elevated sensitivity topics get a second review.
* Prepared in batches of 7 days (308 posts), with a rolling buffer of at least 7 approved days ahead of the publish date. The pilot starts once the initial 132 posts and the first 14 days (616 posts) are approved.
* Checks run on every batch before loading: exact duplicate and near-duplicate detection across the whole inventory, banned claim patterns (credentials, testimonials, earnings, medical and financial advice), length and topic validity.

**Effort estimate:** drafting is fast; review is the cost. At about 45 seconds per post, 2,112 posts need about 26 hours of review over the pilot, about 4 hours a week after the initial load (about 9 hours for the first 748 posts).

## 5. Storage, load and cost

* **Text:** 2,112 posts at under 1 KB each is about 2 MB. Negligible.
* **Images:** if one post in four carries an image at the existing 300 KB limit after processing, about 530 images and 160 MB of storage, well inside the current Supabase plan. Images go through the normal media pipeline.
* **Database load:** 44 inserts a day, one indexed query a minute from the worker. Feeds already page by time; 44 extra posts a day changes nothing measurable.
* **Integrity scan:** 2 posts a day from one account is within normal ranges, but `repetitive_content` will flag formulaic writing; that is treated as a content quality check.
* **Cost:** no new service or spend. Drafting uses the tools already available to the team; no paid product AI is enabled.

## 6. Risks to keep in view (no decisions reopened)

| Risk | Effect | Handling |
|---|---|---|
| Base points have no ordinary cap (Rewards Rules section 2) | A member with all 22 sample creators in their Clique could earn up to 176 base points a day from sample posts, which will dominate class 1 points and the simulated fan pool | Reported separately as class 2 in every measure; parameters unchanged as directed. Flag for the founder when the first week's numbers are in |
| Boost needs views on half of a creator's weekly posts | 14 posts a week means 7 views to keep Boost with each sample creator | Exercises Boost as designed |
| Feed dominance | 44 sample posts a day could crowd out genuine posts in Following and Discover | Measure genuine post share of impressions; ranking unchanged |
| Content buffer runs dry | Missed days break "exactly two a day" | 7-day buffer alert; batch cadence; founder review slots |
| Review fatigue lets weak posts through | Repetitive or risky content | Automated duplicate and claim checks before review |
