-- SP-PRODUCT-004 v1.1, 2.7 (Staging): creator styling for text posts, behind its own switch, created off. Founder
-- approval of the visual baseline (creator styling within SP-PRODUCT-004, automatic formatting first, then creator
-- styling behind a separate switch). Held from member Production (supabase/members-held-migrations.txt) until a
-- separate release approval. Design: docs/sp-product-004/VISUAL-BASELINE.md.
--
--   1. creator_styling: the switch.
--   2. social.post_styles: one small description per text post (background, alignment, emphasis marks), never markup.
--   3. social.valid_post_style: the only shapes accepted, checked against the post's text.
--   4. app_set_post_style (the author, on their own live text post, while the switch is on) and app_post_styles
--      (read for up to 100 live, visible posts; only styles that still fit the text as it is now; nothing while off).
--   5. public.app_features: names the switch, keeping every switch it named before.
--
-- Publishing is untouched: a post is created exactly as before, and its style is saved by a separate call. If that
-- call fails, the post shows as plain text, as every post does today. Nothing here reads or writes points, rewards,
-- views, balances, awards or ledgers.
--
-- Rollback: turn the switch off (every post then shows as plain text). Full removal:
-- scripts/db/staging-rollback-sp004-creator-styling.sql.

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
  if not ('creator_styling' = any (v_list)) then
    v_list := v_list || 'creator_styling'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('creator_styling', false) on conflict (feature) do nothing;

-- ---------------------------------------------------------------------------
-- 2. The table. Reached only through the functions below.

create table social.post_styles (
  post_id    uuid primary key references social.posts (id) on delete cascade,
  style      jsonb not null,
  updated_at timestamptz not null default pg_catalog.now()
);
alter table social.post_styles enable row level security;
revoke all on table social.post_styles from public, anon, authenticated;
comment on table social.post_styles is 'SP-PRODUCT-004 2.7 (20270128200000): a text post''s styling chosen by its creator (validated description, never markup). Read and written only through app_post_styles and app_set_post_style.';

-- ---------------------------------------------------------------------------
-- 3. What a style may be.

create function social.valid_post_style(p_style jsonb, p_body text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_mark jsonb;
  v_len integer := pg_catalog.char_length(coalesce(p_body, ''));
  v_start integer;
  v_end integer;
  v_marks jsonb;
begin
  if p_style is null or pg_catalog.jsonb_typeof(p_style) <> 'object' then
    return false;
  end if;
  if exists (select 1 from pg_catalog.jsonb_object_keys(p_style) k where k not in ('v', 'background', 'align', 'marks')) then
    return false;
  end if;
  if p_style -> 'v' is distinct from '1'::jsonb
     or coalesce(p_style ->> 'background', '') not in ('white', 'seafoam', 'cobalt', 'midnight')
     or coalesce(p_style ->> 'align', '') not in ('left', 'center') then
    return false;
  end if;
  v_marks := p_style -> 'marks';
  if v_marks is null or pg_catalog.jsonb_typeof(v_marks) <> 'array' or pg_catalog.jsonb_array_length(v_marks) > 20 then
    return false;
  end if;
  for v_mark in select m from pg_catalog.jsonb_array_elements(v_marks) m loop
    if pg_catalog.jsonb_typeof(v_mark) <> 'object'
       or exists (select 1 from pg_catalog.jsonb_object_keys(v_mark) k where k not in ('start', 'end', 'kind'))
       or pg_catalog.jsonb_typeof(v_mark -> 'start') <> 'number' or pg_catalog.jsonb_typeof(v_mark -> 'end') <> 'number'
       or coalesce(v_mark ->> 'kind', '') not in ('bold', 'cobalt', 'underline')
       or (v_mark ->> 'start') !~ '^[0-9]{1,6}$' or (v_mark ->> 'end') !~ '^[0-9]{1,6}$' then
      return false;
    end if;
    v_start := (v_mark ->> 'start')::integer;
    v_end := (v_mark ->> 'end')::integer;
    if v_end <= v_start or v_end > v_len then
      return false;
    end if;
  end loop;
  -- Marks of one kind never overlap.
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(v_marks) with ordinality a(m, i)
    join pg_catalog.jsonb_array_elements(v_marks) with ordinality b(m, i) on b.i > a.i and (b.m ->> 'kind') = (a.m ->> 'kind')
    where (a.m ->> 'start')::integer < (b.m ->> 'end')::integer and (b.m ->> 'start')::integer < (a.m ->> 'end')::integer) then
    return false;
  end if;
  return true;
end;
$$;
revoke all on function social.valid_post_style(jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Saving and reading.

create function public.app_set_post_style(p_post uuid, p_style jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_body text;
begin
  if not ops.feature_on('creator_styling') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_post is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select s.body into v_body from social.posts s
  where s.id = p_post and s.author_id = v_uid and s.deleted_at is null and s.hidden_at is null
    and not exists (select 1 from social.post_media m where m.post_id = s.id)
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- No style: nothing stored, the post shows as plain text.
  if p_style is null then
    delete from social.post_styles where post_id = p_post;
    return;
  end if;
  if not social.valid_post_style(p_style, v_body) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- The plain style is the same as none.
  if p_style ->> 'background' = 'white' and p_style ->> 'align' = 'left' and pg_catalog.jsonb_array_length(p_style -> 'marks') = 0 then
    delete from social.post_styles where post_id = p_post;
    return;
  end if;
  insert into social.post_styles (post_id, style) values (p_post, p_style)
  on conflict (post_id) do update set style = excluded.style, updated_at = pg_catalog.now();
end;
$$;
comment on function public.app_set_post_style(uuid, jsonb) is 'SP-PRODUCT-004 2.7 (20270128200000): saves (or clears, given null or the plain style) the styling of the member''s own live text post, while creator_styling is on. Only valid descriptions are accepted. Earns nothing.';
revoke all on function public.app_set_post_style(uuid, jsonb) from public, anon;
grant execute on function public.app_set_post_style(uuid, jsonb) to authenticated;

create function public.app_post_styles(p_posts uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Pilot members only, like every member reader (refuses anyone else).
  v_uid uuid := social.current_member();
begin
  if p_posts is null or pg_catalog.cardinality(p_posts) > 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('creator_styling') then
    return '{}'::jsonb;
  end if;
  return coalesce((
    select pg_catalog.jsonb_object_agg(s.id::text, st.style)
    from social.posts s
    join social.visible_members p on p.id = s.author_id
    join social.post_styles st on st.post_id = s.id
    where s.id = any (p_posts) and s.deleted_at is null and s.hidden_at is null
      and social.valid_post_style(st.style, s.body)), '{}'::jsonb);
end;
$$;
comment on function public.app_post_styles(uuid[]) is 'SP-PRODUCT-004 2.7 (20270128200000): the creator''s styling for up to 100 live, visible posts, only where it still fits the text as it is now. Empty while creator_styling is off. Read-only.';
revoke all on function public.app_post_styles(uuid[]) from public, anon;
grant execute on function public.app_post_styles(uuid[]) to authenticated;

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
    'creator_styling', ops.feature_on('creator_styling'));
end;
$$;
