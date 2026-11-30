-- Staging only: undoes 20261231400000 (the SP-UX-001 baseline, work package
-- M: member milestones, the Shared list, progressive Discovery and aggregate
-- post insights). Never run it against a Production project. Tested locally
-- by scripts/db/rollback-ux-baseline-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux-baseline.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX BASELINE' -f ...
--
-- Drops the eight member functions, social.audience_figures and
-- social.member_milestones, and removes the migration record. Nothing else
-- was changed by the migration, so nothing else changes here. Refuses,
-- changing nothing, if the record or the objects are missing, a later
-- migration exists, or a member recorded a milestone themselves (records are
-- kept: only the backfilled "welcomed at setup" rows, which
-- social.profile_details.onboarded_at still holds, may be removed).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX BASELINE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX BASELINE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231400000')
     or to_regclass('social.member_milestones') is null
     or to_regprocedure('social.audience_figures(uuid, uuid[])') is null
     or to_regprocedure('public.app_my_milestones()') is null
     or to_regprocedure('public.app_mark_milestone(text)') is null
     or to_regprocedure('public.app_member_shares_page(uuid, timestamp with time zone, integer)') is null
     or to_regprocedure('public.app_feed_resurfaced(integer)') is null
     or to_regprocedure('public.app_discover_feed(text, integer)') is null
     or to_regprocedure('public.app_discover_empty_reason()') is null
     or to_regprocedure('public.app_post_insights(uuid)') is null
     or to_regprocedure('public.app_my_audience_summary(integer)') is null then
    raise exception 'refused: expected objects are missing (20261231400000 SP-UX-001 baseline), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231400000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  -- A milestone a member recorded (a tour outcome, or a welcome that isn't the setup backfill).
  if exists (select 1 from social.member_milestones m
             where m.tour_completed_at is not null or m.tour_dismissed_at is not null
                or (m.welcome_completed_at is not null
                    and m.welcome_completed_at is distinct from (select d.onboarded_at from social.profile_details d where d.user_id = m.user_id))) then
    raise exception 'refused, nothing changed: members recorded welcome or tour milestones, and records are kept';
  end if;
  -- Nothing outside the migration may depend on what it created.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'social', 'ops', 'sim')
               and p.oid not in ('social.audience_figures(uuid, uuid[])'::regprocedure, 'public.app_my_milestones()'::regprocedure,
                                 'public.app_mark_milestone(text)'::regprocedure, 'public.app_post_insights(uuid)'::regprocedure,
                                 'public.app_my_audience_summary(integer)'::regprocedure)
               and (position('social.member_milestones' in p.prosrc) > 0 or position('social.audience_figures' in p.prosrc) > 0
                    or p.prosrc ~ 'public\.app_(my_milestones|mark_milestone|member_shares_page|feed_resurfaced|discover_feed|discover_empty_reason|post_insights|my_audience_summary)\M')) then
    raise exception 'refused, nothing changed: another function uses an object of 20261231400000';
  end if;
end $$;

drop function public.app_my_audience_summary(integer);
drop function public.app_post_insights(uuid);
drop function social.audience_figures(uuid, uuid[]);
drop function public.app_discover_empty_reason();
drop function public.app_discover_feed(text, integer);
drop function public.app_feed_resurfaced(integer);
drop function public.app_member_shares_page(uuid, timestamp with time zone, integer);
drop function public.app_mark_milestone(text);
drop function public.app_my_milestones();
drop table social.member_milestones;

delete from supabase_migrations.schema_migrations where version = '20261231400000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-UX-001 baseline functions and the backfilled milestones are removed; every other record was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
