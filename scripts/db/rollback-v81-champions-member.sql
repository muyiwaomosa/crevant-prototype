-- Undoes 20270131700000 (Splitpost v8.1: Community Champions for member Production). Two cases, told apart by the
-- migration history:
--
-- A. Member Production's set (no held Champions migration recorded: 20270126500000, 20270129400000, 20270129550000,
--    20270130100000, 20270131400000). There 20270131700000 CREATED every Champions object, and this removes them all.
--    Tested by hand on a local copy of member Production's set (every unheld migration, then 20270131700000): check
--    passes, a wrong phrase and community_champions on are refused, apply leaves the schema exactly as before
--    20270131700000 (pg_dump -s identical).
--    On member Production the everyday way back is the switch: community_champions off (every member function refuses
--    and the refresh does nothing; nothing is shown). Running this there needs the founder's separate approval: it
--    DELETES every member's Champions choice, the recorded opt-in wordings, the ranking totals and held weeks, the
--    founder's approved privacy versions, row fields and source categories, and their histories, unschedules the daily
--    refresh job (ux13-champions-refresh, where pg_cron has it), then removes the migration record.
--
-- B. A database with the whole chain (Staging, and the local Supabase of CI): all five held Champions migrations are
--    recorded. There 20270131700000 changed only sim.champions_board (the adult checks), so this restores it exactly as
--    20270131400000 wrote it (source, comment, privileges) and removes the migration record. Nothing stored is touched,
--    and the refresh job is left as it is (on Staging it was scheduled by the v1.3 activation, before 20270131700000).
--    Tested by scripts/db/rollback-v81-champions-member-test.sh, newest first in scripts/db/rollback-test.sh.
--
-- Neither changes any point, ledger, award, balance, acceptance, profile or switch.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/rollback-v81-champions-member.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V8.1 CHAMPIONS 20270131700000' -f ...
--
-- Refuses, changing nothing, if: the record or an expected object is missing; some but not all of the held Champions
-- migrations are recorded; any later migration is recorded; community_champions is on; or a function outside this
-- migration mentions one of its objects (case A) or sim.champions_board is not the one 20270131700000 wrote (case B).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

create temporary table v81ch_functions (f regprocedure) on commit drop;

do $$
declare
  v_users text;
  v_held integer;
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE V8.1 CHAMPIONS 20270131700000' then
    raise exception 'apply needs the confirmation phrase: REMOVE V8.1 CHAMPIONS 20270131700000';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131700000') then
    raise exception 'refused, nothing changed: 20270131700000 is not recorded here (expected objects are missing)';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131700000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  select count(*) into v_held from supabase_migrations.schema_migrations
  where version in ('20270126500000', '20270129400000', '20270129550000', '20270130100000', '20270131400000');
  if v_held not in (0, 5) then
    raise exception 'refused, nothing changed: % of the five held Champions migrations are recorded (expected none or all)', v_held;
  end if;
  perform set_config('crevant.v81ch_whole_chain', (v_held = 5)::text, true);
  if to_regprocedure('sim.champions_board(uuid, text)') is null then
    raise exception 'refused, nothing changed: expected objects are missing (sim.champions_board)';
  end if;
  if ops.feature_on('community_champions') then
    raise exception 'refused, nothing changed: community_champions is on (turn it off first)';
  end if;
  if v_held = 5 then
    -- Case B: only sim.champions_board changed, and it must still be 20270131700000's.
    if position('and ops.adult_attested(t.member_id)' in (select prosrc from pg_proc where oid = 'sim.champions_board(uuid, text)'::regprocedure)) = 0 then
      raise exception 'refused, nothing changed: sim.champions_board is not the one 20270131700000 wrote (expected objects are missing)';
    end if;
    return;
  end if;
  insert into v81ch_functions
  select x::regprocedure from unnest(array[
    'public.app_champions(text)', 'public.app_champions_opt_in()', 'public.app_champions_set_show(boolean)', 'public.app_champions_set_show(boolean, text)',
    'sim.champions_board(uuid, text)', 'sim.champions_row_extras(uuid)', 'sim.champions_opt_in_wording()', 'ops.set_champions_board_fields(text, text[], text)',
    'sim.champions_counted_entries(timestamptz)', 'sim.champions_counted_entries_all(timestamptz)', 'ops.set_champions_source_category(text, text, text, text)',
    'sim.champions_privacy_approved(uuid)', 'ops.set_champions_privacy_versions(text, text[], text)', 'sim.champions_configure(numeric, integer, text)',
    'sim.champions_review_week(uuid, date, boolean, text, text)', 'sim.champions_refresh()', 'ops.champions_excluded(uuid)',
    'sim.champions_month_of(timestamptz)', 'sim.champions_week_of(timestamptz)']) x;
  select string_agg(p.oid::regprocedure::text, ', ') into v_users
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema')
    and p.oid not in (select f from v81ch_functions)
    and p.prosrc ~ '(champion_preferences|champions_settings|champions_totals|champions_week_holds|champions_privacy_version|champions_board_fields|champions_source_categor|champions_excluded|champions_counted_entries|champions_refresh|champions_row_extras|champions_opt_in_wording|champions_board|app_champions)';
  if v_users is not null then
    raise exception 'refused, nothing changed: other functions mention objects of 20270131700000: %', v_users;
  end if;
end $$;

select current_setting('crevant.v81ch_whole_chain')::boolean as whole_chain_only_the_board_is_restored,
       (select count(*) from social.champion_preferences where show_in_champions) as members_shown_choices_lost_unless_whole_chain,
       (select count(*) from social.champion_preferences) as choices_lost_unless_whole_chain,
       (select count(*) from sim.champions_totals) as totals_lost_unless_whole_chain,
       (select count(*) from ops.champions_privacy_versions) as approved_privacy_versions_lost_unless_whole_chain,
       to_regnamespace('cron') is not null as pg_cron_installed;

-- Case B: sim.champions_board exactly as 20270131400000 wrote it (source, comment, privileges), then the record.
select current_setting('crevant.v81ch_whole_chain') = 'true' and current_setting('crevant.rollback_mode') = 'apply' as v81ch_restore_board \gset
\if :v81ch_restore_board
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
    'rows', coalesce((select pg_catalog.jsonb_agg((pg_catalog.jsonb_build_object('position', r.position, 'display_name', r.display_name, 'points', r.points)
                                                   || sim.champions_row_extras(r.member_id))
                                                  order by r.position)
                      from ranked r where r.position <= 50), '[]'::jsonb));
$function$;
comment on function sim.champions_board(uuid, text) is 'SP-PRODUCT-005D (20270129550000): the Weekly, Monthly or All-time Community Champions board one caller may see now (see public.app_champions). Every opt-in, access, exclusion, approved privacy version (sim.champions_privacy_approved) and block check is read live; positions over the visible rows only, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact. Server use only. Since 20270131400000 each listed row also carries sim.champions_row_extras (member_id, interest: opt-ins under the current wording only).';
revoke all on function sim.champions_board(uuid, text) from public, anon, authenticated, service_role;
delete from supabase_migrations.schema_migrations where version = '20270131700000';
do $$ begin raise notice 'Applied: 20270131700000 removed (whole chain: sim.champions_board is 20270131400000''s again; the migration record removed); nothing stored, no switch and no refresh job changed'; end $$;
\endif

do $$
declare
  f regprocedure;
begin
  if current_setting('crevant.rollback_mode') <> 'apply' then
    raise notice 'Check only: every check passed, nothing changed (mode=check)';
    return;
  end if;
  if current_setting('crevant.v81ch_whole_chain') = 'true' then
    return;  -- case B was applied above
  end if;
  for f in select x.f from v81ch_functions x loop
    execute format('drop function %s', f);
  end loop;
  drop table ops.champions_board_fields_events, ops.champions_board_fields, sim.champions_source_category_events, sim.champions_source_categories,
             ops.champions_privacy_version_events, ops.champions_privacy_versions, sim.champions_week_holds, sim.champions_totals,
             sim.champions_settings, social.champion_preferences;
  -- The daily refresh job (section 7), where pg_cron has it.
  if to_regnamespace('cron') is not null and to_regprocedure('cron.unschedule(text)') is not null then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'ux13-champions-refresh';
  end if;
  delete from supabase_migrations.schema_migrations where version = '20270131700000';
  raise notice 'Applied: 20270131700000 removed (every Champions object, the refresh job and the migration record); no point, ledger, award, acceptance or switch changed';
end $$;

commit;
