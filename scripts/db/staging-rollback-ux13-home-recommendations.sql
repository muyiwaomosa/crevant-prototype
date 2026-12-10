-- Staging only: undoes 20270126600000 (SP-UX-002 v1.3 — Engagement & Experience
-- Update, S5 Home recommendations, coverage protection and reach evaluation).
-- Never run it against a Production project. Tested locally by
-- scripts/db/rollback-ux13-home-recommendations-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux13-home-recommendations.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX13 HOME RECOMMENDATIONS' -f scripts/db/staging-rollback-ux13-home-recommendations.sql
--
-- Removes public.app_home_show_fewer, public.app_founder_home_recommendations,
-- the server helpers ops.home_suspend, ops.home_coverage_check,
-- ops.home_comparison_bucket, ops.home_in_comparison, ops.home_topic_labels,
-- ops.home_suggest, ops.home_daily_check, ops.home_recommendations_report,
-- analytics.home_reach_pairs, analytics.home_reach_collect and
-- analytics.home_reach_evaluate, the measures (ops.home_mix_record,
-- ops.post_topic_counts, ops.home_measures_report), the records ops.home_alerts,
-- ops.home_daily_checks, analytics.home_reach_daily, analytics.home_reach_states,
-- analytics.home_mix_daily and social.member_topic_snoozes, the setting
-- reach_comparison_share, the home_fewer limit name and the follow source
-- 'suggestion'; restores public.app_home_page exactly as 20270126100000 wrote it
-- (its 18 columns, comment and grants) and public.app_follow and the follow
-- source list exactly as 20261204000000 and 20261206000000 left them; removes
-- the migration record. The daily checks, reach records and suggestion share
-- counts are numbers only and are removed with their tables. Every member, post, follow, view, label, interest
-- and switch is kept (ux13_home_suggestions belongs to 20270126000000).
--
-- Refuses, changing nothing, if the record or an object is missing, a later
-- migration is recorded, another function uses an object of the migration, or
-- the migration has acted: ux13_home_suggestions is on, an alert or automatic
-- suspension is recorded, the comparison share was changed, a member snoozed
-- a topic or has a "Show fewer" in the limit log, or a member followed from a
-- suggestion (follow source 'suggestion') (those records are kept).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own constant text[] := array['public.app_home_show_fewer(text)', 'public.app_founder_home_recommendations()',
    'public.app_home_page(text, timestamptz, uuid, integer)',
    'ops.home_suspend(text, text, jsonb)', 'ops.home_coverage_check(uuid, uuid[], uuid[])', 'ops.home_comparison_bucket(uuid)',
    'ops.home_in_comparison(uuid)', 'ops.home_topic_labels(uuid[])',
    'ops.home_suggest(uuid, text, uuid[], integer, timestamptz, timestamptz)', 'ops.home_daily_check(date)',
    'ops.home_recommendations_report()', 'analytics.home_reach_pairs(date, date)', 'analytics.home_reach_collect(date)',
    'analytics.home_reach_evaluate(date)', 'ops.home_mix_record(uuid, text, integer, integer, integer)', 'ops.post_topic_counts(integer)',
    'ops.home_measures_report(integer)', 'public.app_follow(uuid, text)'];
  tabs constant text[] := array['ops.home_alerts', 'ops.home_daily_checks', 'analytics.home_reach_daily', 'analytics.home_reach_states',
    'social.member_topic_snoozes', 'analytics.home_mix_daily'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX13 HOME RECOMMENDATIONS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX13 HOME RECOMMENDATIONS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270126600000')
     or exists (select 1 from unnest(own) x where to_regprocedure(x) is null)
     or exists (select 1 from unnest(tabs) t where to_regclass(t) is null)
     or not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'ux13_settings' and column_name = 'reach_comparison_share')
     or position('home_suggest' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.app_home_page(text, timestamptz, uuid, integer)')), '')) = 0
     or position('''suggestion''' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.app_follow(uuid, text)')), '')) = 0
     or position('''suggestion''' in coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
                                               where c.conrelid = 'social.follow_events'::regclass and c.conname = 'follow_events_source'), '')) = 0 then
    raise exception 'refused: expected objects are missing (20270126600000 ux13 home recommendations), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270126600000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'ux13_home_suggestions' and enabled) then
    raise exception 'refused, nothing changed: ux13_home_suggestions is on (Home is serving suggestions)';
  end if;
  if exists (select 1 from ops.home_alerts) then
    raise exception 'refused, nothing changed: an alert or automatic suspension is recorded, and that record is kept';
  end if;
  if exists (select 1 from ops.ux13_settings s where s.reach_comparison_share <> 0.10) then
    raise exception 'refused, nothing changed: the comparison share was changed from its approved value, and that decision is kept';
  end if;
  if exists (select 1 from social.member_topic_snoozes)
     or exists (select 1 from social.content_actions where action = 'home_fewer') then
    raise exception 'refused, nothing changed: a member snoozed a topic, and those records are kept';
  end if;
  if exists (select 1 from social.follow_events where source = 'suggestion') then
    raise exception 'refused, nothing changed: a member followed from a suggestion (follow source suggestion), and those records are kept';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own) x)
               and p.prosrc ~ '\m(app_home_show_fewer|app_founder_home_recommendations|home_suspend|home_coverage_check|home_comparison_bucket|home_in_comparison|home_topic_labels|home_suggest|home_daily_check|home_recommendations_report|home_reach_pairs|home_reach_collect|home_reach_evaluate|home_reach_daily|home_reach_states|home_alerts|home_daily_checks|member_topic_snoozes|reach_comparison_share|home_fewer|is_suggestion|home_mix_record|home_mix_daily|post_topic_counts|home_measures_report)\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270126600000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table social.content_actions in share row exclusive mode;
lock table social.follow_events in share row exclusive mode;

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

drop function public.app_founder_home_recommendations();
drop function public.app_home_show_fewer(text);
drop function public.app_home_page(text, timestamptz, uuid, integer);
drop function ops.home_mix_record(uuid, text, integer, integer, integer);
drop function ops.home_recommendations_report();
drop function ops.home_measures_report(integer);
drop function ops.post_topic_counts(integer);
drop function ops.home_daily_check(date);
drop function analytics.home_reach_evaluate(date);
drop function analytics.home_reach_collect(date);
drop function analytics.home_reach_pairs(date, date);
drop function ops.home_suggest(uuid, text, uuid[], integer, timestamptz, timestamptz);
drop function ops.home_topic_labels(uuid[]);
drop function ops.home_in_comparison(uuid);
drop function ops.home_comparison_bucket(uuid);
drop function ops.home_coverage_check(uuid, uuid[], uuid[]);
drop function ops.home_suspend(text, text, jsonb);
drop table social.member_topic_snoozes;
drop table analytics.home_reach_states;
drop table analytics.home_reach_daily;
drop table ops.home_daily_checks;
drop table ops.home_alerts;
drop table analytics.home_mix_daily;
alter table ops.ux13_settings drop column reach_comparison_share;
select pg_temp.narrow('social.content_actions', 'content_actions_action_check', 'action', 'home_fewer');

-- The follow sources as 20261206000000 left them, and app_follow exactly as 20261204000000 wrote it, with the
-- comment of 20261201000000 (no follow has the source suggestion: checked above).
alter table social.follow_events drop constraint follow_events_source;
alter table social.follow_events add constraint follow_events_source
  check (source is null
         or (action = 'followed' and source in ('profile', 'discover', 'post', 'catch_up', 'comment', 'search', 'other'))
         or (action = 'unfollowed' and source = 'block'));

create or replace function public.app_follow(p_creator uuid, p_source text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_creator is null or p_creator = v_uid then
    raise exception 'cannot_follow_self' using errcode = 'P0001';
  end if;
  if p_source is not null and p_source not in ('profile', 'discover', 'post', 'catch_up', 'comment', 'search', 'other') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not social.is_member(p_creator) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from social.follows where follower_id = v_uid and creator_id = p_creator) then
    return; -- already following: nothing changes, nothing is recorded twice
  end if;
  perform social.rate_check('follow', v_uid);
  insert into social.follows (follower_id, creator_id) values (v_uid, p_creator);
  insert into social.follow_events (follower_id, creator_id, action, source) values (v_uid, p_creator, 'followed', p_source);
  -- A new follow starts fresh: an old mute of this creator ends.
  if exists (select 1 from social.mutes m where m.member_id = v_uid and m.creator_id = p_creator) then
    delete from social.mutes m where m.member_id = v_uid and m.creator_id = p_creator;
    insert into social.mute_events (member_id, creator_id, action) values (v_uid, p_creator, 'unmuted');
  end if;
end;
$$;
comment on function public.app_follow(uuid, text) is 'Follows a member, recording where the follow started. Following someone never adds them to the Clique.';

-- Home exactly as 20270126100000 wrote it, with its comment and grants.
create function public.app_home_page(p_filter text default 'all', p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20)
returns table (id uuid, author_id uuid, author_username text, author_display_name text, body text, created_at timestamptz,
               like_count bigint, comment_count bigint, liked_by_me boolean, author_in_my_clique boolean, is_mine boolean,
               media jsonb, activity_at timestamptz, reposted_by_id uuid, reposted_by_username text,
               reposted_by_display_name text, reposters jsonb, reposter_count integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := social.current_member();
begin
  return query
  with page as materialized (
    select f.* from public.app_home_feed_page(p_filter, p_before_at, p_before_id, p_limit) f
  ),
  rec as materialized (
    select ops.home_record(v_uid, array(select pg.id from page pg)) as recorded
  )
  select pg.id, pg.author_id, pg.author_username, pg.author_display_name, pg.body, pg.created_at,
         pg.like_count, pg.comment_count, pg.liked_by_me, pg.author_in_my_clique, pg.is_mine,
         pg.media, pg.activity_at, pg.reposted_by_id, pg.reposted_by_username,
         pg.reposted_by_display_name, pg.reposters, pg.reposter_count
  from page pg
  cross join rec
  order by pg.activity_at desc, pg.id desc;
  -- An empty page still counts as a Home load (the cross join above returns no row then).
  if not found then
    perform ops.home_record(v_uid, '{}'::uuid[]);
  end if;
end;
$$;
comment on function public.app_home_page(text, timestamptz, uuid, integer) is 'Home for the signed-in member: exactly the rows and order of app_home_feed_page, and, while measurement is on, a record of what was served (ids only) and that Home was loaded today (SP-UX-002 v1.3, 20270126100000). Recommendations are added here later behind ux13_home_suggestions.';
revoke all on function public.app_home_page(text, timestamptz, uuid, integer) from public, anon;
grant execute on function public.app_home_page(text, timestamptz, uuid, integer) to authenticated;

delete from supabase_migrations.schema_migrations where version = '20270126600000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-UX-002 v1.3 Home recommendations (suggestions, Show fewer, coverage protection, the daily check, reach evaluation, the measures and the founder status) are removed; app_home_page is as 20270126100000 wrote it and app_follow and the follow sources as before; every member, post, follow, view, label, interest and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
