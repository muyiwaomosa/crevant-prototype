-- SP-UX-002 v1.3 — Engagement & Experience Update, stream S1 (groundwork), part 2: Home measurement.
-- docs/sp-ux-002/v1.3/04-TECHNICAL-IMPACT.md §2 ("Coverage and reach are different measures"), 06-FINAL-APPROVAL-PACK.md §2.
--
-- Invisible to members: Home shows exactly the same posts in the same order.
--
--   1. Settings (ops.ux13_settings, one row): whether Home is measured, and every threshold and minimum the
--      recommendation rules use (approved values), so they change without a deployment.
--   2. public.app_home_page: the same rows as public.app_home_feed_page (which stays exactly as it is, a stable
--      read-only function, check 054), and, while measurement is on, it records which posts it served to the
--      member (ids only, first time only) and that the member loaded Home that day. No extra client call: the app
--      calls this in place of app_home_feed_page when it exists. Recommendations are added to this function later
--      (S5), behind ux13_home_suggestions.
--   3. analytics.home_measure(p_through date): for every followed post whose 7-day window has closed, counts
--      eligible followers (following before the post, no block either way, not muting, and active on Home in the
--      window), followers it was served to, and followers who viewed it; by creator cohort (new or established).
--      Only genuine pairs count (AC-10-3): never a sample (managed) creator, a synthetic fan, a test account or the
--      official account on either side (reporting class 1, analytics.reporting_class).
--      Idempotent; records each run (the 24-hour fail-safe reads the last successful run). Scheduling is an
--      operator step (pg_cron), like the other daily jobs. Served records older than 30 days are deleted.
--   4. public.app_founder_home_measurement: the founder's daily view by cohort: delivery (served / eligible) and
--      reach (viewed / eligible), reported separately, with completeness and the last run.
--
-- Coverage commitment (100%): recommendations never remove or reorder a followed post; S5 checks that on every
-- page and suspends them on any displacement. "Delivery" here also reflects how far members scroll, so it is a
-- baseline, not the trigger.

-- ---------------------------------------------------------------------------
-- 1. Settings

create table ops.ux13_settings (
  id                        boolean primary key default true check (id),
  measure_home              boolean not null default true,
  home_rec_every_n          integer not null default 5 check (home_rec_every_n between 2 and 20),
  home_rec_min_relationship integer not null default 4 check (home_rec_min_relationship between 1 and 20),
  coverage_failsafe_hours   integer not null default 24 check (coverage_failsafe_hours between 1 and 168),
  reach_min_pairs           integer not null default 2500 check (reach_min_pairs > 0),
  reach_min_followers       integer not null default 100 check (reach_min_followers > 0),
  reach_min_creators        integer not null default 20 check (reach_min_creators > 0),
  reach_min_completeness    numeric not null default 0.99 check (reach_min_completeness > 0 and reach_min_completeness <= 1),
  reach_min_days            integer not null default 7 check (reach_min_days between 1 and 60),
  reach_warn_decline        numeric not null default 0.05 check (reach_warn_decline > 0 and reach_warn_decline < 1),
  reach_suspend_decline     numeric not null default 0.10 check (reach_suspend_decline > 0 and reach_suspend_decline < 1),
  reach_confirm_days        integer not null default 3 check (reach_confirm_days between 1 and 30),
  comparison_min_members    integer not null default 1000 check (comparison_min_members > 0),
  updated_at                timestamptz not null default pg_catalog.now(),
  updated_by                text not null default 'migration'
);
insert into ops.ux13_settings (id) values (true);
comment on table ops.ux13_settings is 'SP-UX-002 v1.3 Home measurement and recommendation settings (approved values, 06-FINAL-APPROVAL-PACK.md §2), one row. Changed by the founder through server functions only (20270126100000).';
alter table ops.ux13_settings enable row level security;
revoke all on table ops.ux13_settings from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. What Home served (ids only)

create table analytics.home_served (
  post_id          uuid not null references social.posts (id) on delete cascade,
  member_id        uuid not null references auth.users (id) on delete cascade,
  first_served_at  timestamptz not null default pg_catalog.now(),
  primary key (post_id, member_id)
);
create index home_served_member on analytics.home_served (member_id);
create index home_served_at on analytics.home_served (first_served_at);
comment on table analytics.home_served is 'The first time Home served a post to a member (ids only), while ops.ux13_settings.measure_home is on. Kept 30 days (20270126100000).';
alter table analytics.home_served enable row level security;
revoke all on table analytics.home_served from public, anon, authenticated, service_role;

create table analytics.home_loads (
  member_id  uuid not null references auth.users (id) on delete cascade,
  day        date not null,
  pages      integer not null default 1 check (pages > 0),
  primary key (member_id, day)
);
comment on table analytics.home_loads is 'Home pages a member loaded per Toronto day (a count, no content), while measurement is on; decides who was active on Home. Kept 30 days (20270126100000).';
alter table analytics.home_loads enable row level security;
revoke all on table analytics.home_loads from public, anon, authenticated, service_role;

-- The one writer of the served and load records (ids and a count only), so no member function touches analytics
-- directly (check 005 section 6). Server only: called by public.app_home_page for the signed-in member it resolved.
create function ops.home_record(p_member uuid, p_posts uuid[])
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_member is null or not coalesce((select s.measure_home from ops.ux13_settings s where s.id), false) then
    return false;
  end if;
  insert into analytics.home_served (post_id, member_id)
  select distinct x, p_member from pg_catalog.unnest(coalesce(p_posts, '{}'::uuid[])) x where x is not null
  on conflict (post_id, member_id) do nothing;
  insert into analytics.home_loads (member_id, day)
  values (p_member, (pg_catalog.now() at time zone 'America/Toronto')::date)
  on conflict (member_id, day) do update set pages = analytics.home_loads.pages + 1;
  return true;
end;
$$;
comment on function ops.home_record(uuid, uuid[]) is 'Records, while ops.ux13_settings.measure_home is on, which posts Home served to a member (first time only) and that the member loaded Home today. Server only; the one writer for public.app_home_page (SP-UX-002 v1.3, 20270126100000).';
revoke all on function ops.home_record(uuid, uuid[]) from public, anon, authenticated, service_role;

create function public.app_home_page(p_filter text default 'all', p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20)
returns table (id uuid, author_id uuid, author_username text, author_display_name text, body text, created_at timestamptz,
               like_count bigint, comment_count bigint, liked_by_me boolean, author_in_my_clique boolean, is_mine boolean,
               media jsonb, activity_at timestamptz, reposted_by_id uuid, reposted_by_username text,
               reposted_by_display_name text, reposters jsonb, reposter_count integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := social.current_member();
begin
  return query
  with page as materialized (
    select f.* from public.app_home_feed_page(p_filter, p_before_at, p_before_id, p_limit) f
  ),
  rec as materialized (
    select ops.home_record(v_uid, array(select pg.id from page pg)) as recorded
  )
  select pg.id, pg.author_id, pg.author_username, pg.author_display_name, pg.body, pg.created_at,
         pg.like_count, pg.comment_count, pg.liked_by_me, pg.author_in_my_clique, pg.is_mine,
         pg.media, pg.activity_at, pg.reposted_by_id, pg.reposted_by_username,
         pg.reposted_by_display_name, pg.reposters, pg.reposter_count
  from page pg
  cross join rec
  order by pg.activity_at desc, pg.id desc;
  -- An empty page still counts as a Home load (the cross join above returns no row then).
  if not found then
    perform ops.home_record(v_uid, '{}'::uuid[]);
  end if;
end;
$$;
comment on function public.app_home_page(text, timestamptz, uuid, integer) is 'Home for the signed-in member: exactly the rows and order of app_home_feed_page, and, while measurement is on, a record of what was served (ids only) and that Home was loaded today (SP-UX-002 v1.3, 20270126100000). Recommendations are added here later behind ux13_home_suggestions.';
revoke all on function public.app_home_page(text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.app_home_page(text, timestamptz, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The daily measurement

create table analytics.home_post_measures (
  post_id       uuid primary key references social.posts (id) on delete cascade,
  author_id     uuid not null,
  posted_on     date not null,
  cohort        text not null check (cohort in ('new', 'established')),
  eligible      integer not null check (eligible >= 0),
  served        integer not null check (served >= 0 and served <= eligible),
  viewed        integer not null check (viewed >= 0 and viewed <= eligible),
  measured_at   timestamptz not null default pg_catalog.now()
);
create index home_post_measures_day on analytics.home_post_measures (posted_on);
comment on table analytics.home_post_measures is 'Per followed post, once its 7-day window has closed: eligible followers (following before the post, no block either way, not muting, active on Home in the window), served (Home served it to them in the window) and viewed (they viewed it in the window); creator cohort new or established. Numbers only (20270126100000).';
alter table analytics.home_post_measures enable row level security;
revoke all on table analytics.home_post_measures from public, anon, authenticated, service_role;

create table analytics.home_measure_runs (
  id          bigint generated always as identity primary key,
  ran_at      timestamptz not null default pg_catalog.now(),
  through_day date not null,
  posts       integer not null,
  ok          boolean not null,
  detail      text check (detail is null or char_length(detail) <= 300)
);
comment on table analytics.home_measure_runs is 'Every run of analytics.home_measure; the 24-hour fail-safe reads the last successful one (20270126100000).';
alter table analytics.home_measure_runs enable row level security;
revoke all on table analytics.home_measure_runs from public, anon, authenticated, service_role;

create function analytics.home_measure(p_through date default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_through date := coalesce(p_through, (pg_catalog.now() at time zone 'America/Toronto')::date - 8);
  v_n integer;
begin
  if not coalesce((select s.measure_home from ops.ux13_settings s where s.id), false) then
    insert into analytics.home_measure_runs (through_day, posts, ok, detail) values (v_through, 0, false, 'measurement is off');
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'measurement is off');
  end if;
  -- One run at a time.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ux13:home_measure', 0));
  with posts as (
    select p.id, p.author_id, p.created_at, (p.created_at at time zone 'America/Toronto')::date as posted_on,
           case when (select u.created_at from auth.users u where u.id = p.author_id) > p.created_at - interval '14 days'
                  or (select pg_catalog.count(*) from social.posts q where q.author_id = p.author_id and q.deleted_at is null
                      and q.created_at between p.created_at - interval '30 days' and p.created_at) <= 3
                then 'new' else 'established' end as cohort
    from social.posts p
    where p.deleted_at is null and p.hidden_at is null
      and (p.created_at at time zone 'America/Toronto')::date <= v_through
      and (p.created_at at time zone 'America/Toronto')::date > v_through - 30
      and not exists (select 1 from analytics.home_post_measures m where m.post_id = p.id)
      -- Measurement had started before the post (a window measured from its start, never a partial one).
      and exists (select 1 from analytics.home_loads l where l.day <= (p.created_at at time zone 'America/Toronto')::date)
  ),
  eligible as (
    select ps.id as post_id, f.follower_id
    from posts ps
    join social.follows f on f.creator_id = ps.author_id and f.followed_at <= ps.created_at and f.follower_id <> ps.author_id
    -- AC-10-3: sample and synthetic activity stays out, as in every organic figure: only reporting class 1 pairs
    -- (analytics.reporting_class, 20270122000000), so never a sample (managed) creator, a synthetic fan, a test
    -- (tester cohort) account or the official account on either side.
    where analytics.reporting_class(f.follower_id, ps.author_id) = 1
      and not exists (select 1 from social.blocks b where (b.blocker_id = f.follower_id and b.blocked_id = ps.author_id)
                                                   or (b.blocker_id = ps.author_id and b.blocked_id = f.follower_id))
      and not exists (select 1 from social.mutes mu where mu.member_id = f.follower_id and mu.creator_id = ps.author_id)
      and exists (select 1 from analytics.home_loads l where l.member_id = f.follower_id
                  and l.day between (ps.created_at at time zone 'America/Toronto')::date
                                and ((ps.created_at + interval '7 days') at time zone 'America/Toronto')::date)
  ),
  counted as (
    select ps.id, ps.author_id, ps.posted_on, ps.cohort,
           pg_catalog.count(e.follower_id)::integer as eligible,
           pg_catalog.count(e.follower_id) filter (where exists (
             select 1 from analytics.home_served s where s.post_id = ps.id and s.member_id = e.follower_id
             and s.first_served_at <= ps.created_at + interval '7 days'))::integer as served,
           pg_catalog.count(e.follower_id) filter (where exists (
             select 1 from social.post_views v where v.post_id = ps.id and v.viewer_id = e.follower_id
             and v.viewed_at <= ps.created_at + interval '7 days'))::integer as viewed
    from posts ps
    left join eligible e on e.post_id = ps.id
    group by ps.id, ps.author_id, ps.posted_on, ps.cohort
  )
  insert into analytics.home_post_measures (post_id, author_id, posted_on, cohort, eligible, served, viewed)
  select c.id, c.author_id, c.posted_on, c.cohort, c.eligible, c.served, c.viewed from counted c where c.eligible > 0
  on conflict (post_id) do nothing;
  get diagnostics v_n = row_count;
  delete from analytics.home_served where first_served_at < pg_catalog.now() - interval '30 days';
  delete from analytics.home_loads where day < (pg_catalog.now() at time zone 'America/Toronto')::date - 30;
  insert into analytics.home_measure_runs (through_day, posts, ok) values (v_through, v_n, true);
  return pg_catalog.jsonb_build_object('ok', true, 'through', v_through, 'posts', v_n);
end;
$$;
comment on function analytics.home_measure(date) is 'Measures every followed post whose 7-day window closed by p_through (default: 8 days ago, Toronto): eligible, served, viewed, cohort; genuine pairs only (reporting class 1: no sample, synthetic, test or official account on either side). Idempotent; recorded in analytics.home_measure_runs; deletes served and load records older than 30 days. Run daily from pg_cron, for example select cron.schedule(''ux13-home-measure'', ''23 5 * * *'', ''select analytics.home_measure()'') (20270126100000).';
revoke all on function analytics.home_measure(date) from public, anon, authenticated, service_role;

-- Whether measurement is working: a successful run within the fail-safe window (S5 reads it).
create function analytics.home_measure_healthy()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.measure_home from ops.ux13_settings s where s.id), false)
     and exists (select 1 from analytics.home_measure_runs r
                 where r.ok and r.ran_at > pg_catalog.now() - pg_catalog.make_interval(hours => (select s.coverage_failsafe_hours from ops.ux13_settings s where s.id)));
$$;
comment on function analytics.home_measure_healthy() is 'True while Home measurement is on and has run successfully within coverage_failsafe_hours (the 24-hour fail-safe, 20270126100000). Server use only.';
revoke all on function analytics.home_measure_healthy() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The founder's view

-- The founder's figures, through one ops function (check 005 section 6).
create function ops.home_measurement_report(p_days integer)
returns table (posted_on date, cohort text, posts integer, creators integer, eligible bigint, served bigint, viewed bigint,
               delivery numeric, reach numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select m.posted_on, m.cohort, pg_catalog.count(*)::integer, pg_catalog.count(distinct m.author_id)::integer,
         pg_catalog.sum(m.eligible)::bigint, pg_catalog.sum(m.served)::bigint, pg_catalog.sum(m.viewed)::bigint,
         round(pg_catalog.sum(m.served)::numeric / nullif(pg_catalog.sum(m.eligible), 0), 4),
         round(pg_catalog.sum(m.viewed)::numeric / nullif(pg_catalog.sum(m.eligible), 0), 4)
  from analytics.home_post_measures m
  where m.posted_on > (pg_catalog.now() at time zone 'America/Toronto')::date - least(greatest(coalesce(p_days, 28), 1), 90)
  group by m.posted_on, m.cohort
  order by m.posted_on desc, m.cohort;
$$;
comment on function ops.home_measurement_report(integer) is 'Home delivery and reach per day and creator cohort, numbers only. Server only; read by public.app_founder_home_measurement (SP-UX-002 v1.3, 20270126100000).';
revoke all on function ops.home_measurement_report(integer) from public, anon, authenticated, service_role;

create function public.app_founder_home_measurement(p_days integer default 28)
returns table (posted_on date, cohort text, posts integer, creators integer, eligible bigint, served bigint, viewed bigint,
               delivery numeric, reach numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := social.current_founder();
begin
  return query select r.* from ops.home_measurement_report(p_days) r;
end;
$$;
comment on function public.app_founder_home_measurement(integer) is 'Founder only: Home delivery (served / eligible) and reach (viewed / eligible), reported separately, per day and creator cohort, numbers only (SP-UX-002 v1.3, 20270126100000).';
revoke all on function public.app_founder_home_measurement(integer) from public, anon;
grant execute on function public.app_founder_home_measurement(integer) to authenticated;
