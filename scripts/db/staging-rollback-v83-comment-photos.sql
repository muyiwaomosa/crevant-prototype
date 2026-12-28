-- Undoes 20270131980000 (Splitpost v8.3: photos in comments). Tested locally by scripts/db/rollback-v83-comment-photos-test.sh.
-- Written for Staging; on member Production only by the founder's decision, after a fresh backup.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-v83-comment-photos.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V83 COMMENT PHOTOS' -f ...
--
-- The everyday way back needs no database change: switch comment_photos off in Control Center. Nobody can add a photo
-- to a comment then, and the photos already in comments keep showing.
--
-- PHOTO-ONLY COMMENTS ARE REMOVED (founder decision, Dec 27, 2026: "rollback may remove photo-only comments"). A comment
-- that is only a photo has no words, so it cannot exist once the photo is gone: each one is soft-deleted (deleted_at, as
-- when its author deletes it; replies under it are no longer shown, as for any deleted comment) and its empty body is
-- replaced by the word Photo so the original comment rule holds again. Comments with words keep their words; only
-- their photo goes.
--
-- Then: every comment photo's two files are queued for deletion (ops.queue_media_deletion; the drain still keeps any
-- file a report snapshot holds, ops.snapshot_holds_path); public.app_features is restored exactly as 20270131100000
-- wrote it, public.app_conversation as 20270127200000 wrote it (with its comment), public.app_report as 20270131600000
-- wrote it (new reports of a comment keep no photo; existing report snapshots are kept as they are); the triggers,
-- ops.queue_hidden_comment_media, public.app_add_comment_photo, public.app_comment_photo_ready,
-- public.app_comment_photos, the social helpers, social.comment_media, social.comments.attachment_kind and the
-- comment_photos switch (its change history in ops.feature_switch_events is kept) are dropped; comments_body_valid is the
-- original rule again; and the migration record is removed. Every member, post, comment with words, report, upload row,
-- ledger row and other switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, comment_photos is
-- on (switch it off first), or another function uses one of them.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE V83 COMMENT PHOTOS' then
    raise exception 'apply needs the confirmation phrase: REMOVE V83 COMMENT PHOTOS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131980000')
     or not exists (select 1 from ops.feature_switches where feature = 'comment_photos')
     or to_regclass('social.comment_media') is null
     or not exists (select 1 from pg_attribute where attrelid = 'social.comments'::regclass and attname = 'attachment_kind' and not attisdropped)
     or to_regprocedure('public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text)') is null
     or to_regprocedure('public.app_comment_photo_ready()') is null
     or to_regprocedure('public.app_comment_photos(uuid[])') is null
     or to_regprocedure('social.comment_photo_gate(uuid)') is null
     or to_regprocedure('social.comment_photos_today(uuid)') is null
     or to_regprocedure('social.comment_media_json(uuid)') is null
     or to_regprocedure('ops.queue_hidden_comment_media(text, text)') is null
     or (select count(*) from pg_trigger where not tgisinternal and tgname in ('comment_media_on_delete', 'post_comment_media_on_delete', 'comment_media_removed', 'keep_live_comment_media')) <> 4
     or position('comment_media_json' in (select prosrc from pg_proc where oid = 'public.app_conversation(uuid)'::regprocedure)) = 0
     or position('social.comment_media' in (select prosrc from pg_proc where oid = 'public.app_report(text, uuid, text, text)'::regprocedure)) = 0
     or position('comment_photos' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270131980000 v8.3 comment photos), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131980000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('comment_photos') then
    raise exception 'refused, nothing changed: comment_photos is on; switch it off in Control Center first';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text)'::regprocedure, 'public.app_comment_photo_ready()'::regprocedure,
                        'public.app_comment_photos(uuid[])'::regprocedure, 'social.comment_photo_gate(uuid)'::regprocedure,
                        'social.comment_photos_today(uuid)'::regprocedure, 'social.comment_media_json(uuid)'::regprocedure,
                        'ops.queue_hidden_comment_media(text, text)'::regprocedure, 'ops.comment_media_on_delete()'::regprocedure,
                        'ops.post_comment_media_on_delete()'::regprocedure, 'ops.comment_media_removed()'::regprocedure,
                        'ops.keep_live_comment_media()'::regprocedure, 'public.app_conversation(uuid)'::regprocedure,
                        'public.app_report(text, uuid, text, text)'::regprocedure, 'public.app_features()'::regprocedure)
      and p.prosrc ~ '(comment_media|attachment_kind|comment_photo|app_add_comment_photo|app_comment_photos)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270131980000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table social.comments in share row exclusive mode;

-- The queue guard first, so every comment photo can be queued below.
drop trigger keep_live_comment_media on ops.media_deletions;
drop function ops.keep_live_comment_media();

-- Photo-only comments: soft-deleted, their empty body replaced so the original rule holds (see the header).
update social.comments set body = 'Photo', deleted_at = coalesce(deleted_at, pg_catalog.now())
where body = '' and attachment_kind is not null;

-- Every comment photo's files are queued (a report's snapshot still holds its own; the drain checks).
select count(*) as comment_photo_files_queued from (
  select ops.queue_media_deletion('post-photos', p.path, 'v8.3 comment photos rolled back')
  from social.comment_media m join social.media_uploads u on u.id = m.upload_id
  cross join lateral (values (u.full_path), (u.feed_path)) p(path)) q;

drop trigger comment_media_on_delete on social.comments;
drop trigger post_comment_media_on_delete on social.posts;
drop trigger comment_media_removed on social.comment_media;
drop function ops.comment_media_on_delete();
drop function ops.post_comment_media_on_delete();
drop function ops.comment_media_removed();
drop function ops.queue_hidden_comment_media(text, text);

-- The reads and writes as they were (their grants are kept by create or replace).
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
    'profile_reposts', ops.feature_on('profile_reposts'),
    'follow_lists_public', ops.feature_on('follow_lists_public'),
    'focus_areas', ops.feature_on('focus_areas'),
    'creator_profiles', ops.feature_on('creator_profiles'),
    'content_classification', ops.feature_on('content_classification'),
    'reading_sessions', ops.feature_on('reading_sessions'),
    'member_preferences', ops.feature_on('member_preferences'),
    'observed_summary_consent', ops.feature_on('observed_summary_consent'),
    'label_proposals', ops.feature_on('label_proposals'),
    'classification_outcomes', ops.feature_on('classification_outcomes'),
    'classification_real_provider', ops.feature_on('classification_real_provider'),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'goal_discover', ops.feature_on('goal_discover'),
    'taxonomy_delegated_review', ops.feature_on('taxonomy_delegated_review'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    -- 20270116000000: legacy content awards retired (the app then shows no legacy award text, schedule or daily limit).
    'legacy_content_retired', sim.legacy_content_retired(),
    -- 20270117000000: the rewards consolidation acts (it is applied and the handover is recorded).
    'rewards_consolidated', sim.legacy_content_retired(),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false))
    -- 20270126000000: SP-UX-002 v1.3 switches (all off until each release is approved).
    || pg_catalog.jsonb_build_object(
    'ux13_navigation', ops.feature_on('ux13_navigation'),
    'ux13_post_layout', ops.feature_on('ux13_post_layout'),
    'ux13_three_topics', ops.feature_on('ux13_three_topics'),
    'ux13_my_interests', ops.feature_on('ux13_my_interests'),
    'ux13_discover', ops.feature_on('ux13_discover'),
    'ux13_home_suggestions', ops.feature_on('ux13_home_suggestions'),
    'ux13_layout', ops.feature_on('ux13_layout'),
    'ux13_feedback', ops.feature_on('ux13_feedback'),
    'feedback_recognition', ops.feature_on('feedback_recognition'),
    'community_champions', ops.feature_on('community_champions'))
    -- 20270126900000: SP-PRODUCT-003 v3.1 Package A switches (all off until the founder turns each on).
    || pg_catalog.jsonb_build_object(
    'my_split_tabs', ops.feature_on('my_split_tabs'),
    'membership_interest', ops.feature_on('membership_interest'),
    'repost_mutes', ops.feature_on('repost_mutes'))
    -- 20270127100000: SP-PRODUCT-003 v3.1 Package C (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'reactions', ops.feature_on('reactions'))
    -- 20270127200000: SP-PRODUCT-003 v3.1 Package D (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'conversations', ops.feature_on('conversations'))
    -- 20270127300000: SP-PRODUCT-003 v3.1 Package E (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'activity_centre', ops.feature_on('activity_centre'))
    -- 20270127400000: SP-PRODUCT-003 v3.1 Package F (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'pilot_split', ops.feature_on('pilot_split'))
    -- 20270127700000: SP-PRODUCT-004 v1.1, the member's own posts in Home (off until turned on).
    || pg_catalog.jsonb_build_object(
    'home_own_posts', ops.feature_on('home_own_posts'))
    -- 20270127800000: SP-PRODUCT-004 v1.1 interface switches (off until turned on).
    || pg_catalog.jsonb_build_object(
    'profile_grid', ops.feature_on('profile_grid'),
    'composer_v2', ops.feature_on('composer_v2'))
    -- 20270127900000: SP-PRODUCT-004 v1.1 recorded @mentions in Notifications (off until turned on).
    || pg_catalog.jsonb_build_object(
    'mentions', ops.feature_on('mentions'))
    -- 20270128000000: SP-PRODUCT-004 v1.1 Phase 2, the new visual system (off until turned on).
    || pg_catalog.jsonb_build_object(
    'design_v2', ops.feature_on('design_v2'))
    -- 20270128100000: SP-PRODUCT-004 v1.1 Phase 3 take switches (off until turned on).
    || pg_catalog.jsonb_build_object(
    'take_v2', ops.feature_on('take_v2'),
    'take_capture', ops.feature_on('take_capture'))
    -- 20270128200000: SP-PRODUCT-004 v1.1 creator styling (off until turned on).
    || pg_catalog.jsonb_build_object(
    'creator_styling', ops.feature_on('creator_styling'))
    -- 20270128300000: SP-PRODUCT-004 v1.1 sequenced takes (off until turned on).
    || pg_catalog.jsonb_build_object(
    'take_sequencing', ops.feature_on('take_sequencing'))
    -- 20270128500000: SP-PRODUCT-004, the live camera's rollback switch (created on for Staging).
    || pg_catalog.jsonb_build_object(
    'live_camera', ops.feature_on('live_camera'))
    -- 20270128600000: SP-PRODUCT-004, muted video autoplay (created off).
    || pg_catalog.jsonb_build_object(
    'video_autoplay', ops.feature_on('video_autoplay'))
    -- 20270129000000: SP-PRODUCT-005 interface switches (created off).
    || pg_catalog.jsonb_build_object(
    'reaction_identity', ops.feature_on('reaction_identity'),
    'profile_reactions', ops.feature_on('profile_reactions'),
    'activity_feed', ops.feature_on('activity_feed'))
    -- 20270129200000: SP-PRODUCT-005 program switches (created off).
    || pg_catalog.jsonb_build_object(
    'live_points', ops.feature_on('live_points'),
    'reaction_permanence', ops.feature_on('reaction_permanence'),
    'split_journey', ops.feature_on('split_journey'),
    'champions_periods', ops.feature_on('champions_periods'),
    'guide_v2', ops.feature_on('guide_v2'),
    'founder_intelligence', ops.feature_on('founder_intelligence'))
    -- 20270129800000: SP-PRODUCT-005 B3.5, @mentions in the text pieces of sequenced reactions (created off).
    || pg_catalog.jsonb_build_object(
    'sequenced_mentions', ops.feature_on('sequenced_mentions'))
    -- 20270130500000: SP-PRODUCT-007 visual first (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'visual_first', ops.feature_on('visual_first'))
    -- 20270131100000: the premium redesign, PR A (off until the founder turns it on).
    || pg_catalog.jsonb_build_object(
    'design_v3', ops.feature_on('design_v3'));
end;
$$;

create or replace function public.app_conversation(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_creator uuid;
begin
  select s.author_id into v_creator from social.posts s join social.visible_members p on p.id = s.author_id
  where s.id = p_post and s.deleted_at is null;
  if v_creator is null then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'post_id', p_post,
    'enabled', ops.feature_on('conversations'),
    'is_creator', v_creator = v_uid,
    'state', social.conversation_state(v_uid, p_post),
    'read_at', (select r.read_at from social.conversation_reads r where r.member_id = v_uid and r.post_id = p_post),
    'unread', social.conversation_unread(v_uid, p_post),
    'pinned_id', (select pn.comment_id from social.comment_pins pn where pn.post_id = p_post),
    'comments', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', x.id, 'parent_id', x.parent_id, 'root_id', x.root_id,
               'author', pg_catalog.jsonb_build_object('id', x.author_id, 'username', x.username, 'display_name', x.display_name),
               'reply_to', x.reply_to,
               'body', x.body, 'created_at', x.created_at, 'is_mine', x.author_id = v_uid,
               'hidden', x.hidden) order by x.created_at, x.id)
      from (
        select c.id, r.parent_id, r.root_id, c.author_id, a.username, a.display_name, c.body, c.created_at,
               social.comment_hidden(c.id) as hidden,
               (select pg_catalog.jsonb_build_object('id', pa.id, 'username', pa.username, 'display_name', pa.display_name)
                from social.comments pc join social.visible_members pa on pa.id = pc.author_id
                where pc.id = r.parent_id) as reply_to
        from social.comments c
        join social.visible_members a on a.id = c.author_id
        left join social.comment_replies r on r.comment_id = c.id
        where c.post_id = p_post and c.deleted_at is null
          -- A reply shows only under a live, visible first comment.
          and (r.root_id is null or exists (select 1 from social.comments rc join social.visible_members ra on ra.id = rc.author_id
                                            where rc.id = r.root_id and rc.deleted_at is null))
          -- Hidden by the creator: shown to the creator, and to the author of the comment that was hidden.
          and (v_creator = v_uid
               or not social.comment_hidden(c.id)
               or (c.author_id = v_uid and exists (select 1 from social.comment_moderation m where m.comment_id = c.id)
                   and (r.root_id is null or not social.comment_hidden(r.root_id))))
        order by c.created_at, c.id
        limit 500) x), '[]'::jsonb));
end;
$$;
comment on function public.app_conversation(uuid) is 'Package D (20270127200000): a post''s conversation for the signed-in member: comments with their thread (parent, first comment, who a reply answers), the pinned comment, hidden comments for the creator (and their own for each author), the member''s follow state, when they last read it and how many replies are unread. Null for a post the member cannot see.';

create or replace function public.app_report(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_details text := nullif(pg_catalog.regexp_replace(coalesce(p_details, ''), '^\s+|\s+$', '', 'g'), '');
  v_owner uuid;
  v_snapshot jsonb;
begin
  perform ops.purge_expired_report_data();
  if p_target_type is null or p_target_type not in ('post', 'profile', 'comment') or p_target_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'impersonation', 'other') then
    raise exception 'invalid_reason' using errcode = 'P0001', detail = 'Choose a reason from the list.';
  end if;
  if v_details is not null and char_length(v_details) > 500 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_details is not null and v_details ~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;

  -- Live content by a current member. A block does not stop a report (20261206000000).
  if p_target_type = 'post' then
    select s.author_id, pg_catalog.jsonb_build_object(
             'body', s.body, 'author_username', a.username, 'author_display_name', a.display_name, 'posted_at', s.created_at)
             -- Photo posts (20261127000000): the photo's paths, held as evidence while this snapshot is kept.
             || coalesce((select pg_catalog.jsonb_build_object('media_kind', m.kind, 'media_full_path', u.full_path,
                                  'media_feed_path', u.feed_path, 'media_description', m.description)
                          from social.post_media m join social.media_uploads u on u.id = m.upload_id
                          where m.post_id = s.id), '{}'::jsonb)
             -- Sequenced takes (20270128400000): every piece in order, the clips' paths held as evidence like a
             -- photo's while this snapshot is kept, and each line of text as written.
             || coalesce((select pg_catalog.jsonb_build_object('segments', pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                    'position', t.position, 'placement', t.placement, 'at_ms', t.at_ms, 'duration_ms', t.duration_ms,
                                    'body', t.body, 'full_path', u.full_path, 'feed_path', u.feed_path) order by t.position))
                          from social.take_segments t left join social.media_uploads u on u.id = t.upload_id
                          where t.take_id = s.id
                          having count(*) > 0), '{}'::jsonb)
             -- Splitpost v8.1 (20270131600000): the post's long-form story, kept with the report like its caption.
             || coalesce((select pg_catalog.jsonb_build_object('story', e.story)
                          from social.post_extras e where e.post_id = s.id and e.story is not null), '{}'::jsonb)
      into v_owner, v_snapshot
    from social.posts s join social.listed_members a on a.id = s.author_id
    where s.id = p_target_id and s.deleted_at is null;
  elsif p_target_type = 'comment' then
    select c.author_id, pg_catalog.jsonb_build_object(
             'body', c.body, 'author_username', a.username, 'author_display_name', a.display_name,
             'post_id', c.post_id, 'commented_at', c.created_at)
      into v_owner, v_snapshot
    from social.comments c
    join social.posts s on s.id = c.post_id and s.deleted_at is null
    join social.listed_members a on a.id = c.author_id
    where c.id = p_target_id and c.deleted_at is null;
  else
    select p.id, pg_catalog.jsonb_build_object(
             'username', p.username, 'display_name', p.display_name,
             'identity', d.identity, 'bio', d.bio, 'follow_reason', d.follow_reason)
      into v_owner, v_snapshot
    from social.listed_members p
    left join social.profile_details d on d.user_id = p.id
    where p.id = p_target_id;
  end if;
  if v_owner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_owner = v_uid then
    raise exception 'cannot_report_self' using errcode = 'P0001';
  end if;

  -- One open report per member and target; 10 an hour, 30 a day.
  if exists (select 1 from ops.content_reports r where r.reporter_id = v_uid and r.target_type = p_target_type and r.target_id = p_target_id and r.status = 'open') then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
  if (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 hour') >= 10
     or (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 day') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, details, snapshot)
  values (v_uid, p_target_type, p_target_id, v_owner, p_reason, p_reason in ('violence', 'self_harm'), v_details, v_snapshot)
  on conflict do nothing;
  if not found then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
end;
$$;

drop function public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text);
drop function public.app_comment_photo_ready();
drop function public.app_comment_photos(uuid[]);
drop function social.comment_photo_gate(uuid);
drop function social.comment_photos_today(uuid);
drop function social.comment_media_json(uuid);
drop table social.comment_media;

alter table social.comments drop constraint comments_body_valid;
alter table social.comments drop column attachment_kind;
alter table social.comments add constraint comments_body_valid check (
  char_length(body) between 1 and 1000
  and body ~ '\S'
  and body !~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]'
);

-- The switch, and the switch list without it (every other switch kept, in order; its history is kept).
delete from ops.feature_switches where feature = 'comment_photos';
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o) where l.x <> 'comment_photos' order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270131980000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: photos in comments are removed (photo-only comments soft-deleted, every comment photo queued for deletion unless a report holds it), comments with words keep their words, app_features, app_conversation and app_report are as before; every member, post, report, upload row, ledger row and other switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
