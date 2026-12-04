-- SP-MVP-EXT-001 round 3, release governance follow-up (privacy defect fix
-- under the founder's delegated authority): held from member Production
-- (supabase/members-held-migrations.txt) until an authorized release. No
-- switch: it only takes information away.
--
-- The defect: public.app_my_audience (20261201000000) returns the creator's
-- new follows of the last 28 days counted per source (follow_sources_28d) with
-- no minimum, so a creator with one new follower could tell which channel that
-- follower came through ("via Discover").
--
-- The fix:
--   1. ops.privacy_thresholds: named minimums, function-only, each marked
--      provisional until the founder approves a value. One row,
--      follow_source_minimum = 5, provisional (the same 5 as the viewer
--      suppression of app_my_audience_summary, 20261231400000).
--   2. public.app_my_audience, otherwise exactly as 20261201000000 wrote it,
--      suppresses server side: a source counted below the minimum is folded
--      into 'other' (with any 'other' count), and 'other' is left out while
--      it is itself below the minimum. No count below the minimum leaves the
--      database. It also returns the minimum it used (follow_source_minimum),
--      so the app applies the same value; the app keeps its own suppression
--      (src/app/privacyThresholds.ts) for member Production without this
--      migration. A missing or broken row fails safe to 5.
--
-- Uses no object a held migration creates or replaces (members-held-guard.mjs:
-- no dependencies). Tests: check 081 (staging-safe), tests-local 610;
-- staging rollback scripts/db/staging-rollback-audience-source-privacy.sql.

create table ops.privacy_thresholds (
  name text primary key check (name ~ '^[a-z][a-z0-9_]{2,62}$'),
  value integer not null check (value between 1 and 100),
  status text not null check (status in ('provisional', 'approved')),
  reason text not null check (char_length(reason) between 3 and 300),
  updated_at timestamptz not null default pg_catalog.now(),
  updated_by text not null default 'migration'
);
comment on table ops.privacy_thresholds is 'Minimum counts below which an aggregate shown to a member is suppressed (20270115000000). Function-only; each value is provisional until the founder approves it (status approved, with the reason).';
alter table ops.privacy_thresholds enable row level security;
revoke all on table ops.privacy_thresholds from public, anon, authenticated;

insert into ops.privacy_thresholds (name, value, status, reason) values
  ('follow_source_minimum', 5, 'provisional', 'Per-source new follow counts in a creator''s audience view: suppressed below this (privacy defect fix, Dec 3; provisional, as the viewer suppression of 20261231400000).');

create function ops.follow_source_minimum()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select t.value from ops.privacy_thresholds t where t.name = 'follow_source_minimum' and t.value >= 1), 5)
$$;
comment on function ops.follow_source_minimum() is 'The provisional minimum per-source count of new follows a creator may see (ops.privacy_thresholds; 5 when the row is missing). 20270115000000.';
revoke all on function ops.follow_source_minimum() from public, anon, authenticated;

-- The return type gains a column, so the function is replaced by drop and create.
drop function public.app_my_audience();
create function public.app_my_audience()
returns table (
  follower_count bigint, clique_count bigint, active_supporter_count bigint,
  new_followers_7d bigint, new_followers_prev_7d bigint, follow_sources_28d jsonb,
  support_intent_count bigint, support_by_choice jsonb, posts_28d bigint,
  follow_source_minimum integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_min integer := ops.follow_source_minimum();
begin
  return query
  with current_intents as (
    select distinct on (i.member_id) i.member_id, i.choice
    from intent.support_intents i
    where i.creator_id = v_uid
    order by i.member_id, i.recorded_at desc, i.id desc
  ),
  raw_sources as (
    select coalesce(e.source, 'unknown') as src, count(*) as n
    from social.follow_events e
    where e.creator_id = v_uid and e.action = 'followed' and e.occurred_at > pg_catalog.now() - interval '28 days'
    group by 1
  ),
  shown_sources as (
    select r.src, r.n from raw_sources r where r.src <> 'other' and r.n >= v_min
    union all
    select 'other', f.n from (select sum(r.n)::bigint as n from raw_sources r where r.src = 'other' or r.n < v_min) f
    where f.n >= v_min
  )
  select
    (select count(*) from social.follows f where f.creator_id = v_uid),
    (select count(*) from social.clique_members m where m.creator_id = v_uid and m.removed_at is null),
    (select count(*) from social.follows f where f.creator_id = v_uid and social.is_active_supporter(f.follower_id, v_uid)),
    (select count(*) from social.follows f where f.creator_id = v_uid and f.followed_at > pg_catalog.now() - interval '7 days'),
    (select count(*) from social.follow_events e where e.creator_id = v_uid and e.action = 'followed'
       and e.occurred_at > pg_catalog.now() - interval '14 days' and e.occurred_at <= pg_catalog.now() - interval '7 days'),
    coalesce((select pg_catalog.jsonb_object_agg(s.src, s.n) from shown_sources s), '{}'::jsonb),
    (select count(*) from current_intents c where c.choice <> 'withdrawn'),
    coalesce((select pg_catalog.jsonb_object_agg(y.choice, y.n) from (
       select c.choice, count(*) as n from current_intents c where c.choice <> 'withdrawn' group by 1) y), '{}'::jsonb),
    (select count(*) from social.posts s where s.author_id = v_uid and s.deleted_at is null and s.created_at > pg_catalog.now() - interval '28 days'),
    v_min;
end;
$$;
comment on function public.app_my_audience() is 'The member''s own audience as a creator: stage counts, follower growth, follow sources (28 days; any source below the provisional minimum is folded into other, and other is left out below it: 20270115000000), the minimum used, non-binding Support Intent by option. Aggregates only.';
revoke all on function public.app_my_audience() from public, anon;
grant execute on function public.app_my_audience() to authenticated;
