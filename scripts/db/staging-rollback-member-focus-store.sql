-- Staging only: undoes 20270104100000 (SP-MVP-EXT-001 stream A foundations,
-- the private member focus store behind the focus_areas switch). Never run
-- it against a Production project. Tested locally by
-- scripts/db/rollback-member-focus-store-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-member-focus-store.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING MEMBER FOCUS STORE' -f ...
--
-- Drops the eight member functions, the restore function and the focus
-- schema with its tables and helpers, removes the focus_areas switch and
-- only that name from the switch list, only focus_setting from the content
-- action names, and only focus_areas and changed from the deletion
-- register's kinds and changes (whatever else the lists hold), and removes
-- the migration record. Every member and every other switch is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed (its
-- history is kept), any member's answer, consent or pause is stored, a
-- 'focus_setting' action or a focus_areas register row is recorded (both
-- logs are kept), or another function uses an object of 20270104100000.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING MEMBER FOCUS STORE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING MEMBER FOCUS STORE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270104100000')
     or not exists (select 1 from ops.feature_switches where feature = 'focus_areas')
     or to_regprocedure('public.app_my_focus()') is null or to_regprocedure('public.app_set_focus_intents(text[])') is null
     or to_regprocedure('public.app_set_focus_areas(jsonb)') is null or to_regprocedure('public.app_remove_focus_area(text)') is null
     or to_regprocedure('public.app_grant_focus_consent(text, text)') is null or to_regprocedure('public.app_withdraw_focus_consent(text)') is null
     or to_regprocedure('public.app_clear_my_focus()') is null or to_regprocedure('public.app_set_focus_paused(boolean)') is null
     or to_regprocedure('ops.reapply_focus_deletions(jsonb, timestamptz)') is null
     or to_regclass('focus.member_intents') is null or to_regclass('focus.member_selections') is null
     or to_regclass('focus.member_consents') is null or to_regclass('focus.member_settings') is null then
    raise exception 'refused: expected objects are missing (20270104100000 member focus store), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270104100000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'focus_areas'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'focus_areas') then
    raise exception 'refused, nothing changed: the focus_areas switch was changed (its history is kept)';
  end if;
  if exists (select 1 from focus.member_intents) or exists (select 1 from focus.member_selections)
     or exists (select 1 from focus.member_consents) or exists (select 1 from focus.member_settings)
     or exists (select 1 from social.content_actions where action = 'focus_setting')
     or exists (select 1 from ops.deletion_register where kind = 'focus_areas' or event = 'changed') then
    raise exception 'refused, nothing changed: members'' focus answers, their changes or their deletion register rows are recorded (they are kept)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname <> 'focus'
               and p.oid not in (select to_regprocedure(x) from unnest(array[
                 'public.app_my_focus()', 'public.app_set_focus_intents(text[])', 'public.app_set_focus_areas(jsonb)',
                 'public.app_remove_focus_area(text)', 'public.app_grant_focus_consent(text, text)', 'public.app_withdraw_focus_consent(text)',
                 'public.app_clear_my_focus()', 'public.app_set_focus_paused(boolean)', 'ops.reapply_focus_deletions(jsonb, timestamptz)',
                 -- 20270104000000 reads the switch through ops.feature_on, which is false once it is gone.
                 'public.app_taxonomy()']) x)
               and (p.prosrc ~ '\mfocus\.' or p.prosrc ~ 'ops\.reapply_focus_deletions\M'
                    or p.prosrc ~ 'public\.app_(my_focus|set_focus_intents|set_focus_areas|remove_focus_area|grant_focus_consent|withdraw_focus_consent|clear_my_focus|set_focus_paused)\M'
                    or p.prosrc ~ '''(focus_setting|focus_areas)''')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270104100000';
  end if;
end $$;

lock table ops.feature_switches, social.content_actions, ops.deletion_register in share row exclusive mode;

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

drop function public.app_set_focus_paused(boolean);
drop function public.app_clear_my_focus();
drop function public.app_withdraw_focus_consent(text);
drop function public.app_grant_focus_consent(text, text);
drop function public.app_remove_focus_area(text);
drop function public.app_set_focus_areas(jsonb);
drop function public.app_set_focus_intents(text[]);
drop function public.app_my_focus();
drop function ops.reapply_focus_deletions(jsonb, timestamptz);
drop table focus.member_settings;
drop table focus.member_consents;
drop table focus.member_selections;
drop table focus.member_intents;
drop function focus.member_view(uuid, boolean);
drop function focus.register_pause();
drop function focus.register_removal();
drop function focus.needs_consent(text);
-- Without cascade: refused if anything else is left in it.
drop schema focus;

select pg_temp.narrow('ops.deletion_register', 'deletion_register_event_check', 'event', 'changed');
select pg_temp.narrow('ops.deletion_register', 'deletion_register_kind_check', 'kind', 'focus_areas');
select pg_temp.narrow('social.content_actions', 'content_actions_action_check', 'action', 'focus_setting');
delete from ops.feature_switches where feature = 'focus_areas';
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'focus_areas');

delete from supabase_migrations.schema_migrations where version = '20270104100000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the member focus store is removed; every member and every other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
