-- Staging only: undoes 20261231500000 (the SP-UX-001 refinement, migration
-- M2: profile covers, Boost your score, Post Insights detail and top posts,
-- repost resurfacing once, tour progress, viewer counts on posts, the
-- Discovery repost signal). Never run it against a Production
-- project. Tested locally by scripts/db/rollback-ux-refinement-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-ux-refinement.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING UX REFINEMENT' -f ...
--
-- Restores public.app_feed_resurfaced and public.app_discover_feed exactly as
-- 20261231400000 wrote them and public.svc_media_drain_claim exactly as
-- 20261213000000 wrote it; drops the
-- migration's tables, functions and triggers, the tour progress columns, the
-- profile_covers switch and the empty profile-covers bucket; restores the
-- three check constraints it widened; removes the migration record.
-- social.repost_firsts is derived (first repost times) and goes with it.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration exists, or anything a member or moderator did is recorded
-- (records are kept): a cover, an upload or cover event, a report hold, a
-- queued cover file, a file in the bucket, a cover_removed action or notice,
-- a tour step, or the profile_covers switch turned on (or ever changed).

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  n bigint;
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING UX REFINEMENT' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING UX REFINEMENT';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231500000')
     or to_regclass('social.profile_covers') is null or to_regclass('social.cover_uploads') is null
     or to_regclass('social.cover_events') is null or to_regclass('social.repost_firsts') is null
     or to_regclass('ops.cover_report_holds') is null
     or to_regprocedure('public.app_boost_overview()') is null
     or to_regprocedure('public.app_post_insights_detail(uuid)') is null
     or to_regprocedure('public.app_my_top_posts(integer)') is null
     or to_regprocedure('public.app_mark_tour_step(text, text)') is null
     or to_regprocedure('public.app_my_tour_progress()') is null
     or to_regprocedure('public.app_cover_begin()') is null
     or to_regprocedure('public.svc_cover_commit(text)') is null
     or to_regprocedure('public.app_post_viewer_counts(uuid[])') is null
     or to_regprocedure('social.post_viewer_counts(uuid[])') is null
     or to_regprocedure('social.discover_repost_lift(uuid[])') is null
     or position('social.discover_repost_lift' in (select prosrc from pg_proc where oid = to_regprocedure('public.app_discover_feed(text, integer)'))) = 0
     or position('social.repost_firsts' in (select prosrc from pg_proc where oid = to_regprocedure('public.app_feed_resurfaced(integer)'))) = 0
     or position('ops.cover_report_holds' in (select prosrc from pg_proc where oid = to_regprocedure('public.svc_media_drain_claim(integer)'))) = 0
     or not exists (select 1 from information_schema.columns where table_schema = 'social' and table_name = 'member_milestones' and column_name = 'tour_step') then
    raise exception 'refused: expected objects are missing (20261231500000 SP-UX-001 refinement), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231500000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  -- Records are kept: anything a member or moderator did with covers, or a tour step.
  if exists (select 1 from social.profile_covers) or exists (select 1 from social.cover_uploads) or exists (select 1 from social.cover_events)
     or exists (select 1 from ops.cover_report_holds) or exists (select 1 from ops.media_deletions where bucket = 'profile-covers') then
    raise exception 'refused, nothing changed: profile cover records exist (covers, uploads, events, holds or queued files), and records are kept';
  end if;
  if to_regclass('storage.objects') is not null then
    execute $q$select count(*) from storage.objects where bucket_id = 'profile-covers'$q$ into n;
    if n > 0 then
      raise exception 'refused, nothing changed: the profile-covers bucket is not empty';
    end if;
  end if;
  if exists (select 1 from ops.moderation_actions where action = 'cover_removed') or exists (select 1 from ops.member_notices where kind = 'cover_removed') then
    raise exception 'refused, nothing changed: cover removals are recorded, and records are kept';
  end if;
  if exists (select 1 from social.member_milestones where tour_step is not null) then
    raise exception 'refused, nothing changed: members recorded tour steps, and records are kept';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'profile_covers'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'profile_covers') then
    raise exception 'refused, nothing changed: the profile_covers switch was changed (its history is kept)';
  end if;
  -- Nothing outside the migration may depend on what it created.
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
             where s.nspname in ('public', 'social', 'ops', 'sim')
               and p.oid not in (select to_regprocedure(x) from unnest(array[
                 'public.app_cover_status()', 'public.app_cover_begin()', 'public.app_cover_set_focus(numeric, numeric)', 'public.app_cover_remove()',
                 'public.app_covers(uuid[])', 'public.app_mod_cover_remove(uuid, text)', 'public.svc_cover_commit(text)', 'public.svc_cover_orphan(text, text)',
                 'public.svc_media_drain_claim(integer)', 'public.app_feed_resurfaced(integer)', 'public.app_boost_overview()',
                 'public.app_post_insights_detail(uuid)', 'public.app_my_top_posts(integer)', 'public.app_my_tour_progress()', 'public.app_mark_tour_step(text, text)',
                 'social.cover_lock(uuid)', 'social.cover_rate_check(uuid, text)', 'social.post_insights_detail(uuid, uuid)', 'social.record_repost_first()',
                 'ops.profile_cover_retired()', 'ops.cover_report_hold()', 'public.app_post_viewer_counts(uuid[])',
                 'ops.cover_events_held(uuid)', 'ops.cover_event_expired(uuid, timestamp with time zone)', 'ops.cover_events_account_deleted()',
                 'social.post_viewer_counts(uuid[])', 'social.discover_repost_lift(uuid[])', 'public.app_discover_feed(text, integer)']) x)
               and (p.prosrc ~ 'social\.(profile_covers|cover_uploads|cover_events|repost_firsts|cover_lock|cover_rate_check|post_insights_detail|post_viewer_counts|discover_repost_lift)\M'
                    or p.prosrc ~ 'ops\.cover_report_holds\M' or p.prosrc ~ '\mtour_step\M'
                    or p.prosrc ~ 'public\.app_(cover_status|cover_begin|cover_set_focus|cover_remove|covers|mod_cover_remove|boost_overview|post_insights_detail|my_top_posts|my_tour_progress|mark_tour_step|post_viewer_counts)\M')) then
    raise exception 'refused, nothing changed: another function uses an object of 20261231500000';
  end if;
end $$;

-- For you exactly as 20261231400000 wrote it (no repost lift).
create or replace function public.app_discover_feed(p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text, reason text, tier integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_has_interests boolean;
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
begin
  if p_topic is not null and not exists (select 1 from social.topics t where t.slug = p_topic and t.active) then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  return query
  -- The eligibility of app_discover_content (20261204000000): live posts with a
  -- topic, under 30 days old, from visible members (no block either way, not
  -- suspended) the member doesn't follow or mute, never their own.
  with candidates as (
    select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
           case when p_topic is not null or not v_has_interests
                  or exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = s.topic)
                then 1 else 2 end as t
    from social.posts s
    where s.deleted_at is null
      and s.topic is not null
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and (p_topic is null or s.topic = p_topic)
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  ),
  ranked as (
    select c.post_id, c.creator_id, c.t,
           pg_catalog.row_number() over (partition by c.creator_id, c.t order by c.posted_at desc, c.post_id desc) as nth_in_tier
    from candidates c
  ),
  tier_one as (
    select r.post_id, r.creator_id, r.t, r.nth_in_tier as nth from ranked r where r.t = 1 and r.nth_in_tier <= 2
  ),
  -- Tier 2 only while tier 1 has fewer than 6 posts. At most two per creator
  -- across both tiers: a creator's tier 2 posts come after their tier 1 posts.
  tier_two as (
    select r.post_id, r.creator_id, r.t,
           r.nth_in_tier + (select count(*) from tier_one o where o.creator_id = r.creator_id) as nth
    from ranked r
    where r.t = 2 and (select count(*) from tier_one) < 6
  ),
  chosen as (
    select o.post_id, o.creator_id, o.t, o.nth from tier_one o
    union all
    select w.post_id, w.creator_id, w.t, w.nth from tier_two w where w.nth <= 2
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, tp.label,
         case
           when e.t = 2 then 'New on Splitpost, outside your interests: ' || tp.label
           when p_topic is not null then 'In ' || tp.label || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || tp.label
           else 'New in ' || tp.label || '. Choose interests to tailor this'
         end,
         e.t
  from chosen e
  join social.posts s on s.id = e.post_id
  join social.visible_members p on p.id = s.author_id
  join social.topics tp on tp.slug = s.topic
  -- Tier first; within a tier, every creator's newest post before anyone's
  -- second, creators in the daily rotation. Never engagement or a score.
  order by e.t, e.nth, pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_discover_feed(text, integer) is 'Progressive For you (UX-11, 20261231400000): tier 1 in the member''s interests (or the chosen topic), then, while tier 1 has fewer than 6 posts and no topic is chosen, tier 2 outside their interests, labelled. Eligibility, exclusions and the daily fair rotation of app_discover_content; at most two per creator; no popularity signal.';

drop function social.discover_repost_lift(uuid[]);
drop function public.app_post_viewer_counts(uuid[]);
drop function social.post_viewer_counts(uuid[]);

-- Home resurfacing exactly as 20261231400000 wrote it.
create or replace function public.app_feed_resurfaced(p_limit integer default 50)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  resurfaced_at timestamptz, shared_by_id uuid, shared_by_username text, shared_by_display_name text,
  other_sharers integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_official uuid;
begin
  -- The official account (held 20261225000000) exists only where that migration is applied; Home leaves its
  -- posts out (they have their own slot). Read dynamically, so nothing here depends on the held migration.
  if pg_catalog.to_regclass('social.' || 'official_account') is not null then
    execute 'select o.user_id from social.' || 'official_account o' into v_official;
  end if;
  return query
  with followed_shares as (
    select r.post_id, r.reposter_id, r.created_at
    from social.reposts r
    join social.follows f on f.follower_id = v_uid and f.creator_id = r.reposter_id
  ),
  first_share as (
    select distinct on (fs.post_id) fs.post_id, fs.reposter_id, fs.created_at
    from followed_shares fs
    order by fs.post_id, fs.created_at, fs.reposter_id
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         false,
         social.post_media_json(s.id),
         fs.created_at, fs.reposter_id, sp.username, sp.display_name,
         (select count(*)::integer from followed_shares o
          join social.visible_members ov on ov.id = o.reposter_id
          where o.post_id = s.id and o.reposter_id <> fs.reposter_id
            and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = o.reposter_id))
  from first_share fs
  join social.posts s on s.id = fs.post_id
  join social.visible_members p on p.id = s.author_id
  join social.visible_members sp on sp.id = fs.reposter_id
  where s.deleted_at is null
    and s.author_id <> v_uid
    and (v_official is null or s.author_id <> v_official)
    and fs.created_at <= s.created_at + interval '7 days'
    and fs.created_at > pg_catalog.now() - interval '7 days'
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id in (s.author_id, fs.reposter_id))
    -- Not if the member had already engaged with the post before the share.
    and not exists (select 1 from social.saves sv where sv.member_id = v_uid and sv.post_id = s.id and sv.saved_at < fs.created_at)
    and not exists (select 1 from social.comments c where c.author_id = v_uid and c.post_id = s.id and c.created_at < fs.created_at)
    and not exists (select 1 from social.reposts mr where mr.reposter_id = v_uid and mr.post_id = s.id and mr.created_at < fs.created_at)
    and not exists (select 1 from social.shares sh where sh.member_id = v_uid and sh.post_id = s.id and sh.created_at < fs.created_at)
  order by fs.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;
comment on function public.app_feed_resurfaced(integer) is 'Home share resurfacing (UX-04, 20261231400000): posts the member''s followed members shared, each once at the first followed share, within 7 days of the post and in the last 7 days, unless the member engaged before; with the first sharer and the count of other followed sharers. Never the member''s own posts, muted or blocked creators or sharers, or hidden posts.';

-- The drain claim exactly as 20261213000000 wrote it.
create or replace function public.svc_media_drain_claim(p_limit integer default 50)
returns table (id bigint, bucket text, path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  for u in update social.media_uploads x set status = 'expired', finished_at = pg_catalog.now()
           where x.status in ('pending', 'stored', 'failed') and x.created_at < pg_catalog.now() - interval '24 hours'
           returning x.full_path, x.feed_path, x.kind loop
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'upload never published');
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'upload never published');
  end loop;
  if pg_catalog.to_regclass('storage.objects') is not null then
    execute $q$
      insert into ops.media_deletions (bucket, path, reason)
      select o.bucket_id, o.name, 'no record refers to it'
      from storage.objects o
      where o.created_at < pg_catalog.now() - interval '24 hours'
        and ((o.bucket_id = 'post-photos' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-feed)?\.jpg$')
             or (o.bucket_id = 'post-videos' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(\.mp4|-poster\.jpg)$'))
        and not exists (select 1 from social.media_uploads x where x.full_path = o.name or x.feed_path = o.name)
      on conflict (bucket, path) do nothing$q$;
  end if;
  return query
  with eligible as (
    select q.id from ops.media_deletions q
    where q.deleted_at is null and q.attempts < 8
      and (q.last_attempt_at is null or q.last_attempt_at < pg_catalog.now() - pg_catalog.make_interval(mins => 5 * (2 ^ greatest(q.attempts - 1, 0))::integer))
      and not exists (select 1 from ops.content_reports r
                      where r.snapshot is not null and (r.snapshot->>'media_full_path' = q.path or r.snapshot->>'media_feed_path' = q.path))
      and not exists (select 1 from social.media_uploads x join social.post_media m on m.upload_id = x.id join social.posts s on s.id = m.post_id
                      where (x.full_path = q.path or x.feed_path = q.path) and s.deleted_at is null)
    order by q.queued_at, q.id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
    for update of q skip locked
  )
  update ops.media_deletions d set attempts = d.attempts + 1, last_attempt_at = pg_catalog.now()
  from eligible e where d.id = e.id
  returning d.id, d.bucket, d.path;
end;
$$;

drop function public.app_mark_tour_step(text, text);
drop function public.app_my_tour_progress();
alter table social.member_milestones
  drop constraint member_milestones_tour_step_version,
  drop column tour_step_at,
  drop column tour_step,
  drop column tour_version;

drop trigger record_repost_first on social.reposts;
drop function social.record_repost_first();
drop table social.repost_firsts;

drop function public.app_my_top_posts(integer);
drop function public.app_post_insights_detail(uuid);
drop function social.post_insights_detail(uuid, uuid);
drop function public.app_boost_overview();

drop function public.svc_cover_orphan(text, text);
drop function public.svc_cover_commit(text);
drop function public.app_mod_cover_remove(uuid, text);
drop function public.app_covers(uuid[]);
drop function public.app_cover_remove();
drop function public.app_cover_set_focus(numeric, numeric);
drop function public.app_cover_begin();
drop function public.app_cover_status();
drop trigger cover_report_hold on ops.content_reports;
drop function ops.cover_report_hold();
drop trigger cover_events_account_deleted on auth.users;
drop function ops.cover_events_account_deleted();
drop function ops.cover_events_held(uuid);
drop trigger profile_cover_retired on social.profile_covers;
drop function ops.profile_cover_retired();
drop function social.cover_rate_check(uuid, text);
drop function social.cover_lock(uuid);
drop table ops.cover_report_holds;
drop table social.cover_events;
drop function ops.cover_event_expired(uuid, timestamp with time zone);
drop table social.cover_uploads;
drop table social.profile_covers;

-- The constraints as they were before (no row uses the removed values: checked above).
alter table ops.member_notices drop constraint member_notices_kind_check;
alter table ops.member_notices add constraint member_notices_kind_check
  check (kind in ('content_hidden', 'content_restored', 'warning', 'restriction', 'suspension',
                  'enforcement_lifted', 'appeal_upheld', 'appeal_reversed'));
alter table ops.moderation_actions drop constraint moderation_actions_action_check;
alter table ops.moderation_actions add constraint moderation_actions_action_check
  check (action in ('hide', 'restore', 'dismiss', 'hold_set', 'hold_cleared', 'retention_purge', 'storage_cleanup_preview', 'storage_cleanup',
                    'enforce', 'lift', 'appeal_upheld', 'appeal_reversed'));
alter table ops.media_deletions drop constraint media_deletions_bucket_path;
alter table ops.media_deletions add constraint media_deletions_bucket_path check (
  (bucket = 'post-photos' and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-feed)?\.jpg$')
  or (bucket = 'post-videos' and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(\.mp4|-poster\.jpg)$')
);
delete from ops.feature_switches where feature = 'profile_covers';
alter table ops.feature_switches drop constraint feature_switches_feature_check;
alter table ops.feature_switches add constraint feature_switches_feature_check
  check (feature in ('ads', 'sharing', 'video_posts', 'video_playback', 'progression', 'profile_scores'));

-- The bucket is empty (checked above); Storage only allows removing its row
-- with its own switch, for this transaction only (as the photo rollback).
set local storage.allow_delete_query = 'true';
do $$
begin
  if to_regclass('storage.buckets') is not null then
    delete from storage.buckets where id = 'profile-covers';
  end if;
end $$;

delete from supabase_migrations.schema_migrations where version = '20261231500000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-UX-001 refinement is removed (resurfacing, For you and the drain claim restored); every other record was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
