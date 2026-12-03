-- Staging only: undoes 20270105000000 (SP-MVP-EXT-001 stream B, the content
-- classification queue behind the content_classification switch). Never run
-- it against a Production project. Tested locally by
-- scripts/db/rollback-classification-queue-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-classification-queue.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CLASSIFICATION QUEUE' -f ...
--
-- Drops the two triggers on social.posts (no post is changed), the worker,
-- founder and author functions, and the intel schema with everything in it;
-- removes the content_classification switch and only that name from the
-- switch list; removes the migration record.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed, the
-- settings were changed, any job, label, removal, spend, worker run or
-- founder record exists, or a function outside the classification set uses
-- the intel schema or the classification functions.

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
    'public.svc_classify_gate(bigint)', 'public.svc_classify_taxonomy()', 'public.svc_classify_claim(integer)',
    'public.svc_classify_release(bigint, uuid)', 'public.svc_classify_complete(bigint, uuid, jsonb)',
    'public.svc_classify_run_done(text, integer, integer, integer, integer, integer, text)',
    'public.app_founder_classification_status()', 'public.app_founder_classification_review(integer)',
    'public.app_founder_classification_decide(bigint, text, text)', 'public.app_founder_classification_retry(bigint, text)',
    'public.app_founder_set_classification_settings(numeric, numeric, numeric, numeric, boolean, text, text, text, text, text)',
    'public.app_my_post_labels(uuid)', 'public.app_remove_post_label(bigint)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING CLASSIFICATION QUEUE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING CLASSIFICATION QUEUE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270105000000')
     or not exists (select 1 from ops.feature_switches where feature = 'content_classification')
     or to_regnamespace('intel') is null or to_regclass('intel.settings') is null or to_regclass('intel.classification_jobs') is null
     or to_regclass('intel.post_labels') is null or to_regclass('intel.admin_events') is null
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null)
     or (select count(*) from pg_trigger where tgrelid = 'social.posts'::regclass and tgname in ('classification_enqueue', 'classification_deleted')) <> 2 then
    raise exception 'refused: expected objects are missing (20270105000000 classification queue), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270105000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'content_classification'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'content_classification') then
    raise exception 'refused, nothing changed: the content_classification switch was changed (its history is kept)';
  end if;
  if (select updated_by from intel.settings) <> 'migration' then
    raise exception 'refused, nothing changed: the classification settings were changed';
  end if;
  if exists (select 1 from intel.classification_jobs) or exists (select 1 from intel.post_labels) or exists (select 1 from intel.label_removals)
     or exists (select 1 from intel.spend_ledger) or exists (select 1 from intel.worker_runs) or exists (select 1 from intel.admin_events) then
    raise exception 'refused, nothing changed: classification jobs, labels, removals, spend, runs or founder records exist (they are kept)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname <> 'intel'
               and p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.prosrc ~ '(\mintel\.|svc_classify_|app_founder_classification_|app_my_post_labels|app_remove_post_label)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270105000000';
  end if;
end $$;

lock table ops.feature_switches, social.posts in share row exclusive mode;

drop trigger classification_enqueue on social.posts;
drop trigger classification_deleted on social.posts;
drop function public.app_remove_post_label(bigint);
drop function public.app_my_post_labels(uuid);
drop function public.app_founder_set_classification_settings(numeric, numeric, numeric, numeric, boolean, text, text, text, text, text);
drop function public.app_founder_classification_retry(bigint, text);
drop function public.app_founder_classification_decide(bigint, text, text);
drop function public.app_founder_classification_review(integer);
drop function public.app_founder_classification_status();
drop function public.svc_classify_run_done(text, integer, integer, integer, integer, integer, text);
drop function public.svc_classify_complete(bigint, uuid, jsonb);
drop function public.svc_classify_release(bigint, uuid);
drop function public.svc_classify_claim(integer);
drop function public.svc_classify_taxonomy();
drop function public.svc_classify_gate(bigint);
-- The schema holds only this migration's tables, functions and triggers (checked above: nothing outside uses them).
drop schema intel cascade;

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
delete from ops.feature_switches where feature = 'content_classification';
select pg_temp.narrow('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'content_classification');

delete from supabase_migrations.schema_migrations where version = '20270105000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the classification queue, its triggers, functions and the intel schema are removed; every post, member and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
