-- SP-UX-002 v1.3 — Engagement & Experience Update, stream S1 (groundwork), part 1.
-- docs/sp-ux-002/v1.3/04-TECHNICAL-IMPACT.md §1, §3, §6, §8; 05-IMPLEMENTATION-PLAN.md row S1.
--
-- Invisible: every switch added here is OFF, and with them off nothing a member
-- sees or can do changes. Nothing existing is rewritten or dropped.
--
--   1. Switches (all off): ux13_navigation, ux13_post_layout, ux13_three_topics,
--      ux13_my_interests, ux13_discover, ux13_home_suggestions, ux13_layout,
--      ux13_feedback, feedback_recognition, community_champions. Listed in
--      app_features so the app can read them; a missing key means off.
--   2. Public post topics (AC-4.6): public.app_post_topics returns the topics a
--      creator chose for posts the caller may see, only while ux13_post_layout
--      is on. Topic ids and labels only, never the purpose, never member data.
--   3. Member interests (AC-2.1-3): social.member_interest_nodes, closed to
--      members like every social table (row-level security on, no grant); read
--      and written only by server functions, for the caller's own rows, added
--      with My Interests. An additive, idempotent copy from
--      social.member_topics by legacy slug, rerun when My Interests is switched
--      on. social.member_topics is not changed and carries no trigger.
--   4. Feedback types and statuses (AC-7.1): new types feature, experience, bug,
--      general and new statuses accepted, building, verified, recognised,
--      linked (with duplicate_of), usable only while ux13_feedback is on. Old
--      rows keep their values; members' own items are read through
--      public.app_my_feedback (old types shown as their new names).
--   5. Recognition award record (AC-7.2): sim.recognition_awards, founder and
--      server only. Nothing writes it yet and no point rule is added here; the
--      award path ships with Release 4 after policy authorization.

-- ---------------------------------------------------------------------------
-- 1. Switches

do $$
declare
  v_list text[];
  v_new text[] := array['ux13_navigation', 'ux13_post_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover',
                        'ux13_home_suggestions', 'ux13_layout', 'ux13_feedback', 'feedback_recognition', 'community_champions'];
  v_x text;
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  foreach v_x in array v_new loop
    if not (v_x = any (v_list)) then
      v_list := v_list || v_x;
    end if;
  end loop;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled)
select f, false
from unnest(array['ux13_navigation', 'ux13_post_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover',
                  'ux13_home_suggestions', 'ux13_layout', 'ux13_feedback', 'feedback_recognition', 'community_champions']) f
on conflict (feature) do nothing;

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
    'community_champions', ops.feature_on('community_champions'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Public post topics

create function public.app_post_topics(p_posts uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version bigint;
  v_visible uuid[];
begin
  if pg_catalog.cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  if v_uid is null or not ops.feature_on('ux13_post_layout') then
    return '{}'::jsonb;
  end if;
  v_version := taxonomy.active_version();
  if v_version is null then
    return '{}'::jsonb;
  end if;
  -- What the caller may see: the rules of app_post_viewer_counts (visible_members reads the caller's blocks).
  select coalesce(pg_catalog.array_agg(s.id), '{}') into v_visible
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.id = any (p_posts) and s.deleted_at is null and s.hidden_at is null;
  return coalesce((
    select pg_catalog.jsonb_object_agg(t.post_id, t.tags)
    from (
      select x.post_id,
             pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', n.id,
               'label', coalesce(n.member_label, n.label),
               'interest', par.id,
               'interest_label', coalesce(par.member_label, par.label)) order by x.role, x.id) as tags
      from intel.post_labels x
      join taxonomy.nodes n on n.version_id = v_version and n.id = x.node_id and n.kind = 'topic' and n.status = 'active'
      join taxonomy.nodes par on par.version_id = v_version and par.id = n.parent_id and par.kind = 'interest'
      where x.post_id = any (v_visible)
        and x.source = 'creator'
        and x.facet = 'topic'
        and x.review_state in ('accepted', 'confirmed')
      group by x.post_id
    ) t), '{}'::jsonb);
end;
$$;
comment on function public.app_post_topics(uuid[]) is 'The topics (id, label, interest, interest label; at most 3, in the creator''s order) that creators chose for up to 100 posts the signed-in member may see (live, by a visible member: no block either way, not deleted or hidden). Only while ux13_post_layout is on; {} otherwise. Never the purpose, never member data (SP-UX-002 v1.3, 20270126000000).';
revoke all on function public.app_post_topics(uuid[]) from public, anon;
grant execute on function public.app_post_topics(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Member interests

create table social.member_interest_nodes (
  member_id     uuid not null references public.profiles (id) on delete cascade,
  node_id       text not null check (node_id ~ '^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$'),
  consented_at  timestamptz,
  source        text not null default 'member' check (source in ('member', 'legacy_copy')),
  created_at    timestamptz not null default pg_catalog.now(),
  primary key (member_id, node_id)
);
comment on table social.member_interest_nodes is 'A member''s own interests, as taxonomy ids (interests or topics); consented_at is required for high-sensitivity ids before they are used. Private to the member: never on a profile, never used for ads. Written only by server functions (SP-UX-002 v1.3, 20270126000000).';
-- Like every social table, closed to members: reached only through server functions (added with My Interests), which
-- read and write the caller's own rows only. Row-level security is on with no policy, so a grant added by mistake
-- would still expose nothing.
alter table social.member_interest_nodes enable row level security;
revoke all on table social.member_interest_nodes from public, anon, authenticated, service_role;

-- The additive copy: each legacy topic becomes its interest in the given taxonomy version. Idempotent; returns rows added.
create function social.member_interests_copy_legacy(p_version bigint)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_n integer;
begin
  if p_version is null then
    return 0;
  end if;
  insert into social.member_interest_nodes (member_id, node_id, source, created_at)
  select t.user_id, n.id, 'legacy_copy', t.added_at
  from social.member_topics t
  join taxonomy.nodes n on n.version_id = p_version and n.kind = 'interest' and n.legacy_slug = t.topic and n.status <> 'deprecated'
  on conflict (member_id, node_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function social.member_interests_copy_legacy(bigint) is 'Copies social.member_topics into social.member_interest_nodes by legacy slug, adding only (20270126000000). Server use only.';
revoke all on function social.member_interests_copy_legacy(bigint) from public, anon, authenticated, service_role;

-- No trigger on social.member_topics (check 008 forbids one): the copy is rerun, idempotently, when My Interests is
-- switched on, and My Interests writes both tables until every reader has moved.
select social.member_interests_copy_legacy(taxonomy.active_version());

-- ---------------------------------------------------------------------------
-- 4. Feedback types and statuses

alter table ops.feedback drop constraint feedback_category_check;
alter table ops.feedback add constraint feedback_category_check
  check (category in ('problem', 'improvement', 'praise', 'feature', 'experience', 'bug', 'general'));
alter table ops.feedback drop constraint feedback_status_check;
alter table ops.feedback add constraint feedback_status_check
  check (status in ('new', 'reviewing', 'planned', 'resolved', 'closed', 'accepted', 'building', 'verified', 'recognised', 'linked'));
alter table ops.feedback add column duplicate_of uuid references ops.feedback (id) on delete set null;
alter table ops.feedback add constraint feedback_linked_check check (duplicate_of is null or status = 'linked');
alter table ops.feedback add constraint feedback_not_own_duplicate check (duplicate_of is distinct from id);
comment on column ops.feedback.duplicate_of is 'For status linked: the earlier submission this one duplicates (20270126000000). Recognition goes to the first verified submission only.';

-- The member's form: the new types are accepted only while ux13_feedback is on; the old ones as before.
create or replace function public.app_feedback_submit(p_category text, p_feature text, p_body text, p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_body text := pg_catalog.regexp_replace(coalesce(p_body, ''), '^\s+|\s+$', '', 'g');
  v_id uuid;
begin
  if p_request_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_category is null
     or not (p_category in ('problem', 'improvement', 'praise')
             or (p_category in ('feature', 'experience', 'bug', 'general') and ops.feature_on('ux13_feedback'))) then
    raise exception 'invalid_category' using errcode = 'P0001', detail = 'Choose what kind of feedback this is.';
  end if;
  if p_feature is null or p_feature not in ('home', 'discover', 'profile', 'clique', 'post', 'create', 'catch_up', 'other') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if char_length(v_body) < 10 then
    raise exception 'feedback_too_short' using errcode = 'P0001', detail = 'Please write at least 10 characters.';
  end if;
  if char_length(v_body) > 1000 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_body ~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;

  -- One send at a time per member, so the checks below can't race.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('feedback:' || v_uid::text, 0));

  -- A retried or double-tapped send: the entry it already made.
  select f.id into v_id from ops.feedback f where f.submitter_id = v_uid and f.client_request_id = p_request_id;
  if v_id is not null then
    return v_id;
  end if;
  -- The same text sent again within 10 minutes: the first entry.
  select f.id into v_id from ops.feedback f
  where f.submitter_id = v_uid and f.body = v_body and f.created_at > pg_catalog.now() - interval '10 minutes'
  order by f.created_at desc limit 1;
  if v_id is not null then
    return v_id;
  end if;

  if (select count(*) from ops.feedback f where f.submitter_id = v_uid and f.created_at > pg_catalog.now() - interval '10 minutes') >= 3
     or (select count(*) from ops.feedback f where f.submitter_id = v_uid and f.created_at > pg_catalog.now() - interval '1 day') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  insert into ops.feedback (submitter_id, category, feature, body, cohort, client_request_id)
  values (v_uid, p_category, p_feature, v_body,
          (select a.cohort from ops.member_access a where a.user_id = v_uid), p_request_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- The founder's status change: the new statuses only while ux13_feedback is on; linked needs app_founder_feedback_link.
-- recognised is set only with a recognition award, and left only through its reversal, so the status always matches
-- the award record (SP-UX-002 v1.3 S6).
create or replace function public.app_founder_feedback_set_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_from text;
begin
  if p_status is null
     or not (p_status in ('new', 'reviewing', 'planned', 'resolved', 'closed')
             or (p_status in ('accepted', 'building', 'verified') and ops.feature_on('ux13_feedback'))) then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  select f.status into v_from from ops.feedback f where f.id = p_id for update;
  if v_from is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_from = p_status then
    return;
  end if;
  if v_from = 'recognised' then
    raise exception 'recognised_use_reversal' using errcode = 'P0001',
      detail = 'A recognised submission changes status only through the recognition reversal.';
  end if;
  update ops.feedback set status = p_status, duplicate_of = null, updated_at = pg_catalog.now() where id = p_id;
  insert into ops.feedback_actions (feedback_id, actor_id, actor_label, action, from_status, to_status)
  values (p_id, v_uid, 'founder', 'status_changed', v_from, p_status);
end;
$$;

create function public.app_founder_feedback_link(p_id uuid, p_duplicate_of uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_from text;
  v_target_created timestamptz;
  v_created timestamptz;
begin
  if not ops.feature_on('ux13_feedback') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_id is null or p_duplicate_of is null or p_id = p_duplicate_of then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select f.status, f.created_at into v_from, v_created from ops.feedback f where f.id = p_id for update;
  select f.created_at into v_target_created from ops.feedback f where f.id = p_duplicate_of and f.status <> 'linked';
  if v_from is null or v_target_created is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- A duplicate links to an earlier submission, never a later one, so the first submission keeps any recognition.
  if v_target_created > v_created then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Link a later submission to the earlier one.';
  end if;
  update ops.feedback set status = 'linked', duplicate_of = p_duplicate_of, updated_at = pg_catalog.now() where id = p_id;
  insert into ops.feedback_actions (feedback_id, actor_id, actor_label, action, from_status, to_status)
  values (p_id, v_uid, 'founder', 'status_changed', v_from, 'linked');
end;
$$;
comment on function public.app_founder_feedback_link(uuid, uuid) is 'Founder only, while ux13_feedback is on: marks a submission as a duplicate of an earlier one (status linked), recorded (20270126000000).';
revoke all on function public.app_founder_feedback_link(uuid, uuid) from public, anon;
grant execute on function public.app_founder_feedback_link(uuid, uuid) to authenticated;

-- The member's own submissions and their statuses. Old types read as their new names; never anyone else's, never notes.
create function public.app_my_feedback(p_limit integer default 50)
returns table (id uuid, type text, feature text, body text, status text, created_at timestamptz, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('ux13_feedback') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  return query
  select f.id,
         case f.category when 'problem' then 'bug' when 'improvement' then 'feature' when 'praise' then 'general' else f.category end,
         f.feature, f.body,
         case f.status when 'reviewing' then 'new' when 'planned' then 'accepted' when 'resolved' then 'verified' else f.status end,
         f.created_at, f.updated_at
  from ops.feedback f
  where f.submitter_id = v_uid
  order by f.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
end;
$$;
comment on function public.app_my_feedback(integer) is 'The signed-in member''s own feedback (newest first, at most 100) with its status, while ux13_feedback is on. Old types and statuses are shown under their new names; notes and history are never returned (SP-UX-002 v1.3, 20270126000000).';
revoke all on function public.app_my_feedback(integer) from public, anon;
grant execute on function public.app_my_feedback(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Recognition award record

create table sim.recognition_awards (
  id           bigint generated always as identity primary key,
  member_id    uuid not null references auth.users (id) on delete cascade,
  feedback_id  uuid unique references ops.feedback (id) on delete set null,  -- null once the feedback is purged or its author deleted
  amount       integer not null check (amount > 0 and amount <= 1000),
  approved_by  uuid not null references auth.users (id),
  approved_at  timestamptz not null default pg_catalog.now(),
  reason       text not null check (char_length(reason) between 3 and 300 and reason !~ '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]')
);
create index recognition_awards_member on sim.recognition_awards (member_id, approved_at);
comment on table sim.recognition_awards is 'Founder-approved feedback recognition (non-redeemable points), one per feedback submission, audited. The points job reads this record, never ops.feedback. Nothing writes it until feedback_recognition is authorized (SP-UX-002 v1.3, 20270126000000).';
alter table sim.recognition_awards enable row level security;
revoke all on table sim.recognition_awards from public, anon, authenticated, service_role;
create trigger recognition_awards_append_only
  before update or delete on sim.recognition_awards
  for each row when (pg_trigger_depth() = 0)
  execute function social.content_history_is_append_only();
