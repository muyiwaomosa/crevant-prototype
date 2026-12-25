-- Undoes 20270131800000 (Splitpost v8.1: the Reactions rail and Top reactions for member Production). Two cases, told
-- apart by the migration history:
--
-- A. Member Production's set, without the held 20270131200000: there 20270131800000 CREATED the five functions, and this
--    drops public.app_reactions_feed, public.app_top_reactions, social.reaction_visible_to,
--    social.reaction_rank_counted and social.reaction_media_json, then the migration record. Tested by hand on a local
--    copy of member Production's set (every unheld migration, then 20270131700000 and 20270131800000): check passes, a
--    wrong phrase is refused, apply leaves the schema exactly as before 20270131800000 (pg_dump -s identical). On member
--    Production the everyday way back is a switch: design_v3 or reactions off, and both reads answer nothing. Running
--    this there needs the founder's separate approval.
--
-- B. A database with 20270131200000 recorded (Staging, and the local Supabase of CI): 20270131800000 replaced the five
--    functions with the same text, so it changed nothing; this removes only the migration record and the functions stay
--    as 20270131200000 wrote them. Tested by scripts/db/rollback-v81-reactions-member-test.sh, newest first in
--    scripts/db/rollback-test.sh.
--
-- Nothing is stored by these functions, so no data is lost; no point, ledger, award, like, reaction, post or switch
-- changes.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/rollback-v81-reactions-member.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V8.1 REACTIONS 20270131800000' -f ...
--
-- Refuses, changing nothing, if: the record or one of the five functions is missing; any later migration is recorded;
-- or (case A) a function outside this migration mentions one of its functions.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

create temporary table v81rx_functions (f regprocedure) on commit drop;

do $$
declare
  v_users text;
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE V8.1 REACTIONS 20270131800000' then
    raise exception 'apply needs the confirmation phrase: REMOVE V8.1 REACTIONS 20270131800000';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131800000') then
    raise exception 'refused, nothing changed: 20270131800000 is not recorded here (expected objects are missing)';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131800000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from unnest(array[
      'public.app_top_reactions(text, integer)', 'public.app_reactions_feed(timestamptz, uuid, integer)',
      'social.reaction_media_json(uuid)', 'social.reaction_rank_counted(uuid)', 'social.reaction_visible_to(uuid, uuid)']) x
    where to_regprocedure(x) is null) then
    raise exception 'refused, nothing changed: expected objects are missing (one of the five reactions functions)';
  end if;
  perform set_config('crevant.v81rx_whole_chain',
    exists (select 1 from supabase_migrations.schema_migrations where version = '20270131200000')::text, true);
  if current_setting('crevant.v81rx_whole_chain') = 'true' then
    return;  -- case B: the functions are 20270131200000's; only the record goes
  end if;
  insert into v81rx_functions
  select x::regprocedure from unnest(array[
    'public.app_top_reactions(text, integer)', 'public.app_reactions_feed(timestamptz, uuid, integer)',
    'social.reaction_media_json(uuid)', 'social.reaction_rank_counted(uuid)', 'social.reaction_visible_to(uuid, uuid)']) x;
  select string_agg(p.oid::regprocedure::text, ', ') into v_users
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema')
    and p.oid not in (select f from v81rx_functions)
    and p.prosrc ~ '(reaction_visible_to|reaction_rank_counted|reaction_media_json|app_reactions_feed|app_top_reactions)';
  if v_users is not null then
    raise exception 'refused, nothing changed: other functions mention functions of 20270131800000: %', v_users;
  end if;
end $$;

do $$
declare
  f regprocedure;
begin
  if current_setting('crevant.rollback_mode') <> 'apply' then
    raise notice 'Check only: every check passed, nothing changed (mode=check)';
    return;
  end if;
  if current_setting('crevant.v81rx_whole_chain') = 'true' then
    delete from supabase_migrations.schema_migrations where version = '20270131800000';
    raise notice 'Applied: 20270131800000 removed (whole chain: the migration record only; the five functions stay as 20270131200000 wrote them)';
    return;
  end if;
  for f in select x.f from v81rx_functions x loop
    execute format('drop function %s', f);
  end loop;
  delete from supabase_migrations.schema_migrations where version = '20270131800000';
  raise notice 'Applied: 20270131800000 removed (the five reactions functions and the migration record); nothing stored was lost';
end $$;

commit;
