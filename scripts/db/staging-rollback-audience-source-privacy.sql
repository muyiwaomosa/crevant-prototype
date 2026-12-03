-- Staging only: undoes 20270115000000 (the audience follow source
-- suppression, a privacy defect fix). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-audience-source-privacy-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-audience-source-privacy.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING AUDIENCE SOURCE PRIVACY' -f ...
--
-- Restores public.app_my_audience exactly as 20261201000000 wrote it (raw
-- per-source counts again; the app's own suppression, src/app/privacyThresholds.ts,
-- still hides counts below 5 on screen), removes ops.follow_source_minimum and
-- ops.privacy_thresholds, and removes the migration record. Nothing else
-- changes: every follow, follow event and member is kept.
--
-- Refuses, changing nothing, if the record or its objects are missing, a
-- later migration is recorded, the configuration was changed (a value other
-- than 5 provisional, or another threshold row), or another function uses
-- its objects.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING AUDIENCE SOURCE PRIVACY' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING AUDIENCE SOURCE PRIVACY';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270115000000')
     or to_regclass('ops.privacy_thresholds') is null
     or to_regprocedure('ops.follow_source_minimum()') is null
     or to_regprocedure('public.app_my_audience()') is null
     or pg_catalog.pg_get_function_result(to_regprocedure('public.app_my_audience()')) !~ 'follow_source_minimum integer' then
    raise exception 'refused: expected objects are missing (20270115000000 audience source privacy), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270115000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if (select count(*) from ops.privacy_thresholds) <> 1
     or not exists (select 1 from ops.privacy_thresholds where name = 'follow_source_minimum' and value = 5 and status = 'provisional') then
    raise exception 'refused, nothing changed: the privacy thresholds were changed (record the configuration, then restore 5 provisional and remove other rows first)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('ops.follow_source_minimum()'::regprocedure, 'public.app_my_audience()'::regprocedure)
      and (p.prosrc ~ 'privacy_thresholds' or p.prosrc ~ 'follow_source_minimum')) then
    raise exception 'refused, nothing changed: another function uses the privacy thresholds';
  end if;
end $$;

lock table ops.privacy_thresholds in access exclusive mode;

-- public.app_my_audience exactly as 20261201000000 created it.
drop function public.app_my_audience();
create function public.app_my_audience()
returns table (
  follower_count bigint, clique_count bigint, active_supporter_count bigint,
  new_followers_7d bigint, new_followers_prev_7d bigint, follow_sources_28d jsonb,
  support_intent_count bigint, support_by_choice jsonb, posts_28d bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return query
  with current_intents as (
    select distinct on (i.member_id) i.member_id, i.choice
    from intent.support_intents i
    where i.creator_id = v_uid
    order by i.member_id, i.recorded_at desc, i.id desc
  )
  select
    (select count(*) from social.follows f where f.creator_id = v_uid),
    (select count(*) from social.clique_members m where m.creator_id = v_uid and m.removed_at is null),
    (select count(*) from social.follows f where f.creator_id = v_uid and social.is_active_supporter(f.follower_id, v_uid)),
    (select count(*) from social.follows f where f.creator_id = v_uid and f.followed_at > pg_catalog.now() - interval '7 days'),
    (select count(*) from social.follow_events e where e.creator_id = v_uid and e.action = 'followed'
       and e.occurred_at > pg_catalog.now() - interval '14 days' and e.occurred_at <= pg_catalog.now() - interval '7 days'),
    coalesce((select pg_catalog.jsonb_object_agg(x.src, x.n) from (
       select coalesce(e.source, 'unknown') as src, count(*) as n
       from social.follow_events e
       where e.creator_id = v_uid and e.action = 'followed' and e.occurred_at > pg_catalog.now() - interval '28 days'
       group by 1) x), '{}'::jsonb),
    (select count(*) from current_intents c where c.choice <> 'withdrawn'),
    coalesce((select pg_catalog.jsonb_object_agg(y.choice, y.n) from (
       select c.choice, count(*) as n from current_intents c where c.choice <> 'withdrawn' group by 1) y), '{}'::jsonb),
    (select count(*) from social.posts s where s.author_id = v_uid and s.deleted_at is null and s.created_at > pg_catalog.now() - interval '28 days');
end;
$$;
comment on function public.app_my_audience() is 'The member''s own audience as a creator: stage counts, follower growth, follow sources (28 days), non-binding Support Intent by option. Aggregates only.';
revoke all on function public.app_my_audience() from public, anon;
grant execute on function public.app_my_audience() to authenticated;

drop function ops.follow_source_minimum();
drop table ops.privacy_thresholds;

delete from supabase_migrations.schema_migrations where version = '20270115000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: app_my_audience is restored to 20261201000000 (the app still hides follow source counts below 5); the privacy thresholds were removed with the migration record; every follow and member was kept.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
