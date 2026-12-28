-- Staging only: undoes 20270128700000 (SP-PRODUCT-004: the 25-creator My Clique limit). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-sp004-clique-limit-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp004-clique-limit.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 CLIQUE LIMIT' -f ...
--
-- Puts back social.clique_members_guard exactly as 20261201000000 left it (a follow is required, no size limit),
-- drops public.app_clique_limit and social.clique_limit, restores the table comment, and removes the migration record.
-- The migration changed no row, so every membership, follow, point and ledger is kept as it is; the app then shows
-- the Clique without a limit, as before.
--
-- Refuses, changing nothing, if the record or the functions are missing, a later migration is recorded, or another
-- function uses them.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP004 CLIQUE LIMIT' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP004 CLIQUE LIMIT';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270128700000')
     or to_regprocedure('social.clique_limit()') is null
     or to_regprocedure('public.app_clique_limit()') is null
     or position('clique_limit' in pg_get_functiondef('social.clique_members_guard()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270128700000 Clique limit), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270128700000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('social.clique_members_guard()'::regprocedure, 'public.app_clique_limit()'::regprocedure,
                        'social.clique_limit()'::regprocedure)
      and p.prosrc ~ 'clique_limit\(') then
    raise exception 'refused, nothing changed: another function uses an object of 20270128700000';
  end if;
end $$;

lock table social.clique_members in share row exclusive mode;

-- The guard, exactly as 20261201000000 left it.
create or replace function social.clique_members_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.removed_at is null then
    if not exists (select 1 from social.follows f where f.follower_id = new.fan_id and f.creator_id = new.creator_id) then
      raise exception 'not_following' using errcode = 'P0001', detail = 'A Clique can only include creators you follow.';
    end if;
  end if;
  return new;
end;
$$;
comment on function social.clique_members_guard() is 'A Clique membership needs a current follow. There is no size limit (20261201000000); changes stay rate limited.';
-- The table comment as 20261120000000 left it (20261201000000 did not change it).
comment on table social.clique_members is 'Inner Clique history: one row per membership, closed (never deleted or overwritten) when it ends, as removed, unfollowed or replaced. At most 25 open rows per member.';

drop function public.app_clique_limit();
drop function social.clique_limit();

delete from supabase_migrations.schema_migrations where version = '20270128700000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the My Clique limit is removed (the guard is as 20261201000000 left it); every membership, follow, point and ledger was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
