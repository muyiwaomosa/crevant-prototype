-- Staging only: undoes 20270104200000 (SP-MVP-EXT-001 stream A foundations,
-- the creator profile store behind the creator_profiles switch). Never run
-- it against a Production project. Tested locally by
-- scripts/db/rollback-creator-profile-store-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-creator-profile-store.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CREATOR PROFILE STORE' -f ...
--
-- Drops the four member functions, the profile view helper and the five
-- profile tables, removes the creator_profiles switch and only that name
-- from the switch list, and only the creator_profile name from the content
-- action names (whatever else the lists hold), and removes the migration
-- record. social.creator_topics, every member and every other switch is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed (its
-- history is kept), any creator profile is stored or a 'creator_profile'
-- action is recorded (the action log is append-only), or another function
-- uses an object of 20270104200000.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING CREATOR PROFILE STORE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING CREATOR PROFILE STORE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270104200000')
     or not exists (select 1 from ops.feature_switches where feature = 'creator_profiles')
     or to_regprocedure('public.app_my_creator_profile()') is null or to_regprocedure('public.app_set_creator_profile(jsonb)') is null
     or to_regprocedure('public.app_clear_creator_profile()') is null or to_regprocedure('public.app_creator_profile(uuid)') is null
     or to_regprocedure('taxonomy.creator_profile_view(uuid, boolean)') is null
     or to_regclass('social.creator_purposes') is null or to_regclass('social.creator_subjects') is null or to_regclass('social.creator_outcomes') is null
     or to_regclass('social.creator_background') is null or to_regclass('social.creator_profile_settings') is null then
    raise exception 'refused: expected objects are missing (20270104200000 creator profile store), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270104200000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'creator_profiles'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'creator_profiles') then
    raise exception 'refused, nothing changed: the creator_profiles switch was changed (its history is kept)';
  end if;
  if exists (select 1 from social.creator_purposes) or exists (select 1 from social.creator_subjects) or exists (select 1 from social.creator_outcomes)
     or exists (select 1 from social.creator_background) or exists (select 1 from social.creator_profile_settings)
     or exists (select 1 from social.content_actions where action = 'creator_profile') then
    raise exception 'refused, nothing changed: creator profiles or their changes are recorded (they are kept)';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(array[
                 'public.app_my_creator_profile()', 'public.app_set_creator_profile(jsonb)', 'public.app_clear_creator_profile()',
                 'public.app_creator_profile(uuid)', 'taxonomy.creator_profile_view(uuid, boolean)']) x)
               and (p.prosrc ~ 'social\.creator_(purposes|subjects|outcomes|background|profile_settings)\M'
                    or p.prosrc ~ 'taxonomy\.creator_profile_view\M'
                    or p.prosrc ~ 'public\.app_(my_creator_profile|set_creator_profile|clear_creator_profile|creator_profile)\M'
                    or p.prosrc ~ '''creator_profile''')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270104200000';
  end if;
end $$;

lock table ops.feature_switches, social.content_actions in share row exclusive mode;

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

drop function public.app_creator_profile(uuid);
drop function public.app_clear_creator_profile();
drop function public.app_set_creator_profile(jsonb);
drop function public.app_my_creator_profile();
drop function taxonomy.creator_profile_view(uuid, boolean);
drop table social.creator_profile_settings;
drop table social.creator_background;
drop table social.creator_outcomes;
drop table social.creator_subjects;
drop table social.creator_purposes;

select pg_temp.narrow('social.content_actions', 'content_actions_action_check', 'action', 'creator_profile');
delete from ops.feature_switches where feature = 'creator_profiles';
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'creator_profiles');

delete from supabase_migrations.schema_migrations where version = '20270104200000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the creator profile store is removed; social.creator_topics, every member and every other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
