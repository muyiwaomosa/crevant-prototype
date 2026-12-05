-- SP-MVP-EXT-001 Wave 2, content taxonomy alignment (founder approval Dec 5,
-- 2026, Step B of docs/sp-ux-002/CONTENT-TAXONOMY-ALIGNMENT.md), with the D4
-- governance flag reconciliation. Held from member Production
-- (supabase/members-held-migrations.txt) until the founder authorizes the
-- Wave 2 release.
--
-- One taxonomy for publishing: a creator may describe their own post with the
-- same tx ids used for registration, creator profiles, classification and
-- Discover. Optional, never required to publish, never assigned for them.
--
--   1. intel.post_labels gains the facet `interest` (a post's subject). Any of
--      the 22 subjects of the active taxonomy can be chosen on its own,
--      including relationships, career, growth, community and stories (tx-0.2
--      lists those five as proposed; the founder approved all 22 for
--      publishing on Dec 5), with no specific topic required.
--   2. intel.creator_label_events: an append-only record of every change a
--      creator makes to their post's labels (ids only, never text), used for
--      the rate limit. Deleted with the post.
--   3. public.app_post_label_options(): the subjects, specific topics and
--      purposes a creator can choose, with suggestions from what the creator
--      declared (creator subjects and purposes, the legacy creator topics).
--      Suggestions order the lists; nothing is preselected or assigned. It
--      reads no label. public.app_post_creator_labels(post): the labels the
--      author gave their own post, to show them back when editing.
--   4. public.app_set_post_labels(post, subject, topics, purpose): the
--      author's own live, visible post only, in good standing, never the
--      official account; ids of the active taxonomy (a subject, up to 2
--      topics beneath it, 1 purpose); accepted directly (source creator,
--      evidence explicit), no founder review. A label the founder rejected
--      (app_founder_classification_decide, the existing correction path) is
--      never added again. It never writes the post: posts.topic (the legacy
--      topic the feed, Discover and ads use) is still set only by
--      app_set_post_topic or an edit, as today; the app sets it first for a
--      subject that has a legacy slug, and a subject that disagrees with the
--      stored topic is refused. Rate limited. No paid AI, no classification
--      switch involved.
--   5. Discover (goal_discover on) reads accepted creator subject and topic
--      labels whatever the classification switches (discover.post_labels,
--      discover.creator_subjects), and For you also considers a post whose
--      only subject is a creator subject (discover.rank,
--      public.app_discover_for_you). AI labels stay gated exactly as before.
--   6. intel.posts_deleted also removes the creator label events of a
--      deleted post.
--   7. D4 (founder, Dec 5): reading-v1, reading-v0's exact values marked
--      approved (provisionally, for the simulated pilot), is put in force;
--      loyalty-eb2-a, loyalty-eb2's exact values marked approved, is added
--      and NOT put in force (that stays the founder's audited step:
--      select ops.set_loyalty_config('loyalty-eb2-a', 'founder', '<reason>');).
--      sim.loyalty_emergency.thresholds_approved is unchanged (not approved).
--   9. Rewards consolidation, part 1 (founder, Dec 5). Every change acts only
--      once the handover is recorded (sim.legacy_content_retired()); applied
--      with the switches off, every function answers exactly as before.
--      F1: sim.connection_score (and so sim.qualifying_score) also counts
--      confirmed Clique loyalty points (sim.loyalty_confirmed_points).
--      Moderation: a hide no longer reverses fans' confirmed points
--      (sim.loyalty_post_hidden, public.app_mod_hide: the author's own legacy
--      points only). Safety: a block-backed removal costs no slot while the
--      block stays, with no count limit; it lapses on unblock; a re-block
--      within the cooldown earns no new exemption; a report-only removal keeps
--      safety_exempt_max (sim.loyalty_safety_exempt, sim.loyalty_block_backed).
--  10. Rewards consolidation, part 2 (founder, Dec 5), gated the same way.
--      Referrals: one 10 CP award per joiner (unique key), decided by the
--      registration link (the referrer's own audience link: own audience,
--      balance and score only; any other: qualified, reward-eligible, pending
--      review); no daily, weekly or monthly cap; verification, review,
--      integrity signals and the emergency pause stay (sim.capture,
--      sim.award_core, sim.referral_award); the founder overview gains the
--      points mix (sim.founder_points_mix). Settlement under the eight rules:
--      Toronto calendar months, cutoff 00:00 Toronto on the 1st kept apart
--      from closed_at, once per award and per month, reversals after
--      settlement corrected next close through sim.allocation_corrections,
--      neither ledger written so the score and balance never drop; 40:20:40
--      and sim.split untouched; nothing paid (sim.close_month_consolidated,
--      sim.settlement_entries/_periods/_reversals,
--      public.app_founder_settlements). Supporter qualification retired
--      prospectively (no new one, allocations released at the close, the
--      founder queue without supporters; creator qualification untouched).
--      app_points_balance gains lifetime, period_eligible,
--      simulated_earnings_cents and supporter_qualification; app_features
--      gains rewards_consolidated. Safeguards are never earning caps:
--      reading-v2 (the arithmetic is in section 10) is read in place of
--      reading-v1 after the handover.
--
-- Privacy: labels describe a post, never a member. Nothing here reads the
-- focus store, member preferences, aspirations or member topics, and no
-- member's data is reachable through a label. Loyalty, points, rewards,
-- settlement and ads never read the label store (check 083). Existing posts,
-- their topics, edit history and ad categories are untouched; nothing is
-- backfilled.

-- ---------------------------------------------------------------------------
-- 1. The subject facet.

alter table intel.post_labels drop constraint post_labels_facet_check;
alter table intel.post_labels add constraint post_labels_facet_check
  check (facet in ('topic', 'purpose', 'problem', 'outcome', 'capability', 'perspective', 'interest'));
comment on column intel.post_labels.facet is 'topic, purpose, problem, outcome, capability, perspective or interest (the post''s subject, set by its creator, 20270117000000). An outcome or capability label is a DIRECT statement about the content (the classifier, or an accepted creator proposal); taxonomy-derived candidates are never stored here (intel.derived_candidates).';

-- ---------------------------------------------------------------------------
-- 2. The creator's label changes (ids only), append-only.

create table intel.creator_label_events (
  id                bigint generated always as identity primary key,
  post_id           uuid not null references social.posts (id) on delete cascade,
  author_id         uuid not null references auth.users (id) on delete cascade,
  subject           text check (subject is null or subject ~ '^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$'),
  topics            text[] not null default '{}' check (pg_catalog.cardinality(topics) <= 2 and pg_catalog.array_position(topics, null) is null),
  purpose           text check (purpose is null or purpose ~ '^[a-z][a-z0-9_]{0,40}(\.[a-z0-9_]{1,40}){0,3}$'),
  taxonomy_version  text not null check (taxonomy_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  occurred_at       timestamptz not null default pg_catalog.now()
);
create index creator_label_events_author on intel.creator_label_events (author_id, occurred_at);
create index creator_label_events_post on intel.creator_label_events (post_id, occurred_at);
comment on table intel.creator_label_events is 'Every change a creator made to their own post''s labels (taxonomy ids only, never text), for the record and the rate limit (20270117000000). Append-only; deleted with the post.';
alter table intel.creator_label_events enable row level security;
revoke all on table intel.creator_label_events from public, anon, authenticated, service_role;
create trigger creator_label_events_append_only
  before update or delete on intel.creator_label_events
  for each row when (pg_trigger_depth() = 0)
  execute function social.content_history_is_append_only();

-- ---------------------------------------------------------------------------
-- 3. What a subject can be: an interest of the active taxonomy, active or
--    proposed (the 22 the founder approved for publishing), never deprecated
--    or commercial. A property of the taxonomy; server use only.

create function taxonomy.selectable_subject(p_version bigint, p_node text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from taxonomy.nodes n
                 where n.version_id = p_version and n.id = p_node and n.kind = 'interest' and n.status in ('active', 'proposed')
                   and coalesce(n.attributes ->> 'commercial', 'false') = 'false'
                   and not (n.attributes ? 'advertising') and not (n.attributes ? 'sponsored'));
$$;
comment on function taxonomy.selectable_subject(bigint, text) is 'Whether a node can be a post''s subject: an interest of the given taxonomy version, active or proposed (all 22 tx-0.2 subjects, founder Dec 5, 2026), never deprecated or commercial (20270117000000). Server use only.';
revoke all on function taxonomy.selectable_subject(bigint, text) from public, anon, authenticated, service_role;

-- A post's creator labels, as the app shows them back.
create function intel.creator_labels_json(p_post uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'subject', (select x.node_id from intel.post_labels x where x.post_id = p_post and x.source = 'creator' and x.facet = 'interest'
                and x.review_state = 'accepted' order by x.id limit 1),
    'topics', coalesce((select pg_catalog.jsonb_agg(x.node_id order by x.role, x.id) from intel.post_labels x
                        where x.post_id = p_post and x.source = 'creator' and x.facet = 'topic' and x.review_state = 'accepted'), '[]'::jsonb),
    'purpose', (select x.node_id from intel.post_labels x where x.post_id = p_post and x.source = 'creator' and x.facet = 'purpose'
                and x.review_state = 'accepted' order by x.id limit 1));
$$;
comment on function intel.creator_labels_json(uuid) is 'The labels a post''s author set directly (source creator, accepted): subject, topics and purpose ids (20270117000000). A founder-confirmed label, or an accepted correction proposal, is the founder''s and is not listed or replaced here. Server use only; callers check the author.';
revoke all on function intel.creator_labels_json(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The choices, with suggestions from what the creator declared.

create function public.app_post_label_options()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version bigint := taxonomy.active_version();
begin
  if v_version is null or not ops.feature_on('creator_profiles') then
    return pg_catalog.jsonb_build_object('available', false, 'release', null, 'subjects', '[]'::jsonb, 'topics', '[]'::jsonb,
                                         'purposes', '[]'::jsonb, 'suggested', pg_catalog.jsonb_build_object('subjects', '[]'::jsonb,
                                         'topics', '[]'::jsonb, 'purposes', '[]'::jsonb));
  end if;
  return pg_catalog.jsonb_build_object(
    'available', true,
    'release', (select v.release from taxonomy.versions v where v.id = v_version),
    'subjects', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', n.id, 'label', n.label,
                                   'legacy_slug', n.legacy_slug, 'sensitivity', n.sensitivity) order by n.sort_order, n.id)
                          from taxonomy.nodes n
                          where n.version_id = v_version and n.kind = 'interest' and taxonomy.selectable_subject(v_version, n.id)), '[]'::jsonb),
    'topics', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', n.id, 'label', n.label, 'subject', n.parent_id,
                                 'sensitivity', n.sensitivity) order by n.parent_id, n.sort_order, n.id)
                        from taxonomy.nodes n
                        where n.version_id = v_version and n.kind = 'topic' and n.status = 'active'
                          and taxonomy.selectable_subject(v_version, n.parent_id)
                          and coalesce(n.attributes ->> 'commercial', 'false') = 'false'), '[]'::jsonb),
    'purposes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', n.id, 'label', n.label, 'description', n.description)
                                   order by n.sort_order, n.id)
                          from taxonomy.nodes n
                          where n.version_id = v_version and n.kind = 'purpose' and n.status = 'active'), '[]'::jsonb),
    -- The creator's own declarations order the lists. Nothing is preselected.
    'suggested', pg_catalog.jsonb_build_object(
      'subjects', coalesce((select pg_catalog.jsonb_agg(distinct s.id) from (
          select cs.node_id as id from social.creator_subjects cs where cs.user_id = v_uid and cs.kind = 'interest'
          union select n.parent_id from social.creator_subjects cs
                join taxonomy.nodes n on n.version_id = v_version and n.id = cs.node_id and n.kind = 'topic'
                where cs.user_id = v_uid
          union select n.id from social.creator_topics ct
                join taxonomy.nodes n on n.version_id = v_version and n.legacy_slug = ct.topic and n.kind = 'interest'
                where ct.user_id = v_uid) s
        where taxonomy.selectable_subject(v_version, s.id)), '[]'::jsonb),
      'topics', coalesce((select pg_catalog.jsonb_agg(cs.node_id order by cs.node_id) from social.creator_subjects cs
                          join taxonomy.nodes n on n.version_id = v_version and n.id = cs.node_id and n.kind = 'topic' and n.status = 'active'
                          where cs.user_id = v_uid), '[]'::jsonb),
      'purposes', coalesce((select pg_catalog.jsonb_agg(distinct p.id) from (
          select cp.purpose_id as id from social.creator_purposes cp where cp.user_id = v_uid
          union select pg_catalog.jsonb_array_elements_text(case when pg_catalog.jsonb_typeof(n.attributes -> 'purposes') = 'array'
                                                                 then n.attributes -> 'purposes' else '[]'::jsonb end)
                from social.creator_purposes cp
                join taxonomy.nodes n on n.version_id = v_version and n.id = cp.purpose_id and n.kind = 'sharing_intent'
                where cp.user_id = v_uid) p
        join taxonomy.nodes n on n.version_id = v_version and n.id = p.id and n.kind = 'purpose' and n.status = 'active'), '[]'::jsonb)));
end;
$$;
comment on function public.app_post_label_options() is 'SP-MVP-EXT-001 Wave 2 (20270117000000): the subjects (all 22), specific topics and purposes a creator can give their post, from the active taxonomy, with suggestions from the creator''s own declarations (they order the lists; nothing is preselected or assigned). available false while no taxonomy is active or creator_profiles is off. Reference data and the member''s own declarations only; reads no label and no member focus.';
revoke all on function public.app_post_label_options() from public, anon;
grant execute on function public.app_post_label_options() to authenticated;

-- The labels the author gave their own post (to show them back when editing). Null for anyone else's post.
create function public.app_post_creator_labels(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('creator_profiles')
     or not exists (select 1 from social.posts s where s.id = p_post and s.author_id = v_uid and s.deleted_at is null) then
    return null;
  end if;
  return intel.creator_labels_json(p_post);
end;
$$;
comment on function public.app_post_creator_labels(uuid) is 'SP-MVP-EXT-001 Wave 2 (20270117000000): the subject, topics and purpose the author gave their own live post (null for any other post, or while creator_profiles is off). Never shown to anyone else.';
revoke all on function public.app_post_creator_labels(uuid) from public, anon;
grant execute on function public.app_post_creator_labels(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Setting them.

create function public.app_set_post_labels(p_post uuid, p_subject text, p_topics text[], p_purpose text)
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
  if pg_catalog.cardinality(v_topics) > 2 then
    raise exception 'too_many_post_topics' using errcode = 'P0001';
  end if;
  -- Topics: active, never commercial, beneath one selectable subject (the one given, or the first topic's).
  foreach t in array v_topics loop
    if not exists (select 1 from taxonomy.nodes n where n.version_id = v_version and n.id = t and n.kind = 'topic' and n.status = 'active'
                   and taxonomy.selectable_subject(v_version, n.parent_id) and coalesce(n.attributes ->> 'commercial', 'false') = 'false') then
      raise exception 'invalid_label' using errcode = 'P0001';
    end if;
    if v_subject is null then
      v_subject := (select n.parent_id from taxonomy.nodes n where n.version_id = v_version and n.id = t);
    end if;
    if (select n.parent_id from taxonomy.nodes n where n.version_id = v_version and n.id = t) is distinct from v_subject then
      raise exception 'topic_not_in_subject' using errcode = 'P0001';
    end if;
  end loop;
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
comment on function public.app_set_post_labels(uuid, text, text[], text) is 'SP-MVP-EXT-001 Wave 2 (20270117000000): the author describes their own live, visible post with the active taxonomy: a subject (any of the 22), up to 2 specific topics beneath it and 1 purpose, all optional (none clears them). Accepted directly as creator labels (no founder review, no AI); a label the founder rejected is never added back; a subject must agree with the post''s legacy topic, which this never writes (app_set_post_topic and edits do). Good standing only, never the official account; rate limited; every change recorded (ids only). Refused while creator_profiles is off or no taxonomy is active. Never read by loyalty, points, rewards or ads.';
revoke all on function public.app_set_post_labels(uuid, text, text[], text) from public, anon;
grant execute on function public.app_set_post_labels(uuid, text, text[], text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Discover: creator subjects (server only), then the readers that use them.

-- The creator subject of each given post: an accepted creator interest label of a selectable subject, on a visible
-- post, only while goal_discover is on. Reads no member data.
create function discover.creator_subjects(p_posts uuid[], p_version bigint)
returns table (post_id uuid, node_id text, label text, sensitivity text)
language sql
stable
set search_path = ''
as $$
  select distinct on (x.post_id) x.post_id, n.id, n.label, n.sensitivity
  from intel.post_labels x
  join social.posts p on p.id = x.post_id and p.deleted_at is null and p.hidden_at is null
  join taxonomy.nodes n on n.version_id = p_version and n.id = x.node_id and n.kind = 'interest'
  where x.post_id = any (p_posts)
    and x.source = 'creator' and x.facet = 'interest' and x.review_state in ('accepted', 'confirmed')
    and taxonomy.selectable_subject(p_version, x.node_id)
    and ops.feature_on('goal_discover')
  order by x.post_id, x.id;
$$;
comment on function discover.creator_subjects(uuid[], bigint) is 'The creator-chosen subject of each given visible post (an accepted creator interest label, any of the 22 subjects), only while goal_discover is on (20270117000000). Server use only; reads no member data.';
revoke all on function discover.creator_subjects(uuid[], bigint) from public, anon, authenticated, service_role;

create or replace function discover.post_labels(p_posts uuid[], p_version bigint)
returns table (post_id uuid, facet text, node_id text, parent_key text, sensitivity text)
language sql
stable
set search_path = ''
as $$
  select x.post_id, x.facet, x.node_id, par.id, n.sensitivity
  from intel.post_labels x
  join taxonomy.nodes n on n.version_id = p_version and n.id = x.node_id and n.status = 'active' and n.kind = x.facet
  left join taxonomy.nodes par on par.version_id = p_version and par.id = n.parent_id and par.kind = 'interest'
  where x.post_id = any (p_posts)
    and x.facet in ('topic', 'perspective')
    and x.review_state in ('accepted', 'confirmed')
    and ops.feature_on('content_classification')
    and not coalesce((select s.shadow_mode from intel.settings s where s.id), true)
  union
  -- Creator labels (20270117000000): the subject and topics a creator chose for their own visible post, accepted directly
  -- (or confirmed by the founder), read while goal_discover is on whatever the classification switches.
  select x.post_id, case x.facet when 'interest' then 'interest' else 'topic' end, x.node_id,
         case when x.facet = 'topic' then par.id end, n.sensitivity
  from intel.post_labels x
  join social.posts p on p.id = x.post_id and p.deleted_at is null and p.hidden_at is null
  join taxonomy.nodes n on n.version_id = p_version and n.id = x.node_id and n.kind = x.facet
                       and (n.status = 'active' or (x.facet = 'interest' and n.status = 'proposed'))
  left join taxonomy.nodes par on par.version_id = p_version and par.id = n.parent_id and par.kind = 'interest'
  where x.post_id = any (p_posts)
    and x.source = 'creator'
    and x.facet in ('interest', 'topic')
    and x.review_state in ('accepted', 'confirmed')
    and ops.feature_on('goal_discover');
$$;
comment on function discover.post_labels(uuid[], bigint) is 'Accepted or confirmed topic and perspective labels of the given posts, only while content_classification is on and shadow mode is off, only active ids of the given taxonomy version; and, while goal_discover is on, whatever the classification switches, the subject (interest) and topics a creator chose for their own visible post (20270117000000). Server use only; reads no member data.';
revoke all on function discover.post_labels(uuid[], bigint) from public, anon, authenticated, service_role;

-- Ranking: a post without a legacy topic takes part through its creator subject.
create or replace function discover.rank(p_member uuid, p_limit integer, p_targets jsonb)
returns table (post_id uuid, ord integer, tier integer, source text, cold_start boolean, label text, sensitivity text,
               signals text[], score double precision)
language plpgsql
stable
set search_path = ''
as $$
declare
  c jsonb := discover.active_params();
  v_ver bigint := taxonomy.active_version();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
  v_engaged uuid[];
  v_persp text[];
  v_subjects_on boolean := ops.feature_on('creator_profiles');
  v_public_only boolean := (c ->> 'creator_subjects_public_only')::boolean;
  v_floor double precision := (c ->> 'freshness_floor')::double precision;
  v_half double precision := (c ->> 'freshness_half_life_hours')::double precision;
  v_max_creator integer := (c ->> 'max_per_creator')::integer;
  v_cf double precision := (c ->> 'creator_repeat_factor')::double precision;
  v_tf double precision := (c ->> 'topic_repeat_factor')::double precision;
  v_topic_cap integer;
  v_explore_every integer := (c ->> 'explore_every')::integer;
  v_cold_every integer := (c ->> 'cold_start_every')::integer;
  a_id uuid[]; a_auth uuid[]; a_slug text[]; a_rel boolean[]; a_cold boolean[]; a_score double precision[];
  a_route text[]; a_label text[]; a_sens text[]; a_sig text[];
  a_used boolean[];
  n integer;
  v_cc jsonb := '{}';
  v_tc jsonb := '{}';
  v_pos integer;
  v_pass integer;
  v_mode text;
  v_modes text[];
  v_best integer;
  v_best_eff double precision;
  v_eff double precision;
  v_ccount integer;
  v_tcount integer;
  i integer;
  o_id uuid[] := '{}'; o_mode text[] := '{}';
begin
  if c is null then
    return;
  end if;
  v_topic_cap := greatest(pg_catalog.floor((c ->> 'topic_cap_share')::numeric * v_limit)::integer, 1);
  v_engaged := array(select sv.post_id from social.saves sv where sv.member_id = p_member
                     union select cm.post_id from social.comments cm where cm.author_id = p_member and cm.deleted_at is null
                     union select rf.post_id from social.repost_firsts rf where rf.reposter_id = p_member
                     union select r.post_id from social.reposts r where r.reposter_id = p_member);
  v_persp := coalesce((select s.perspectives from discover.member_settings s where s.member_id = p_member), '{}');

  with
  t as (
    select x.key, x.kind, x.route, x.w, x.dim, x.sens, x.label
    from pg_catalog.jsonb_to_recordset(coalesce(p_targets, '[]'::jsonb)) as x(key text, kind text, route text, w numeric, dim text, sens text, label text)
  ),
  base as (
    select s.id, s.author_id, s.created_at, s.topic, tp.label as topic_label
    from social.posts s
    join social.visible_members vm on vm.id = s.author_id
    left join social.topics tp on tp.slug = s.topic
    where s.deleted_at is null
      and s.author_id <> p_member
      and s.created_at > pg_catalog.now() - pg_catalog.make_interval(days => (c ->> 'max_age_days')::integer)
      and not (s.id = any (v_engaged))
      and not exists (select 1 from social.follows f where f.follower_id = p_member and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = p_member and mu.creator_id = s.author_id)
  ),
  -- A post with no legacy topic still takes part when its creator gave it a subject (20270117000000): any of the 22.
  csub as (
    select cs.* from discover.creator_subjects(array(select base.id from base where base.topic is null), v_ver) cs
  ),
  cand as (
    select base.id, base.author_id, base.created_at, coalesce(base.topic, csub.node_id) as topic,
           coalesce(base.topic_label, csub.label) as topic_label
    from base left join csub on csub.post_id = base.id
    where base.topic is not null or csub.node_id is not null
  ),
  lab as (
    select l.* from discover.post_labels(array(select cand.id from cand), v_ver) l
  ),
  keys as (
    select cand.id as post_id, discover.interest_key(cand.topic, v_ver) as key, 'interest' as kind from cand
    union
    select lab.post_id, lab.node_id, 'topic' from lab where lab.facet = 'topic'
    union
    select lab.post_id, lab.parent_key, 'interest' from lab where lab.facet = 'topic' and lab.parent_key is not null
    union
    select lab.post_id, lab.node_id, 'interest' from lab where lab.facet = 'interest'
  ),
  anchored as (
    select distinct k.post_id, t.dim from keys k join t on t.route = 'context' and t.key = k.key and t.kind = k.kind
  ),
  m as (
    select k.post_id, t.route, t.w, t.key, t.kind, t.sens, t.label
    from keys k join t on t.key = k.key and t.kind = k.kind and t.route <> 'context' and t.w > 0
    where t.route <> 'capability'
       or exists (select 1 from anchored a where a.post_id = k.post_id and a.dim = t.dim)
  ),
  per_route as (
    select m.post_id, m.route, max(m.w) as w from m group by m.post_id, m.route
  ),
  rel as (
    select pr.post_id, least(sum(pr.w), (c ->> 'relevance_cap')::numeric) as rel,
           pg_catalog.array_agg(pr.route order by pr.route) as routes
    from per_route pr group by pr.post_id
  ),
  -- The match the explanation names: the highest weight, then route precedence.
  best as (
    select distinct on (m.post_id) m.post_id, m.route, m.label, m.sens
    from m
    order by m.post_id, m.w desc,
             pg_catalog.array_position(array['declared_interest', 'aspiration', 'dimension', 'dimension_interest', 'capability', 'behavioural'], m.route),
             m.key
  ),
  subj as (
    select distinct m.post_id
    from m join cand on cand.id = m.post_id
    join social.creator_subjects cs on cs.user_id = cand.author_id and cs.node_id = m.key
    where v_subjects_on
      and (not v_public_only
           or exists (select 1 from social.creator_profile_settings st where st.user_id = cand.author_id and st.subjects_public))
  ),
  obs as (
    select o.* from discover.creator_observed_topics(array(select distinct cand.author_id from cand), v_ver,
                                                     (c ->> 'observed_min_posts')::integer) o
  ),
  obsm as (
    select distinct m.post_id
    from m join cand on cand.id = m.post_id
    join obs o on o.creator_id = cand.author_id
              and ((m.kind = 'topic' and o.node_id = m.key) or (m.kind = 'interest' and o.parent_key = m.key))
  ),
  persp as (
    select distinct lab.post_id from lab where lab.facet = 'perspective' and lab.node_id = any (v_persp)
  ),
  cold as (
    select a.author_id,
           (min(p.created_at) > pg_catalog.now() - pg_catalog.make_interval(days => (c ->> 'cold_start_days')::integer)
            or count(*) filter (where p.created_at > pg_catalog.now() - interval '30 days') <= (c ->> 'cold_start_max_posts')::integer) as is_cold
    from (select distinct cand.author_id from cand) a
    join social.posts p on p.author_id = a.author_id and p.deleted_at is null
    group by a.author_id
  ),
  scored as (
    select cand.id, cand.author_id, cand.topic, cand.created_at, cand.topic_label,
           coalesce(rel.rel, 0) > 0 as is_rel,
           coalesce(cold.is_cold, false) as is_cold,
           rel.routes,
           b.route, b.label, b.sens,
           subj.post_id is not null as has_subj, obsm.post_id is not null as has_obs, persp.post_id is not null as has_persp,
           v_floor + (1 - v_floor) * pg_catalog.power(2::double precision,
             - (extract(epoch from (pg_catalog.now() - cand.created_at)) / 3600.0) / v_half) as fresh,
           coalesce(rel.rel, 0)::double precision as relevance
    from cand
    left join rel on rel.post_id = cand.id
    left join best b on b.post_id = cand.id
    left join subj on subj.post_id = cand.id
    left join obsm on obsm.post_id = cand.id
    left join persp on persp.post_id = cand.id
    left join cold on cold.author_id = cand.author_id
  ),
  final as (
    select s.*,
           case when s.is_rel
                then (s.relevance
                      + case when s.has_subj then (c ->> 'w_creator_subject')::double precision else 0 end
                      + case when s.has_obs then (c ->> 'w_creator_observed')::double precision else 0 end
                      + case when s.has_persp then (c ->> 'w_perspective')::double precision else 0 end) * s.fresh
                else (c ->> 'w_explore')::double precision * s.fresh end as score
    from scored s
  ),
  pool as (
    select f.* from final f
    order by f.is_rel desc, f.score desc, pg_catalog.md5(f.author_id::text || v_day), f.created_at desc, f.id
    limit (c ->> 'candidate_pool')::integer
  )
  select pg_catalog.array_agg(p.id order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.author_id order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.topic order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.is_rel order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.is_cold order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(p.score order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.route, 'explore') order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.label, p.topic_label) order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(coalesce(p.sens, 'standard') order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id),
         pg_catalog.array_agg(pg_catalog.array_to_string(
           coalesce(p.routes, '{}'::text[])
           || case when p.has_subj then array['creator_subject'] else '{}'::text[] end
           || case when p.has_obs then array['creator_observed'] else '{}'::text[] end
           || case when p.has_persp then array['perspective'] else '{}'::text[] end
           || case when p.is_cold then array['cold_start'] else '{}'::text[] end
           || case when not p.is_rel then array['explore'] else '{}'::text[] end, ',')
           order by p.is_rel desc, p.score desc, pg_catalog.md5(p.author_id::text || v_day), p.created_at desc, p.id)
    into a_id, a_auth, a_slug, a_rel, a_cold, a_score, a_route, a_label, a_sens, a_sig
  from pool p;

  n := coalesce(pg_catalog.cardinality(a_id), 0);
  if n = 0 then
    return;
  end if;
  a_used := pg_catalog.array_fill(false, array[n]);

  for v_pos in 1 .. v_limit loop
    v_modes := case
      when v_explore_every > 0 and v_pos % v_explore_every = 0 then array['explore', 'relevant']
      when v_cold_every > 0 and v_pos % v_cold_every = 0 then array['cold_relevant', 'cold_explore', 'relevant', 'explore']
      else array['relevant', 'explore'] end;
    v_best := null;
    -- Pass 1 keeps the topic cap; pass 2 (only when nothing fits) defers it, never emptying a page.
    for v_pass in 1 .. 2 loop
      foreach v_mode in array v_modes loop
        v_best_eff := -1;
        for i in 1 .. n loop
          continue when a_used[i];
          continue when (v_mode in ('relevant', 'cold_relevant') and not a_rel[i])
                     or (v_mode in ('explore', 'cold_explore') and a_rel[i])
                     or (v_mode like 'cold%' and not a_cold[i]);
          v_ccount := coalesce((v_cc ->> a_auth[i]::text)::integer, 0);
          continue when v_ccount >= v_max_creator;
          v_tcount := coalesce((v_tc ->> a_slug[i])::integer, 0);
          continue when v_pass = 1 and v_tcount >= v_topic_cap;
          v_eff := a_score[i] * pg_catalog.power(v_cf, v_ccount) * pg_catalog.power(v_tf, v_tcount);
          -- Strictly greater: on a tie the earlier post (rotation, newest, id) keeps its place.
          if v_eff > v_best_eff then
            v_best := i;
            v_best_eff := v_eff;
          end if;
        end loop;
        exit when v_best is not null;
      end loop;
      exit when v_best is not null;
    end loop;
    exit when v_best is null;
    a_used[v_best] := true;
    v_cc := v_cc || pg_catalog.jsonb_build_object(a_auth[v_best]::text, coalesce((v_cc ->> a_auth[v_best]::text)::integer, 0) + 1);
    v_tc := v_tc || pg_catalog.jsonb_build_object(a_slug[v_best], coalesce((v_tc ->> a_slug[v_best])::integer, 0) + 1);
    o_id := o_id || a_id[v_best];
    o_mode := o_mode || v_mode;
  end loop;

  return query
  select x.pid, x.ord::integer,
         case when a_rel[x.idx] then 1 else 2 end,
         case when x.mode like 'cold%' and a_cold[x.idx] then 'cold_start'
              when a_rel[x.idx] then a_route[x.idx] else 'explore' end,
         a_cold[x.idx], a_label[x.idx], a_sens[x.idx],
         pg_catalog.string_to_array(a_sig[x.idx], ','),
         a_score[x.idx]
  from (
    select u.pid, u.ord, u.mode, pg_catalog.array_position(a_id, u.pid) as idx
    from unnest(o_id, o_mode) with ordinality as u(pid, mode, ord)
  ) x
  order by x.ord;
end;
$$;
comment on function discover.rank(uuid, integer, jsonb) is 'The intentional Discover ranking (FR-01 proposal, 16-DISCOVER-RANKING.md), over visible posts with a topic or a creator-chosen subject (20270117000000): relevance from the member''s targets, creator subject and opted-in observed creator bonuses, chosen perspectives, freshness, exploration, diversity and fair creator exposure with cold start, under the active (unapproved) parameters. Never likes, views, opens, shares, follower counts, points, ledgers, rewards, earnings or ads. Server use only.';
revoke all on function discover.rank(uuid, integer, jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. For you shows the creator subject as the label of a post without a legacy topic; deleting a post removes its
--    creator label events.

create or replace function public.app_discover_for_you(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  c jsonb;
  v_targets jsonb;
begin
  if not ops.feature_on('goal_discover') then
    return pg_catalog.jsonb_build_object('available', false, 'mode', null, 'items', '[]'::jsonb);
  end if;
  c := discover.active_params();
  v_targets := discover.member_targets(v_uid);
  if c is null or not discover.has_signals(v_targets) then
    return pg_catalog.jsonb_build_object(
      'available', true, 'mode', 'fallback', 'config_version', c ->> '_version', 'approved', coalesce((c ->> '_approved')::boolean, false),
      'items', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'id', f.id, 'author_id', f.author_id, 'author_username', f.author_username, 'author_display_name', f.author_display_name,
                 'body', f.body, 'created_at', f.created_at, 'like_count', f.like_count, 'comment_count', f.comment_count,
                 'liked_by_me', f.liked_by_me, 'author_in_my_clique', f.author_in_my_clique, 'is_mine', f.is_mine, 'media', f.media,
                 'topic', f.topic, 'topic_label', f.topic_label, 'reason', f.reason, 'tier', f.tier, 'source', 'fallback',
                 'signals', '[]'::jsonb,
                 'explanation', pg_catalog.jsonb_build_object('kind', 'fallback', 'label', f.topic_label, 'text', f.reason))
               order by f.ordinality)
        from public.app_discover_feed(null, v_limit) with ordinality as f), '[]'::jsonb));
  end if;
  return pg_catalog.jsonb_build_object(
    'available', true, 'mode', 'ranked', 'config_version', c ->> '_version', 'approved', coalesce((c ->> '_approved')::boolean, false),
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', s.id, 'author_id', s.author_id, 'author_username', p.username, 'author_display_name', p.display_name,
               'body', s.body, 'created_at', s.created_at,
               -- Display only (as today's Discover shows them); the ranking never reads them.
               'like_count', (select count(*) from social.likes l where l.post_id = s.id),
               'comment_count', (select count(*) from social.comments cm where cm.post_id = s.id and cm.deleted_at is null),
               'liked_by_me', exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
               'author_in_my_clique', false, 'is_mine', false, 'media', social.post_media_json(s.id),
               -- A post without a legacy topic shows the subject its creator chose (20270117000000).
               'topic', s.topic,
               'topic_label', coalesce(tp.label, (select cs.label from discover.creator_subjects(array[s.id], taxonomy.active_version()) cs)),
               'reason', e.x ->> 'text', 'tier', r.tier, 'source', r.source, 'signals', pg_catalog.to_jsonb(r.signals),
               'explanation', e.x)
             order by r.ord)
      from discover.rank(v_uid, v_limit, v_targets) r
      join social.posts s on s.id = r.post_id
      join social.visible_members p on p.id = s.author_id
      left join social.topics tp on tp.slug = s.topic
      cross join lateral (select discover.explain(r.source, r.cold_start, r.label, r.sensitivity,
                                                   coalesce((c ->> 'explain_sensitive_generic')::boolean, true)) as x) e), '[]'::jsonb));
end;
$$;
comment on function public.app_discover_for_you(integer) is 'SP-MVP-EXT-001 FR-01: For you, ranked intentionally (16-DISCOVER-RANKING.md) behind the goal_discover switch (off: available false, no items). With no declarations, today''s Discover (app_discover_feed, unchanged), mode fallback. A post may carry a creator-chosen subject in place of a legacy topic (20270117000000). Each item: the post (as Discover shows it), tier, source, signal codes and its explanation. No scores. Own feed only.';
revoke all on function public.app_discover_for_you(integer) from public, anon;
grant execute on function public.app_discover_for_you(integer) to authenticated;

create or replace function intel.posts_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from intel.classification_jobs where post_id = new.id;
    delete from intel.post_labels where post_id = new.id;
    delete from intel.label_removals where post_id = new.id;
    delete from intel.creator_label_events where post_id = new.id;
  elsif new.deleted_at is null and old.deleted_at is not null then
    begin
      perform intel.enqueue(new.id, 'restore');
    exception when others then
      raise warning 'content classification: the restored post was not queued (%)', sqlstate;
    end;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. D4, the governance flag reconciliation (founder, Dec 5, 2026). The values
--    do not change: the approved copies carry exactly the values that were
--    reviewed. The emergency thresholds stay unapproved.

do $$
declare
  r sim.reading_rules;
  c sim.loyalty_configs;
begin
  select * into r from sim.reading_rules x where x.version = 'reading-v0';
  if not found then
    raise exception 'reading-v0 is missing';
  end if;
  r.version := 'reading-v1';
  r.approved := true;
  r.source := 'reading-v0''s exact values, approved by the founder Dec 5, 2026 (D2, D4) for the simulated pilot';
  r.created_at := pg_catalog.now();
  insert into sim.reading_rules select (r).*;

  select * into c from sim.loyalty_configs x where x.version = 'loyalty-eb2';
  if not found then
    raise exception 'loyalty-eb2 is missing';
  end if;
  c.version := 'loyalty-eb2-a';
  c.approved := true;
  c.source := 'loyalty-eb2''s exact values (safety limits included), approved by the founder Dec 5, 2026 (D4); not in force until the founder''s step';
  c.created_at := pg_catalog.now();
  insert into sim.loyalty_configs select (c).*;
end;
$$;

update sim.reading_settings set rule_version = 'reading-v1', updated_at = pg_catalog.now(), updated_by = 'migration:20270117000000'
where id;

-- loyalty-eb2-a is not put in force here and no role is designated. The founder's step, in the SQL editor:
--   select ops.set_loyalty_config('loyalty-eb2-a', 'founder', '<reason>');
-- The candidate guard concerns only the designated staging candidate (loyalty-eb2); sim.loyalty_config_roles and
-- sim.loyalty_emergency are unchanged.

-- ---------------------------------------------------------------------------
-- 9. Rewards consolidation, part 1 (founder, Dec 5, 2026). Every change below acts only once the handover to the
--    Clique loyalty engine is recorded (sim.legacy_content_retired(), set when clique_loyalty is first switched on):
--    applied with the switches off, every function answers exactly as before.

-- F1: the Connection Score also counts confirmed Clique loyalty points (base and bonus) after the handover. The two
-- ledgers are separate and the handover stops legacy content points, so nothing is counted twice. Confirmed means the
-- entry's current state is recognized or approved: never pending_review, rejected, a reversal or a reversed entry.
-- Settlement never writes the loyalty ledger, so it never reduces the score.
create function sim.loyalty_confirmed_points(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case when sim.legacy_content_retired() then coalesce((
    select sum(l.points) from sim.loyalty_ledger l
    where l.member_id = p_member and l.reverses is null and l.points > 0
      and sim.loyalty_entry_state(l.id) in ('recognized', 'approved')), 0) else 0 end::bigint;
$$;
revoke all on function sim.loyalty_confirmed_points(uuid) from public, anon, authenticated;
comment on function sim.loyalty_confirmed_points(uuid) is 'Confirmed Clique loyalty points (base and bonus, current state recognized or approved) once the handover is recorded; 0 before it. Part of the Connection Score (20270117000000).';

create or replace function sim.connection_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.points), 0)::bigint + sim.loyalty_confirmed_points(p_member) from sim.points_ledger l
  where l.member_id = p_member and l.reverses is null and l.points > 0
    and (not l.redeemable or l.economy)
    and sim.award_state(l.id) in ('recognized', 'approved', 'settled');
$$;

-- Held loyalty points are pending_review, which is never confirmed, so the qualifying score's deduction stays the
-- legacy one; loyalty points under review never enable qualification.
create or replace function sim.qualifying_score(p_member uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select sim.connection_score(p_member) - coalesce((
    select sum(l.points) from sim.points_ledger l
    where l.member_id = p_member and l.reverses is null and l.points > 0
      and (not l.redeemable or l.economy)
      and sim.award_state(l.id) in ('recognized', 'approved', 'settled')
      and sim.award_held(l.id)), 0)::bigint;
$$;

-- Moderation: after the handover, hiding a post no longer takes back the confirmed loyalty points of the members who
-- read it (pending ones stay pending and go through the normal review). Restoring a post still gives back points an
-- earlier hide reversed. Before the handover, exactly as 20270110000000. Reversals for fraud, duplication or
-- ineligibility (the founder's reversal and review paths) are unchanged.
create or replace function sim.loyalty_post_hidden()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if old.hidden_at is null and new.hidden_at is not null then
    if not sim.legacy_content_retired() then
      for r in select a.id from sim.loyalty_awards a where a.canonical_post_id = new.id or a.post_id = new.id loop
        perform sim.loyalty_reverse_award(r.id, 'The post was hidden by moderation.', 'loyalty:hidden', 'moderation');
      end loop;
    end if;
  elsif old.hidden_at is not null and new.hidden_at is null then
    for r in
      select l.* from sim.loyalty_ledger l join sim.loyalty_awards a on a.id = l.award_id
      where (a.canonical_post_id = new.id or a.post_id = new.id) and l.status = 'reversal' and l.source_key like 'loyalty:hidden:%'
        and sim.loyalty_entry_state(l.reverses) = 'reversal'
        and l.id = (select max(x.id) from sim.loyalty_ledger x where x.reverses = l.reverses)
    loop
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason, actor)
      values (r.member_id, r.award_id, r.component, 'recognized', -r.points, r.config_version, 'loyalty:restored:' || r.id,
              r.creator_id, r.post_id, r.reverses, 'The post was restored.', 'moderation')
      on conflict (source_key) do nothing;
    end loop;
  end if;
  return null;
end;
$$;

-- The moderator's hide: after the handover, the legacy points reversed on a hidden post are the author's own only.
create or replace function public.app_mod_hide(p_report uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_moderator();
  v_note text := ops.clean_note(p_note);
  r record;
  v_action bigint;
  v_key text;
begin
  select * into r from ops.content_reports where id = p_report for update;
  if r.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if r.target_type = 'post' then
    update social.posts set hidden_at = pg_catalog.now(), deleted_at = pg_catalog.now()
    where id = r.target_id and deleted_at is null;
    if not found then
      raise exception 'not_live' using errcode = 'P0001', detail = 'This post is already hidden or deleted.';
    end if;
    -- Points earned on the hidden post are reversed (a restore does not re-award).
    for v_key in select l.source_key from sim.points_ledger l
                 where l.post_id = r.target_id and l.reverses is null and l.action <> 'qualified_referral'
                   -- After the handover (20270117000000, founder Dec 5, 2026): only the author's own points on the hidden post; the
                   -- points of members who engaged with it in good faith stay. Before it, exactly as 20261207000000.
                   and (not sim.legacy_content_retired() or l.member_id = r.target_owner_id)
    loop
      perform sim.reverse(v_key, 'hidden:' || v_key);
    end loop;
  elsif r.target_type = 'comment' then
    -- Hiding sets deleted_at, so the rewards trigger reverses the comment's points.
    update social.comments set hidden_at = pg_catalog.now(), deleted_at = pg_catalog.now()
    where id = r.target_id and deleted_at is null;
    if not found then
      raise exception 'not_live' using errcode = 'P0001', detail = 'This comment is already hidden or deleted.';
    end if;
    -- Points restored after an earlier hide are taken back again (20261207000000).
    for v_key in select l.source_key from sim.points_ledger l
                 where l.reverses is null and l.points > 0 and l.source_key like 'restored:%'
                   and l.source_key like '%comment-deleted:' || r.target_id::text
    loop
      perform sim.reverse(v_key, 'hidden:' || v_key);
    end loop;
  else
    if not exists (select 1 from public.profiles where id = r.target_id) then
      raise exception 'not_live' using errcode = 'P0001';
    end if;
    -- A member with no details yet gets an empty, hidden row (setup marked
    -- done, so hiding never sends them back through first-time setup).
    insert into social.profile_details as d (user_id, hidden_at, onboarded_at) values (r.target_id, pg_catalog.now(), pg_catalog.now())
    on conflict (user_id) do update set hidden_at = pg_catalog.now() where d.hidden_at is null;
    if not found then
      raise exception 'not_live' using errcode = 'P0001', detail = 'This profile is already hidden.';
    end if;
  end if;
  update ops.content_reports set status = 'hidden', resolved_at = pg_catalog.now()
  where target_type = r.target_type and target_id = r.target_id and status = 'open';
  insert into ops.moderation_actions (actor_id, actor_label, action, target_type, target_id, report_id, note)
  values (v_uid, 'moderator', 'hide', r.target_type, r.target_id, r.id, v_note)
  returning id into v_action;
  perform ops.notify_member(r.target_owner_id, 'content_hidden', r.target_type, r.target_id, r.reason,
                            coalesce(r.snapshot->>'body', r.snapshot->>'bio', r.snapshot->>'display_name'), v_action, null, null);
end;
$$;

-- Safety removals (sim.loyalty_safety_exempt). After the handover:
--   * a removal backed by the member's block of the creator costs no slot, with no count limit, for as long as the
--     block stays in place (seen at p_at). Unblocked, the exemption lapses and that slot cools from the original
--     removal time (sim.loyalty_slot counts removals by removed_at);
--   * cycling guard: a block-backed removal of a creator the member already removed under a block within the cooldown
--     window (replacement_cooldown_hours) before it is not a new exemption;
--   * a report-only removal (no block) keeps the safety_exempt_max limit, counted over report-only removals;
--   * blocking and reporting are never restricted: this only decides the cooldown.
-- Before the handover (the engine is off then anyway), exactly as 20270113000000.
create or replace function sim.loyalty_safety_exempt(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_removed_at timestamptz,
                                                     p_reason text, p_at timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_blocked boolean;
begin
  if p_removed_at is null then
    return false;
  end if;
  if sim.loyalty_creator_side_safety(p_cfg, p_member, p_creator, p_removed_at, p_reason, p_at) then
    return true;
  end if;
  if not sim.loyalty_member_safety_act(p_cfg, p_member, p_creator, p_removed_at, p_reason, p_at) then
    return false;
  end if;
  -- Added back: the relationship resumed, so the removal was not a safety removal after all (it cools from its own time).
  if exists (select 1 from social.clique_members m
             where m.fan_id = p_member and m.creator_id = p_creator and m.added_at > p_removed_at and m.added_at <= p_at) then
    return false;
  end if;
  if sim.legacy_content_retired() then
    v_blocked := sim.loyalty_block_backed(p_member, p_creator, p_removed_at, p_reason);
    if v_blocked then
      -- Only while the block stays in place, and never twice for the same creator within the cooldown window.
      return exists (select 1 from social.blocks b where b.blocker_id = p_member and b.blocked_id = p_creator and b.blocked_at <= p_at)
         and not exists (select 1 from social.clique_members m
                         where m.fan_id = p_member and m.creator_id = p_creator and m.removed_at < p_removed_at
                           and m.removed_at >= p_removed_at - pg_catalog.make_interval(hours => p_cfg.replacement_cooldown_hours)
                           and sim.loyalty_block_backed(p_member, p_creator, m.removed_at, m.removal_reason));
    end if;
    -- Report only: at most safety_exempt_max such removals in the window cost no slot.
    return (select count(*) from social.clique_members m
            where m.fan_id = p_member and m.removed_at <= p_at
              and m.removed_at >= p_removed_at - pg_catalog.make_interval(days => p_cfg.safety_exempt_window_days)
              and (m.removed_at < p_removed_at or (m.removed_at = p_removed_at and m.creator_id < p_creator))
              and not sim.loyalty_creator_side_safety(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at)
              and not sim.loyalty_block_backed(p_member, m.creator_id, m.removed_at, m.removal_reason)
              and sim.loyalty_member_safety_act(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at)) < p_cfg.safety_exempt_max;
  end if;
  -- At most safety_exempt_max member-initiated safety removals in the window cost no slot.
  if (select count(*) from social.clique_members m
      where m.fan_id = p_member and m.removed_at <= p_at
        and m.removed_at >= p_removed_at - pg_catalog.make_interval(days => p_cfg.safety_exempt_window_days)
        and (m.removed_at < p_removed_at or (m.removed_at = p_removed_at and m.creator_id < p_creator))
        and not sim.loyalty_creator_side_safety(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at)
        and sim.loyalty_member_safety_act(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at)) >= p_cfg.safety_exempt_max then
    return false;
  end if;
  return true;
end;
$$;
comment on function sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz) is 'Whether a Clique removal costs no earning slot: the creator blocked the member or was suspended; or the member blocked or reported the creator at the removal (safety_report_window_hours) and did not add them back. After the handover (20270117000000): a block-backed removal is exempt with no count limit while the block stays in place (never twice for the same creator within the cooldown window); a report-only one keeps safety_exempt_max in safety_exempt_window_days. Before it, every such removal counts toward safety_exempt_max. Safety actions are never blocked; this only decides the cooldown.';

-- Whether the member's removal of a creator was made with a block of that creator (at the removal, either side by a minute).
create function sim.loyalty_block_backed(p_member uuid, p_creator uuid, p_removed_at timestamptz, p_reason text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_reason = 'blocked'
     and (exists (select 1 from social.block_events e where e.blocker_id = p_member and e.blocked_id = p_creator and e.action = 'blocked'
                    and e.occurred_at between p_removed_at - interval '1 minute' and p_removed_at + interval '1 minute')
          or exists (select 1 from social.blocks b where b.blocker_id = p_member and b.blocked_id = p_creator
                       and b.blocked_at between p_removed_at - interval '1 minute' and p_removed_at + interval '1 minute'));
$$;
revoke all on function sim.loyalty_block_backed(uuid, uuid, timestamptz, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. Rewards consolidation, part 2 (founder, Dec 5, 2026): referrals, settlement, supporter qualification retired,
--     the member and founder contract, and safeguards that are never earning caps. Like section 9, every change acts
--     only once the handover is recorded (sim.legacy_content_retired()); before it every function answers as today.

-- C1. A referral is ONE award of 10 Connection Points after the handover. A qualified referral is reward-eligible
-- (balance, Connection Score and the simulated fan pool) and still goes through the founder's review (pending_review);
-- an own audience referral counts toward the balance and the score only. No daily, weekly or monthly cap: volume alone
-- never holds or refuses one. Exactly one award per joiner: the key 'referral:<joiner>' is unique in the ledger.
-- Verification (adult attestation, confirmed email, a real referral registration, never yourself), the review, the
-- integrity signals (referral_lockstep) and the emergency pause (sim.reward_settings.paused) all still apply.
create function sim.referral_award(p_member uuid, p_action text, p_key text, p_creator uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set sim.reward_settings%rowtype;
begin
  select * into v_set from sim.reward_settings where id;
  if v_set.paused or p_member is null or (p_creator is not null and p_creator = p_member)
     or p_action not in ('qualified_referral', 'own_audience_referral') then
    return;
  end if;
  if exists (select 1 from sim.points_ledger l where l.source_key = p_key)
     or exists (select 1 from sim.unrewarded u where u.source_key = p_key) then
    return;
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  values (p_member, p_action, 10, p_action = 'qualified_referral',
          case when p_action = 'qualified_referral' then 'pending_review' else 'recognized' end,
          v_set.rule_version, p_key, p_creator, null, false, true)
  on conflict (source_key) do nothing;
end;
$$;
comment on function sim.referral_award(uuid, text, text, uuid) is 'After the handover (20270117000000): one referral award of 10 CP per joiner (unique key). Qualified: reward-eligible, pending the founder''s review. Own audience: balance and score only. No volume caps; the emergency pause applies. Called only through sim.award_core.';
revoke all on function sim.referral_award(uuid, text, text, uuid) from public, anon, authenticated;

-- C1. Founder telemetry: the share of confirmed points from referrals versus qualified consumption since the handover.
create function sim.founder_points_mix()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with h as (select h.retired_at as since from sim.legacy_handover h where h.id and h.retired_at is not null),
  ref as (select coalesce(sum(l.points), 0)::bigint as p from sim.points_ledger l join h on l.created_at >= h.since
          where l.reverses is null and l.points > 0 and l.action in ('qualified_referral', 'own_audience_referral')
            and sim.award_state(l.id) in ('recognized', 'approved', 'settled')
            and not exists (select 1 from ops.member_access a where a.user_id = l.member_id and a.cohort = 'tester')),
  con as (select coalesce(sum(l.points), 0)::bigint as p from sim.loyalty_ledger l join h on l.created_at >= h.since
          where l.reverses is null and l.points > 0 and sim.loyalty_entry_state(l.id) in ('recognized', 'approved')
            and not exists (select 1 from ops.member_access a where a.user_id = l.member_id and a.cohort = 'tester'))
  select case when sim.legacy_content_retired() then pg_catalog.jsonb_build_object('points_mix', pg_catalog.jsonb_build_object(
           'since', (select h.since from h),
           'referral_points', ref.p, 'consumption_points', con.p,
           'referral_share_pct', case when ref.p + con.p > 0 then round(100.0 * ref.p / (ref.p + con.p), 1) end,
           'consumption_share_pct', case when ref.p + con.p > 0 then round(100.0 * con.p / (ref.p + con.p), 1) end))
         else '{}'::jsonb end
  from ref, con;
$$;
comment on function sim.founder_points_mix() is 'Founder telemetry (20270117000000): confirmed points since the handover from referrals (qualified and own audience) versus qualified consumption (Clique loyalty base and bonus), test accounts excluded. {} before the handover.';
revoke all on function sim.founder_points_mix() from public, anon, authenticated;

-- C2. Settlement under the eight rules (docs/sp-ux-002/REWARDS-CONSOLIDATION.md section 3), after the handover.
--   1 period: calendar month, America/Toronto; the eligibility cutoff is 00:00 Toronto on the 1st of the next month,
--     kept apart from the moment the founder closes it (sim.settlements.closed_at);
--   2 eligible: confirmed Clique base, Boost and Boost Plus points (the loyalty ledger's base and bonus entries) and
--     qualified referral points, plus older legacy entries with their original eligibility (sim.in_pool);
--   3 confirmed: when issued, or when approved or released for an award that was under review or on hold;
--   4 strictly before the cutoff; held at the cutoff and released later counts in the period of its release;
--   5 once only (one settlement entry per award, unique) and a month closes once (a concurrent second close waits
--     for the first and is then refused); a late close never takes points confirmed after the cutoff;
--   6 a reversal after settlement keeps the settled amount on record and is corrected in the next close through
--     sim.allocation_corrections;
--   7/8 settlement writes neither ledger: it never reduces the score or the points balance.
-- 40:20:40 and sim.split are unchanged; nothing is paid; the open pool is sim.open_pool_cents() as before.
create table sim.settlement_periods (
  settlement_id bigint primary key references sim.settlements (id),
  cutoff        timestamptz not null,
  rules         text not null check (rules = 'consolidated-v1'),
  recorded_at   timestamptz not null default pg_catalog.now()
);
comment on table sim.settlement_periods is 'SIMULATED (20270117000000): the eligibility cutoff of a month closed under the consolidated rules (00:00 America/Toronto on the 1st of the next month), distinct from closed_at. Append-only.';
create table sim.settlement_entries (
  id            bigint generated always as identity primary key,
  settlement_id bigint not null references sim.settlements (id),
  ledger        text not null check (ledger in ('legacy', 'loyalty')),
  entry_id      bigint not null,
  member_id     uuid references auth.users (id) on delete set null,
  points        bigint not null check (points > 0),
  value_cents   bigint not null check (value_cents >= 0),
  confirmed_at  timestamptz not null,
  constraint settlement_entries_once unique (ledger, entry_id)
);
comment on table sim.settlement_entries is 'SIMULATED (20270117000000): each award settled under the consolidated rules, once (unique per ledger entry), with its share of the member''s allocation. Writes neither ledger. Append-only.';
create table sim.settlement_reversals (
  entry_id      bigint primary key references sim.settlement_entries (id),
  correction_id bigint references sim.allocation_corrections (id),
  recorded_at   timestamptz not null default pg_catalog.now()
);
comment on table sim.settlement_reversals is 'SIMULATED (20270117000000): a settled award reversed after its month closed, and the correction applied in the next close (null when nothing was left to correct). Append-only.';
do $$
declare
  t text;
begin
  foreach t in array array['settlement_periods', 'settlement_entries', 'settlement_reversals'] loop
    execute pg_catalog.format('create trigger %I before update or delete on sim.%I for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only()', t || '_append_only', t);
    execute pg_catalog.format('alter table sim.%I enable row level security', t);
    execute pg_catalog.format('revoke all on table sim.%I from public, anon, authenticated', t);
  end loop;
end;
$$;
create index settlement_entries_settlement on sim.settlement_entries (settlement_id);

create function sim.award_confirmed_at(p_award bigint)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(l.created_at,
           (select max(x.created_at) from sim.points_ledger x where x.reverses = l.id and x.status in ('approved', 'recognized')),
           (select r.released_at from sim.award_hold_releases r where r.award_id = l.id))
  from sim.points_ledger l where l.id = p_award;
$$;
revoke all on function sim.award_confirmed_at(bigint) from public, anon, authenticated;

create function sim.loyalty_confirmed_at(p_entry bigint)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(l.created_at,
           (select max(x.created_at) from sim.loyalty_ledger x where x.reverses = l.id and x.status in ('approved', 'recognized')))
  from sim.loyalty_ledger l where l.id = p_entry;
$$;
revoke all on function sim.loyalty_confirmed_at(bigint) from public, anon, authenticated;

-- Awards a close with this cutoff would settle (one member, or everyone when p_member is null).
create function sim.settlement_candidates(p_cutoff timestamptz, p_member uuid)
returns table (ledger text, entry_id bigint, member_id uuid, points bigint, confirmed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.* from (
    select 'legacy'::text as ledger, l.id as entry_id, l.member_id, l.points::bigint as points, sim.award_confirmed_at(l.id) as confirmed_at
    from sim.points_ledger l
    where l.member_id is not null and (p_member is null or l.member_id = p_member)
      and l.redeemable and l.reverses is null and l.points > 0 and sim.in_pool(l.id)
      and not exists (select 1 from sim.settlement_entries e where e.ledger = 'legacy' and e.entry_id = l.id)
    union all
    select 'loyalty'::text, l.id, l.member_id, l.points::bigint, sim.loyalty_confirmed_at(l.id)
    from sim.loyalty_ledger l
    where (p_member is null or l.member_id = p_member)
      and l.reverses is null and l.points > 0 and sim.loyalty_entry_state(l.id) in ('recognized', 'approved')
      and not exists (select 1 from sim.settlement_entries e where e.ledger = 'loyalty' and e.entry_id = l.id)
  ) x
  where x.confirmed_at < p_cutoff;
$$;
revoke all on function sim.settlement_candidates(timestamptz, uuid) from public, anon, authenticated;

create function sim.settlement_cutoff(p_month date)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select ((pg_catalog.date_trunc('month', p_month)::date + interval '1 month')::timestamp) at time zone 'America/Toronto';
$$;
revoke all on function sim.settlement_cutoff(date) from public, anon, authenticated;

create function sim.close_month_consolidated(p_month date, p_actor text)
returns table (settlement_id bigint, pool_cents bigint, points bigint, members integer, allocated_cents bigint)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_month date := pg_catalog.date_trunc('month', p_month)::date;
  v_cutoff timestamptz := sim.settlement_cutoff(p_month);
  v_pool bigint;
  v_points bigint;
  v_id bigint;
  v_allocated bigint;
  v_n integer := 0;
  v_left bigint;
  v_corr bigint;
  r record;
begin
  -- One close at a time: a concurrent second close waits here, then finds the month closed.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('splitpost:sim_close', 0));
  if exists (select 1 from sim.settlements s where s.month = v_month) then
    raise exception 'already_closed' using errcode = 'P0001';
  end if;
  if pg_catalog.now() < v_cutoff then
    raise exception 'month_not_over' using errcode = 'P0001';
  end if;

  -- Rule 6: awards settled earlier and reversed since are corrected now, in this period.
  for r in
    select e.* from sim.settlement_entries e
    where not exists (select 1 from sim.settlement_reversals x where x.entry_id = e.id)
      and case e.ledger when 'legacy' then sim.award_state(e.entry_id) in ('reversal', 'rejected')
                        else coalesce(sim.loyalty_entry_state(e.entry_id), 'reversal') in ('reversal', 'rejected') end
    order by e.id
  loop
    v_corr := null;
    if r.member_id is not null and r.value_cents > 0 then
      select l.value_cents + coalesce((select sum(c.delta_cents) from sim.allocation_corrections c
                                       where c.settlement_id = l.settlement_id and c.member_id = l.member_id), 0)
      into v_left from sim.settlement_lines l where l.settlement_id = r.settlement_id and l.member_id = r.member_id;
      if coalesce(v_left, 0) > 0 then
        insert into sim.allocation_corrections (settlement_id, member_id, delta_cents, kind, reason, recorded_by)
        values (r.settlement_id, r.member_id, -least(r.value_cents, v_left), 'invalid_activity',
                'A settled award was reversed after its month closed (' || r.ledger || ' entry ' || r.entry_id || '): corrected in the next close.',
                'settlement')
        returning id into v_corr;
      end if;
    end if;
    insert into sim.settlement_reversals (entry_id, correction_id) values (r.id, v_corr);
  end loop;

  v_pool := sim.open_pool_cents();
  drop table if exists pg_temp.close_candidates;
  create temporary table close_candidates on commit drop as select * from sim.settlement_candidates(v_cutoff, null);
  select coalesce(sum(c.points), 0) into v_points from pg_temp.close_candidates c;
  insert into sim.settlements (month, pool_cents, points, closed_by) values (v_month, v_pool, v_points, p_actor) returning id into v_id;
  insert into sim.settlement_periods (settlement_id, cutoff, rules) values (v_id, v_cutoff, 'consolidated-v1');
  if v_points > 0 and v_pool > 0 then
    -- Whole cents, rounding down; only lines worth at least a cent. A member whose share rounds to nothing keeps
    -- their awards for the next close, and the remainder stays in the pool.
    insert into sim.settlement_lines (settlement_id, member_id, points, value_cents)
    select v_id, m.member_id, m.points, v_pool * m.points / v_points
    from (select c.member_id, sum(c.points)::bigint as points from pg_temp.close_candidates c group by c.member_id) m
    where v_pool * m.points / v_points > 0;
    get diagnostics v_n = row_count;
    insert into sim.settlement_entries (settlement_id, ledger, entry_id, member_id, points, value_cents, confirmed_at)
    select v_id, c.ledger, c.entry_id, c.member_id, c.points, sl.value_cents * c.points / sl.points, c.confirmed_at
    from pg_temp.close_candidates c join sim.settlement_lines sl on sl.settlement_id = v_id and sl.member_id = c.member_id;
  end if;
  -- Supporter qualification is retired: every supporter allocation not on hold is released.
  perform sim.release_qualified(x.member_id)
  from (select distinct l.member_id from sim.settlement_lines l where l.member_id is not null) x;
  select coalesce(sum(sl.value_cents), 0) into v_allocated from sim.settlement_lines sl where sl.settlement_id = v_id;
  if v_allocated > v_pool then
    raise exception 'does_not_reconcile' using errcode = 'P0001';
  end if;
  return query select v_id, v_pool, v_points, v_n, v_allocated;
end;
$$;
comment on function sim.close_month_consolidated(date, text) is 'SIMULATED month close under the consolidated rules (20270117000000), after the handover: eligibility cutoff 00:00 America/Toronto on the 1st of the next month, distinct from closed_at; once per award and per month; reversals after settlement corrected in the next close; writes neither ledger. Called only by app_founder_close_month.';
revoke all on function sim.close_month_consolidated(date, text) from public, anon, authenticated;

-- C2. The founder's settlement view: each close with its eligibility cutoff and when it was closed.
create function public.app_founder_settlements()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_month date := pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Toronto')::date;
begin
  perform v_uid;
  return pg_catalog.jsonb_build_object(
    'simulated', true,
    'time_zone', 'America/Toronto',
    'consolidated', sim.legacy_content_retired(),
    'settlements', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', s.id, 'month', s.month,
        'rules', coalesce(p.rules, 'outstanding_at_close'),
        'cutoff', p.cutoff,
        'closed_at', s.closed_at,
        'closed_by', s.closed_by,
        'pool_cents', s.pool_cents, 'points', s.points,
        'members', (select count(*) from sim.settlement_lines l where l.settlement_id = s.id),
        'allocated_cents', (select coalesce(sum(l.value_cents), 0) from sim.settlement_lines l where l.settlement_id = s.id),
        'awards_settled', (select count(*) from sim.settlement_entries e where e.settlement_id = s.id),
        'corrections_cents', (select coalesce(sum(c.delta_cents), 0) from sim.allocation_corrections c where c.settlement_id = s.id))
      order by s.month desc)
      from sim.settlements s left join sim.settlement_periods p on p.settlement_id = s.id), '[]'::jsonb),
    'open_period', case when sim.legacy_content_retired() then pg_catalog.jsonb_build_object(
        'month', v_month, 'cutoff', sim.settlement_cutoff(v_month),
        'points_waiting', (select coalesce(sum(c.points), 0) from sim.settlement_candidates(pg_catalog.now(), null) c),
        'open_pool_cents', sim.open_pool_cents()) end);
end;
$$;
comment on function public.app_founder_settlements() is 'Founder (20270117000000): every simulated month close with its eligibility cutoff (consolidated rules: 00:00 America/Toronto on the 1st of the next month; null for earlier closes, which took everything outstanding at close time) and its closed_at, pool, points, members, allocation, awards settled and later corrections; and, after the handover, the open period. Aggregates only; nothing is paid.';
revoke all on function public.app_founder_settlements() from public, anon;
grant execute on function public.app_founder_settlements() to authenticated;

-- C4. The member's consolidated keys (app_points_balance), after the handover only.
create function sim.consolidated_points(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when sim.legacy_content_retired() then pg_catalog.jsonb_build_object(
    'lifetime', sim.connection_score(p_member),
    'period_eligible', (select coalesce(sum(c.points), 0) from sim.settlement_candidates(pg_catalog.now(), p_member) c),
    'simulated_earnings_cents', coalesce((select sum(l.value_cents) from sim.settlement_lines l where l.member_id = p_member), 0)
                              + coalesce((select sum(c.delta_cents) from sim.allocation_corrections c where c.member_id = p_member), 0),
    'supporter_qualification', 'retired')
  else '{}'::jsonb end;
$$;
comment on function sim.consolidated_points(uuid) is 'After the handover (20270117000000): lifetime (the Connection Score), period_eligible (points the next close would take), simulated_earnings_cents (allocations and corrections, simulated) and supporter_qualification retired. {} before it.';
revoke all on function sim.consolidated_points(uuid) from public, anon, authenticated;

-- C5. Safeguards that are never earning caps. reading-v2 is reading-v1 with the three limits that could refuse a
-- legitimate reader set above any humanly possible legitimate rate, and it is read in place of reading-v1 only after
-- the handover (sim.reading_rules_current). The arithmetic (photo 2 s is the shortest requirement; text 3 s):
--   max_active_sessions 3 -> 20 (the check's maximum): more posts than fit on any screen at the visible share (0.5),
--     so a post still in view is never superseded by others in view;
--   qualifications_per_minute 12 -> 600: each session needs at least 2 s of visible time that the server bounds by
--     real elapsed time, so 20 concurrent sessions can complete at most 20 x 60 / 2 = 600 a minute;
--   sessions_per_hour 600 -> 10000 (the check's maximum): 2.8 new posts in view every second for a whole hour, above
--     sustained human scrolling; at 2 s per photo a reader qualifies at most 1800 an hour.
--   max_reports 400 stays: a session lives at most max_session_ms / report_every_ms = 1800000 / 5000 = 360 reports.
--   max_intervals 50 stays: 50 visibility changes in one 5 s report is not human, and an over-long report is refused
--     on its own (invalid_request) without closing the session.
-- A refusal by any of them never forfeits the post: a later view starts a new session and can still qualify. The
-- velocity flag (velocity_flag_10_minutes) is an observation for review, never a hold. The loyalty engine's own
-- limits are the founder's approved configuration (base and bonus slots, optional ordinary limits, off by default) and
-- the emergency controls, which are not volume holds: loyalty integrity never treats volume alone as evidence.
do $$
declare
  r sim.reading_rules;
begin
  select * into r from sim.reading_rules x where x.version = 'reading-v1';
  r.version := 'reading-v2';
  r.approved := true;
  r.max_active_sessions := 20;
  r.qualifications_per_minute := 600;
  r.sessions_per_hour := 10000;
  r.source := 'reading-v1 with the session and rate limits above any humanly possible legitimate rate (founder, Dec 5, 2026: safeguards are never hidden earning caps); read in place of reading-v1 only after the handover';
  r.created_at := pg_catalog.now();
  insert into sim.reading_rules select (r).*;
end;
$$;

-- C1. Referrals (sim.capture as 20261215000000 wrote it, one branch added for after the handover).
create or replace function sim.capture()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_author uuid;
  v_reg ops.registrations%rowtype;
begin
  if tg_table_name = 'comments' then
    select p.author_id into v_author from social.posts p where p.id = coalesce(new.post_id, old.post_id);
    if tg_op = 'INSERT' and social.meaningful_comment(new.body) then
      perform sim.award(new.author_id, 'meaningful_comment', 'comment:' || new.id, v_author, new.post_id);
    elsif tg_op = 'UPDATE' and old.deleted_at is null and new.deleted_at is not null then
      perform sim.reverse('comment:' || new.id, 'comment-deleted:' || new.id);
    end if;
  elsif tg_table_name = 'saves' then
    select p.author_id into v_author from social.posts p where p.id = new.post_id;
    perform sim.award(new.member_id, 'save', 'save:' || new.member_id || ':' || new.post_id, v_author, new.post_id);
  elsif tg_table_name = 'reposts' then
    select p.author_id into v_author from social.posts p where p.id = new.post_id;
    perform sim.award(new.reposter_id, 'repost', 'repost:' || new.reposter_id || ':' || new.post_id, v_author, new.post_id);
  elsif tg_table_name = 'shares' then
    select p.author_id into v_author from social.posts p where p.id = new.post_id;
    perform sim.award(new.member_id, 'external_share', 'share:' || new.member_id || ':' || new.post_id, v_author, new.post_id);
  elsif tg_table_name = 'follow_events' then
    -- A qualified referral: the referred member's own first follow.
    if new.action = 'followed' then
      select * into v_reg from ops.registrations r where r.user_id = new.follower_id and r.kind = 'referral' and r.referrer_id is not null;
      if found and v_reg.referrer_id <> new.follower_id
         and exists (select 1 from ops.age_attestations a where a.user_id = new.follower_id)
         and exists (select 1 from auth.users u where u.id = new.follower_id and u.email_confirmed_at is not null) then
        if sim.legacy_content_retired() then
          -- After the handover (20270117000000): decided by the link the joiner registered through, not by whom
          -- they follow first. The referrer's own audience link (a referral link for their own profile) is an
          -- own audience referral; any other referral link is a qualified referral. Same key: one award per joiner.
          if v_reg.creator_id = v_reg.referrer_id then
            perform sim.award(v_reg.referrer_id, 'own_audience_referral', 'referral:' || new.follower_id, null, null);
          else
            perform sim.award(v_reg.referrer_id, 'qualified_referral', 'referral:' || new.follower_id,
                              nullif(new.creator_id, v_reg.referrer_id), null);
          end if;
        elsif new.creator_id = v_reg.referrer_id then
          -- Founder decision (Nov 25): bringing someone to your own profile is
          -- recognized, never redeemable. Same key, so it happens once and a
          -- later follow can't add a redeemable referral on top.
          perform sim.award(v_reg.referrer_id, 'own_audience_referral', 'referral:' || new.follower_id, null, null);
        else
          perform sim.award(v_reg.referrer_id, 'qualified_referral', 'referral:' || new.follower_id, new.creator_id, null);
        end if;
      end if;
    end if;
  end if;
  return null;
end;
$$;


-- C1. The award rules as 20270116000000 wrote them, with the referral branch after the handover.
create or replace function sim.award_core(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set sim.reward_settings%rowtype;
  v_rule sim.point_rules%rowtype;
  v_conn sim.connection_rules%rowtype;
  v_unified boolean;
  v_since timestamptz;
  v_today integer;
  v_month integer;
  v_clique boolean := false;
  v_points integer;
  v_redeemable boolean;
  v_reason text;
  v_tracked boolean;
begin
  select * into v_set from sim.reward_settings where id;
  if v_set.paused or p_member is null then
    return;
  end if;
  -- The handover (20270116000000): once the new engine is in use, content and engagement actions earn nothing
  -- and record nothing here; referral awards are unaffected.
  if sim.legacy_content_stopped(p_action) then
    return;
  end if;
  -- Rewards consolidation (20270117000000): after the handover a referral is one award of its own rules, and a
  -- referral awarded under them has no separate recognition. A referral awarded before the handover keeps its
  -- original rules (its recognition follows its approval as before).
  if sim.legacy_content_retired() then
    if p_action in ('qualified_referral', 'own_audience_referral') then
      perform sim.referral_award(p_member, p_action, p_key, p_creator);
      return;
    elsif p_action = 'qualified_referral_recognition'
          and exists (select 1 from sim.points_ledger l
                      where l.id = pg_catalog.substring(p_key, '^referral-recognition:([0-9]+)$')::bigint
                        and l.source_key like 'referral:%' and l.economy) then
      return;
    end if;
  end if;
  select * into v_conn from sim.connection_rules c where c.version = v_set.rule_version;
  v_unified := v_set.unified_economy and v_conn.version is not null;
  -- One currency: the qualified referral is the one 20 CP award, and there is no separate recognition.
  if v_unified and p_action = 'qualified_referral_recognition' then
    return;
  end if;
  select * into v_rule from sim.point_rules r
  where r.version = v_set.rule_version
    and r.action = case when v_unified and p_action = 'qualified_referral' then 'qualified_referral_recognition' else p_action end;
  if not found or v_rule.points = 0 then
    return;
  end if;
  -- Never for your own content or yourself.
  if p_creator is not null and p_creator = p_member then
    return;
  end if;
  if exists (select 1 from sim.points_ledger l where l.source_key = p_key)
     or exists (select 1 from sim.unrewarded u where u.source_key = p_key) then
    return;
  end if;
  -- A share click earns nothing under a version that verifies shares, and only such a version knows verified shares.
  if p_action = 'external_share' and ((v_conn.version is not null and v_conn.share_requires_verification and p_key like 'share:%')
                                      or (v_conn.version is null and p_key like 'share-verified:%')) then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:' || p_member::text, 0));
  -- SP-GAM versions name their day (America/Toronto); earlier versions keep the server day.
  v_since := case when v_conn.version is not null then sim.day_start(v_conn.time_zone) else pg_catalog.date_trunc('day', pg_catalog.now()) end;
  -- Contributions to posts are tracked (limits recorded, one reward per member, post and action).
  v_tracked := v_conn.version is not null and p_action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post');
  if v_tracked and p_post is not null
     and exists (select 1 from sim.points_ledger l where l.member_id = p_member and l.action = p_action and l.post_id = p_post and l.reverses is null) then
    -- Undo and redo, or a second comment on the same post, never earn again.
    return;
  end if;
  -- The recognition follows a reviewed referral, which had its own limit. The per-action count of a tracked
  -- post action is an aggregate cap: skipped while aggregate_caps_enforced is false (referral counts always apply).
  if v_rule.daily_cap is not null and p_action <> 'qualified_referral_recognition'
     and (v_set.aggregate_caps_enforced or not v_tracked) then
    select count(*) into v_today from sim.points_ledger l
    where l.member_id = p_member and l.action = p_action and l.reverses is null
      and l.created_at >= v_since
      -- A restoration corrects an earlier entry; it is not a new contribution (20261209000000).
      and l.source_key not like 'restored:%';
    if v_today >= v_rule.daily_cap then
      v_reason := 'daily_limit';
    end if;
  end if;
  if v_reason is null and v_conn.version is not null and v_rule.clique_points is not null and p_creator is not null then
    -- The Clique multiplier: the creator has been in the member's Clique, continuously, for at least clique_min_age.
    v_clique := exists (select 1 from social.clique_members m
                        where m.fan_id = p_member and m.creator_id = p_creator and m.removed_at is null
                          and m.added_at <= pg_catalog.now() - v_conn.clique_min_age);
  end if;
  v_points := case when v_clique then v_rule.clique_points else v_rule.points end;
  -- At most daily_issuance_cap CP a day for contributions (only while aggregate caps are enforced).
  if v_reason is null and v_tracked and v_set.aggregate_caps_enforced
     and (select coalesce(sum(l.points), 0) from sim.points_ledger l
          where l.member_id = p_member and l.reverses is null and l.points > 0 and l.created_at >= v_since
            and l.source_key not like 'restored:%'
            and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post'))
         + v_points > v_conn.daily_issuance_cap then
    v_reason := 'daily_issuance_limit';
  end if;
  -- At most creator_daily_cap CP a day from one creator's content: its own check and its own setting.
  if v_reason is null and v_tracked and v_set.creator_cap_enforced and p_creator is not null
     and (select coalesce(sum(l.points), 0) from sim.points_ledger l
          where l.member_id = p_member and l.creator_id = p_creator and l.reverses is null and l.points > 0
            and l.created_at >= v_since and l.source_key not like 'restored:%'
            and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share'))
         + v_points > v_conn.creator_daily_cap then
    v_reason := 'creator_daily_limit';
  end if;
  if v_reason is not null then
    -- The action stands; it just isn't rewarded, now or later. The 200 and per-creator exclusions record the
    -- points the award would have been (decided after the Clique test); the per-action count is decided before it.
    if v_tracked then
      insert into sim.unrewarded (source_key, member_id, action, post_id, creator_id, reason, rule_version, points)
      values (p_key, p_member, p_action, p_post, p_creator, v_reason, v_set.rule_version,
              case when v_reason in ('daily_issuance_limit', 'creator_daily_limit') then v_points end)
      on conflict (source_key) do nothing;
    end if;
    return;
  end if;
  v_redeemable := case when not v_unified then v_rule.redeemable
                       when p_action = 'original_post' then v_set.original_posts_in_pool
                       else true end;
  if p_action = 'qualified_referral' then
    -- One referral award at a time across members, so the monthly budget can't be overshot (L4).
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:redeemable', 0));
    select coalesce(sum(l.points), 0) into v_month from sim.points_ledger l
    where l.redeemable and l.action = 'qualified_referral' and l.reverses is null and l.created_at > pg_catalog.date_trunc('month', pg_catalog.now());
    if v_month + v_points > v_set.monthly_redeemable_cap then
      return;
    end if;
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  values (p_member, p_action, v_points, v_redeemable,
          case when p_action = 'qualified_referral' then 'pending_review' else 'recognized' end,
          v_set.rule_version, p_key, p_creator, p_post, v_clique, v_unified)
  on conflict (source_key) do nothing;
end;
$$;


-- C2. The month close as 20261230000000 wrote it; after the handover it closes under the settlement rules.
create or replace function public.app_founder_close_month(p_month date)
returns table (settlement_id bigint, pool_cents bigint, points bigint, members integer, allocated_cents bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_month date := pg_catalog.date_trunc('month', p_month)::date;
  v_pool bigint;
  v_points bigint;
  v_id bigint;
  v_allocated bigint;
  v_n integer := 0;
  v_unified boolean := coalesce((select s.unified_economy from sim.reward_settings s where s.id), false);
begin
  -- Rewards consolidation (20270117000000): after the handover the month closes under the eight settlement rules.
  if sim.legacy_content_retired() then
    if p_month is null then
      raise exception 'month_not_over' using errcode = 'P0001';
    end if;
    return query select * from sim.close_month_consolidated(v_month, 'founder:' || v_uid);
    return;
  end if;
  if p_month is null or v_month >= pg_catalog.date_trunc('month', pg_catalog.now())::date then
    raise exception 'month_not_over' using errcode = 'P0001';
  end if;
  if exists (select 1 from sim.settlements s where s.month = v_month) then
    raise exception 'already_closed' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('splitpost:sim_close', 0));
  v_pool := sim.open_pool_cents();
  select coalesce(sum(o.points), 0) into v_points from sim.outstanding() o;
  insert into sim.settlements (month, pool_cents, points, closed_by) values (v_month, v_pool, v_points, 'founder:' || v_uid) returning id into v_id;
  if v_points > 0 and v_pool > 0 and not v_unified then
    -- Whole cents, rounding down; the remainder goes to the largest holder so the lines reconcile exactly.
    insert into sim.settlement_lines (settlement_id, member_id, points, value_cents)
    select v_id, x.member_id, x.points,
           x.cents + case when x.rn = 1 then v_pool - sum(x.cents) over () else 0 end
    from (
      select o.member_id, o.points, (v_pool * o.points / v_points) as cents,
             pg_catalog.row_number() over (order by o.points desc, o.member_id) as rn
      from sim.outstanding() o
    ) x;
    get diagnostics v_n = row_count;
    -- Settle exactly the points allocated: one settlement row per award.
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, reverses, settlement_id, economy)
    select l.member_id, l.action, -l.points, true, 'settled', l.rule_version, 'settle:' || l.id, l.creator_id, l.id, v_id, l.economy
    from sim.points_ledger l
    where l.redeemable and l.reverses is null and sim.in_pool(l.id);
  elsif v_points > 0 and v_pool > 0 then
    -- Unified economy: whole cents, rounding down, and only lines worth at least a cent; a member whose
    -- share rounds to nothing keeps their points for the next month, and the remainder stays in the pool.
    insert into sim.settlement_lines (settlement_id, member_id, points, value_cents)
    select v_id, o.member_id, o.points, v_pool * o.points / v_points
    from sim.outstanding() o
    where v_pool * o.points / v_points > 0;
    get diagnostics v_n = row_count;
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, reverses, settlement_id, economy)
    select l.member_id, l.action, -l.points, true, 'settled', l.rule_version, 'settle:' || l.id, l.creator_id, l.id, v_id, l.economy
    from sim.points_ledger l
    where l.redeemable and l.reverses is null and sim.in_pool(l.id)
      and exists (select 1 from sim.settlement_lines sl where sl.settlement_id = v_id and sl.member_id = l.member_id);
    -- A qualified member's new allocation unlocks as it settles (subject to holds); everyone else's stays locked.
    perform sim.release_qualified(x.member_id)
    from (select distinct sl.member_id from sim.settlement_lines sl where sl.settlement_id = v_id and sl.member_id is not null) x;
  end if;
  select coalesce(sum(sl.value_cents), 0) into v_allocated from sim.settlement_lines sl where sl.settlement_id = v_id;
  if v_points > 0 and v_pool > 0 and (case when v_unified then v_allocated > v_pool else v_allocated <> v_pool end) then
    raise exception 'does_not_reconcile' using errcode = 'P0001';
  end if;
  return query select v_id, v_pool, v_points, v_n, v_allocated;
end;
$$;


-- C2. Points waiting for the next close (sim.outstanding as 20261230000000 wrote it, the consolidated set after the handover).
create or replace function sim.outstanding()
returns table (member_id uuid, points bigint)
language sql
stable
set search_path = ''
as $$
  select l.member_id, sum(l.points)::bigint
  from sim.points_ledger l
  where not sim.legacy_content_retired() and l.redeemable and l.reverses is null and sim.in_pool(l.id)
  group by l.member_id
  union all
  -- After the handover (20270117000000): what the next close would take, both ledgers.
  select c.member_id, sum(c.points)::bigint
  from sim.settlement_candidates(pg_catalog.now(), null) c
  where sim.legacy_content_retired()
  group by c.member_id;
$$;


-- C3. sim.released as 20261218000000 wrote it; after the handover a supporter needs no qualification.
create or replace function sim.released(p_member uuid, p_audience text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_audience = 'consumer' and sim.legacy_content_retired()
              -- Supporter qualification retired (20270117000000): a supporter's allocation is no longer locked
              -- behind it; standing and holds still apply.
              then sim.in_good_standing(p_member) and not sim.account_held(p_member)
              else sim.qualification_status(p_member, p_audience) = 'qualified' end;
$$;


-- C3. No new supporter qualification after the handover (creator qualification unchanged).
create or replace function sim.check_qualification(p_member uuid, p_audience text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version sim.goal_versions%rowtype;
begin
  if p_audience = 'consumer' and coalesce((select s.unified_economy from sim.reward_settings s where s.id), false) then
    return false;
  end if;
  -- Supporter qualification retired (20270117000000): no new supporter qualification after the handover.
  if p_audience = 'consumer' and sim.legacy_content_retired() then
    return false;
  end if;
  if exists (select 1 from sim.qualifications q where q.member_id = p_member and q.audience = p_audience) then
    return true;
  end if;
  select * into v_version from sim.goal_versions g where g.audience = p_audience order by g.id desc limit 1;
  if not found or not sim.in_good_standing(p_member)
     or not sim.goals_met(sim.goal_values(p_member, p_audience), v_version.targets, sim.goal_metrics(p_audience)) then
    return false;
  end if;
  insert into sim.qualifications (member_id, audience, version_id) values (p_member, p_audience, v_version.id)
  on conflict (member_id, audience) do nothing;
  return true;
end;
$$;


create or replace function sim.check_connection_qualification(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version bigint;
begin
  if p_member is null or sim.legacy_content_retired() or not coalesce((select s.unified_economy from sim.reward_settings s where s.id), false)
     or exists (select 1 from sim.qualifications q where q.member_id = p_member and q.audience = 'consumer') then
    return;
  end if;
  select g.id into v_version from sim.goal_versions g where g.audience = 'consumer' order by g.id desc limit 1;
  if v_version is null or sim.qualifying_score(p_member) < (sim.connection_settings()).qualification_target
     or not sim.in_good_standing(p_member) or not sim.eligible_member(p_member) then
    return;
  end if;
  insert into sim.qualifications (member_id, audience, version_id, basis) values (p_member, 'consumer', v_version, 'connection_score')
  on conflict (member_id, audience) do nothing;
end;
$$;


-- C3. The founder queue as 20261219000000 wrote it, without supporters after the handover.
create or replace function public.app_founder_progression_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
begin
  perform v_uid;
  return pg_catalog.jsonb_build_object(
    'members', coalesce((select pg_catalog.jsonb_agg(x.j order by x.flagged desc, x.met) from (
                 select q.qualified_at as met, pg_catalog.cardinality(c.concerns) > 0 as flagged,
                   pg_catalog.jsonb_build_object(
                     'member_id', q.member_id, 'username', p.username, 'audience', q.audience, 'goals_met_at', q.qualified_at,
                     'version_id', q.version_id, 'status', sim.qualification_status(q.member_id, q.audience),
                     'routine', pg_catalog.cardinality(c.concerns) = 0,
                     'concerns', pg_catalog.to_jsonb(c.concerns),
                     'pending_reason', case
                       when sim.qualification_status(q.member_id, q.audience) <> 'under_review' then null
                       when pg_catalog.cardinality(c.concerns) = 0 then 'Every milestone met and every routine check passed: waiting for your approval'
                       else 'Flagged for review: ' || pg_catalog.array_to_string(c.concerns, '; ') end,
                     'waiting_hours', case when sim.qualification_status(q.member_id, q.audience) = 'under_review'
                                           then pg_catalog.floor(extract(epoch from (pg_catalog.now() - q.qualified_at)) / 3600)::int end) as j
                 from sim.qualifications q
                 left join public.profiles p on p.id = q.member_id
                 cross join lateral (select sim.review_concerns(q.member_id) as concerns) c
                 -- Supporters leave the queue once supporter qualification is retired (20270117000000).
                 where not (q.audience = 'consumer' and sim.legacy_content_retired())) x), '[]'::jsonb),
    'holds', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', h.id, 'username', p.username, 'scope', h.scope, 'revenue_entry_id', h.revenue_entry_id, 'settlement_id', h.settlement_id,
               'reason', h.reason, 'evidence_ref', h.evidence_ref, 'justification', h.justification, 'placed_at', h.placed_at) order by h.placed_at)
             from sim.financial_holds h left join public.profiles p on p.id = h.member_id
             where not exists (select 1 from sim.financial_hold_releases x where x.hold_id = h.id)), '[]'::jsonb),
    'decisions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                   'username', p.username, 'audience', d.audience, 'decision', d.decision, 'reason', d.reason,
                   'evidence_ref', d.evidence_ref, 'decided_at', d.decided_at) order by d.id desc)
                 from (select * from sim.qualification_decisions order by id desc limit 50) d
                 left join public.profiles p on p.id = d.member_id), '[]'::jsonb),
    'metrics', (select pg_catalog.jsonb_build_object(
                  'under_review', count(*) filter (where sim.qualification_status(q.member_id, q.audience) = 'under_review'),
                  'routine_waiting', count(*) filter (where sim.qualification_status(q.member_id, q.audience) = 'under_review'
                                                       and pg_catalog.cardinality(sim.review_concerns(q.member_id)) = 0),
                  'flagged_waiting', count(*) filter (where sim.qualification_status(q.member_id, q.audience) = 'under_review'
                                                       and pg_catalog.cardinality(sim.review_concerns(q.member_id)) > 0),
                  'oldest_waiting_hours', pg_catalog.floor(extract(epoch from (pg_catalog.now() - min(q.qualified_at)
                                          filter (where sim.qualification_status(q.member_id, q.audience) = 'under_review'))) / 3600)::int,
                  'approved', (select count(*) from sim.qualification_decisions d where d.decision = 'approved'),
                  'revoked', (select count(*) from sim.qualification_decisions d where d.decision = 'revoked'),
                  'restored', (select count(*) from sim.qualification_decisions d where d.decision = 'restored'),
                  'decisions_7d', (select count(*) from sim.qualification_decisions d where d.decided_at > pg_catalog.now() - interval '7 days'),
                  'median_turnaround_hours', (select pg_catalog.round((pg_catalog.percentile_cont(0.5) within group (
                                                order by extract(epoch from (d.decided_at - q2.qualified_at)) / 3600))::numeric, 1)
                                              from sim.qualification_decisions d
                                              join sim.qualifications q2 on q2.member_id = d.member_id and q2.audience = d.audience
                                              where d.decision = 'approved'),
                  'revocation_rate', case when (select count(*) from sim.qualification_decisions d where d.decision = 'approved') = 0 then null
                                          else pg_catalog.round((select count(*) from sim.qualification_decisions d where d.decision = 'revoked')::numeric
                                                 / (select count(*) from sim.qualification_decisions d where d.decision = 'approved'), 3) end)
                from sim.qualifications q
                where not (q.audience = 'consumer' and sim.legacy_content_retired())));
end;
$$;


-- C4. The points balance as 20270110000000 wrote it, with the consolidated keys after the handover.
create or replace function public.app_points_balance()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('clique_loyalty') then
    return pg_catalog.jsonb_build_object('available', false);
  end if;
  return pg_catalog.jsonb_build_object('available', true) || sim.loyalty_points_balance(v_uid)
      -- Rewards consolidation (20270117000000), after the handover only.
      || sim.consolidated_points(v_uid);
end;
$$;


-- C4. app_features as 20270116000000 wrote it, one key added.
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
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;


-- C1. The founder's connection overview as 20261230000000 wrote it, with the points mix after the handover.
create or replace function public.app_founder_connection_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_conn sim.connection_rules := sim.connection_settings();
  v_set sim.reward_settings%rowtype;
  v_active bigint;
  v_unsettled bigint;
begin
  perform v_uid;
  select * into v_set from sim.reward_settings where id;
  select count(*) into v_active from ops.member_access a
  where a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now()) and a.cohort not in ('tester', 'founder');
  select coalesce(sum(o.points), 0) into v_unsettled from sim.outstanding() o;
  return (
    with l as (
      select x.* from sim.points_ledger x
      where (not x.redeemable or x.economy or x.action = 'qualified_referral')
        and not exists (select 1 from ops.member_access a where a.user_id = x.member_id and a.cohort = 'tester')
    ), awards as (
      select * from l where l.reverses is null and l.points > 0
    ), scores as (
      select a.user_id, sim.connection_score(a.user_id) as score, sim.qualifying_score(a.user_id) as qualifying from ops.member_access a
      where a.status = 'active' and (a.expires_at is null or a.expires_at > pg_catalog.now()) and a.cohort not in ('tester', 'founder')
    )
    select pg_catalog.jsonb_build_object(
      'generated_at', pg_catalog.now(),
      'rule_version', v_set.rule_version,
      'settings', pg_catalog.jsonb_build_object(
        'unified_economy', v_set.unified_economy,
        'original_posts_in_pool', v_set.original_posts_in_pool,
        'clique_multiplier', v_conn.clique_multiplier,
        'clique_min_age_hours', (extract(epoch from v_conn.clique_min_age) / 3600)::integer,
        'daily_issuance_cap', v_conn.daily_issuance_cap,
        'creator_daily_cap', v_conn.creator_daily_cap,
        'video_required_share', v_conn.video_required_share,
        'video_min_seconds', v_conn.video_min_seconds,
        'share_requires_verification', v_conn.share_requires_verification,
        'qualification_target', v_conn.qualification_target,
        'time_zone', v_conn.time_zone,
        'source', v_conn.source,
        'profile_scores', ops.feature_on('profile_scores')),
      -- Awards by action (Clique, reversals, net). Test accounts excluded throughout.
      'actions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'action', x.action, 'awards', x.awards, 'clique_awards', x.clique_awards, 'reversals', x.reversals, 'net_points', x.net_points)
                    order by x.action)
                 from (select l.action,
                              count(*) filter (where l.reverses is null and l.points > 0) as awards,
                              count(*) filter (where l.reverses is null and l.points > 0 and l.clique) as clique_awards,
                              count(*) filter (where l.reverses is not null and l.points < 0 and l.status <> 'settled') as reversals,
                              sum(l.points) filter (where l.status <> 'settled') as net_points
                       from l group by l.action) x), '[]'::jsonb),
      -- Daily CP by activity, the last 14 days (Toronto).
      'daily', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('day', d.day, 'action', d.action, 'points', d.points, 'clique_points', d.cp) order by d.day, d.action)
                from (select (a.created_at at time zone v_conn.time_zone)::date as day, a.action, sum(a.points) as points,
                             sum(a.points) filter (where a.clique) as cp
                      from awards a where a.created_at >= pg_catalog.now() - interval '14 days' group by 1, 2) d), '[]'::jsonb),
      'general_points', (select coalesce(sum(a.points) filter (where not a.clique), 0) from awards a),
      'clique_points', (select coalesce(sum(a.points) filter (where a.clique), 0) from awards a),
      'video_completion_awards', (select count(*) from awards a where a.action = 'video_completion'),
      'average_score_per_active_member', case when v_active > 0 then (select round(avg(s.score), 1) from scores s) else 0 end,
      'levels', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', lv.level, 'name', lv.name, 'threshold', lv.threshold,
                   'members', (select count(*) from scores s where (sim.connection_level(s.score) ->> 'level')::integer = lv.level))
                   order by lv.level)
                 from sim.connection_levels lv where lv.version = v_conn.version),
      -- At the target without held points (points under review never count toward qualification).
      'members_at_target', (select count(*) from scores s where s.qualifying >= v_conn.qualification_target),
      'members_at_target_with_held_points', (select count(*) from scores s where s.score >= v_conn.qualification_target and s.qualifying < v_conn.qualification_target),
      -- Days from a member's first award to the award that took them past the target (held awards left out).
      'median_days_to_target', (select pg_catalog.percentile_cont(0.5) within group (order by t.days) from (
                                  select extract(epoch from (min(c.created_at) filter (where c.running >= v_conn.qualification_target) - min(c.created_at))) / 86400 as days
                                  from (select a.member_id, a.created_at, sum(a.points) over (partition by a.member_id order by a.id) as running
                                        from awards a where (not a.redeemable or a.economy) and sim.award_state(a.id) in ('recognized', 'approved', 'settled')
                                          and not sim.award_held(a.id)) c
                                  group by c.member_id
                                  having max(c.running) >= v_conn.qualification_target) t),
      'members_hitting_limits_today', (select count(distinct u.member_id) from sim.unrewarded u
                                       where u.reason in ('daily_limit', 'daily_issuance_limit', 'creator_daily_limit')
                                         and u.created_at >= sim.day_start(v_conn.time_zone)
                                         and not exists (select 1 from ops.member_access a where a.user_id = u.member_id and a.cohort = 'tester')),
      'unrewarded_by_reason', coalesce((select pg_catalog.jsonb_object_agg(x.reason, x.n) from (
                                select u.reason, count(*) as n from sim.unrewarded u
                                where not exists (select 1 from ops.member_access a where a.user_id = u.member_id and a.cohort = 'tester')
                                group by u.reason) x), '{}'::jsonb),
      -- Concentration: the largest single member's and creator's share of contribution CP.
      'top_member_share_pct', (select coalesce(round(100.0 * max(x.p) / nullif(sum(x.p), 0), 1), 0) from (
                                 select sum(a.points) as p from awards a group by a.member_id) x),
      'top_creator_share_pct', (select coalesce(round(100.0 * max(x.p) / nullif(sum(x.p), 0), 1), 0) from (
                                  select sum(a.points) as p from awards a where a.creator_id is not null group by a.creator_id) x),
      'flags', (select count(*) from sim.integrity_flags f
                where not exists (select 1 from ops.member_access a where a.user_id = f.member_id and a.cohort = 'tester')),
      'held_awards', (select count(*) from sim.award_holds h where sim.award_held(h.award_id)),
      'reversed_awards', (select count(*) from l where l.reverses is not null and l.points < 0 and l.status in ('reversal', 'rejected')),
      'referral_share_pct', (select coalesce(round(100.0 * sum(a.points) filter (where a.action in ('qualified_referral', 'qualified_referral_recognition', 'own_audience_referral'))
                                     / nullif(sum(a.points), 0), 1), 0) from awards a where (not a.redeemable or a.economy)),
      -- Dilution: CP in the pool per simulated pool dollar (null without funds).
      'pool', pg_catalog.jsonb_build_object('open_pool_cents', sim.open_pool_cents(), 'points_in_pool', v_unsettled,
                'points_per_dollar', case when sim.open_pool_cents() > 0 then round(v_unsettled * 100.0 / sim.open_pool_cents(), 2) end),
      -- Engagement on content: rewarded (incentivized) versus not, so reports can tell them apart. Ads are never incentivized.
      'incentivized', pg_catalog.jsonb_build_object(
        'rewarded_interactions', (select count(*) from awards a where a.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share')),
        'unrewarded_interactions', (select count(*) from sim.unrewarded u where u.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share')),
        'ad_interactions_incentivized', false),
      -- The North Star (WACCC), this Monday-to-Sunday week, unchanged.
      'waccc_this_week', (select count(*) from ops.connections(ops.week_start(pg_catalog.now()), pg_catalog.now()) c where not c.test))
      -- 20270117000000, after the handover: points from referrals versus qualified consumption.
      || sim.founder_points_mix());
end;
$$;


-- C5. The reading rules in force as 20270106000000 wrote it; after the handover reading-v1 reads as reading-v2.
create or replace function sim.reading_rules_current()
returns sim.reading_rules
language sql
stable
security definer
set search_path = ''
as $$
  select r.* from sim.reading_rules r
  order by (r.version = (select case when sim.legacy_content_retired() and s.rule_version = 'reading-v1'
                                           and exists (select 1 from sim.reading_rules x where x.version = 'reading-v2')
                                      then 'reading-v2' else s.rule_version end
                           from sim.reading_settings s where s.id)) desc, r.created_at desc, r.version desc
  limit 1;
$$;

