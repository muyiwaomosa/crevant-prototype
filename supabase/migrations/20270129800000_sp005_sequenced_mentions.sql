-- SP-PRODUCT-005 B3.5 (Staging): @mentions inside the lines of text of sequenced reactions. Founder decision B3 (Dec
-- 18, 2026: mentions work in every eligible input). Held from member Production (supabase/members-held-migrations.txt)
-- until a separate release approval.
--
-- Before this, a sequenced reaction (20270128300000) recorded mentions only from its caption (social.posts.body, by the
-- mentions_record trigger). Its lines of text (social.take_segments.body) were never read: a member named there was
-- not recorded or alerted. And had they been recorded, an edit of the caption would have removed them again, since
-- ops.record_mentions brings an item's rows in line with the text it is given, the caption alone.
--
--   1. sequenced_mentions: the switch, created off.
--   2. ops.mention_text: the text an item's mentions are read from. A comment, and any post while the switch is off:
--      its own text, exactly as before. A post with lines of text in social.take_segments while sequenced_mentions
--      and take_sequencing are on: the caption, then each line in the order of its pieces.
--   3. ops.record_mentions: as 20270128900000 wrote it (same signature, owner-run, no grants to members, visible
--      members only, no block either way, never the author, privacy 1.4 or later accepted, at most 10 in the order
--      named, an edit removes members no longer named, a member still named keeps their row and is not alerted
--      again), reading the handles from ops.mention_text. So the caption and the lines are one text: at most 10
--      members per reaction across all of them, one row (one alert) per member however often they are named, an edit
--      of the caption keeps members named in the lines, and the restore of a deleted reaction (20270128800000)
--      records the lines too. Deletion, holds and hides follow 20270128800000 unchanged (rows are the post's).
--   4. A trigger on social.take_segments: once a line of text is stored with its reaction (pieces are written once,
--      in the same transaction as the reaction, and never edited), the reaction's mentions are recorded again from
--      ops.mention_text, while the switch is on. Nothing is done for clips, or while the switch is off.
--   5. public.app_features names the switch, keeping every switch it named before: rebuilt from its newest definition
--      (20270129200000, the six SP-PRODUCT-005 program switches included), with sequenced_mentions added.
--
-- Notifications are unchanged: a recorded mention of a reaction is a mention of the post (social.activity_items, with
-- the caption as its excerpt), read from social.mentions while the mentions switch is on. With mentions off,
-- Notifications reads the caption as before and the lines are not read. No backfill: reactions published before the
-- switch is on are recorded from their lines at their next caption edit or restore.
--
-- No public function added or removed. Nothing here reads or writes points, rewards, views, balances, awards,
-- eligibility or ledgers. Mentions earn nothing.
--
-- Rollback: turn the switch off (the next edit of a reaction then records its caption only, as before). Full removal:
-- scripts/db/staging-rollback-sp005-sequenced-mentions.sql.

-- ---------------------------------------------------------------------------
-- 1. The switch.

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
  if not ('sequenced_mentions' = any (v_list)) then
    v_list := v_list || 'sequenced_mentions'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('sequenced_mentions', false) on conflict (feature) do nothing;

-- ---------------------------------------------------------------------------
-- 2. The text an item's mentions are read from.

create function ops.mention_text(p_kind text, p_item uuid, p_body text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when p_kind = 'post' and ops.feature_on('sequenced_mentions') and ops.feature_on('take_sequencing') then
             -- A newline between the parts, so a handle never runs on from one into the next.
             pg_catalog.concat_ws(e'\n', p_body,
                                  (select pg_catalog.string_agg(t.body, e'\n' order by t.position)
                                   from social.take_segments t where t.take_id = p_item and t.body is not null))
           else p_body
         end
$$;
comment on function ops.mention_text(text, uuid, text) is 'SP-PRODUCT-005 B3.5 (20270129800000): the text a post''s or comment''s mentions are read from: its own text, plus, for a sequenced reaction while sequenced_mentions and take_sequencing are on, its lines of text in the order of its pieces. Read by ops.record_mentions only.';
revoke all on function ops.mention_text(text, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Recording: the caption and the lines of a sequenced reaction as one text.

create or replace function ops.record_mentions(p_kind text, p_item uuid, p_author uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select coalesce(pg_catalog.array_agg(r.id order by r.ord), '{}'::uuid[]) into v_ids
  from (
    select p.id, h.ord
    -- 20270129800000: the text is the item's own, plus a sequenced reaction's lines of text while sequenced_mentions
    -- is on (ops.mention_text), so a member named in the caption and in pieces is one row, one alert.
    from unnest(ops.mention_handles(ops.mention_text(p_kind, p_item, p_body))) with ordinality as h(handle, ord)
    join public.profiles p on p.username = h.handle
    where p.id <> p_author
      -- someone members can see: complete profile, active membership (or the official account or an active sample
      -- creator), not suspended ...
      and exists (select 1 from social.visible_members v where v.id = p.id)
      -- ... and no block either way with the author (checked by id, whoever is signed in).
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_author and b.blocked_id = p.id)
                         or (b.blocker_id = p.id and b.blocked_id = p_author))
      -- 20270128900000: and who accepted a Member Privacy Notice that discloses mentions (1.4 or later), whatever is
      -- required now.
      and exists (select 1 from ops.policy_acceptances a
                  cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
                  where a.user_id = p.id and a.document = 'privacy'
                    and (v.part[1]::integer > 1 or (v.part[1]::integer = 1 and v.part[2]::integer >= 4)))
    order by h.ord
    limit 10
  ) r;

  delete from social.mentions m
  where m.item_kind = p_kind and m.item_id = p_item and not (m.mentioned_id = any (v_ids));

  insert into social.mentions (item_kind, item_id, mentioned_id, author_id)
  select p_kind, p_item, x.id, p_author from unnest(v_ids) as x(id)
  on conflict (item_kind, item_id, mentioned_id) do nothing;
end;
$$;
comment on function ops.record_mentions(text, uuid, uuid, text) is 'SP-PRODUCT-004 B1 (20270127900000), SP-PRODUCT-004A (20270128900000), SP-PRODUCT-005 B3.5 (20270129800000): records who a post or comment mentions (at most 10 members the author can see, never the author, only members who accepted Member Privacy Notice 1.4 or later), read from ops.mention_text (a sequenced reaction''s caption and lines of text as one, while sequenced_mentions is on), and drops members an edit no longer names. Called only by the mentions triggers and the restore of a deleted item.';
revoke all on function ops.record_mentions(text, uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. A line of text stored with a sequenced reaction.

create function ops.mentions_from_take_segment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if ops.feature_on('sequenced_mentions') and ops.feature_on('take_sequencing') then
    perform ops.record_mentions('post', s.id, s.author_id, s.body)
    from social.posts s
    where s.id = new.take_id and s.deleted_at is null;
  end if;
  return null;
end;
$$;
comment on function ops.mentions_from_take_segment() is 'SP-PRODUCT-005 B3.5 (20270129800000): once a line of text is stored with a sequenced reaction, records the reaction''s mentions again from its caption and lines (ops.record_mentions), while sequenced_mentions and take_sequencing are on.';
revoke all on function ops.mentions_from_take_segment() from public, anon, authenticated;

create trigger mentions_record after insert on social.take_segments
  for each row when (new.body is not null) execute function ops.mentions_from_take_segment();
comment on trigger mentions_record on social.take_segments is 'SP-PRODUCT-005 B3.5 (20270129800000): a sequenced reaction''s lines of text are recorded as mentions of the reaction, while sequenced_mentions is on.';

-- ---------------------------------------------------------------------------
-- 5. The app's switch list.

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
    'sequenced_mentions', ops.feature_on('sequenced_mentions'));
end;
$$;
