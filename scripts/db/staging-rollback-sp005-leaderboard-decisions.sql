-- Staging only: undoes 20270129550000 (SP-PRODUCT-005D leaderboard decisions of Dec 18, 2026). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-sp005-leaderboard-decisions-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-leaderboard-decisions.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 LEADERBOARD DECISIONS' -f ...
--
-- Puts back sim.champions_privacy_minimum, sim.champions_privacy_accepted and sim.champions_period_board exactly as
-- 20270129400000 wrote them (the numeric privacy check, exact points) and public.app_champions exactly as 20270126500000
-- wrote it (no privacy version check, exact points), with their comments and grants, and app_champions_period's
-- comment as 20270129400000 wrote it; drops sim.champions_board, sim.champions_privacy_approved,
-- ops.set_champions_privacy_versions, ops.champions_privacy_versions and ops.champions_privacy_version_events; removes
-- the migration record. Every member, preference, acceptance, total, hold, ledger row and switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, champions_periods is
-- on, the founder ever recorded an approval change (the record would be lost: the approved versions and their
-- history are the founder's decision record), or another function uses an object of the migration.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 LEADERBOARD DECISIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 LEADERBOARD DECISIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270129550000')
     or to_regclass('ops.champions_privacy_versions') is null or to_regclass('ops.champions_privacy_version_events') is null
     or to_regprocedure('ops.set_champions_privacy_versions(text, text[], text)') is null
     or to_regprocedure('sim.champions_privacy_approved(uuid)') is null or to_regprocedure('sim.champions_board(uuid, text)') is null
     or to_regprocedure('sim.champions_period_board(uuid, text)') is null or to_regprocedure('public.app_champions_period(text)') is null
     or to_regprocedure('public.app_champions(text)') is null
     or position('sim.champions_board(v_uid, p_period)' in pg_get_functiondef('public.app_champions(text)'::regprocedure)) = 0
     or position('sim.champions_privacy_approved(p_uid)' in pg_get_functiondef('sim.champions_period_board(uuid, text)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270129550000 SP-PRODUCT-005D leaderboard decisions), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270129550000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('champions_periods') then
    raise exception 'refused, nothing changed: champions_periods is on (turn it off first)';
  end if;
  if exists (select 1 from ops.champions_privacy_version_events) or exists (select 1 from ops.champions_privacy_versions) then
    raise exception 'refused, nothing changed: the founder recorded a leaderboard privacy approval change, which this rollback would remove';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_champions(text)'::regprocedure, 'sim.champions_board(uuid, text)'::regprocedure,
                        'sim.champions_period_board(uuid, text)'::regprocedure, 'sim.champions_privacy_approved(uuid)'::regprocedure,
                        'ops.set_champions_privacy_versions(text, text[], text)'::regprocedure)
      and p.prosrc ~ '(champions_privacy_(approved|versions|version_events)|set_champions_privacy_versions|sim\.champions_board)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270129550000';
  end if;
end $$;

lock table sim.champions_totals in share row exclusive mode;

-- The numeric privacy check and the period board exactly as 20270129400000 wrote them.
create function sim.champions_privacy_minimum()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(v.part[1]::integer * 10000 + v.part[2]::integer, 10005)
  from ops.policy_requirements r
  cross join lateral pg_catalog.regexp_match(r.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
  where r.document = 'privacy' and v.part is not null;
$$;
comment on function sim.champions_privacy_minimum() is 'SP-PRODUCT-005D (20270129400000): the lowest privacy version (major * 10000 + minor) a member must have accepted to appear in, or read, the Champions period views: the newest required privacy version and at least 1.5. Null while no privacy version is required (then the views are empty). Server use only.';
revoke all on function sim.champions_privacy_minimum() from public, anon, authenticated, service_role;

create function sim.champions_privacy_accepted(p_member uuid, p_minimum integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_minimum is not null and exists (
    select 1 from ops.policy_acceptances a
    cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
    where a.user_id = p_member and a.document = 'privacy' and v.part is not null
      and v.part[1]::integer * 10000 + v.part[2]::integer >= p_minimum);
$$;
comment on function sim.champions_privacy_accepted(uuid, integer) is 'SP-PRODUCT-005D (20270129400000): whether the member accepted a privacy version at least p_minimum (sim.champions_privacy_minimum). Server use only.';
revoke all on function sim.champions_privacy_accepted(uuid, integer) from public, anon, authenticated, service_role;

create or replace function sim.champions_period_board(p_uid uuid, p_period text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := case p_period when 'clique' then 'week' else p_period end;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_start date;
  v_prev_start date;
  v_prev_from timestamptz;
  v_clique_at timestamptz := v_week::timestamp at time zone 'America/Toronto';
  v_show boolean;
  v_min integer := sim.champions_privacy_minimum();
  v_empty jsonb;
  v_board jsonb;
begin
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false);
  v_empty := pg_catalog.jsonb_build_object('scope', p_period, 'show_in_champions', v_show, 'me', null,
                                           'rows', '[]'::jsonb, 'rising', '[]'::jsonb);
  -- The caller: an eligible member who accepted the privacy version; a founder, tester or sample caller sees nothing.
  if p_uid is null or v_min is null or ops.champions_excluded(p_uid) or not ops.member_access_active(p_uid)
     or not ops.adult_attested(p_uid) or not sim.champions_privacy_accepted(p_uid, v_min) then
    return v_empty;
  end if;
  v_start := case v_kind when 'week' then v_week when 'month' then v_month
                         else (select s.launched_on from sim.champions_settings s where s.id) end;
  v_prev_start := case v_kind when 'week' then v_week - 7 when 'month' then (v_month - interval '1 month')::date end;
  v_prev_from := v_prev_start::timestamp at time zone 'America/Toronto';

  with visible as (
    -- Every check read live, now, whatever the totals hold.
    select t.member_id, t.points, p.display_name, c.updated_at as chosen_at
    from sim.champions_totals t
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where t.period = v_kind and t.period_start = v_start
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and ops.adult_attested(t.member_id)
      and sim.champions_privacy_accepted(t.member_id, v_min)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
      -- My Clique (Q1 option A): the caller and the creators in the caller's own Clique as it was when the week began.
      and (p_period <> 'clique' or t.member_id = p_uid
           or exists (select 1 from social.clique_members m
                      where m.fan_id = p_uid and m.creator_id = t.member_id
                        and m.added_at <= v_clique_at and (m.removed_at is null or m.removed_at > v_clique_at)))
  ), ranked as (
    select v.*, pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  ), previous as (
    -- The previous ranking over the same members, from stored points only; a member whose choice changed after the
    -- previous period began takes no part (S7).
    select v.member_id,
           pg_catalog.row_number() over (order by x.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
    join sim.champions_previous_totals x on x.member_id = v.member_id and x.period = v_kind and x.period_start = v_prev_start
    where v_prev_start is not null and v.chosen_at <= v_prev_from
  ), moved as (
    select r.member_id, r.display_name, r.points, r.position, (pv.position - r.position)::integer as movement
    from ranked r left join previous pv on pv.member_id = r.member_id
  ), counts as (
    select count(*) as everyone, count(*) filter (where m.member_id <> p_uid) as others from moved m
  ), rising as (
    select m.member_id, m.display_name, m.movement, m.position from moved m, counts n
    where n.everyone >= 10 and m.position <= 50 and m.movement >= 3
    order by m.movement desc, m.position
    limit 3
  )
  select case when p_period = 'clique' and (select n.others from counts n) < 5 then v_empty else
    pg_catalog.jsonb_build_object(
      'scope', p_period,
      'show_in_champions', v_show,
      'me', (select pg_catalog.jsonb_build_object('position', m.position, 'points', m.points, 'movement', m.movement)
             from moved m where m.member_id = p_uid),
      'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                 'position', m.position, 'display_name', m.display_name, 'points', m.points, 'movement', m.movement,
                                 'rising', exists (select 1 from rising x where x.member_id = m.member_id)) order by m.position)
                        from moved m where m.position <= 50), '[]'::jsonb),
      'rising', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('display_name', x.display_name, 'gained', x.movement)
                                                      order by x.movement desc, x.position)
                          from rising x), '[]'::jsonb)) end
  into v_board;
  return v_board;
end;
$$;
comment on function sim.champions_period_board(uuid, text) is 'SP-PRODUCT-005D (20270129400000): the Champions period board one caller may see now (see public.app_champions_period). Every opt-in, access, exclusion, age, privacy version and block check is read live; positions over the visible members only; movement from stored previous points only. Server use only.';
revoke all on function sim.champions_period_board(uuid, text) from public, anon, authenticated, service_role;

-- The board exactly as 20270126500000 wrote it.
create or replace function public.app_champions(p_period text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_start date;
  v_show boolean;
  v_caller_ok boolean;
begin
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_period is null or p_period not in ('week', 'month', 'all') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- P1: never stored by a browser, proxy or the edge (PostgREST sends this header with the response).
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  v_start := case p_period
               when 'week' then sim.champions_week_of(pg_catalog.now())
               when 'month' then sim.champions_month_of(pg_catalog.now())
               else (select s.launched_on from sim.champions_settings s where s.id) end;
  -- The caller's own current choice, and whether the caller is an eligible signed-in member now.
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = v_uid), false);
  v_caller_ok := not ops.champions_excluded(v_uid);
  return (
    with visible as (
      -- Every check is read live, now: whatever the totals table holds, a row failing one is never returned.
      select t.member_id, t.points, p.display_name
      from sim.champions_totals t
      join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
      join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
      where v_caller_ok
        and t.period = p_period and t.period_start = v_start
        and ops.member_access_active(t.member_id)
        and not ops.champions_excluded(t.member_id)
        and not exists (select 1 from social.blocks b
                        where (b.blocker_id = v_uid and b.blocked_id = t.member_id)
                           or (b.blocker_id = t.member_id and b.blocked_id = v_uid))
    ), ranked as (
      -- Positions over the rows this caller may see only: a hidden member leaves no gap.
      select v.member_id, v.points, v.display_name,
             pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
      from visible v
    )
    select pg_catalog.jsonb_build_object(
      'period', p_period,
      'show_in_champions', v_show,
      'me', (select pg_catalog.jsonb_build_object('position', r.position, 'points', r.points) from ranked r where r.member_id = v_uid),
      'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('position', r.position, 'display_name', r.display_name, 'points', r.points)
                                                    order by r.position)
                        from ranked r where r.position <= 50), '[]'::jsonb))
  );
end;
$$;
comment on function public.app_champions(text) is 'Community Champions (SP-UX-002 v1.3 S7, 20270126500000), while community_champions is on: the ranking for week, month or all (Toronto; all-time from launch). The only read path to the totals (P1): on every call it applies, live, the caller''s and each row''s current preference, account status (deleted, under review, restricted; live account required), the exclusions and blocks in either direction, and numbers the positions over the rows this caller may see. Display name, position and counted points only (top 50, and the caller''s own position when shown), with the caller''s own preference. Cache-Control: no-store. not_available while off.';
revoke all on function public.app_champions(text) from public, anon;
grant execute on function public.app_champions(text) to authenticated;

-- app_champions_period's description as 20270129400000 wrote it.
comment on function public.app_champions_period(text) is 'SP-PRODUCT-005D (20270129400000), while community_champions and champions_periods are on: the Champions board for week, month, all or clique, with movement and rising members. Exactly scope, show_in_champions, me {position, points, movement} and rows {position, display_name, points, movement, rising} (top 50) and rising {display_name, gained} (places). Every check live on every read; founder, sample and test accounts never shown and an excluded caller gets an empty board; My Clique is the caller and the creators in their own Clique (at least 5 others, else empty); empty until a privacy version newer than 1.4 is required and accepted. Cache-Control: no-store. not_available while off.';

drop function sim.champions_board(uuid, text);
drop function sim.champions_privacy_approved(uuid);
drop function ops.set_champions_privacy_versions(text, text[], text);
drop table ops.champions_privacy_version_events;
drop table ops.champions_privacy_versions;

delete from supabase_migrations.schema_migrations where version = '20270129550000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-PRODUCT-005D leaderboard decisions are removed (both boards as before them: the numeric privacy check and exact points in the period board, no privacy check and exact points in app_champions; the approved versions, their history and the setter are gone); every member, preference, acceptance, total, hold, ledger row and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
