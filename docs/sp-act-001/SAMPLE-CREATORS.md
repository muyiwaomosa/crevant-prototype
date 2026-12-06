# Splitpost-managed sample creators: operator guide

SP-ACT-001 Release 2, items R2.2 to R2.4 ([IMPLEMENTATION-REGISTER.md](IMPLEMENTATION-REGISTER.md), decisions D5, D11 and D12 in [DECISIONS.md](DECISIONS.md), schedule in [SIMULATION-45-DAY.md](SIMULATION-45-DAY.md)).

Database: migration `supabase/migrations/20270121000000_sample_creators.sql`. It is held from member Production (`supabase/members-held-migrations.txt`) until the founder authorizes its release.

Sample creators are fictional accounts, clearly labelled and managed by Splitpost, one for each approved primary topic. They publish reviewed posts on a schedule. `public.app_sample_creators()` tells a signed-in member which authors are sample creators; the app badges them from it (R2.5, section 9).

Every function named below runs only as the database owner (psql with the owner connection, or the Supabase SQL Editor). They are revoked from `anon`, `authenticated` and `service_role`. Each takes an `actor` (a short name, never an email) and a `reason`, and records what it did in `ops.sample_actions`, which is append-only.

## 1. What a sample account is, and is not

- **Not a pilot member.**
  - It has no `ops.member_access` row, no `ops.registrations` row, no age attestation and no policy acceptance. It is never counted as a genuine member.
  - It uses none of the registration capacity, because `ops.registration_check` counts registrations.
  - It is never the official account.
- **Visible like a member.**
  - `social.visible_members` and `social.listed_members` gain a third branch for active (unretired) sample accounts, as 20261225000000 did for the official account.
  - The same block and suspension rules apply. Members see the profile and posts and can follow, Clique, read, like, save, share, report and block, exactly as with anyone else.
  - Members earn normally from sample content (D5).
- **Sign-in disabled.** `auth.users.banned_until` is set far in the future, as for the official account. Nobody signs in as a sample creator; posts come only from the queue.
- **It never acts as a consumer.** A guard trigger (`aa_sample_actor_guard`, which runs before any other trigger) refuses any of the following when the sample account is the actor, with `sample_account_not_allowed`:
  - Following: follows and follow events.
  - Cliques and support: Clique memberships and support intents.
  - Views and reads: post views, post opens, reading sessions, qualified reads and video sessions.
  - Engagement: likes, comments, reposts, saves and shares.
  - Referrals: registration links, registrations (as member, referrer or creator), creator links, invitations, share links and share opens.
  - Membership: member access and the official-account row.

  Sample creators therefore cannot comment or reply. A reply written by a person on Splitpost's behalf would need a separate decision and path.
- **It never earns consumer points.** An award (never a reversal) to a sample account is not written to `sim.points_ledger` or `sim.loyalty_ledger`. The triggers are `points_ledger_not_sample` and `loyalty_ledger_not_sample`.
- **Creator-side records are untouched.** Posts, creator qualification and settlement are not changed, so simulated creator earnings (R3.1) can be added later without changing these guards.

## 2. Provisioning (founder)

1. In the Supabase dashboard (Authentication, Users, Add user), create a user with an address on a mailbox Splitpost controls (register item R2.F1). Use a strong random password that is not stored anywhere: nobody signs in.
2. Confirm the user. Either tick "Auto confirm" when creating it, or confirm the email from the mailbox. Provisioning refuses an unconfirmed user.
3. Copy the user's id, then run:

   ```sql
   select ops.provision_sample_creator(
     'founder',                       -- actor (a name, not an email)
     '<auth user id>'::uuid,
     'int.food',                      -- primary topic: an int.* id of the content taxonomy
     'sample_food',                   -- username
     'Sample name',                   -- display name
     'A Splitpost-managed sample creator about everyday cooking.',  -- bio
     'R2.F1 provisioning, food'       -- reason
   );
   ```

Provisioning refuses each of the following, changing nothing:

- an unconfirmed user, or one that is not in `auth.users`;
- the official account;
- a username another account already holds;
- a topic that is not an `int.*` id, or one that already has an active sample creator (one active creator per topic);
- a retired sample account;
- any account that has acted as a member: member access, a registration, posts, comments, follows, follow events, Clique memberships or points.

Run again for the same user, provisioning updates the topic, label, name and bio, and records `refreshed`.

On success it does the following:

- writes the registry row (`ops.managed_accounts`);
- writes the profile and the creator profile details, with the bio;
- disables sign-in;
- records `provisioned`.

It writes no membership, registration, age attestation or policy acceptance. `ops.policy_acceptances.source` allows only `registration` or `in_app`, and both mean the person accepted. Writing one for a fictional account would make it look like a person's own acceptance. None is needed, because sample posts never pass through `social.current_member()`, just like the official account's posts.

The register's wording for R2.3 ("operator acceptance record") is met by the provisioning record in `ops.sample_actions` (actor, reason and time), not by a row in `ops.policy_acceptances`.

## 3. Retirement (founder, D11)

```sql
select ops.retire_sample_creator('founder', '<user id>'::uuid, 'D11: genuine food creators active');
```

Retirement:

- sets `retired_at` and pauses the creator's publishing;
- removes the account from the member views, so its profile and posts are no longer visible to members, as for an expired membership;
- deletes nothing: posts, follows, Cliques and members' points stay;
- cannot be undone by provisioning again.

Queued posts stay in the queue, unpublished. Cancel them if they should not count as remaining in the status view.

## 4. The queue

`ops.sample_post_queue` holds approved, scheduled posts. Rows are never deleted. Each row has a `request_id`, and a row publishes at most one post (the same idempotency as the member composer, 20261119000000).

The table is created PAUSED (`ops.sample_publishing.paused = true`), so nothing publishes until the founder resumes it.

### Loading a reviewed batch

The loader never connects to a database. It writes a SQL file, which the founder reviews and runs:

```sh
node scripts/db/sample-content-load.mjs \
  --batch docs/sp-act-001/content/batches/<batch>.json \
  --schedules docs/sp-act-001/content/schedules.json \
  --prior docs/sp-act-001/content/batches/<earlier>.json \
  --actor founder --reason "<batch>, reviewed" \
  --out <batch>.sql
psql "<owner url>" -X -q -v ON_ERROR_STOP=1 -f <batch>.sql
```

**Inputs.** A batch file has `batch`, `approved_by` (a name), `start_date` and `posts`. Each post has:

- `key`, `creator`, `kind` (`seed` or `day`), `day` and `slot` (1 or 2);
- `topic` (`int.*`), `purpose` (`pur.*` or null) and `body`.

Each creator in the schedules file has a time zone and weekday and weekend windows for slot 1 and slot 2. The fixtures in `scripts/fixtures/sample-content/` show both formats.

**Scheduling.**

- Each post lands in its window, at the window's middle moved by a deterministic jitter of up to 40 minutes. The jitter is seeded by the post key, so the same batch always gives the same times.
- Day posts fall on `start_date + day - 1`.
- Each creator's 6 seed posts fall on the 3 days before `start_date`.

**What the loader refuses.** It lists every problem, then refuses the whole batch, for any of these:

- a creator without exactly 2 posts (slot 1 and slot 2) on a scheduled day;
- two posts of one creator less than 4 hours apart;
- two creators' posts less than 3 minutes apart (it first tries the next jitter);
- a repeated body, within the batch or against the `--prior` files;
- a body that is empty or over 2,000 characters;
- a banned claim (credentials, testimonials, earnings, guarantees);
- a topic or purpose that is not in the content taxonomy;
- a time in the past.

**What the database checks.** `ops.sample_queue_add` repeats the checks in one transaction, all or nothing:

- an active creator exists for each account topic;
- the body rules;
- valid topic and purpose ids;
- the spacing, checked against everything already queued;
- unique content keys.

It records `batch_loaded`.

### Starting, pausing and stopping publishing

```sql
select ops.sample_queue_resume('founder', 'simulation day 1');        -- start (the queue starts paused)
select ops.sample_queue_pause('founder', 'incident: <why>');          -- stop everything
select ops.sample_creator_pause('founder', '<user id>'::uuid, true,  'review a post');   -- one creator
select ops.sample_creator_pause('founder', '<user id>'::uuid, false, 'review done');
```

### Changing a queued post

Each of these works on a row by its `id`:

```sql
select ops.sample_post_cancel('founder', <id>, 'withdrawn after review');              -- approved or failed rows only
select ops.sample_post_replace('founder', <id>, '<new body>', 'typo fixed');           -- approved or failed rows only
select ops.sample_post_requeue('founder', <id>, 'rate limit cleared');                 -- failed rows only: attempts reset, due now
```

A published row cannot be cancelled or replaced. The post is real, so it is handled like any post: through the moderation tools, or by its author path.

A replacement records the old and new lengths, not the text.

### The worker

`ops.publish_due_sample_posts(limit default 50, 1 to 500)` publishes due, approved rows of active, unpaused creators. Rows are claimed with `skip locked`, so overlapping runs never take the same row.

Each row is published in its own subtransaction. It uses the member composer's text rules (trimmed; 1 to 2,000 characters) and its rate limit (20 posts an hour). The legacy topic is set when `social.topics` has it. Topic and purpose labels are written as the creator's own labels, but only while `creator_profiles` is on and a taxonomy is active.

Every attempt writes a row to `ops.sample_publish_log`. When an attempt fails:

- If the error is permanent (empty, too long, request id reused, account suspended or restricted), the row becomes `failed` with no retry.
- Otherwise the row is retried after 2 minutes, then after 10 minutes. After 3 attempts it stays `failed` until someone requeues it.

A rerun, or a row reset by hand, never makes a second post. The request id finds the existing post instead.

### Monitoring

```sql
select * from ops.sample_queue_status;          -- per creator: today scheduled/published/failed, failed total, approved remaining, buffer days, buffer_low (< 7 days)
select * from ops.sample_daily_shortfall(current_date);   -- creators with fewer than 2 published posts that day (Toronto)
select * from ops.sample_publish_log order by id desc limit 50;
select * from ops.sample_actions order by id desc limit 50;
```

## 5. Founder-only actions

Every action in this section is the founder's alone. No workflow runs them.

- Creating the mailboxes and auth users, and confirming them (R2.F1).
- Provisioning, refreshing and retiring sample creators.
- Approving content (`approved_by`), generating the batch SQL and running it.
- Resuming, pausing and per-creator pausing; cancelling, replacing and requeueing posts.
- Installing or removing the pg_cron job (section 6).
- Releasing 20270121000000 to member Production. It is held until then.

## 6. Installing the worker schedule on a hosted project (founder)

Installing the job is a founder action, done by hand. No GitHub workflow does it.

1. In the Supabase dashboard (Database, Extensions), enable `pg_cron` if it is not enabled.
2. Check, which changes nothing:
   `psql "<owner url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/schedule-sample-publishing.sql`
3. Install the job `sample-publishing`, which runs every minute. Applying again replaces it and never adds a second job:
   `psql "<owner url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='SCHEDULE SAMPLE PUBLISHING' -f scripts/db/schedule-sample-publishing.sql`
4. Nothing publishes yet, because the queue is paused. Load a batch, check `ops.sample_queue_status`, then run `ops.sample_queue_resume`.
5. To remove the job:
   `psql "<owner url>" -X -q -v ON_ERROR_STOP=1 -v mode=remove -v confirm='UNSCHEDULE SAMPLE PUBLISHING' -f scripts/db/schedule-sample-publishing.sql`

## 7. Rollback (staging only)

`scripts/db/staging-rollback-sample-creators.sql` (phrase `REMOVE STAGING SAMPLE CREATORS`) restores the member views exactly as 20261225000000 wrote them and removes every object of the migration.

It refuses, changing nothing, in any of these cases:

- something was recorded under the migration: a sample account, an action, a queued post, a publishing attempt, or a change to the switch;
- a pg_cron job still calls the worker;
- another function uses the migration's objects;
- a later migration is recorded.

It is tested by `scripts/db/rollback-sample-creators-test.sh`, which runs from `scripts/db/rollback-test.sh`.

## 8. Tests

- `supabase/tests-local/720_sample_creators.sql` (CI Database job) covers:
  - provisioning refusals and success;
  - every guard;
  - no consumer points;
  - loading and spacing;
  - the worker: publish, labels, retries, duplicate refusal, a permanent failure, pause, cancel, replace and requeue;
  - members earning normally;
  - retirement;
  - the status view and the shortfall;
  - capacity;
  - privileges.
- `supabase/tests/089_sample_creators.sql` contains catalog checks, safe on staging.
- `scripts/db/sample-content-load.test.mjs` tests the loader (run by `npm test`).
- `scripts/db/rollback-sample-creators-test.sh` tests the rollback.

## 9. In the app (R2.5)

`src/app/sampleCreators.tsx` reads `app_sample_creators` once per signed-in session and shows:

- the badge "Sample creator, run by Splitpost" beside the name wherever an author appears: post headers (Home, Discover, the post page), Clique and follow lists, suggested people and the profile header. Narrow cards (Discover people, the compact suggestion row) show "Sample creator" with the full wording as the accessible name and tooltip. Screen readers also hear "a Splitpost-managed fictional account". Post tiles and the Clique strip on Home, which show no name, say it in their labels;
- a short disclosure on the sample creator's profile, linking to About sample creators (`/app/about/sample-creators`), which Help also links to.

Colours: spark-700 on spark-50 (7.93:1) with a spark-500 outline (4.77:1 on white, 4.46:1 on paper), so the badge reads the same on every surface, the cobalt hero card included.

On a database without the function (member Production while 20270121000000 is held) nobody is badged, the disclosure and the Help entry are hidden, and nothing errors; the About page is static and still renders (`config/rpc-ahead-of-production.json`). Browser journey: `e2e/sample-creators-journey.e2e.cjs`.

## 10. Known follow-ups

- Reporting classes (R3.3) and simulated creator earnings (R3.1): done in 20270122000000, see [SAMPLE-ECONOMICS.md](SAMPLE-ECONOMICS.md). `analytics.class_for` answers `simulated` for sample accounts; no `sample` cohort was added. Creator qualification needed no membership, so sample creators qualify through the existing check, run by `ops.sample_creator_earnings_refresh`.
- People cards and creator subjects are not set at provisioning. The worker writes topic labels only while `creator_profiles` is on.
