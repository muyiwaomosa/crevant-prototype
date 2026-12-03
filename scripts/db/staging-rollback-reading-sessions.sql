-- Staging only: undoes 20270106000000 (SP-MVP-EXT-001 stream C, LR-03
-- foundations: server-issued reading sessions and the video loyalty hook
-- behind the reading_sessions switch). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-reading-sessions-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-reading-sessions.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING READING SESSIONS' -f ...
--
-- Drops the loyalty hook on sim.video_sessions (the video functions and
-- their sessions are untouched), the member and founder functions, the
-- server steps and the reading tables; removes the reading_sessions switch
-- and only that name from the switch list, and only consumption_velocity
-- from the integrity flag kinds; restores public.app_features exactly as
-- 20261231700000 wrote it; removes the migration record.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed, any
-- reading session, qualification or refusal is recorded, a consumption
-- velocity flag exists, the rules or the version in force were changed, or
-- another function uses an object of 20270106000000.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own text[] := array[
    'sim.reading_rules_current()', 'sim.reading_required_ms(sim.reading_rules, text, text)',
    'sim.video_loyalty_required_ms(sim.reading_rules, integer)',
    'sim.reading_record_qualification(uuid, uuid, uuid, text, text, uuid, sim.reading_rules, integer, bigint)',
    'sim.reading_session_json(sim.reading_sessions, boolean)', 'sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean)',
    'sim.video_loyalty_hook()', 'public.app_reading_session_start(uuid, uuid)', 'public.app_reading_session_report(uuid, uuid, jsonb)',
    'public.app_reading_session_end(uuid, uuid, jsonb)', 'public.app_founder_reading_telemetry(timestamptz, timestamptz)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING READING SESSIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING READING SESSIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270106000000')
     or not exists (select 1 from ops.feature_switches where feature = 'reading_sessions')
     or to_regclass('sim.reading_rules') is null or to_regclass('sim.reading_settings') is null or to_regclass('sim.reading_sessions') is null
     or to_regclass('sim.reading_reports') is null or to_regclass('sim.reading_qualifications') is null or to_regclass('sim.reading_rejections') is null
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null)
     or not exists (select 1 from pg_trigger where tgrelid = 'sim.video_sessions'::regclass and tgname = 'video_sessions_loyalty_hook') then
    raise exception 'refused: expected objects are missing (20270106000000 reading sessions), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270106000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'reading_sessions'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'reading_sessions') then
    raise exception 'refused, nothing changed: the reading_sessions switch was changed (its history is kept)';
  end if;
  if exists (select 1 from sim.reading_sessions) or exists (select 1 from sim.reading_qualifications)
     or exists (select 1 from sim.reading_rejections) or exists (select 1 from sim.integrity_flags where kind = 'consumption_velocity') then
    raise exception 'refused, nothing changed: reading sessions, qualifications, refusals or velocity flags are recorded (they are kept)';
  end if;
  if (select count(*) from sim.reading_rules) <> 1 or (select rule_version from sim.reading_settings) <> 'reading-v0'
     or (select updated_by from sim.reading_settings) <> 'migration' then
    raise exception 'refused, nothing changed: the reading rules or the version in force were changed';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.oid <> 'public.app_features()'::regprocedure
               and p.prosrc ~ '(sim\.reading_|sim\.video_loyalty_|app_reading_session_|app_founder_reading_telemetry|''consumption_velocity'')') then
    raise exception 'refused, nothing changed: another function uses an object of 20270106000000';
  end if;
end $$;

lock table ops.feature_switches, sim.integrity_flags, sim.video_sessions in share row exclusive mode;

drop trigger video_sessions_loyalty_hook on sim.video_sessions;
drop function public.app_founder_reading_telemetry(timestamptz, timestamptz);
drop function public.app_reading_session_end(uuid, uuid, jsonb);
drop function public.app_reading_session_report(uuid, uuid, jsonb);
drop function public.app_reading_session_start(uuid, uuid);
drop function sim.video_loyalty_hook();
drop function sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean);
drop function sim.reading_session_json(sim.reading_sessions, boolean);
drop function sim.reading_record_qualification(uuid, uuid, uuid, text, text, uuid, sim.reading_rules, integer, bigint);
drop function sim.video_loyalty_required_ms(sim.reading_rules, integer);
drop function sim.reading_required_ms(sim.reading_rules, text, text);
drop function sim.reading_rules_current();
drop table sim.reading_rejections;
drop table sim.reading_qualifications;
drop table sim.reading_reports;
drop table sim.reading_sessions;
drop table sim.reading_settings;
drop table sim.reading_rules;

-- Removes one name from a check list (col in ('a', 'b', ...)), keeping the rest in order.
create function pg_temp.narrow(p_table regclass, p_constraint text, p_column text, p_name text) returns void language plpgsql as $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c where c.conrelid = p_table and c.conname = p_constraint),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) < 2 or not (p_name = any (v_list)) then
    raise exception 'the list of % could not be read', p_constraint;
  end if;
  v_list := pg_catalog.array_remove(v_list, p_name);
  execute pg_catalog.format('alter table %s drop constraint %I', p_table, p_constraint);
  execute pg_catalog.format('alter table %s add constraint %I check (%I in (%s))', p_table, p_constraint, p_column,
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end;
$$;
select pg_temp.narrow('sim.integrity_flags', 'integrity_flags_kind_check', 'kind', 'consumption_velocity');
delete from ops.feature_switches where feature = 'reading_sessions';
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'reading_sessions');

-- public.app_features() exactly as 20261231700000 wrote it.
create or replace function public.app_features()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'ads', ops.feature_on('ads'),
    'sharing', ops.feature_on('sharing'),
    'video_posts', ops.feature_on('video_posts'),
    'video_playback', ops.feature_on('video_playback'),
    'progression', ops.feature_on('progression'),
    'profile_reposts', ops.feature_on('profile_reposts'),
    'follow_lists_public', ops.feature_on('follow_lists_public'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;

delete from supabase_migrations.schema_migrations where version = '20270106000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: reading sessions and the video loyalty hook are removed and app_features is 20261231700000''s again; the video functions and sessions, every member and every other switch were kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
