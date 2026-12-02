-- Staging only: undoes 20261231700000 (SP-UX-002 migration M4, Home with
-- one card per original post, the profile_reposts switch, and the Followers /
-- Following lists with the follow_lists_public switch). Never run it
-- against a Production project. Tested locally by
-- scripts/db/rollback-home-feed-reposts-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-home-feed-reposts.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING HOME FEED REPOSTS' -f ...
--
-- Removes public.app_home_feed_page (the app falls back to app_feed_items_page
-- and app_feed_resurfaced) and public.app_member_follow_list (the app shows
-- the counts without lists), restores public.app_member_shares_page exactly as
-- 20261231400000 wrote it (own list only) and public.app_features exactly as
-- 20261217000000 wrote it (with their comments and privileges), removes the
-- profile_reposts and follow_lists_public switches, restores the switch list as 20261231600000 left
-- it, and removes the migration record. The migration stored nothing else, so
-- every member, post, repost, first-repost record and switch history entry is
-- kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, or either switch is on or was ever changed
-- (its history is kept).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING HOME FEED REPOSTS' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING HOME FEED REPOSTS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231700000')
     or to_regclass('ops.feature_switches') is null
     or not exists (select 1 from ops.feature_switches where feature = 'profile_reposts')
     or not exists (select 1 from ops.feature_switches where feature = 'follow_lists_public')
     or to_regprocedure('public.app_home_feed_page(text, timestamptz, uuid, integer)') is null
     or to_regprocedure('public.app_member_follow_list(uuid, text, text, timestamptz, integer)') is null
     or to_regprocedure('public.app_member_shares_page(uuid, timestamptz, integer)') is null
     or to_regprocedure('public.app_features()') is null
     or position('ops.feature_on(''profile_reposts'')' in (select prosrc from pg_proc where oid = to_regprocedure('public.app_member_shares_page(uuid, timestamptz, integer)'))) = 0 then
    raise exception 'refused: expected objects are missing (20261231700000 home feed reposts), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231700000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'profile_reposts'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'profile_reposts') then
    raise exception 'refused, nothing changed: the profile_reposts switch was changed (its history is kept)';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'follow_lists_public'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'follow_lists_public') then
    raise exception 'refused, nothing changed: the follow_lists_public switch was changed (its history is kept)';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

drop function public.app_home_feed_page(text, timestamptz, uuid, integer);
drop function public.app_member_follow_list(uuid, text, text, timestamptz, integer);

-- The Reposts list exactly as 20261231400000 wrote it (the member's own only).
create or replace function public.app_member_shares_page(p_member uuid, p_before timestamptz default null, p_limit integer default 20)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, shared_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  -- Baseline: the Shared tab shows only on your own profile until the privacy notice names it.
  if p_member is null or p_member <> v_uid then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         s.topic,
         r.created_at
  from social.reposts r
  join social.posts s on s.id = r.post_id
  join social.visible_members p on p.id = s.author_id
  where r.reposter_id = v_uid
    and s.deleted_at is null
    and (p_before is null or r.created_at < p_before)
  order by r.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.app_member_shares_page(uuid, timestamptz, integer) is 'The member''s own shares with followers, newest first, each the original post attributed to its creator; no deleted or hidden posts, blocked or suspended creators. Paged on the share time. Only the member themselves (20261231400000 baseline).';
revoke all on function public.app_member_shares_page(uuid, timestamptz, integer) from public, anon;
grant execute on function public.app_member_shares_page(uuid, timestamptz, integer) to authenticated;

-- The switches the app reads, exactly as 20261217000000 wrote them.
create or replace function public.app_features()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'ads', ops.feature_on('ads'),
    'sharing', ops.feature_on('sharing'),
    'video_posts', ops.feature_on('video_posts'),
    'video_playback', ops.feature_on('video_playback'),
    'progression', ops.feature_on('progression'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;

comment on function public.app_features() is 'Which features are switched on, so screens hide what is paused. The server enforces every switch itself.';
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;

-- The switch and the switch list as 20261231600000 left them.
delete from ops.feature_switches where feature in ('profile_reposts', 'follow_lists_public');
alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_scores', 'profile_covers', 'post_viewer_counts'));

delete from supabase_migrations.schema_migrations where version = '20261231700000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: app_home_feed_page, app_member_follow_list and the profile_reposts and follow_lists_public switches are removed; app_member_shares_page is 20261231400000''s and app_features 20261217000000''s again; every other record was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
