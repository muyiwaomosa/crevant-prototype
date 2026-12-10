-- SP-ACT-001: reschedules the opening posts still waiting (founder, Dec 8: "Reschedule overdue posts before
-- resuming, preserving realistic publishing intervals and avoiding bulk publication"). Founder, SQL Editor of
-- member Production, AFTER 20270125000000 (sample media) is applied and the formats are set: before that every
-- queued post is text, so a photo opener would publish without its image.
--
--   Set the first time below (Toronto), then run the whole file. It does NOT resume publishing.
--
-- What it does, in one transaction:
--   * the opening posts still approved (the 110 after the 22 introductions) get new times from that moment:
--     only between 07:00 and 22:00 Toronto, each creator's posts at least 4 hours 1 minute apart (after its
--     published introduction too), creators at least 3 minutes apart, in their original order;
--   * every new time must fall before the pilot start (ops.pilot_baseline, else 2026-12-12 00:00 Toronto);
--     otherwise it stops, changes nothing, and says how late the last post would be;
--   * the other 1,980 posts keep exactly their times (the same fingerprint as 07c);
--   * recorded in ops.sample_actions ('schedule_moved').
-- Running it again plans the same posts again from the time given (it never touches a published post).
--
-- One statement (Dec 9, 2026, after G4-8): the working table is created inside the do block, so the plan, every
-- check, the update and the record run as one statement, atomic however the SQL Editor sends the file. The
-- read-only result after it reads the recorded 'schedule_moved' action (check occurred_at is from this run).
do $$
declare
  c_first_toronto constant timestamp := '2026-12-10 08:00';  -- <<< the first new time, Toronto (set before running)
  c_expected_rest_md5 constant text := '06b44050b9e2fec08631df6acce6b040';  -- the 1,980 other posts, as in 07c
  c_day_start constant interval := interval '7 hours';
  c_day_end constant interval := interval '22 hours';
  v_deadline timestamptz := coalesce((select b.starts_at from ops.pilot_baseline b), '2026-12-12 00:00 America/Toronto'::timestamptz);
  v_t0 timestamptz := greatest(c_first_toronto at time zone 'America/Toronto', pg_catalog.date_trunc('minute', pg_catalog.now()) + interval '10 minutes');
  v_prev timestamptz;
  v_last timestamptz;
  v_t timestamptz;
  v_local timestamp;
  v_moved integer;
  v_first timestamptz;
  v_final timestamptz;
  r record;
begin
  drop table if exists pg_temp.opening_plan;
  create temporary table opening_plan (queue_id bigint primary key, user_id uuid not null, old_at timestamptz not null, new_at timestamptz not null) on commit drop;
  if pg_catalog.to_regclass('ops.sample_identity_media') is null then
    raise exception 'STOP: 20270125000000 (sample media) is not applied; photo openers would publish as text';
  end if;
  if not coalesce((select s.paused from ops.sample_publishing s where s.id), false) then
    raise exception 'STOP: the queue is not paused; pause it first';
  end if;
  if not exists (select 1 from ops.sample_actions a where a.action = 'formats_set') then
    raise exception 'STOP: the formats are not set yet (ops.sample_set_formats)';
  end if;
  perform 1 from ops.sample_post_queue q for update;
  if (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1') <> 132
     or exists (select 1 from ops.sample_post_queue q where q.batch = 'seed-1' and q.status not in ('approved', 'published')) then
    raise exception 'STOP: the opening posts are not 132 approved or published posts';
  end if;
  if (select pg_catalog.md5(pg_catalog.string_agg(q.content_key || '=' || pg_catalog.to_char(q.scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), ',' order by q.content_key collate "C"))
      from ops.sample_post_queue q where q.batch is distinct from 'seed-1') <> c_expected_rest_md5 then
    raise exception 'STOP: the other 1,980 posts are not as loaded in step 6';
  end if;

  for r in
    with a as (
      select q.id, q.user_id, q.scheduled_at,
             pg_catalog.row_number() over (partition by q.user_id order by q.content_key, q.id) as k
      from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved'),
    o as (select q.user_id, pg_catalog.min(q.scheduled_at) as first_at from ops.sample_post_queue q where q.batch = 'seed-1' group by q.user_id)
    select a.id, a.user_id, a.scheduled_at from a join o using (user_id) order by a.k, o.first_at, a.user_id
  loop
    select pg_catalog.max(t) into v_last from (
      select p.new_at as t from opening_plan p where p.user_id = r.user_id
      union all
      select s.created_at from ops.sample_post_queue q join social.posts s on s.id = q.post_id
      where q.batch = 'seed-1' and q.user_id = r.user_id and q.status = 'published') x;
    v_t := greatest(v_t0, v_prev + interval '3 minutes', v_last + interval '4 hours 1 minute');
    -- Waking hours only: a time outside 07:00 to 22:00 Toronto moves to the next 07:00.
    v_local := v_t at time zone 'America/Toronto';
    if v_local - pg_catalog.date_trunc('day', v_local) >= c_day_end then
      v_t := (pg_catalog.date_trunc('day', v_local) + interval '1 day' + c_day_start) at time zone 'America/Toronto';
    elsif v_local - pg_catalog.date_trunc('day', v_local) < c_day_start then
      v_t := (pg_catalog.date_trunc('day', v_local) + c_day_start) at time zone 'America/Toronto';
    end if;
    -- Never within 3 minutes of another creator's post already queued at that time.
    while exists (select 1 from ops.sample_post_queue b where b.user_id <> r.user_id and b.status <> 'cancelled'
                  and b.id not in (select p.queue_id from opening_plan p)
                  and b.scheduled_at > v_t - interval '3 minutes' and b.scheduled_at < v_t + interval '3 minutes') loop
      v_t := v_t + interval '3 minutes';
    end loop;
    insert into opening_plan values (r.id, r.user_id, r.scheduled_at, v_t);
    v_prev := v_t;
  end loop;

  select pg_catalog.min(p.new_at), pg_catalog.max(p.new_at) into v_first, v_final from opening_plan p;
  if v_final is null then
    raise exception 'STOP: no opening post is waiting; nothing to reschedule';
  end if;
  if v_final >= v_deadline then
    raise exception 'STOP, nothing changed: from % Toronto the last opening post would be at % Toronto, after the pilot start (%). Start earlier, or tell Claude to assess moving the start',
      pg_catalog.to_char(v_first at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), pg_catalog.to_char(v_final at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
      pg_catalog.to_char(v_deadline at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI');
  end if;

  update ops.sample_post_queue q set scheduled_at = p.new_at, updated_at = pg_catalog.now()
  from opening_plan p where q.id = p.queue_id and q.status = 'approved';
  get diagnostics v_moved = row_count;
  if v_moved <> (select count(*) from opening_plan) then
    raise exception 'STOP: planned % rows, moved %', (select count(*) from opening_plan), v_moved;
  end if;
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

  insert into ops.sample_actions (action, actor, reason, detail)
  values ('schedule_moved', 'founder', pg_catalog.format('SP-ACT-001 opening posts rescheduled before resuming: %s posts from %s to %s (America/Toronto), waking hours, spacing rules kept, the other 1,980 unchanged (founder, Dec 8)',
            v_moved, pg_catalog.to_char(v_first at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), pg_catalog.to_char(v_final at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')),
          pg_catalog.jsonb_build_object('moved', v_moved, 'first', v_first, 'last', v_final, 'deadline', v_deadline));
end $$;
-- Expected: one row from this run (occurred_at now): moved 110, first and last times in Toronto before the pilot
-- start, queue_paused true, photo openers still missing an image 0 (must be 0 before the founder resumes publishing).
select a.occurred_at,
       (a.detail ->> 'moved')::int as moved,
       (a.detail ->> 'first')::timestamptz at time zone 'America/Toronto' as first_due_toronto,
       (a.detail ->> 'last')::timestamptz at time zone 'America/Toronto' as last_due_toronto,
       (select s.paused from ops.sample_publishing s where s.id) as queue_paused,
       (select count(*) from ops.sample_post_queue q where q.batch = 'seed-1' and q.status = 'approved' and q.format = 'photo' and q.media_approved_at is null) as photo_openers_missing_image
from ops.sample_actions a
where a.action = 'schedule_moved'
order by a.id desc
limit 1;
