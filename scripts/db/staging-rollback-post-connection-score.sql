-- Staging only: undoes 20261231910000 (SP-UX-002 migration M6b, the Post
-- Connection Score behind the post_connection_scores switch). Never run it
-- against a Production project. Tested locally by
-- scripts/db/rollback-post-connection-score-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-post-connection-score.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING POST CONNECTION SCORE' -f ...
--
-- Removes the three functions the migration created (the calculation, the
-- card figure and the author's Insights section), its two indexes and the
-- post_connection_scores switch, takes post_connection_scores out of the
-- switch list (every other name is kept as it is), and removes the migration
-- record. The migration stored nothing else (the score is computed on read),
-- so every member, post, save, comment, repost, watch, share and switch
-- history entry is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, or the post_connection_scores switch is on or
-- was ever changed (its history is kept).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING POST CONNECTION SCORE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING POST CONNECTION SCORE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231910000')
     or to_regclass('ops.feature_switches') is null
     or not exists (select 1 from ops.feature_switches where feature = 'post_connection_scores')
     or to_regprocedure('social.post_connection_scores(uuid[])') is null
     or to_regprocedure('public.app_post_connection_scores(uuid[])') is null
     or to_regprocedure('public.app_post_connection_score_detail(uuid)') is null
     or to_regclass('sim.video_sessions_by_post') is null
     or to_regclass('sim.share_links_by_post') is null then
    raise exception 'refused: expected objects are missing (20261231910000 post connection score), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231910000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'post_connection_scores'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'post_connection_scores') then
    raise exception 'refused, nothing changed: the post_connection_scores switch was changed (its history is kept)';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

drop function public.app_post_connection_score_detail(uuid);
drop function public.app_post_connection_scores(uuid[]);
drop function social.post_connection_scores(uuid[]);
drop index sim.video_sessions_by_post;
drop index sim.share_links_by_post;

-- The switch, and the switch list without it (every other name kept, in order).
delete from ops.feature_switches where feature = 'post_connection_scores';
do $$
declare
  v_list text[];
begin
  select array_agg(m[1] order by ord) into v_list
  from pg_catalog.pg_constraint c,
       lateral pg_catalog.regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') with ordinality as x(m, ord)
  where c.conname = 'feature_switches_feature_check' and c.conrelid = 'ops.feature_switches'::regclass;
  execute 'alter table ops.feature_switches drop constraint feature_switches_feature_check';
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
    (select string_agg(pg_catalog.quote_literal(f), ', ' order by o) from unnest(array_remove(v_list, 'post_connection_scores')) with ordinality u(f, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20261231910000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the Post Connection Score functions, indexes and switch are removed; every other record was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
