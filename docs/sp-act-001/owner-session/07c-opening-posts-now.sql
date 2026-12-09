-- SP-ACT-001, founder-approved change (December 8, 2026): bring the 132 opening posts forward so they are
-- published before registration reopens. Run once, after steps 1 to 9 and BEFORE step 10.
--
-- What it does, using only the existing queue and worker (20270121000000):
--   1. Pauses the publishing queue (ops.sample_queue_pause, recorded) and commits, so no worker run starts.
--   2. In one transaction: locks the queue (waiting for any worker run already in progress), identifies the
--      132 opening posts (batch seed-1, keys <topic>-s01 to <topic>-s06, six for each of the 22 creators),
--      gives every one still approved a new FUTURE scheduled time, checks the loader's spacing rules again
--      against the whole queue, proves the other 1,980 posts are untouched, and resumes the queue
--      (ops.sample_queue_resume, recorded). Any failure changes nothing and the queue stays paused.
--
-- The new times follow the loader's spacing rules (4 hours between two posts of one creator, 3 minutes between
-- posts of two creators), so the six posts of each creator need about 20 hours: the first round of 22 starts
-- 5 minutes after the run and the last post is due about 21 hours after it. The worker publishes them, as it
-- would have on December 9 to 11: same request ids (one post per row), the member composer's rules and rate
-- limit, creator labels, sample disclosure, no membership and no rewards. Publication times are the real times
-- they are published; nothing is backdated. Each minute the worker can publish 50; at most one is due per
-- 3 minutes.
--
-- Run the whole file in the SQL Editor of project brfdqkondnnzsguailcc. A "STOP:" error changes nothing:
--   * if it stops in part 1, nothing changed;
--   * if it stops in part 2, the queue is left PAUSED (part 1 committed). Send Claude the message; to resume
--     with the original schedule meanwhile, run:
--     select ops.sample_queue_resume('founder', 'SP-ACT-001 opening posts: change not made, original schedule kept');
-- Running it again after it succeeded refuses (STOP: already done) and changes nothing.

-- Part 1: pause.
begin;
do $$
begin
  if exists (select 1 from ops.sample_actions a where a.action = 'queue_resumed' and a.reason like 'SP-ACT-001 opening posts brought forward:%') then
    raise exception 'STOP: already done: the opening posts were brought forward on %; nothing changed',
      (select max(a.occurred_at) from ops.sample_actions a where a.action = 'queue_resumed' and a.reason like 'SP-ACT-001 opening posts brought forward:%');
  end if;
end $$;
select ops.sample_queue_pause('founder', 'SP-ACT-001 opening posts: paused while the 132 seed-1 posts are brought forward (founder approved, Dec 8)');
commit;

-- Part 2: identify, reschedule, check, resume.
begin;
create temporary table opening_plan (queue_id bigint primary key, user_id uuid not null, old_at timestamptz not null, new_at timestamptz not null) on commit drop;
do $$
declare
  c_expected_rest_md5 constant text := '06b44050b9e2fec08631df6acce6b040';  -- the 1,980 other posts: key=scheduled time (UTC), from the step 6 files
  v_t0 timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now()) + interval '5 minutes';
  v_prev timestamptz;
  v_last timestamptz;
  v_t timestamptz;
  v_moved integer;
  v_first timestamptz;
  v_final timestamptz;
  r record;
begin
  if not coalesce((select s.paused from ops.sample_publishing s where s.id), false) then
    raise exception 'STOP: the queue is not paused (part 1 did not run)';
  end if;
  -- Wait for any worker run still in progress, and hold every queue row until commit.
  perform 1 from ops.sample_post_queue q for update;

  -- Identify exactly the 132 opening posts.
  if (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1') <> 132
     or exists (select 1 from ops.sample_post_queue q where q.batch = 'seed-1' and q.content_key !~ '^[a-z]+-s0[1-6]$')
     or exists (select 1 from ops.sample_post_queue q where q.batch is distinct from 'seed-1' and q.content_key ~ '^[a-z]+-s0[1-6]$') then
    raise exception 'STOP: the queue does not hold exactly the 132 seed-1 opening posts';
  end if;
  if (select count(*) from (
        select q.user_id from ops.sample_post_queue q join ops.managed_accounts m on m.user_id = q.user_id
        where q.batch = 'seed-1' and m.kind = 'sample_creator' and m.retired_at is null
          and pg_catalog.split_part(q.content_key, '-', 1) = pg_catalog.substr(m.topic, 5)
        group by q.user_id having count(*) = 6) x) <> 22 then
    raise exception 'STOP: expected six opening posts for each of the 22 active sample creators, each on its own creator';
  end if;
  if exists (select 1 from ops.sample_post_queue q where q.batch = 'seed-1' and q.status not in ('approved', 'published')) then
    raise exception 'STOP: % opening posts are failed or cancelled; send Claude the queue status',
      (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1' and q.status not in ('approved', 'published'));
  end if;
  if exists (select 1 from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null and m.publishing_paused) then
    raise exception 'STOP: a sample creator is paused; its posts would not publish';
  end if;
  -- The other 1,980: all approved, none due yet, and exactly the times loaded in step 6.
  if (select count(*) from ops.sample_post_queue q where q.batch is distinct from 'seed-1' and q.status = 'approved') <> 1980
     or (select count(*) from ops.sample_post_queue q where q.batch is distinct from 'seed-1') <> 1980 then
    raise exception 'STOP: expected 1,980 other posts, all approved';
  end if;
  if (select pg_catalog.md5(pg_catalog.string_agg(q.content_key || '=' || pg_catalog.to_char(q.scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), ',' order by q.content_key collate "C"))
      from ops.sample_post_queue q where q.batch is distinct from 'seed-1') <> c_expected_rest_md5 then
    raise exception 'STOP: the other 1,980 posts are not as loaded in step 6';
  end if;
  if (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved') = 0 then
    raise exception 'STOP: every opening post is already published; nothing to bring forward';
  end if;

  -- The new times, round by round (each creator's next post, creators in their original order):
  -- never before 5 minutes from now, 3 minutes after the previous slot, and 4 hours 1 minute after
  -- the same creator's previous opening post (published or newly planned).
  for r in
    with a as (
      select q.id, q.user_id, q.scheduled_at,
             pg_catalog.row_number() over (partition by q.user_id order by q.scheduled_at, q.id) as k
      from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved'),
    o as (select q.user_id, pg_catalog.min(q.scheduled_at) as first_at from ops.sample_post_queue q where q.batch = 'seed-1' group by q.user_id)
    select a.id, a.user_id, a.scheduled_at from a join o using (user_id) order by a.k, o.first_at, a.user_id
  loop
    select pg_catalog.max(t) into v_last from (
      select p.new_at as t from opening_plan p where p.user_id = r.user_id
      union all
      select greatest(q.scheduled_at, s.created_at) from ops.sample_post_queue q
      left join social.posts s on s.id = q.post_id
      where q.batch = 'seed-1' and q.user_id = r.user_id and q.status = 'published') x;
    v_t := greatest(v_t0, v_prev + interval '3 minutes', v_last + interval '4 hours 1 minute');
    insert into opening_plan values (r.id, r.user_id, r.scheduled_at, v_t);
    v_prev := v_t;
  end loop;

  update ops.sample_post_queue q set scheduled_at = p.new_at, updated_at = pg_catalog.now()
  from opening_plan p where q.id = p.queue_id and q.status = 'approved';
  get diagnostics v_moved = row_count;
  select pg_catalog.min(p.new_at), pg_catalog.max(p.new_at) into v_first, v_final from opening_plan p;

  -- Checks after the change.
  if v_moved <> (select count(*) from opening_plan) then
    raise exception 'STOP: planned % rows, moved %', (select count(*) from opening_plan), v_moved;
  end if;
  if exists (select 1 from opening_plan p where p.new_at <= pg_catalog.now() or p.new_at >= p.old_at) then
    raise exception 'STOP: a new time is not in the future or not earlier than its original';
  end if;
  -- The loader's spacing rules (ops.sample_queue_add), against everything queued, cancelled rows aside.
  if exists (select 1 from ops.sample_post_queue a join ops.sample_post_queue b
             on b.user_id = a.user_id and b.id <> a.id and b.status <> 'cancelled'
             and b.scheduled_at > a.scheduled_at - interval '4 hours' and b.scheduled_at < a.scheduled_at + interval '4 hours'
             where a.id in (select p.queue_id from opening_plan p)) then
    raise exception 'STOP: two posts of one creator would be less than 4 hours apart';
  end if;
  if exists (select 1 from ops.sample_post_queue a join ops.sample_post_queue b
             on b.user_id <> a.user_id and b.status <> 'cancelled'
             and b.scheduled_at > a.scheduled_at - interval '3 minutes' and b.scheduled_at < a.scheduled_at + interval '3 minutes'
             where a.id in (select p.queue_id from opening_plan p)) then
    raise exception 'STOP: posts of two creators would be less than 3 minutes apart';
  end if;
  if (select pg_catalog.md5(pg_catalog.string_agg(q.content_key || '=' || pg_catalog.to_char(q.scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), ',' order by q.content_key collate "C"))
      from ops.sample_post_queue q where q.batch is distinct from 'seed-1') <> c_expected_rest_md5 then
    raise exception 'STOP: the other 1,980 posts changed';
  end if;

  perform ops.sample_queue_resume('founder', pg_catalog.format(
    'SP-ACT-001 opening posts brought forward: %s seed-1 posts rescheduled from %s to %s (America/Toronto), spacing rules kept, the other 1,980 unchanged (founder approved, Dec 8)',
    v_moved, pg_catalog.to_char(v_first at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
    pg_catalog.to_char(v_final at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')));
end $$;
-- Expected: one row. moved 132 (fewer only if some opening posts had already published), first_due about 5 minutes
-- from now, last_due about 21 hours from now, queue_paused false, rest_unchanged true.
select (select count(*) from opening_plan) as moved,
       (select pg_catalog.min(new_at) at time zone 'America/Toronto' from opening_plan) as first_due_toronto,
       (select pg_catalog.max(new_at) at time zone 'America/Toronto' from opening_plan) as last_due_toronto,
       (select s.paused from ops.sample_publishing s where s.id) as queue_paused,
       (select count(*) from ops.sample_post_queue q where q.batch is distinct from 'seed-1' and q.status = 'approved') = 1980 as rest_unchanged;
commit;
