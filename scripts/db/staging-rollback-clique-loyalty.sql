-- Staging only: undoes 20270110000000 (SP-MVP-EXT-001 C2 foundations: the
-- configurable Clique loyalty engine behind the clique_loyalty switch). Never
-- run it against a Production project. Tested locally by
-- scripts/db/rollback-clique-loyalty-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-clique-loyalty.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CLIQUE LOYALTY' -f ...
--
-- Drops the award trigger on sim.reading_qualifications (the qualifications
-- and the reading functions are untouched), the hide trigger on social.posts,
-- the member functions (the award, the summary, the one balance and Points
-- activity), the founder and control functions, the server steps and the
-- loyalty tables (the legacy gam2-v1 ledger is only read, so it is untouched); removes the clique_loyalty switch and only that name from
-- the switch list; restores public.app_features exactly as 20270106000000
-- wrote it; removes the migration record.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed, any
-- award, ledger entry, review signal or control change is recorded, the
-- configuration or the version in force or the emergency controls were
-- changed, or another function uses an object of 20270110000000.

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
    'sim.loyalty_config_current()', 'sim.loyalty_period_start(timestamptz, integer, timestamptz)', 'sim.loyalty_content_hash(uuid)',
    'sim.loyalty_canonical_post(uuid)', 'sim.loyalty_near_duplicate_signal(uuid, uuid)',
    'sim.loyalty_raise_signal(text, uuid, uuid, uuid, jsonb, text)', 'sim.loyalty_entry_state(bigint)', 'sim.loyalty_award_state(bigint)',
    'sim.loyalty_points(uuid)', 'sim.loyalty_points_balance(uuid)', 'sim.loyalty_points_activity(uuid, timestamptz, integer)',
    'sim.loyalty_reconcile()', 'sim.loyalty_integrity(sim.loyalty_configs, uuid, uuid, uuid, uuid, timestamptz)',
    'sim.loyalty_safety_removal(uuid, uuid)', 'sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz)',
    'sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz)', 'sim.loyalty_bonus_used(uuid, uuid, timestamptz, timestamptz)',
    'sim.loyalty_bonus_remaining(sim.loyalty_configs, uuid, uuid, timestamptz)', 'sim.loyalty_explanation(text)',
    'sim.loyalty_refusal(uuid, text)', 'sim.loyalty_award_answer(sim.loyalty_awards, boolean)', 'sim.loyalty_award(uuid, uuid)',
    'sim.loyalty_reverse_award(bigint, text, text, text)', 'sim.loyalty_post_hidden()', 'sim.loyalty_on_qualification()',
    'ops.set_loyalty_config(text, text, text)', 'ops.set_loyalty_emergency(text, text, boolean, boolean, integer, integer)',
    'public.app_loyalty_award(uuid)', 'public.app_loyalty_summary()',
    'public.app_points_balance()', 'public.app_points_activity(timestamptz, integer)',
    'public.app_founder_loyalty_resolve_hold(bigint, text, text)', 'public.app_founder_loyalty_reverse(bigint, text)',
    'public.app_founder_loyalty_signal(text, uuid, uuid, uuid, text)', 'public.app_founder_loyalty_resolve_signal(bigint, text, text)',
    'public.app_founder_loyalty_overview(timestamptz, timestamptz)', 'public.app_founder_loyalty_reconciliation()'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING CLIQUE LOYALTY' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING CLIQUE LOYALTY';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270110000000')
     or not exists (select 1 from ops.feature_switches where feature = 'clique_loyalty')
     or to_regclass('sim.loyalty_configs') is null or to_regclass('sim.loyalty_settings') is null or to_regclass('sim.loyalty_emergency') is null
     or to_regclass('sim.loyalty_control_events') is null or to_regclass('sim.loyalty_awards') is null or to_regclass('sim.loyalty_ledger') is null
     or to_regclass('sim.loyalty_review_signals') is null or to_regclass('sim.loyalty_signal_resolutions') is null
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null)
     or not exists (select 1 from pg_trigger where tgrelid = 'sim.reading_qualifications'::regclass and tgname = 'reading_qualifications_loyalty')
     or not exists (select 1 from pg_trigger where tgrelid = 'social.posts'::regclass and tgname = 'loyalty_post_hidden') then
    raise exception 'refused: expected objects are missing (20270110000000 clique loyalty), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270110000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'clique_loyalty'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'clique_loyalty') then
    raise exception 'refused, nothing changed: the clique_loyalty switch was changed (its history is kept)';
  end if;
  if exists (select 1 from sim.loyalty_awards) or exists (select 1 from sim.loyalty_ledger)
     or exists (select 1 from sim.loyalty_review_signals) or exists (select 1 from sim.loyalty_control_events) then
    raise exception 'refused, nothing changed: loyalty awards, ledger entries, review signals or control changes are recorded (they are kept)';
  end if;
  if (select count(*) from sim.loyalty_configs) <> 2 or (select config_version from sim.loyalty_settings) <> 'loyalty-v0'
     or (select updated_by from sim.loyalty_settings) <> 'migration' or (select updated_by from sim.loyalty_emergency) <> 'migration' then
    raise exception 'refused, nothing changed: the loyalty configuration, the version in force or the emergency controls were changed';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.oid <> 'public.app_features()'::regprocedure
               and p.prosrc ~ '(sim\.loyalty_|app_loyalty_|app_points_(balance|activity)|app_founder_loyalty_|set_loyalty_|''clique_loyalty'')') then
    raise exception 'refused, nothing changed: another function uses an object of 20270110000000';
  end if;
end $$;

lock table ops.feature_switches, sim.reading_qualifications, social.posts in share row exclusive mode;

drop trigger reading_qualifications_loyalty on sim.reading_qualifications;
drop trigger loyalty_post_hidden on social.posts;
drop function public.app_founder_loyalty_reconciliation();
drop function public.app_founder_loyalty_overview(timestamptz, timestamptz);
drop function public.app_founder_loyalty_resolve_signal(bigint, text, text);
drop function public.app_founder_loyalty_signal(text, uuid, uuid, uuid, text);
drop function public.app_founder_loyalty_reverse(bigint, text);
drop function public.app_founder_loyalty_resolve_hold(bigint, text, text);
drop function public.app_points_activity(timestamptz, integer);
drop function public.app_points_balance();
drop function public.app_loyalty_summary();
drop function public.app_loyalty_award(uuid);
drop function ops.set_loyalty_emergency(text, text, boolean, boolean, integer, integer);
drop function ops.set_loyalty_config(text, text, text);
drop function sim.loyalty_on_qualification();
drop function sim.loyalty_post_hidden();
drop function sim.loyalty_reverse_award(bigint, text, text, text);
drop function sim.loyalty_award(uuid, uuid);
drop function sim.loyalty_award_answer(sim.loyalty_awards, boolean);
drop function sim.loyalty_integrity(sim.loyalty_configs, uuid, uuid, uuid, uuid, timestamptz);
drop function sim.loyalty_reconcile();
drop function sim.loyalty_points_activity(uuid, timestamptz, integer);
drop function sim.loyalty_points_balance(uuid);
drop function sim.loyalty_refusal(uuid, text);
drop function sim.loyalty_explanation(text);
drop function sim.loyalty_bonus_remaining(sim.loyalty_configs, uuid, uuid, timestamptz);
drop function sim.loyalty_bonus_used(uuid, uuid, timestamptz, timestamptz);
drop function sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz);
drop function sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz);
drop function sim.loyalty_safety_removal(uuid, uuid);
drop function sim.loyalty_points(uuid);
drop function sim.loyalty_award_state(bigint);
drop function sim.loyalty_entry_state(bigint);
drop function sim.loyalty_raise_signal(text, uuid, uuid, uuid, jsonb, text);
drop function sim.loyalty_near_duplicate_signal(uuid, uuid);
drop function sim.loyalty_canonical_post(uuid);
drop function sim.loyalty_content_hash(uuid);
drop function sim.loyalty_period_start(timestamptz, integer, timestamptz);
drop function sim.loyalty_config_current();
drop table sim.loyalty_signal_resolutions;
drop table sim.loyalty_review_signals;
drop table sim.loyalty_ledger;
drop table sim.loyalty_awards;
drop table sim.loyalty_control_events;
drop table sim.loyalty_emergency;
drop table sim.loyalty_settings;
drop table sim.loyalty_configs;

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
delete from ops.feature_switches where feature = 'clique_loyalty';
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'clique_loyalty');

-- public.app_features() exactly as 20270106000000 wrote it.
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
    'focus_areas', ops.feature_on('focus_areas'),
    'creator_profiles', ops.feature_on('creator_profiles'),
    'content_classification', ops.feature_on('content_classification'),
    'reading_sessions', ops.feature_on('reading_sessions'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;

delete from supabase_migrations.schema_migrations where version = '20270110000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the Clique loyalty engine is removed and app_features is 20270106000000''s again; reading qualifications, posts, every member and every other switch were kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
