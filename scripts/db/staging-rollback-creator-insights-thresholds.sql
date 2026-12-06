-- Staging only: undoes 20270124100000 (SP-ACT-001 viewed-state safeguard
-- condition: the member's creator insights apply the app's small-count
-- minimums on the server). Never run it against a Production project. Tested
-- locally by scripts/db/rollback-creator-insights-thresholds-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-creator-insights-thresholds.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CREATOR INSIGHTS THRESHOLDS' -f scripts/db/staging-rollback-creator-insights-thresholds.sql
--
-- Restores public.app_creator_insights exactly as 20270122000000 wrote it
-- (raw counts; the app still hides small ones) with the comment of
-- 20261210000000, keeping its grants, drops the owner-only function it added
-- (ops.creator_insights_thresholded) and removes the migration record. The
-- migration stores nothing, so nothing else changes.
--
-- Refuses, changing nothing, if the record is missing or the function is not
-- the 20270124100000 version, or a later migration is recorded.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING CREATOR INSIGHTS THRESHOLDS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING CREATOR INSIGHTS THRESHOLDS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270124100000')
     or to_regprocedure('public.app_creator_insights(integer)') is null
     or to_regprocedure('ops.creator_insights_thresholded(jsonb, integer)') is null
     or position('creator_insights_thresholded' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.app_creator_insights(integer)'))) = 0 then
    raise exception 'refused: expected objects are missing (20270124100000 creator insights thresholds), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270124100000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

-- public.app_creator_insights exactly as 20270122000000 wrote it.
create or replace function public.app_creator_insights(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  -- The member's own insights, computed by ops.creator_insights (20270122000000; the same answer as 20261214000000).
  return ops.creator_insights(v_uid, p_days);
end;
$$;
-- Its comment as 20261210000000 wrote it; the grants are unchanged.
comment on function public.app_creator_insights(integer) is 'The member''s own creator intelligence (Attention, Retention, Money) for the last 7 to 90 days. Aggregates only. Simulated earnings and actual income (zero in the pilot) are separate; non-binding Support Intent stays in app_my_audience (intent is never combined with simulated money).';

-- The owner-only function 20270124100000 added; nothing else calls it.
drop function ops.creator_insights_thresholded(jsonb, integer);

delete from supabase_migrations.schema_migrations where version = '20270124100000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: app_creator_insights answers raw counts again (the app still hides small ones); every member, post, follow and view was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
