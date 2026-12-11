-- SP-UX-002 v1.3 — Engagement & Experience Update, stream S4 (topics, My Interests, Discover).
-- docs/sp-ux-002/v1.3/04-TECHNICAL-IMPACT.md §1 (Discover row), §3 (topic pages), §4, §6;
-- 07-TRACEABILITY.md AC-2.1, AC-3.5, AC-4.1-3, AC-4.6-3, AC-5-3.
--
-- Invisible while its switches are off (all three are created off by 20270126000000): with them off, every member
-- function here refuses (not_available) or behaves exactly as before, and nothing a member sees or can do changes.
-- Nothing existing is rewritten or dropped.
--
--   1. ux13_three_topics: public.app_set_post_labels (20270117000000) is replaced. While the switch is on, a post
--      may carry up to 3 topics, each active and selectable, from any subjects; the post's subject is the first
--      topic's interest (the primary). Off: exactly as before (up to 2 topics beneath one subject). The label event
--      record accepts 3 topics. Existing posts with 1 or 2 topics stay valid; implied categories are derived from
--      the taxonomy, never stored.
--   2. ux13_my_interests: public.app_my_interests and public.app_set_my_interests read and write only the caller's
--      own rows of social.member_interest_nodes (20270126000000) and the "Suggested posts on Home" preference
--      (social.member_interest_settings, new, read by the Home suggestions of stream S5). A topic adds its interest
--      for discovery (derived, not stored), never the reverse; an interest is "All of" it. A high-sensitivity pick
--      needs consent, stored as consented_at, asked once per area. Rate limited like the focus settings. While on,
--      every save also keeps social.member_topics in step by legacy slug for the legacy readers (dual write).
--      Switching ux13_my_interests on (by any path) reruns the additive legacy copy once, through the trigger
--      ops.feature_switches_my_interests_copy (founder runbook: update ops.feature_switches set enabled = true,
--      updated_by = '<founder>' where feature = 'ux13_my_interests'; the copy runs in the same transaction).
--   3. ux13_discover: public.app_topic_catalog (the interests and their topics, with synonyms, for Discover, topic
--      pages, search and My Interests), public.app_topic_posts (a topic's or an interest's posts, read by topic id
--      from the creator labels, visible posts only, the visibility of app_post_topics), public.app_popular_posts
--      (Popular Posts and its See All, by unique viewers over 7 days) and public.app_search_all (one search across
--      creators, topics with their synonyms, and posts). Nothing about a search is stored. A partial index on the
--      creator labels by node serves the topic pages. Popular Posts is approved by the frozen v1.3 baseline
--      (07-TRACEABILITY AC-3.5-1, "Popular on Splitpost"): at most 2 posts per creator, never sample, official or
--      managed accounts. A topic page's first page records one server-side event, topic_page_viewed, through the one
--      writer ops.topic_page_record (analytics.record) (04-TECHNICAL-IMPACT §8 "topic page and tag taps, server-side via the topic read";
--      AC-10-1); the topic id is recorded only for standard-sensitivity topics. The app passes p_via 'tag' when the
--      page was opened from a post's tag, so tag taps and topic taps are told apart (props via: tag or topic; AC-10-2).
--   4. social.is_new_creator(uuid): the new-creator cohort rule of analytics.home_measure (S1 part 2): the account
--      is under 14 days old, or the creator has 3 or fewer live posts in the last 30 days. Server only (S5 reads it
--      too; keep the name and signature). public.app_discover_creators: Creators to Discover and its See All, the
--      People cards of app_discover_people_cards with is_new_creator, optionally new or established only.
--
-- Privacy: interests stay private (only the member's own rows, never on a profile, never for ads); a sensitive pick
-- is used only with consent. Topic pages read only creator topic and subject labels of visible posts.

-- ---------------------------------------------------------------------------
-- 1. Three topics, across categories

alter table intel.creator_label_events drop constraint creator_label_events_topics_check;
alter table intel.creator_label_events add constraint creator_label_events_topics_check
  check (pg_catalog.cardinality(topics) <= 3 and pg_catalog.array_position(topics, null) is null);

create or replace function public.app_set_post_labels(p_post uuid, p_subject text, p_topics text[], p_purpose text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version bigint;
  v_release text;
  v_post social.posts%rowtype;
  v_subject text := nullif(pg_catalog.btrim(coalesce(p_subject, '')), '');
  v_purpose text := nullif(pg_catalog.btrim(coalesce(p_purpose, '')), '');
  v_topics text[];
  v_slug text;
  v_hash text;
  v_new jsonb;
  -- SP-UX-002 v1.3 (20270126300000): up to 3 topics from any subjects while ux13_three_topics is on.
  v_three boolean := ops.feature_on('ux13_three_topics');
  t text;
  i integer := 0;
begin
  if not ops.feature_on('creator_profiles') then
    raise exception 'post_labels_unavailable' using errcode = 'P0001';
  end if;
  v_version := taxonomy.active_version();
  if v_version is null then
    raise exception 'post_labels_unavailable' using errcode = 'P0001';
  end if;
  select x.release into v_release from taxonomy.versions x where x.id = v_version;
  -- The author in good standing, never the official account (its posts are the founder's announcements).
  if ops.member_standing(v_uid) is not null or social.is_official(v_uid) then
    raise exception 'post_labels_not_allowed' using errcode = 'P0001';
  end if;
  select * into v_post from social.posts s
  where s.id = p_post and s.author_id = v_uid and s.deleted_at is null and s.hidden_at is null
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  -- In the order chosen (the first is the primary topic), each once.
  v_topics := array(select d.t from (select distinct on (pg_catalog.btrim(u.x)) pg_catalog.btrim(u.x) as t, u.o
                                     from unnest(coalesce(p_topics, '{}'::text[])) with ordinality as u (x, o)
                                     where pg_catalog.btrim(coalesce(u.x, '')) <> '' order by pg_catalog.btrim(u.x), u.o) d
                    order by d.o);
  if v_three then
    if pg_catalog.cardinality(v_topics) > 3 then
      raise exception 'too_many_post_topics' using errcode = 'P0001', detail = 'Choose up to 3 topics.';
    end if;
  else
  if pg_catalog.cardinality(v_topics) > 2 then
    raise exception 'too_many_post_topics' using errcode = 'P0001';
  end if;
  end if;
  -- Topics: active, never commercial, under a selectable subject. Switch off: all beneath one subject (the one
  -- given, or the first topic's). Switch on: from any subjects; the subject is the first topic's interest.
  foreach t in array v_topics loop
    if not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = t and n.kind = 'topic' and n.status = 'active'
                   and taxonomy.selectable_subject(v_version, n.parent_id) and coalesce(n.attributes ->> 'commercial', 'false') = 'false') then
      raise exception 'invalid_label' using errcode = 'P0001';
    end if;
    if v_subject is null then
      v_subject := (select n.parent_id from taxonomy.nodes n where n.version_id = v_version and n.id = t);
    end if;
    if not v_three and (select n.parent_id from taxonomy.nodes n where n.version_id = v_version and n.id = t) is distinct from v_subject then
      raise exception 'topic_not_in_subject' using errcode = 'P0001';
    end if;
  end loop;
  if v_three and pg_catalog.cardinality(v_topics) > 0
     and (select n.parent_id from taxonomy.nodes n where n.version_id = v_version and n.id = v_topics[1]) is distinct from v_subject then
    raise exception 'topic_not_in_subject' using errcode = 'P0001', detail = 'The post''s subject is its first topic''s.';
  end if;
  if v_subject is not null and not taxonomy.selectable_subject(v_version, v_subject) then
    raise exception 'invalid_label' using errcode = 'P0001';
  end if;
  if v_purpose is not null and not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = v_purpose
                                           and n.kind = 'purpose' and n.status = 'active') then
    raise exception 'invalid_label' using errcode = 'P0001';
  end if;
  -- The founder's correction stands: a creator label the founder rejected or removed is never added again.
  if exists (select 1 from intel.post_labels x
             where x.post_id = p_post and x.source = 'creator' and x.review_state in ('rejected', 'removed')
               and ((x.facet = 'interest' and x.node_id = v_subject) or (x.facet = 'topic' and x.node_id = any (v_topics))
                    or (x.facet = 'purpose' and x.node_id = v_purpose))) then
    raise exception 'label_rejected' using errcode = 'P0001';
  end if;
  -- One subject per post: a subject must agree with the post's legacy topic, if it has one. posts.topic is never
  -- written here (only app_set_post_topic and an edit, which keeps its history, set it).
  if v_subject is not null then
    v_slug := (select n.legacy_slug from taxonomy.nodes n where n.version_id = v_version and n.id = v_subject);
    if v_post.topic is not null and v_post.topic is distinct from v_slug then
      raise exception 'subject_mismatch' using errcode = 'P0001', detail = 'Change the post''s topic by editing it first.';
    end if;
  end if;

  v_new := pg_catalog.jsonb_build_object('subject', v_subject, 'topics', pg_catalog.to_jsonb(v_topics), 'purpose', v_purpose);
  if v_new = intel.creator_labels_json(p_post) then
    return v_new;  -- nothing changed: nothing is recorded
  end if;

  -- One author at a time; at most 30 changes an hour, and 10 a day on one post.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('intel.creator_labels:' || v_uid::text, 0));
  if (select count(*) from intel.creator_label_events e where e.author_id = v_uid and e.occurred_at > pg_catalog.now() - interval '1 hour') >= 30
     or (select count(*) from intel.creator_label_events e where e.post_id = p_post and e.occurred_at > pg_catalog.now() - interval '1 day') >= 10 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  -- Only the labels the author set directly are replaced; a founder-confirmed label stays as it is.
  delete from intel.post_labels x where x.post_id = p_post and x.source = 'creator' and x.review_state = 'accepted';
  v_hash := intel.content_hash(intel.classifier_input(p_post));
  if v_subject is not null then
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
    values (p_post, v_hash, 'interest', v_subject, 'primary', 'explicit', 'creator', 'accepted', v_release)
    on conflict (post_id, content_hash, facet, node_id, source) do nothing;
  end if;
  foreach t in array v_topics loop
    i := i + 1;
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
    values (p_post, v_hash, 'topic', t, case when i = 1 then 'primary' else 'secondary' end, 'explicit', 'creator', 'accepted', v_release)
    on conflict (post_id, content_hash, facet, node_id, source) do nothing;
  end loop;
  if v_purpose is not null then
    insert into intel.post_labels (post_id, content_hash, facet, node_id, role, evidence, source, review_state, taxonomy_version)
    values (p_post, v_hash, 'purpose', v_purpose, 'primary', 'explicit', 'creator', 'accepted', v_release)
    on conflict (post_id, content_hash, facet, node_id, source) do nothing;
  end if;
  insert into intel.creator_label_events (post_id, author_id, subject, topics, purpose, taxonomy_version)
  values (p_post, v_uid, v_subject, v_topics, v_purpose, v_release);
  return intel.creator_labels_json(p_post);
end;
$$;
comment on function public.app_set_post_labels(uuid, text, text[], text) is 'SP-MVP-EXT-001 Wave 2 (20270117000000): the author describes their own live, visible post with the active taxonomy: a subject (any of the 22), up to 2 specific topics beneath it and 1 purpose, all optional (none clears them). SP-UX-002 v1.3 (20270126300000): while ux13_three_topics is on, up to 3 topics, each active and selectable, from any subjects; the subject is the first topic''s interest (the primary). Accepted directly as creator labels (no founder review, no AI); a label the founder rejected is never added back; a subject must agree with the post''s legacy topic, which this never writes (app_set_post_topic and edits do). Good standing only, never the official account; rate limited; every change recorded (ids only). Refused while creator_profiles is off or no taxonomy is active. Never read by loyalty, points, rewards or ads.';
revoke all on function public.app_set_post_labels(uuid, text, text[], text) from public, anon;
grant execute on function public.app_set_post_labels(uuid, text, text[], text) to authenticated;

-- Topic pages read posts by topic id: the creator labels by node (04-TECHNICAL-IMPACT §3, "add one if missing").
create index post_labels_creator_node on intel.post_labels (node_id, post_id)
  where source = 'creator' and review_state in ('accepted', 'confirmed');

-- ---------------------------------------------------------------------------
-- 2. My Interests

create table social.member_interest_settings (
  member_id       uuid primary key references public.profiles (id) on delete cascade,
  suggestions_on  boolean not null default true,
  updated_at      timestamptz not null default pg_catalog.now()
);
comment on table social.member_interest_settings is 'A member''s own My Interests preferences: whether Home may show labelled suggested posts from their interests (no row: on). Private to the member; written only by public.app_set_my_interests, read by the Home suggestions (SP-UX-002 v1.3, 20270126300000).';
alter table social.member_interest_settings enable row level security;
revoke all on table social.member_interest_settings from public, anon, authenticated, service_role;

-- The setter shares the hourly limit log of the focus settings (social.content_rate_check) under its own name.
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'social.content_actions'::regclass and c.conname = 'content_actions_action_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('save' = any (v_list)) then
    raise exception 'the content action names could not be read';
  end if;
  if not ('interests_setting' = any (v_list)) then
    v_list := v_list || 'interests_setting'::text;
  end if;
  alter table social.content_actions drop constraint content_actions_action_check;
  execute pg_catalog.format('alter table social.content_actions add constraint content_actions_action_check check (action in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

-- The member's own interests, with consent, and the suggestions preference. Only while ux13_my_interests is on.
create function public.app_my_interests()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint;
begin
  if not ops.feature_on('ux13_my_interests') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  v_ver := taxonomy.active_version();
  return pg_catalog.jsonb_build_object(
    'available', v_ver is not null,
    -- A retired pick (one that can no longer be chosen, such as a deprecated topic) is kept and read back, marked
    -- retired, with its label, its interest and the topics that replace it (merged_into or split_into, those that
    -- can be chosen), so My Interests can show it until the member removes or replaces it.
    'nodes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', m.node_id, 'consented', m.consented_at is not null)
                                                   || case when r.retired then pg_catalog.jsonb_build_object(
                                                        'retired', true, 'label', coalesce(n.member_label, n.label),
                                                        'interest', case when n.kind = 'interest' then n.id else n.parent_id end,
                                                        'replaced_by', coalesce((
                                                          select pg_catalog.jsonb_agg(rn.id order by o.ord)
                                                          from unnest(array[n.merged_into] || coalesce(array(
                                                                 select pg_catalog.jsonb_array_elements_text(
                                                                          case when pg_catalog.jsonb_typeof(n.attributes -> 'split_into') = 'array'
                                                                               then n.attributes -> 'split_into' else '[]'::jsonb end)), '{}'))
                                                               with ordinality o(rid, ord)
                                                          join taxonomy.nodes rn on rn.version_id = v_ver and rn.id = o.rid and rn.id <> n.id
                                                          where (rn.kind = 'interest' and taxonomy.selectable_subject(v_ver, rn.id))
                                                             or (rn.kind = 'topic' and rn.status = 'active' and taxonomy.selectable_subject(v_ver, rn.parent_id)
                                                                 and coalesce(rn.attributes ->> 'commercial', 'false') = 'false')), '[]'::jsonb))
                                                      else '{}'::jsonb end
                                                   order by m.created_at, m.node_id)
                       from social.member_interest_nodes m
                       join taxonomy.nodes n on n.version_id = v_ver and n.id = m.node_id and n.kind in ('interest', 'topic')
                       cross join lateral (select not ((n.kind = 'interest' and taxonomy.selectable_subject(v_ver, n.id))
                                                       or (n.kind = 'topic' and n.status = 'active' and taxonomy.selectable_subject(v_ver, n.parent_id)
                                                           and coalesce(n.attributes ->> 'commercial', 'false') = 'false')) as retired) r
                       where m.member_id = v_uid), '[]'::jsonb),
    'suggestions_on', coalesce((select s.suggestions_on from social.member_interest_settings s where s.member_id = v_uid), true));
end;
$$;
comment on function public.app_my_interests() is 'SP-UX-002 v1.3 (20270126300000): the signed-in member''s own interests (interest or topic ids of the active taxonomy, oldest first, each with whether consent was given; one that can no longer be chosen, such as a deprecated topic, is marked retired with its label, its interest and its replacements that can be chosen) and whether Home may suggest posts from them (default on). Only while ux13_my_interests is on (not_available otherwise). Never anyone else''s.';
revoke all on function public.app_my_interests() from public, anon;
grant execute on function public.app_my_interests() to authenticated;

-- Saves the member's whole selection (and, optionally, the suggestions preference).
create function public.app_set_my_interests(p_nodes text[], p_consent boolean default false, p_suggestions_on boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint;
  v_nodes text[];
  v_before text[];
  v_new_high text[];
  v_areas text[];
  v_ok_areas text[];
  v_slugs text[];
  v_changed boolean;
begin
  if not ops.feature_on('ux13_my_interests') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  v_ver := taxonomy.active_version();
  if v_ver is null then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select coalesce(pg_catalog.array_agg(distinct pg_catalog.btrim(x)), '{}') into v_nodes
  from unnest(coalesce(p_nodes, '{}'::text[])) x where pg_catalog.btrim(coalesce(x, '')) <> '';
  if pg_catalog.cardinality(v_nodes) > 100 then
    raise exception 'too_many_interests' using errcode = 'P0001', detail = 'Choose up to 100 interests.';
  end if;
  select coalesce(pg_catalog.array_agg(m.node_id order by m.node_id), '{}') into v_before
  from social.member_interest_nodes m where m.member_id = v_uid;
  -- Each one an interest that can be chosen (active or proposed, never commercial), or an active topic beneath one,
  -- or one the member already holds: a retired (deprecated) pick is kept until the member removes or replaces it,
  -- but can never be chosen anew (founder decision, 10 December 2026).
  if exists (select 1 from unnest(v_nodes) x
             where x <> all (v_before)
               and not exists (select 1 from taxonomy.nodes n
                               where n.version_id = v_ver and n.id = x
                                 and ((n.kind = 'interest' and taxonomy.selectable_subject(v_ver, n.id))
                                      or (n.kind = 'topic' and n.status = 'active' and taxonomy.selectable_subject(v_ver, n.parent_id)
                                          and coalesce(n.attributes ->> 'commercial', 'false') = 'false')))) then
    raise exception 'invalid_interest' using errcode = 'P0001', detail = 'Choose interests from the list.';
  end if;
  -- A held pick the active version does not have (a newer version's topic while an older version is active again)
  -- cannot be shown, so it cannot be removed deliberately: it is kept.
  v_nodes := v_nodes || array(select b from unnest(v_before) b
                              where b <> all (v_nodes)
                                and not exists (select 1 from taxonomy.nodes n where n.version_id = v_ver and n.id = b and n.kind in ('interest', 'topic')));
  -- "All of" an interest already includes its topics: only the interest is kept. A retired topic held together with
  -- its interest, both from before this save, is kept (only choosing "All of" anew replaces it).
  v_nodes := array(select x from unnest(v_nodes) x
                   where not exists (select 1 from taxonomy.nodes n where n.version_id = v_ver and n.id = x and n.kind = 'topic'
                                     and n.parent_id = any (v_nodes)
                                     and not (x = any (v_before) and n.parent_id = any (v_before) and n.status <> 'active'))
                   order by x);

  -- A sensitive (high) pick needs consent, asked once per area (its interest): a new pick in an area without consent
  -- is refused unless p_consent is given. Without consent nothing in that area is used.
  select coalesce(pg_catalog.array_agg(distinct case when mn.kind = 'interest' then mn.id else mn.parent_id end), '{}') into v_ok_areas
  from social.member_interest_nodes m
  join taxonomy.nodes mn on mn.version_id = v_ver and mn.id = m.node_id
  where m.member_id = v_uid and m.consented_at is not null;
  select coalesce(pg_catalog.array_agg(x.id), '{}'), coalesce(pg_catalog.array_agg(distinct x.area), '{}') into v_new_high, v_areas
  from (select n.id, case when n.kind = 'interest' then n.id else n.parent_id end as area
        from unnest(v_nodes) y
        join taxonomy.nodes n on n.version_id = v_ver and n.id = y
        left join taxonomy.nodes par on par.version_id = v_ver and par.id = n.parent_id
        where (n.sensitivity = 'high' or coalesce(par.sensitivity, '') = 'high')
          and y <> all (v_before)) x
  where x.area <> all (v_ok_areas);
  if pg_catalog.cardinality(v_new_high) > 0 and not coalesce(p_consent, false) then
    raise exception 'consent_required' using errcode = 'P0001', detail = pg_catalog.array_to_string(v_areas, ',');
  end if;
  v_ok_areas := v_ok_areas || v_areas;

  v_changed := v_nodes is distinct from v_before
               or pg_catalog.cardinality(v_areas) > 0
               or (p_suggestions_on is not null
                   and p_suggestions_on is distinct from coalesce((select s.suggestions_on from social.member_interest_settings s
                                                                   where s.member_id = v_uid), true));
  if not v_changed then
    return public.app_my_interests();
  end if;
  -- At most 60 changes an hour, shared log with the other settings.
  perform social.content_rate_check(v_uid, array['interests_setting'], 60);
  insert into social.content_actions (member_id, action) values (v_uid, 'interests_setting');

  delete from social.member_interest_nodes m where m.member_id = v_uid and m.node_id <> all (v_nodes);
  -- A sensitive pick in an area with consent carries it (consented_at); any other pick carries none.
  insert into social.member_interest_nodes as m (member_id, node_id, consented_at, source)
  select v_uid, n.id,
         case when (n.sensitivity = 'high' or coalesce(par.sensitivity, '') = 'high')
                   and (case when n.kind = 'interest' then n.id else n.parent_id end) = any (v_ok_areas)
              then pg_catalog.now() end,
         'member'
  from unnest(v_nodes) y
  join taxonomy.nodes n on n.version_id = v_ver and n.id = y
  left join taxonomy.nodes par on par.version_id = v_ver and par.id = n.parent_id
  on conflict (member_id, node_id) do nothing;
  -- Consent given now covers every sensitive pick already in the areas it was asked for (a legacy copy there included).
  if pg_catalog.cardinality(v_areas) > 0 then
    update social.member_interest_nodes m set consented_at = pg_catalog.now()
    from taxonomy.nodes n
    left join taxonomy.nodes par on par.version_id = n.version_id and par.id = n.parent_id
    where m.member_id = v_uid and m.consented_at is null
      and n.version_id = v_ver and n.id = m.node_id
      and (n.sensitivity = 'high' or coalesce(par.sensitivity, '') = 'high')
      and (case when n.kind = 'interest' then n.id else n.parent_id end) = any (v_areas);
  end if;
  if p_suggestions_on is not null then
    insert into social.member_interest_settings as s (member_id, suggestions_on)
    values (v_uid, p_suggestions_on)
    on conflict (member_id) do update set suggestions_on = excluded.suggestions_on, updated_at = pg_catalog.now();
  end if;

  -- Dual write (until every reader has moved): the legacy interests follow, by legacy slug, the interests chosen
  -- directly or through one of their topics (a kept pick the active version does not have: by the newest stored
  -- version that has it).
  select coalesce(pg_catalog.array_agg(distinct i.legacy_slug), '{}') into v_slugs
  from unnest(v_nodes) y
  cross join lateral (select n.version_id, n.kind, n.id, n.parent_id from taxonomy.nodes n
                      where n.id = y and n.kind in ('interest', 'topic')
                      order by (n.version_id = v_ver) desc, n.version_id desc limit 1) n
  join taxonomy.nodes i on i.version_id = n.version_id and i.kind = 'interest' and i.id = (case when n.kind = 'interest' then n.id else n.parent_id end)
  join social.topics t on t.slug = i.legacy_slug and t.active;
  delete from social.member_topics m where m.user_id = v_uid and m.topic <> all (v_slugs);
  insert into social.member_topics (user_id, topic)
  select v_uid, x from unnest(v_slugs) x
  on conflict do nothing;

  return public.app_my_interests();
end;
$$;
comment on function public.app_set_my_interests(text[], boolean, boolean) is 'SP-UX-002 v1.3 (20270126300000): saves the signed-in member''s whole My Interests selection: interests ("All of") and topics of the active taxonomy, at most 100 (an interest replaces its own topics); a retired pick (such as a deprecated topic) is accepted only if the member already holds it, and is removed only when a save leaves it out; a held pick the active version does not have is always kept; a topic adds its interest for discovery without storing it. A new high-sensitivity pick in an area without consent is refused (consent_required, the areas in the detail) unless p_consent: consent is stored as consented_at for that area. p_suggestions_on sets whether Home may suggest posts (null keeps it). Rate limited (60 an hour); a save that changes nothing is not counted. Keeps social.member_topics in step by legacy slug for the legacy readers. Only while ux13_my_interests is on; only the caller''s own rows.';
revoke all on function public.app_set_my_interests(text[], boolean, boolean) from public, anon;
grant execute on function public.app_set_my_interests(text[], boolean, boolean) to authenticated;

-- Switching My Interests on reruns the additive legacy copy once, whatever path switches it on.
create function ops.my_interests_on_switch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform social.member_interests_copy_legacy(taxonomy.active_version());
  return null;
end;
$$;
comment on function ops.my_interests_on_switch() is 'SP-UX-002 v1.3 (20270126300000): when ux13_my_interests is switched on, copies the legacy interests into member interests (social.member_interests_copy_legacy, additive and idempotent), in the same transaction. Founder runbook: update ops.feature_switches set enabled = true, updated_by = ''<founder>'' where feature = ''ux13_my_interests''; the copy runs in that transaction (nothing else to run). Server only.';
revoke all on function ops.my_interests_on_switch() from public, anon, authenticated, service_role;
create trigger feature_switches_my_interests_copy
  after update of enabled on ops.feature_switches
  for each row when (new.feature = 'ux13_my_interests' and new.enabled and not old.enabled)
  execute function ops.my_interests_on_switch();

-- ---------------------------------------------------------------------------
-- 3. Discover: the topic catalog, topic pages, Popular Posts, one search

-- The interests (categories) and their topics (subcategories) members can explore and choose, in display order.
create function public.app_topic_catalog()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint;
begin
  if not (ops.feature_on('ux13_discover') or ops.feature_on('ux13_my_interests')) then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  v_ver := taxonomy.active_version();
  if v_ver is null then
    return pg_catalog.jsonb_build_object('available', false, 'release', null, 'interests', '[]'::jsonb);
  end if;
  return pg_catalog.jsonb_build_object(
    'available', true,
    'release', (select v.release from taxonomy.versions v where v.id = v_ver),
    'interests', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', i.id, 'label', coalesce(i.member_label, i.label), 'description', i.description,
               'sensitivity', i.sensitivity, 'legacy_slug', i.legacy_slug, 'synonyms', pg_catalog.to_jsonb(i.synonyms),
               'topics', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                            'id', t.id, 'label', coalesce(t.member_label, t.label), 'sensitivity', t.sensitivity,
                                            'synonyms', pg_catalog.to_jsonb(t.synonyms)) order by t.sort_order, t.id)
                                   from taxonomy.nodes t
                                   where t.version_id = v_ver and t.parent_id = i.id and t.kind = 'topic' and t.status = 'active'
                                     and coalesce(t.attributes ->> 'commercial', 'false') = 'false'), '[]'::jsonb))
             order by i.sort_order, i.id)
      from taxonomy.nodes i
      where i.version_id = v_ver and i.kind = 'interest' and taxonomy.selectable_subject(v_ver, i.id)), '[]'::jsonb));
end;
$$;
comment on function public.app_topic_catalog() is 'SP-UX-002 v1.3 (20270126300000): the interests of the active taxonomy that can be chosen, each with its active topics, member labels, sensitivity and synonyms, in display order. Reference data, no member data. While ux13_discover or ux13_my_interests is on (not_available otherwise).';
revoke all on function public.app_topic_catalog() from public, anon;
grant execute on function public.app_topic_catalog() to authenticated;

-- A topic page: the visible posts carrying a topic, or, for an interest, its subject or any of its topics (and its
-- legacy topic), newest first, in pages.
-- The one writer of topic page views (04-TECHNICAL-IMPACT §8, AC-10-1): an analytics event through analytics.record,
-- the topic id only for a standard topic (AC-4.6-4), and whether the page was opened from a post's tag (a tag tap)
-- or from anywhere else (a topic tap) (AC-10-2). Server only; called by app_topic_posts.
create function ops.topic_page_record(p_member uuid, p_node text, p_kind text, p_sensitive boolean, p_via text)
returns void
language sql
security definer
set search_path = ''
as $$
  select analytics.record('topic_page_viewed', p_member, null, null,
    case when coalesce(p_sensitive, true) then pg_catalog.jsonb_build_object('kind', p_kind)
         else pg_catalog.jsonb_build_object('kind', p_kind, 'node', p_node) end
    || pg_catalog.jsonb_build_object('via', case when p_via = 'tag' then 'tag' else 'topic' end));
$$;
comment on function ops.topic_page_record(uuid, text, text, boolean, text) is 'SP-UX-002 v1.3 (20270126300000): records one topic_page_viewed event (analytics.record) for a topic page opened; the topic id only for a standard-sensitivity topic; via tag (opened from a post''s tag) or topic (anywhere else). Server only; called by app_topic_posts.';
revoke all on function ops.topic_page_record(uuid, text, text, boolean, text) from public, anon, authenticated, service_role;

create function public.app_topic_posts(p_node text, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20,
                                       p_via text default null)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint;
  v_kind text;
  v_slug text;
  v_sensitive boolean;
  v_nodes text[];
begin
  if not ops.feature_on('ux13_discover') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  v_ver := taxonomy.active_version();
  if v_ver is null then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  -- A deprecated topic keeps its posts (tx-0.3): any interest or topic of the active version has a page.
  select n.kind, n.legacy_slug,
         n.sensitivity <> 'standard' or coalesce((select par.sensitivity from taxonomy.nodes par where par.version_id = v_ver and par.id = n.parent_id), 'standard') <> 'standard'
    into v_kind, v_slug, v_sensitive
  from taxonomy.nodes n where n.version_id = v_ver and n.id = p_node and n.kind in ('interest', 'topic');
  if v_kind is null then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  -- Topic page views (04-TECHNICAL-IMPACT §8, AC-10-1): one server-side event per page opened (its first page),
  -- the topic id only for standard topics (AC-4.6-4: sensitive topics stay out of analytics), and whether it was
  -- opened from a post's tag (p_via 'tag') or from anywhere else (AC-10-2).
  if p_before_at is null then
    perform ops.topic_page_record(v_uid, p_node, v_kind, v_sensitive, p_via);
  end if;
  v_nodes := array[p_node] || case when v_kind = 'interest'
                                   then array(select t.id from taxonomy.nodes t where t.version_id = v_ver and t.parent_id = p_node and t.kind = 'topic')
                                   else '{}'::text[] end;
  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         s.author_id = v_uid,
         social.post_media_json(s.id),
         s.topic, lt.label
  from social.posts s
  -- What the caller may see: the rules of app_post_topics (a live post by a visible member: no block either way).
  join social.visible_members p on p.id = s.author_id
  left join social.topics lt on lt.slug = s.topic
  where s.deleted_at is null and s.hidden_at is null
    and (s.id in (select x.post_id from intel.post_labels x
                  where x.node_id = any (v_nodes) and x.source = 'creator' and x.facet in ('topic', 'interest')
                    and x.review_state in ('accepted', 'confirmed'))
         or (v_kind = 'interest' and v_slug is not null and s.topic = v_slug))
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    and (p_before_at is null or s.created_at < p_before_at
         or (s.created_at = p_before_at and p_before_id is not null and s.id < p_before_id))
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.app_topic_posts(text, timestamptz, uuid, integer, text) is 'SP-UX-002 v1.3 (20270126300000): a topic page''s posts, newest first, in pages of up to 50: live posts by visible members (no block either way, never hidden, deleted or muted) whose creator chose the topic, or, for an interest, the interest as subject, one of its topics, or its legacy topic. Reads only accepted or confirmed creator topic and subject labels. The first page records topic_page_viewed (ops.topic_page_record; the topic id only for standard topics; p_via ''tag'' when opened from a post''s tag, otherwise a topic tap). Only while ux13_discover is on; unknown_topic for an id that is not an interest or topic of the active taxonomy.';
revoke all on function public.app_topic_posts(text, timestamptz, uuid, integer, text) from public, anon;
grant execute on function public.app_topic_posts(text, timestamptz, uuid, integer, text) to authenticated;

-- Popular Posts: the most viewed posts of the last 7 days (unique viewers), optionally of one kind.
create function public.app_popular_posts(p_kind text default null, p_limit integer default 20)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('ux13_discover') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_kind is not null and p_kind not in ('photo', 'video', 'text') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- Approved by the frozen v1.3 baseline: 07-TRACEABILITY AC-3.5-1 (Popular Posts, "Popular on Splitpost").
  return query
  with candidates as (
    select s.id, s.created_at, s.author_id,
           (select count(*) from social.post_views v where v.post_id = s.id) as viewers
    from social.posts s
    where s.deleted_at is null and s.hidden_at is null
      and s.created_at > pg_catalog.now() - interval '7 days'
      and s.author_id <> v_uid
      and (p_kind is null or (p_kind = 'text' and s.media_kind is null) or s.media_kind = p_kind)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
      -- Never the official account, a sample creator or any other managed account.
      and not social.is_official(s.author_id)
      and not exists (select 1 from ops.managed_accounts ma where ma.user_id = s.author_id)
  ),
  recent as (
    -- At most 2 posts per creator.
    select c.id, c.created_at, c.viewers
    from (select c0.*, pg_catalog.row_number() over (partition by c0.author_id order by c0.viewers desc, c0.created_at desc, c0.id desc) as n
          from candidates c0) c
    where c.n <= 2
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
         false,
         social.post_media_json(s.id),
         s.topic, lt.label
  from recent r
  join social.posts s on s.id = r.id
  join social.visible_members p on p.id = s.author_id
  left join social.topics lt on lt.slug = s.topic
  order by r.viewers desc, r.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.app_popular_posts(text, integer) is 'SP-UX-002 v1.3 (20270126300000): Discover Popular Posts and its See All (approved by 07-TRACEABILITY AC-3.5-1): live posts of the last 7 days by visible members (no block either way, never hidden, deleted, muted or the caller''s own; never the official account, sample creators or other managed accounts), at most 2 per creator, most unique viewers first, optionally photo, video or text only; at most 50. View counts are not returned (the post card shows them under the existing threshold). Only while ux13_discover is on.';
revoke all on function public.app_popular_posts(text, integer) from public, anon;
grant execute on function public.app_popular_posts(text, integer) to authenticated;

-- One search across creators, topics (labels and synonyms) and posts. Nothing about the search is stored.
create function public.app_search_all(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_query text := pg_catalog.btrim(coalesce(p_query, ''));
  v_low text;
  v_ts tsquery;
  v_ver bigint;
begin
  if not ops.feature_on('ux13_discover') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if pg_catalog.char_length(v_query) < 2 or pg_catalog.char_length(v_query) > 100 then
    raise exception 'invalid_query' using errcode = 'P0001';
  end if;
  v_low := pg_catalog.lower(v_query);
  v_ts := pg_catalog.plainto_tsquery('simple'::regconfig, v_query);
  v_ver := taxonomy.active_version();
  return pg_catalog.jsonb_build_object(
    'creators', coalesce((
      select pg_catalog.jsonb_agg(c.j order by c.exact desc, c.name)
      from (select pg_catalog.jsonb_build_object(
                     'id', p.id, 'username', p.username, 'display_name', p.display_name,
                     'followed_by_me', exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = p.id),
                     'in_my_clique', exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = p.id and m.removed_at is null)) as j,
                   (pg_catalog.lower(p.username) = v_low or pg_catalog.lower(p.display_name) = v_low) as exact,
                   pg_catalog.lower(p.display_name) as name
            from social.visible_members p
            where p.id <> v_uid
              and (pg_catalog.strpos(pg_catalog.lower(p.username), v_low) > 0 or pg_catalog.strpos(pg_catalog.lower(p.display_name), v_low) > 0)
            order by 2 desc, 3
            limit 10) c), '[]'::jsonb),
    'topics', coalesce((
      select pg_catalog.jsonb_agg(t.j order by t.rank, t.sort)
      from (select pg_catalog.jsonb_build_object(
                     'id', n.id, 'kind', n.kind, 'label', coalesce(n.member_label, n.label),
                     'interest', coalesce(par.id, n.id), 'interest_label', coalesce(par.member_label, par.label, n.member_label, n.label)) as j,
                   case when pg_catalog.strpos(pg_catalog.lower(coalesce(n.member_label, n.label)), v_low) > 0 then 0 else 1 end as rank,
                   (case when n.kind = 'interest' then 0 else 1 end) * 100000 + coalesce(par.sort_order, n.sort_order) * 1000 + n.sort_order as sort
            from taxonomy.nodes n
            left join taxonomy.nodes par on par.version_id = n.version_id and par.id = n.parent_id
            where v_ver is not null and n.version_id = v_ver
              and ((n.kind = 'interest' and taxonomy.selectable_subject(v_ver, n.id))
                   or (n.kind = 'topic' and n.status = 'active' and taxonomy.selectable_subject(v_ver, n.parent_id)
                       and coalesce(n.attributes ->> 'commercial', 'false') = 'false'))
              and (pg_catalog.strpos(pg_catalog.lower(coalesce(n.member_label, n.label)), v_low) > 0
                   or pg_catalog.strpos(pg_catalog.lower(n.label), v_low) > 0
                   or exists (select 1 from unnest(n.synonyms) y where pg_catalog.strpos(pg_catalog.lower(y), v_low) > 0))
            order by 2, 3
            limit 8) t), '[]'::jsonb),
    'posts', coalesce((
      select pg_catalog.jsonb_agg(r.j order by r.created_at desc, r.id desc)
      from (select s.id, s.created_at,
                   pg_catalog.jsonb_build_object(
                     'id', s.id, 'author_id', s.author_id, 'author_username', p.username, 'author_display_name', p.display_name,
                     'body', s.body, 'created_at', s.created_at,
                     'like_count', (select count(*) from social.likes l where l.post_id = s.id),
                     'comment_count', (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
                     'liked_by_me', exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
                     'author_in_my_clique', exists (select 1 from social.clique_members m where m.fan_id = v_uid and m.creator_id = s.author_id and m.removed_at is null),
                     'is_mine', s.author_id = v_uid,
                     'media', social.post_media_json(s.id),
                     'topic', s.topic, 'topic_label', lt.label) as j
            from social.posts s
            join social.visible_members p on p.id = s.author_id
            left join social.topics lt on lt.slug = s.topic
            where s.deleted_at is null and s.hidden_at is null
              and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
              and ((v_ts::text <> '' and pg_catalog.to_tsvector('simple'::regconfig, s.body) @@ v_ts)
                   or (lt.label is not null and pg_catalog.strpos(pg_catalog.lower(lt.label), v_low) > 0))
            order by s.created_at desc, s.id desc
            limit 20) r), '[]'::jsonb));
end;
$$;
comment on function public.app_search_all(text) is 'SP-UX-002 v1.3 (20270126300000): Discover''s one search (2 to 100 characters): up to 10 creators by name or username (visible members, never the caller), up to 8 interests and topics by label or synonym ("soccer" finds Football (Soccer)), and up to 20 live posts by their words or legacy topic name, newest first (visible members, never hidden, deleted or muted). Never interests or other private data; nothing about the search is stored. Only while ux13_discover is on.';
revoke all on function public.app_search_all(text) from public, anon;
grant execute on function public.app_search_all(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. New creators: the cohort rule of analytics.home_measure, for Discover and Home suggestions (S5)

create function social.is_new_creator(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_user is not null
     and (coalesce((select u.created_at from auth.users u where u.id = p_user) > pg_catalog.now() - interval '14 days', false)
          or (select pg_catalog.count(*) from social.posts q
              where q.author_id = p_user and q.deleted_at is null
                and q.created_at > pg_catalog.now() - interval '30 days') <= 3);
$$;
comment on function social.is_new_creator(uuid) is 'SP-UX-002 v1.3 (20270126300000): whether a creator counts as new: the account is under 14 days old, or they have 3 or fewer live posts in the last 30 days (the cohort rule of analytics.home_measure). Caller''s privileges; not callable by members. Read by Discover (app_discover_creators) and the Home suggestions (S5): keep the name and signature.';
revoke all on function social.is_new_creator(uuid) from public, anon, authenticated;

create function public.app_discover_creators(p_cohort text default null, p_limit integer default 30)
returns table (
  id uuid, username text, display_name text, statement text, statement_source text,
  posting_topics jsonb, reason text, followed_by_me boolean, in_my_clique boolean, is_new_creator boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('ux13_discover') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_cohort is not null and p_cohort not in ('new', 'established') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return query
  select c.id, c.username, c.display_name, c.statement, c.statement_source, c.posting_topics, c.reason,
         c.followed_by_me, c.in_my_clique, x.is_new
  from public.app_discover_people_cards(null, null, 50) c
  cross join lateral (select social.is_new_creator(c.id) as is_new) x
  where v_uid is not null
    and (p_cohort is null or (p_cohort = 'new') = x.is_new)
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_discover_creators(text, integer) is 'SP-UX-002 v1.3 (20270126300000): Creators to Discover and its See All: the People cards of app_discover_people_cards (same people, order, visibility and fields), each with is_new_creator (social.is_new_creator), optionally only new or only established creators (p_cohort new or established). Only while ux13_discover is on.';
revoke all on function public.app_discover_creators(text, integer) from public, anon;
grant execute on function public.app_discover_creators(text, integer) to authenticated;
