-- Staging only: undoes 20270111000000 (SP-MVP-EXT-001 stream D foundations:
-- the intentional Discover ranking behind the goal_discover switch). Never run
-- it against a Production project. Tested locally by
-- scripts/db/rollback-discover-ranking-test.sh (integration 2).
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-discover-ranking.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING DISCOVER RANKING' -f ...
--
-- Drops the seven member and founder functions (app_discover_for_you, the
-- member's Discover ranking settings, the founder's ranking versions) and the
-- private discover schema with its tables, triggers and server functions;
-- removes the goal_discover switch and only that name from the switch list;
-- removes the migration record. Today's Discover (app_discover_feed), Home,
-- the taxonomy, the focus and creator profile stores, the labels and the P18
-- opt-in are untouched. public.app_features is not changed: its last
-- definition (20270110000000) names goal_discover, which answers false once
-- the switch is gone (ops.feature_on), and is removed with that migration's
-- own rollback.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed, any
-- member setting is recorded, the ranking versions were changed (another
-- version proposed or activated), or another function uses an object of
-- 20270111000000.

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
    'public.app_discover_for_you(integer)', 'public.app_discover_ranking_settings()',
    'public.app_set_discover_ranking_settings(boolean, text[])', 'public.app_clear_discover_ranking_settings()',
    'public.app_founder_discover_ranking_config()', 'public.app_founder_discover_ranking_propose(text, jsonb, text)',
    'public.app_founder_discover_ranking_activate(text, boolean, text)',
    'discover.active_params()', 'discover.rank(uuid, integer, jsonb)', 'discover.member_targets(uuid)',
    'discover.creator_observed_opt_in(uuid[])', 'discover.post_labels(uuid[], bigint)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING DISCOVER RANKING' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING DISCOVER RANKING';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270111000000')
     or not exists (select 1 from ops.feature_switches where feature = 'goal_discover')
     or to_regnamespace('discover') is null
     or to_regclass('discover.ranking_config') is null or to_regclass('discover.member_settings') is null
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null) then
    raise exception 'refused: expected objects are missing (20270111000000 Discover ranking), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270111000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'goal_discover'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'goal_discover') then
    raise exception 'refused, nothing changed: the goal_discover switch was changed (its history is kept)';
  end if;
  if exists (select 1 from discover.member_settings) then
    raise exception 'refused, nothing changed: members'' Discover ranking settings are recorded (they are kept)';
  end if;
  if (select count(*) from discover.ranking_config) <> 1
     or not exists (select 1 from discover.ranking_config where version = 'dr-0.1' and status = 'active' and not approved and activated_by = 'migration') then
    raise exception 'refused, nothing changed: the Discover ranking versions were changed (a version was proposed, activated or approved)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname <> 'discover'
               and p.oid not in (select to_regprocedure(x) from unnest(own) x where x like 'public.%')
               and p.oid <> 'public.app_features()'::regprocedure
               and p.prosrc ~ '(\mdiscover\.[a-z_]|app_discover_for_you|discover_ranking_settings|app_founder_discover_ranking_|''goal_discover'')') then
    raise exception 'refused, nothing changed: another function uses an object of 20270111000000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

drop function public.app_founder_discover_ranking_activate(text, boolean, text);
drop function public.app_founder_discover_ranking_propose(text, jsonb, text);
drop function public.app_founder_discover_ranking_config();
drop function public.app_clear_discover_ranking_settings();
drop function public.app_set_discover_ranking_settings(boolean, text[]);
drop function public.app_discover_ranking_settings();
drop function public.app_discover_for_you(integer);
-- The private schema: its two tables (and their triggers) and its server functions. Nothing outside it depends on
-- them (checked above).
drop schema discover cascade;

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
delete from ops.feature_switches where feature = 'goal_discover';
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'goal_discover');

delete from supabase_migrations.schema_migrations where version = '20270111000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the Discover ranking is removed; today''s Discover, Home, every member, post and every other switch were kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
