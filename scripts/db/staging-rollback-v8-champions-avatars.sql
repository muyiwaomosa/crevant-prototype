-- Staging only: undoes 20270131400000 (premium redesign v8: Champions rows carry the member id and interest for
-- new-wording opt-ins, and the opt-in records its wording). Never run it against a Production project. Tested locally
-- by scripts/db/rollback-v8-champions-avatars-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-v8-champions-avatars.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING V8 CHAMPIONS AVATARS' -f ...
--
-- The everyday way back is ops.set_champions_board_fields(actor, '{}', reason): no row carries an id or interest then.
-- This removes the migration: restores sim.champions_board, sim.champions_period_board, sim.champions_category_board
-- and app_champions_set_show(boolean) exactly as they were (source and comment), drops app_champions_set_show(boolean,
-- text) and app_champions_opt_in(), the helpers, the recorded fields and their history, and the opt_in_wording column (the recorded wordings are
-- lost; every member's choice to appear is kept), and the migration record. Every total, ledger row, preference,
-- acceptance and switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, or another function
-- uses one of the new objects.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING V8 CHAMPIONS AVATARS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING V8 CHAMPIONS AVATARS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131400000')
     or to_regclass('ops.champions_board_fields') is null or to_regclass('ops.champions_board_fields_events') is null
     or to_regprocedure('ops.set_champions_board_fields(text, text[], text)') is null
     or to_regprocedure('sim.champions_row_extras(uuid)') is null or to_regprocedure('public.app_champions_opt_in()') is null
     or to_regprocedure('sim.champions_opt_in_wording()') is null
     or to_regprocedure('public.app_champions_set_show(boolean, text)') is null
     or not exists (select 1 from pg_attribute where attrelid = 'social.champion_preferences'::regclass and attname = 'opt_in_wording' and not attisdropped)
     or position('champions_row_extras' in pg_get_functiondef('sim.champions_board(uuid, text)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270131400000 v8 champions avatars), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131400000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('sim.champions_board(uuid, text)'::regprocedure, 'sim.champions_period_board(uuid, text)'::regprocedure,
                        'sim.champions_category_board(uuid, text, text)'::regprocedure, 'sim.champions_row_extras(uuid)'::regprocedure,
                        'public.app_champions_opt_in()'::regprocedure, 'sim.champions_opt_in_wording()'::regprocedure,
                        'ops.set_champions_board_fields(text, text[], text)'::regprocedure,
                        'public.app_champions_set_show(boolean)'::regprocedure, 'public.app_champions_set_show(boolean, text)'::regprocedure)
      and p.prosrc ~ '(champions_row_extras|app_champions_opt_in|champions_opt_in_wording|champions_board_fields|opt_in_wording)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270131400000';
  end if;
end $$;

CREATE OR REPLACE FUNCTION sim.champions_board(p_uid uuid, p_period text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with caller as (
    -- The caller's own current choice, and whether the caller is an eligible signed-in member now who accepted an
    -- approved privacy version.
    select coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false) as show,
           not ops.champions_excluded(p_uid) and sim.champions_privacy_approved(p_uid) as ok,
           case p_period
             when 'week' then sim.champions_week_of(pg_catalog.now())
             when 'month' then sim.champions_month_of(pg_catalog.now())
             else (select s.launched_on from sim.champions_settings s where s.id) end as start
  ), visible as (
    -- Every check is read live, now: whatever the totals table holds, a row failing one is never returned.
    select t.member_id, t.points, p.display_name
    from caller k
    join sim.champions_totals t on t.period = p_period and t.period_start = k.start
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where k.ok
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
  ), ranked as (
    -- Positions over the rows this caller may see only, from the exact points: a hidden member leaves no gap. The
    -- caller's own points exact; every other member's rounded to the nearest 10, half up (Q4, Dec 18).
    select v.member_id, v.display_name,
           case when v.member_id = p_uid then v.points else pg_catalog.round(v.points / 10.0) * 10 end as points,
           pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  )
  select pg_catalog.jsonb_build_object(
    'period', p_period,
    'show_in_champions', (select k.show from caller k),
    'me', (select pg_catalog.jsonb_build_object('position', r.position, 'points', r.points) from ranked r where r.member_id = p_uid),
    'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('position', r.position, 'display_name', r.display_name, 'points', r.points)
                                                  order by r.position)
                      from ranked r where r.position <= 50), '[]'::jsonb));
$function$;
comment on function sim.champions_board(uuid, text) is 'SP-PRODUCT-005D (20270129550000): the Weekly, Monthly or All-time Community Champions board one caller may see now (see public.app_champions). Every opt-in, access, exclusion, approved privacy version (sim.champions_privacy_approved) and block check is read live; positions over the visible rows only, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact. Server use only.';
revoke all on function sim.champions_board(uuid, text) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION sim.champions_period_board(p_uid uuid, p_period text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_kind text := case p_period when 'clique' then 'week' else p_period end;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_start date;
  v_prev_start date;
  v_prev_from timestamptz;
  v_clique_at timestamptz := v_week::timestamp at time zone 'America/Toronto';
  v_show boolean;
  v_empty jsonb;
  v_board jsonb;
begin
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false);
  v_empty := pg_catalog.jsonb_build_object('scope', p_period, 'show_in_champions', v_show, 'me', null,
                                           'rows', '[]'::jsonb, 'rising', '[]'::jsonb);
  -- The caller: an eligible member who accepted an approved privacy version; a founder, tester or sample caller sees nothing.
  if p_uid is null or ops.champions_excluded(p_uid) or not ops.member_access_active(p_uid)
     or not ops.adult_attested(p_uid) or not sim.champions_privacy_approved(p_uid) then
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
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
      -- My Clique (Q1 option A): the caller and the creators in the caller's own Clique as it was when the week began.
      and (p_period <> 'clique' or t.member_id = p_uid
           or exists (select 1 from social.clique_members m
                      where m.fan_id = p_uid and m.creator_id = t.member_id
                        and m.added_at <= v_clique_at and (m.removed_at is null or m.removed_at > v_clique_at)))
  ), ranked as (
    -- Positions from the exact points.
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
    -- Q4 (Dec 18): the caller's own points exact; every other member's rounded to the nearest 10, half up, from the exact
    -- amount (numeric rounding, so it stays right if points become fixed precision).
    select r.member_id, r.display_name,
           case when r.member_id = p_uid then r.points else pg_catalog.round(r.points / 10.0) * 10 end as points,
           r.position, (pv.position - r.position)::integer as movement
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
$function$;
comment on function sim.champions_period_board(uuid, text) is 'SP-PRODUCT-005D (20270129400000; founder decisions 20270129550000): the Champions period board one caller may see now (see public.app_champions_period). Every opt-in, access, exclusion, age, approved privacy version (sim.champions_privacy_approved) and block check is read live; positions over the visible members only, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact; movement from stored previous points only. Server use only.';
revoke all on function sim.champions_period_board(uuid, text) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION sim.champions_category_board(p_uid uuid, p_period text, p_category text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_kind text := p_period;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_start date;
  v_prev_start date;
  v_prev_from timestamptz;
  v_show boolean;
  v_empty jsonb;
  v_board jsonb;
begin
  -- Overall: exactly the Overall board (20270129400000, founder decisions 20270129550000), unchanged.
  if p_category = 'overall' then
    return sim.champions_period_board(p_uid, p_period);
  end if;
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false);
  v_empty := pg_catalog.jsonb_build_object('scope', p_period, 'show_in_champions', v_show, 'me', null,
                                           'rows', '[]'::jsonb, 'rising', '[]'::jsonb);
  -- Top Creators and Top Supporters: Weekly, Monthly and All-time (My Clique ranks on Overall only, F2).
  if p_category is null or p_category not in ('creators', 'supporters') or p_period is null or p_period not in ('week', 'month', 'all') then
    return v_empty;
  end if;
  -- The caller: an eligible member who accepted an approved privacy version; a founder, tester or sample caller sees nothing.
  if p_uid is null or ops.champions_excluded(p_uid) or not ops.member_access_active(p_uid)
     or not ops.adult_attested(p_uid) or not sim.champions_privacy_approved(p_uid) then
    return v_empty;
  end if;
  v_start := case v_kind when 'week' then v_week when 'month' then v_month
                         else (select s.launched_on from sim.champions_settings s where s.id) end;
  v_prev_start := case v_kind when 'week' then v_week - 7 when 'month' then (v_month - interval '1 month')::date end;
  v_prev_from := v_prev_start::timestamp at time zone 'America/Toronto';

  with visible as (
    -- Every check read live, now, whatever the totals hold: the same checks as the Overall board.
    select t.member_id, t.points, p.display_name, c.updated_at as chosen_at
    from sim.champions_category_totals t
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where t.category = p_category and t.period = v_kind and t.period_start = v_start
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and ops.adult_attested(t.member_id)
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
  ), ranked as (
    -- Positions within the category, from the exact points.
    select v.*, pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  ), previous as (
    -- The previous ranking within the category over the same members, from stored points only; a member whose choice
    -- changed after the previous period began takes no part.
    select v.member_id,
           pg_catalog.row_number() over (order by x.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
    join sim.champions_category_previous_totals x
      on x.member_id = v.member_id and x.category = p_category and x.period = v_kind and x.period_start = v_prev_start
    where v_prev_start is not null and v.chosen_at <= v_prev_from
  ), moved as (
    -- The caller's own points exact; every other member's rounded to the nearest 10, half up, from the exact amount.
    select r.member_id, r.display_name,
           case when r.member_id = p_uid then r.points else pg_catalog.round(r.points / 10.0) * 10 end as points,
           r.position, (pv.position - r.position)::integer as movement
    from ranked r left join previous pv on pv.member_id = r.member_id
  ), counts as (
    select count(*) as everyone, count(*) filter (where m.member_id <> p_uid) as others from moved m
  ), rising as (
    select m.member_id, m.display_name, m.movement, m.position from moved m, counts n
    where n.everyone >= 10 and m.position <= 50 and m.movement >= 3
    order by m.movement desc, m.position
    limit 3
  )
  -- Top Creators: at least 5 other visible members, else empty (F3), like My Clique.
  select case when p_category = 'creators' and (select n.others from counts n) < 5 then v_empty else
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
$function$;
comment on function sim.champions_category_board(uuid, text, text) is 'SP-PRODUCT-005D (20270130100000): the Champions board one caller may see now, by category (see public.app_champions_category). overall: exactly sim.champions_period_board(uuid, text). creators and supporters (week, month or all): the same live opt-in, access, exclusion, age, approved privacy version and block checks; positions within the category over the visible members, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact; movement from stored previous category points only; rising within the category with at least 10 visible; Top Creators empty below 5 other visible members. Server use only.';
revoke all on function sim.champions_category_board(uuid, text, text) from public, anon, authenticated, service_role;

create or replace function public.app_champions_set_show(p_show boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_show is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.champion_preferences (member_id, show_in_champions, updated_at)
  values (v_uid, p_show, pg_catalog.now())
  on conflict (member_id) do update set show_in_champions = excluded.show_in_champions, updated_at = excluded.updated_at;
  return pg_catalog.jsonb_build_object('show_in_champions', p_show);
end;
$$;
comment on function public.app_champions_set_show(boolean) is 'Community Champions (20270126500000), while community_champions is on: the signed-in member''s own choice to appear (show_in_champions, default false). Takes effect on the next app_champions call (no refresh needed).';
revoke all on function public.app_champions_set_show(boolean) from public, anon;

drop function public.app_champions_set_show(boolean, text);
drop function sim.champions_row_extras(uuid);
drop function public.app_champions_opt_in();
drop function sim.champions_opt_in_wording();
drop function ops.set_champions_board_fields(text, text[], text);
drop table ops.champions_board_fields_events;
drop table ops.champions_board_fields;
alter table social.champion_preferences drop column opt_in_wording;

delete from supabase_migrations.schema_migrations where version = '20270131400000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the Champions boards and app_champions_set_show(boolean) are restored, the wording overload, helpers, recorded fields and wording column are removed; every total, ledger row, preference, acceptance and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
