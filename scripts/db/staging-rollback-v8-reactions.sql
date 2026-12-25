-- Staging only: undoes 20270131200000 (premium redesign v8: the Reactions rail and Top reactions). Never run it
-- against a Production project. Tested locally by scripts/db/rollback-v8-reactions-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-v8-reactions.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING V8 REACTIONS' -f ...
--
-- The everyday way back is a switch: with design_v3 or reactions off, both reads answer nothing. This removes the
-- migration: drops public.app_reactions_feed, public.app_top_reactions and their three server-only helpers, and the
-- migration record. The migration stored nothing and replaced no function, so every member, post, reaction, like,
-- ledger row and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or a function is missing, a later migration is recorded, or another
-- function uses one of them.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING V8 REACTIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING V8 REACTIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131200000')
     or to_regprocedure('public.app_reactions_feed(timestamptz, uuid, integer)') is null
     or to_regprocedure('public.app_top_reactions(text, integer)') is null
     or to_regprocedure('social.reaction_visible_to(uuid, uuid)') is null
     or to_regprocedure('social.reaction_rank_counted(uuid)') is null
     or to_regprocedure('social.reaction_media_json(uuid)') is null then
    raise exception 'refused: expected objects are missing (20270131200000 v8 reactions reads), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131200000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_reactions_feed(timestamptz, uuid, integer)'::regprocedure, 'public.app_top_reactions(text, integer)'::regprocedure,
                        'social.reaction_visible_to(uuid, uuid)'::regprocedure, 'social.reaction_rank_counted(uuid)'::regprocedure,
                        'social.reaction_media_json(uuid)'::regprocedure)
      and p.prosrc ~ '(app_reactions_feed|app_top_reactions|reaction_visible_to|reaction_rank_counted|reaction_media_json)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270131200000';
  end if;
end $$;

drop function public.app_reactions_feed(timestamptz, uuid, integer);
drop function public.app_top_reactions(text, integer);
drop function social.reaction_visible_to(uuid, uuid);
drop function social.reaction_rank_counted(uuid);
drop function social.reaction_media_json(uuid);

delete from supabase_migrations.schema_migrations where version = '20270131200000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the v8 reactions reads and their helpers are removed; every member, post, reaction, like, ledger row and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
