-- SP-UX-003 UX-08 / UX-09: Discover eligibility (founder decision D7, Dec 5,
-- 2026; docs/sp-ux-003/IMPLEMENTATION-REGISTER.md sections 1 and 5). Held from
-- member Production (supabase/members-held-migrations.txt) until the founder
-- authorizes it there; applied to staging as usual.
--
-- Root cause (register section 5): every Discover read required a legacy
-- topic (posts.topic joined to social.topics), so a post whose creator skipped
-- the optional topic, or chose a subject with no legacy slug (relationships,
-- career, growth, community, stories), was invisible to every member without
-- preferences, and For you could be empty in a small pilot.
--
-- D7: an eligible post is admitted with or without a topic. Eligible means,
-- exactly as before: live (not deleted, never hidden: a hide sets deleted_at),
-- under 30 days old, not the member's own, its creator a visible member (no
-- block either way, not suspended, active membership) whom the member neither
-- follows nor mutes (and, where it applied before, not a post the member saved,
-- commented on or reposted). A post's topic, for matching and labels, is its
-- legacy topic, else the subject its creator chose (an accepted creator label,
-- facet interest, 20270117000000), else none. Categorized posts still match the
-- member's interests first; an uncategorized post is general exploration:
-- shown to a member without interests like any other recent post, and to a
-- member with interests only outside them (tier 2, "outside your interests").
--
--   1. discover.creator_subjects: gated on creator_profiles (the switch under
--      which a creator can set a subject) instead of goal_discover, so the
--      subject a creator chose counts in every Discover read.
--   2. discover.explain and discover.rank (goal_discover on, ranked For you):
--      a post with neither topic nor subject takes part as exploration, never
--      as relevant, with one shared topic cap; its explanation names no topic.
--   3. public.app_discover_feed (today's For you, and For you's fallback for a
--      member without signals), public.app_discover_content and
--      public.app_discover_empty_reason: the same signatures, the D7
--      eligibility; the empty reason no longer answers no_topics (no post is
--      left out for lacking a topic any more).
--   4. New reads, each with a fallback in the app (config/rpc-ahead-of-production.json):
--      public.app_discover_topics(): the topics Discover offers: the 22
--      subjects of the active taxonomy (creator_profiles on), else the 17
--      legacy topics, each with its source;
--      public.app_discover_topic_posts(topic): eligible posts of one topic
--      (a subject id or a legacy slug): its legacy slug or its creator
--      subject, whatever the member's interests;
--      public.app_discover_people_cards(query, interest, limit): the People
--      grid: app_discover_people's members (same visibility, search and
--      narrowing), each with what they post about (public creator subjects,
--      then social.creator_topics, then the topics of their own live posts;
--      never their personal interests), a public value statement (why follow,
--      else the bio; hidden details never) and a reason code.
--
-- Nothing here reads likes, views, points, rewards, ads, the focus store,
-- aspirations or any private creator profile field.

-- ---------------------------------------------------------------------------
-- 1. The creator subject reader, gated on creator_profiles.

create or replace function discover.creator_subjects(p_posts uuid[], p_version bigint)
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
    and ops.feature_on('creator_profiles')
  order by x.post_id, x.id;
$$;
comment on function discover.creator_subjects(uuid[], bigint) is 'The creator-chosen subject of each given visible post (an accepted creator interest label, any of the 22 subjects), only while creator_profiles is on (20270117000000; gated on creator_profiles instead of goal_discover by 20270118100000, D7). Read by every Discover read. Server use only; reads no member data.';
revoke all on function discover.creator_subjects(uuid[], bigint) from public, anon, authenticated, service_role;

-- The one way today's Discover reads a post's creator subject (D7): the subject of each given post in the active
-- taxonomy version, with its label and its legacy slug (null for relationships, career, growth, community, stories).
-- Through discover.creator_subjects only, so creator_profiles gates it. Server use only; reads no member data.
create function discover.post_subjects(p_posts uuid[])
returns table (post_id uuid, node_id text, label text, legacy_slug text)
language sql
stable
set search_path = ''
as $$
  select cs.post_id, cs.node_id, cs.label, n.legacy_slug
  from discover.creator_subjects(p_posts, taxonomy.active_version()) cs
  left join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = cs.node_id;
$$;
comment on function discover.post_subjects(uuid[]) is 'D7 (20270118100000): the creator subject of each given visible post in the active taxonomy version (id, label, legacy slug), through discover.creator_subjects (creator_profiles on). The only part of the discover schema today''s Discover reads (app_discover_feed, app_discover_content, app_discover_empty_reason, app_discover_topic_posts). Server use only; reads no member data.';
revoke all on function discover.post_subjects(uuid[]) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Ranked For you: an uncategorized post is exploration, and is explained without a topic.

create or replace function discover.explain(p_source text, p_cold boolean, p_label text, p_sensitivity text, p_generic boolean)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'kind', case when p_source in ('declared_interest', 'aspiration', 'dimension', 'dimension_interest', 'capability') then 'interest'
                 when p_source = 'behavioural' then 'activity'
                 when p_source = 'cold_start' or (p_source = 'explore' and p_cold) then 'new_creator'
                 else 'explore' end,
    'label', case when p_generic and p_sensitivity = 'high' then null else p_label end,
    'text', case
      when p_source = 'cold_start' or (p_source = 'explore' and p_cold) then
        case when (p_generic and p_sensitivity = 'high') or p_label is null then 'New creator on Splitpost' else 'New creator in ' || p_label end
      -- D7 (20270118100000): a post with no topic is named as what it is, never given one.
      when p_source = 'explore' then coalesce('Something new: ' || p_label, 'Something new to explore')
      when p_generic and p_sensitivity = 'high' then 'Picked for what matters to you'
      when p_source = 'behavioural' then 'Because you''ve enjoyed posts about ' || p_label
      else 'Because you''re into ' || p_label end);
$$;
comment on function discover.explain(text, boolean, text, text, boolean) is 'The explanation of a ranked Discover item: kind (interest, activity, new_creator, explore), label and text. A high-sensitivity label is never named when explain_sensitive_generic is on; a post with no topic (D7, 20270118100000) is explained without one. Server use only.';
revoke all on function discover.explain(text, boolean, text, text, boolean) from public, anon, authenticated, service_role;

-- Ranking: a post without a legacy topic takes part through its creator subject, and one with neither as exploration.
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
  -- A post with no legacy topic takes part through its creator subject (20270117000000); a post with neither takes part
  -- as exploration under the empty key '' (D7, 20270118100000): never relevant, one shared topic cap.
  csub as (
    select cs.* from discover.creator_subjects(array(select base.id from base where base.topic is null), v_ver) cs
  ),
  cand as (
    select base.id, base.author_id, base.created_at, coalesce(base.topic, csub.node_id, '') as topic,
           coalesce(base.topic_label, csub.label) as topic_label
    from base left join csub on csub.post_id = base.id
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
comment on function discover.rank(uuid, integer, jsonb) is 'The intentional Discover ranking (FR-01 proposal, 16-DISCOVER-RANKING.md), over visible posts with a topic, a creator-chosen subject (20270117000000) or neither (exploration only, D7, 20270118100000): relevance from the member''s targets, creator subject and opted-in observed creator bonuses, chosen perspectives, freshness, exploration, diversity and fair creator exposure with cold start, under the active (unapproved) parameters. Never likes, views, opens, shares, follower counts, points, ledgers, rewards, earnings or ads. Server use only.';
revoke all on function discover.rank(uuid, integer, jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Today's For you (and For you's fallback), topic browsing and the empty reason: the D7 eligibility.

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
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_declared text[];
  v_affinity text[];
  v_engaged uuid[];
  v_has_d boolean;
  -- The creator subjects of recent posts without a legacy topic (D7): post, subject id, label, legacy slug.
  sj_id uuid[]; sj_node text[]; sj_label text[]; sj_slug text[];
  t1_id uuid[]; t1_topic text[]; t1_src text[]; t1_used boolean[];
  t2_id uuid[]; t2_topic text[]; t2_used boolean[];
  d_id uuid[] := '{}'; d_src text[] := '{}'; d_tier integer[] := '{}';
  pg_id uuid[] := '{}'; pg_src text[] := '{}'; pg_tier integer[] := '{}';
  v_counts jsonb := '{}';
  v_floor integer;
  v_reserved uuid[] := '{}';
  v_cap integer;
  v_explored integer := 0;
  v_t1_n integer := 0;
  v_aff_n integer := 0;
  v_pos integer;
  v_q integer;
  i integer;
  v_pick uuid;
  v_pick_topic text;
  v_pick_src text;
  v_pick_tier integer;
begin
  if p_topic is not null and not exists (select 1 from social.topics t where t.slug = p_topic and t.active) then
    raise exception 'unknown_topic' using errcode = 'P0001';
  end if;
  select coalesce(pg_catalog.array_agg(ps.post_id), '{}'), coalesce(pg_catalog.array_agg(ps.node_id), '{}'),
         coalesce(pg_catalog.array_agg(ps.label), '{}'), coalesce(pg_catalog.array_agg(ps.legacy_slug), '{}')
    into sj_id, sj_node, sj_label, sj_slug
  from discover.post_subjects(array(select s.id from social.posts s
                                    where s.deleted_at is null and s.topic is null
                                      and s.created_at > pg_catalog.now() - interval '30 days')) ps;
  -- While discover_affinity is off, and always for a chosen topic: the order of 20261231500000, with the D7 eligibility.
  if p_topic is not null or not ops.feature_on('discover_affinity') then
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  return query
  -- D7 (20270118100000): live posts under 30 days old, with or without a topic, from visible members (no block
  -- either way, not suspended) the member doesn't follow or mute, never their own. A post's topic is its legacy
  -- topic, else its creator subject; one with neither is outside the member's interests (tier 2) when they have any.
  with candidates as (
    select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
           case when p_topic is not null or not v_has_interests
                  or exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = coalesce(s.topic, sj.slug))
                then 1 else 2 end as t
    from social.posts s
    left join unnest(sj_id, sj_slug) as sj(post_id, slug) on sj.post_id = s.id
    where s.deleted_at is null
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and (p_topic is null or s.topic = p_topic or (s.topic is null and sj.slug = p_topic))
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
  ),
  -- M's order inside each band (tier, round): the daily rotation, then recency.
  placed as (
    select e.post_id, e.t, e.nth,
           pg_catalog.row_number() over (partition by e.t, e.nth
                                         order by pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id) as band_pos,
           s.created_at > pg_catalog.now() - interval '7 days' as recent
    from chosen e
    join social.posts s on s.id = e.post_id
    join social.visible_members p on p.id = s.author_id
  ),
  -- The bounded repost nudge: at most 2 places, inside the band only.
  nudged as (
    select x.post_id, x.t, x.nth, x.band_pos,
           case when x.recent then coalesce(l.places, 0) else 0 end as lift
    from placed x
    left join social.discover_repost_lift((select pg_catalog.array_agg(y.post_id) from placed y)) l on l.post_id = x.post_id
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, coalesce(tp.label, sj.label),
         case
           when e.t = 2 then 'New on Splitpost, outside your interests' || coalesce(': ' || coalesce(tp.label, sj.label), '')
           when p_topic is not null then 'In ' || coalesce(tp.label, sj.label) || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || coalesce(tp.label, sj.label)
           else coalesce('New in ' || coalesce(tp.label, sj.label) || '. Choose interests to tailor this',
                         'New on Splitpost. Choose interests to tailor this')
         end,
         e.t
  from nudged e
  join social.posts s on s.id = e.post_id
  join social.visible_members p on p.id = s.author_id
  left join social.topics tp on tp.slug = s.topic
  left join unnest(sj_id, sj_label) as sj(post_id, label) on sj.post_id = s.id
  -- Tier first, then the round (every creator's newest post before anyone's
  -- second); within that band, M's position less the repost lift (a tie goes
  -- to the lifted post, then to M's position). Never likes, views, followers,
  -- a score, points or rewards.
  order by e.t, e.nth, e.band_pos - e.lift, e.lift desc, e.band_pos
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
    return;
  end if;

  -- discover_affinity on, For you (proposal section 4).
  v_declared := array(select mt.topic from social.member_topics mt join social.topics t on t.slug = mt.topic and t.active
                      where mt.user_id = v_uid);
  v_has_d := pg_catalog.cardinality(v_declared) > 0;
  -- Empty while the member turned personalisation off (proposal 4.1, 4.2).
  v_affinity := social.discover_learned_topics(v_uid);
  -- Posts the member saved, commented on or ever reposted (even undone) are
  -- never shown here again. Likes are not used, even to exclude.
  v_engaged := array(select sv.post_id from social.saves sv where sv.member_id = v_uid
                     union select c.post_id from social.comments c where c.author_id = v_uid and c.deleted_at is null
                     union select rf.post_id from social.repost_firsts rf where rf.reposter_id = v_uid
                     union select r.post_id from social.reposts r where r.reposter_id = v_uid);

  v_floor := case when v_has_d then v_limit / 7 else 0 end;

  -- The exploration places are reserved first (proposal 3, at least floor(L / 7)
  -- of a page): the first tier 2 posts in tier 2's own order (each topic's
  -- first post before any topic's second; at most 2 per creator; the daily
  -- rotation, recency and the repost lift), chosen BEFORE a creator's two
  -- places are taken by their tier 1 posts. D7: a post with no topic is
  -- exploration, its topic the empty key '' (one shared topic round and cap).
  if v_floor > 0 then
    v_reserved := array(
      with c as (
        select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
               coalesce(s.topic, sj.slug, sj.node_id, '') as post_topic,
               pg_catalog.row_number() over (partition by s.author_id order by s.created_at desc, s.id desc) as nth2
        from social.posts s
        join social.visible_members vm on vm.id = s.author_id
        left join unnest(sj_id, sj_node, sj_slug) as sj(post_id, node_id, slug) on sj.post_id = s.id
        where s.deleted_at is null
          and s.author_id <> v_uid
          and s.created_at > pg_catalog.now() - interval '30 days'
          and not (s.id = any (v_engaged))
          and not (coalesce(s.topic, sj.slug, '') = any (v_declared))
          and not (coalesce(s.topic, sj.slug, '') = any (v_affinity))
          and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
          and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
      ),
      b as (
        select c.*,
               pg_catalog.row_number() over (partition by c.nth2
                                             order by pg_catalog.md5(c.creator_id::text || v_day), c.posted_at desc, c.post_id) as band_pos,
               c.posted_at > pg_catalog.now() - interval '7 days' as recent
        from c
        where c.nth2 <= 2
      ),
      r as (
        select b.post_id, b.nth2, b.band_pos,
               case when b.recent then coalesce(l.places, 0) else 0 end as lift,
               pg_catalog.row_number() over (partition by b.post_topic order by b.nth2, b.band_pos) as topic_round
        from b
        left join social.discover_repost_lift((select pg_catalog.array_agg(z.post_id) from b z)) l on l.post_id = b.post_id
      )
      select r.post_id from r
      order by r.topic_round, r.nth2, r.band_pos - r.lift, r.lift desc, r.band_pos
      limit v_floor);
  end if;

  -- The two queues, each in its order (proposal 4.4, 4.5); the reserved exploration posts lead tier 2.
  select pg_catalog.array_agg(q.post_id order by q.nth, q.src_rank * v_has_d::integer, q.band_pos - q.lift - q.nudge, q.lift desc, q.band_pos) filter (where q.t = 1),
         pg_catalog.array_agg(q.post_topic order by q.nth, q.src_rank * v_has_d::integer, q.band_pos - q.lift - q.nudge, q.lift desc, q.band_pos) filter (where q.t = 1),
         pg_catalog.array_agg(q.src order by q.nth, q.src_rank * v_has_d::integer, q.band_pos - q.lift - q.nudge, q.lift desc, q.band_pos) filter (where q.t = 1),
         pg_catalog.array_agg(q.post_id order by pg_catalog.array_position(v_reserved, q.post_id) nulls last, q.topic_round, q.nth, q.band_pos - q.lift, q.lift desc, q.band_pos) filter (where q.t = 2),
         pg_catalog.array_agg(q.post_topic order by pg_catalog.array_position(v_reserved, q.post_id) nulls last, q.topic_round, q.nth, q.band_pos - q.lift, q.lift desc, q.band_pos) filter (where q.t = 2)
    into t1_id, t1_topic, t1_src, t2_id, t2_topic
  from (
    -- The eligibility of 20261231500000 with D7 (live, with or without a
    -- topic, under 30 days old, not the member's own, creator visible, not
    -- followed, not muted), less the member's engaged posts.
    with candidates as (
      select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at,
             coalesce(s.topic, sj.slug, sj.node_id, '') as post_topic,
             case when coalesce(s.topic, sj.slug) = any (v_declared) then 'declared'
                  when coalesce(s.topic, sj.slug) = any (v_affinity) then 'affinity'
                  when not v_has_d then 'open'
                  else 'explore' end as src
      from social.posts s
      join social.visible_members vm on vm.id = s.author_id
      left join unnest(sj_id, sj_node, sj_slug) as sj(post_id, node_id, slug) on sj.post_id = s.id
      where s.deleted_at is null
        and s.author_id <> v_uid
        and s.created_at > pg_catalog.now() - interval '30 days'
        and not (s.id = any (v_engaged))
        and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
        and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
    ),
    classed as (
      select c.*, case when c.src = 'explore' then 2 else 1 end as t, case when c.src = 'affinity' then 1 else 0 end as src_rank
      from candidates c
    ),
    -- At most two per creator across the page: a reserved exploration post first, then their tier 1 posts
    -- (declared before affinity), newest first.
    capped as (
      select k.*, pg_catalog.row_number() over (partition by k.creator_id
                                                order by (k.post_id = any (v_reserved)) desc, k.t, k.src_rank, k.posted_at desc, k.post_id desc) as nth
      from classed k
    ),
    -- Inside each band (tier and round): the daily rotation, then recency.
    placed as (
      select x.*,
             pg_catalog.row_number() over (partition by x.t, x.nth
                                           order by pg_catalog.md5(x.creator_id::text || v_day), x.posted_at desc, x.post_id) as band_pos,
             x.posted_at > pg_catalog.now() - interval '7 days' as recent
      from capped x
      where x.nth <= 2
    )
    select y.post_id, y.post_topic, y.src, y.t, y.nth, y.src_rank, y.band_pos,
           -- The repost lift of 20261231500000 (0 to 2 places, posts under 7 days old).
           case when y.recent then coalesce(l.places, 0) else 0 end as lift,
           -- Without declared interests, an affinity post moves at most 1 place in its round.
           case when y.src = 'affinity' and not v_has_d then 1 else 0 end as nudge,
           -- Exploration: each topic's first post before any topic's second.
           pg_catalog.row_number() over (partition by y.t, y.post_topic order by y.nth, y.band_pos) as topic_round
    from placed y
    left join social.discover_repost_lift((select pg_catalog.array_agg(z.post_id) from placed z)) l on l.post_id = y.post_id
  ) q;
  t1_id := coalesce(t1_id, '{}'); t1_topic := coalesce(t1_topic, '{}'); t1_src := coalesce(t1_src, '{}');
  t2_id := coalesce(t2_id, '{}'); t2_topic := coalesce(t2_topic, '{}');
  t1_used := pg_catalog.array_fill(false, array[pg_catalog.cardinality(t1_id)]);
  t2_used := pg_catalog.array_fill(false, array[pg_catalog.cardinality(t2_id)]);

  -- Page assembly (proposal 4.6): an exploration place at every 7th position
  -- (floor(L / 7) of them, only with declared interests), at most
  -- floor(0.4 L) posts per topic (a post over it is deferred to the end),
  -- affinity at most a third of tier 1 (a post that doesn't fit yet waits in
  -- its queue; one that never fits is left out, never moved to tier 2).
  v_cap := pg_catalog.floor(0.4 * v_limit)::integer;
  for v_pos in 1 .. v_limit loop
    v_pick := null;
    foreach v_q in array (case when v_pos % 7 = 0 and v_explored < v_floor then array[2, 1] else array[1, 2] end) loop
      if v_q = 1 then
        for i in 1 .. pg_catalog.cardinality(t1_id) loop
          continue when t1_used[i];
          if coalesce((v_counts ->> t1_topic[i])::integer, 0) >= v_cap then
            t1_used[i] := true;
            d_id := d_id || t1_id[i]; d_src := d_src || t1_src[i]; d_tier := d_tier || 1;
            continue;
          end if;
          continue when t1_src[i] = 'affinity' and v_has_d and 3 * (v_aff_n + 1) > v_t1_n + 1;
          t1_used[i] := true;
          v_pick := t1_id[i]; v_pick_topic := t1_topic[i]; v_pick_src := t1_src[i]; v_pick_tier := 1;
          exit;
        end loop;
      else
        for i in 1 .. pg_catalog.cardinality(t2_id) loop
          continue when t2_used[i];
          if coalesce((v_counts ->> t2_topic[i])::integer, 0) >= v_cap then
            t2_used[i] := true;
            d_id := d_id || t2_id[i]; d_src := d_src || 'explore'::text; d_tier := d_tier || 2;
            continue;
          end if;
          t2_used[i] := true;
          v_pick := t2_id[i]; v_pick_topic := t2_topic[i]; v_pick_src := 'explore'; v_pick_tier := 2;
          exit;
        end loop;
      end if;
      exit when v_pick is not null;
    end loop;
    exit when v_pick is null;
    pg_id := pg_id || v_pick; pg_src := pg_src || v_pick_src; pg_tier := pg_tier || v_pick_tier;
    v_counts := v_counts || pg_catalog.jsonb_build_object(v_pick_topic, coalesce((v_counts ->> v_pick_topic)::integer, 0) + 1);
    if v_pick_tier = 1 then
      v_t1_n := v_t1_n + 1;
      if v_pick_src = 'affinity' then
        v_aff_n := v_aff_n + 1;
      end if;
    else
      v_explored := v_explored + 1;
    end if;
  end loop;
  -- The topic cap defers, never empties a page.
  i := 1;
  while pg_catalog.cardinality(pg_id) < v_limit and i <= pg_catalog.cardinality(d_id) loop
    pg_id := pg_id || d_id[i]; pg_src := pg_src || d_src[i]; pg_tier := pg_tier || d_tier[i];
    i := i + 1;
  end loop;

  return query
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, coalesce(tp.label, sj.label),
         case pg.src
           when 'explore' then 'New on Splitpost, outside your interests' || coalesce(': ' || coalesce(tp.label, sj.label), '')
           when 'declared' then 'Because you''re interested in ' || coalesce(tp.label, sj.label)
           -- Only ever returned to the member themselves.
           when 'affinity' then 'Because you''ve engaged with posts about ' || coalesce(tp.label, sj.label)
           else coalesce('New in ' || coalesce(tp.label, sj.label) || '. Choose interests to tailor this',
                         'New on Splitpost. Choose interests to tailor this')
         end,
         pg.tier
  from unnest(pg_id, pg_src, pg_tier) with ordinality as pg(post_id, src, tier, ord)
  join social.posts s on s.id = pg.post_id
  join social.visible_members p on p.id = s.author_id
  left join social.topics tp on tp.slug = s.topic
  left join unnest(sj_id, sj_label) as sj(post_id, label) on sj.post_id = s.id
  order by pg.ord;
end;
$$;
comment on function public.app_discover_feed(text, integer) is 'Progressive For you (UX-11, 20261231400000; UX-26, 20261231500000; SP-UX-002 M6, 20261231900000; D7, 20270118100000). Eligible: live posts under 30 days old, with or without a topic (a post''s topic is its legacy topic, else its creator subject), from visible members the member neither follows nor mutes, never their own. While the discover_affinity switch is off, and for a chosen topic, 20261231500000''s order: tier 1 in the member''s interests (every post when they have none), tier 2 outside them (an uncategorized post included) while tier 1 has fewer than 6. While it is on, declared interests first, then up to 3 learned topics, exploration (an uncategorized post included) at positions 7, 14, 21 and 28, at most 40% of a page per topic, never a post they saved, commented on or reposted. At most two per creator, the daily rotation and the bounded repost lift. Never likes, views, opens, watch time, points or scores.';
revoke all on function public.app_discover_feed(text, integer) from public, anon;
grant execute on function public.app_discover_feed(text, integer) to authenticated;

create or replace function public.app_discover_empty_reason()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_has_interests boolean;
  v_others bigint;
  v_unfollowed bigint;
  v_recent bigint;
  v_in_interests bigint;
begin
  v_has_interests := exists (select 1 from social.member_topics mt where mt.user_id = v_uid);
  -- Other members the member may see (no block either way, not suspended), and those they don't follow.
  select count(*), count(*) filter (where not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = m.id))
    into v_others, v_unfollowed
  from social.visible_members m
  where m.id <> v_uid;
  -- Live posts under 30 days old from visible members they neither follow nor mute, with or without a topic (D7);
  -- in the member's interests through the legacy topic, else the creator subject.
  with sj as (
    select ps.post_id, ps.legacy_slug as slug
    from discover.post_subjects(array(select s.id from social.posts s
                                         where s.deleted_at is null and s.topic is null
                                           and s.created_at > pg_catalog.now() - interval '30 days')) ps
  )
  select count(*),
         count(*) filter (where not v_has_interests
                            or exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = coalesce(s.topic, sj.slug)))
    into v_recent, v_in_interests
  from social.posts s
  join social.visible_members m on m.id = s.author_id
  left join sj on sj.post_id = s.id
  where s.deleted_at is null
    and s.author_id <> v_uid
    and s.created_at > pg_catalog.now() - interval '30 days'
    and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id);
  if v_recent > 0 then
    -- For you has posts: say so only when none is in the member's interests.
    return case when v_in_interests = 0 then 'outside_interests_only' end;
  end if;
  if v_others > 0 and v_unfollowed = 0 then
    return 'follows_everyone';
  end if;
  -- D7: no post is left out for lacking a topic, so no_topics is never the reason any more.
  return 'no_recent_posts';
end;
$$;
comment on function public.app_discover_empty_reason() is 'Why For you is empty, from real counts (UX-11, 20261231400000; D7, 20270118100000): follows_everyone, no_recent_posts; outside_interests_only when it has posts but none in the member''s interests (legacy topic or creator subject); null otherwise. no_topics is no longer answered: posts without a topic are eligible.';
revoke all on function public.app_discover_empty_reason() from public, anon;
grant execute on function public.app_discover_empty_reason() to authenticated;

create or replace function public.app_discover_content(p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text, reason text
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
  with sj as (
    select ps.post_id, ps.label, ps.legacy_slug as slug
    from discover.post_subjects(array(select s.id from social.posts s
                                         where s.deleted_at is null and s.topic is null
                                           and s.created_at > pg_catalog.now() - interval '30 days')) ps
  ),
  -- D7 (20270118100000): with or without a topic (a post's topic is its legacy topic, else its creator subject).
  eligible as (
    select s.id, s.author_id, s.created_at,
           pg_catalog.row_number() over (partition by s.author_id order by s.created_at desc, s.id desc) as nth
    from social.posts s
    left join sj on sj.post_id = s.id
    where s.deleted_at is null
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
      and case
            when p_topic is not null then coalesce(s.topic, sj.slug) = p_topic
            when v_has_interests then exists (select 1 from social.member_topics mt where mt.user_id = v_uid and mt.topic = coalesce(s.topic, sj.slug))
            else true
          end
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, coalesce(t.label, sj.label),
         case
           when p_topic is not null then 'In ' || coalesce(t.label, sj.label) || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || coalesce(t.label, sj.label)
           else coalesce('New in ' || coalesce(t.label, sj.label) || '. Choose interests to tailor this',
                         'New on Splitpost. Choose interests to tailor this')
         end
  from eligible e
  join social.posts s on s.id = e.id
  join social.visible_members p on p.id = s.author_id
  left join social.topics t on t.slug = s.topic
  left join sj on sj.post_id = s.id
  where e.nth <= 2
  -- Every creator's newest post first (round one), then second posts; within
  -- a round, a daily rotation of creators, so frequency and recency of
  -- posting don't decide who leads.
  order by e.nth, pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_discover_content(text, integer) is 'Discover: recent posts (30 days) from members the viewer doesn''t follow, in the viewer''s interests or one chosen topic (legacy topic, else creator subject), or, for a viewer without interests, every such post with or without a topic (D7, 20270118100000), with reasons. Fair rotation: each creator''s newest post before anyone''s second, creators in a daily rotation; at most two per creator; no popularity signal.';

-- ---------------------------------------------------------------------------
-- 4. New reads for the Discover redesign (SP-UX-003 UX-08).

-- The topics Discover offers, in display order. The 22 subjects of the active taxonomy version while creator_profiles
-- is on (the switch under which creators choose them, so each can have posts); otherwise, or with no active version,
-- the 17 legacy topics. source says which: 'taxonomy' or 'legacy'.
create function public.app_discover_topics()
returns table (id text, label text, legacy_slug text, sort integer, source text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint := taxonomy.active_version();
begin
  if v_uid is not null and v_ver is not null and ops.feature_on('creator_profiles') then
    return query
    select n.id, n.label, n.legacy_slug, n.sort_order, 'taxonomy'::text
    from taxonomy.nodes n
    where n.version_id = v_ver and n.kind = 'interest' and taxonomy.selectable_subject(v_ver, n.id)
    order by n.sort_order, n.label, n.id;
    return;
  end if;
  return query
  select t.slug, t.label, t.slug, t.sort_order, 'legacy'::text
  from social.topics t
  where t.active
  order by t.sort_order, t.slug;
end;
$$;
comment on function public.app_discover_topics() is 'SP-UX-003 (20270118100000): the topics Discover offers, in order: the 22 subjects (selectable interests) of the active taxonomy version while creator_profiles is on (source taxonomy), else the 17 legacy topics (source legacy). Each with its legacy slug where it has one. Signed-in members only; reads no member data.';
revoke all on function public.app_discover_topics() from public, anon;
grant execute on function public.app_discover_topics() to authenticated;

-- Eligible posts of one topic, whatever the member's interests: a subject id of the active version (while
-- creator_profiles is on) or a legacy slug. A post belongs to it through its legacy topic (the subject's legacy slug)
-- or its creator subject. The eligibility and fair rotation of app_discover_content.
create function public.app_discover_topic_posts(p_topic text, p_limit integer default 30)
returns table (
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb,
  topic text, topic_label text, reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint := taxonomy.active_version();
  v_day text := pg_catalog.to_char(pg_catalog.now() at time zone 'utc', 'YYYY-MM-DD');
  v_node text;
  v_slug text;
  v_label text;
begin
  if v_ver is not null and ops.feature_on('creator_profiles') then
    select n.id, n.legacy_slug, n.label into v_node, v_slug, v_label
    from taxonomy.nodes n
    where n.version_id = v_ver and n.kind = 'interest' and taxonomy.selectable_subject(v_ver, n.id)
      and (n.id = p_topic or n.legacy_slug = p_topic)
    order by (n.id = p_topic) desc, n.id
    limit 1;
  end if;
  if v_node is null then
    select t.slug, t.label into v_slug, v_label from social.topics t where t.slug = p_topic and t.active;
    if v_slug is null then
      raise exception 'unknown_topic' using errcode = 'P0001';
    end if;
  end if;
  return query
  with sj as (
    select ps.post_id
    from discover.post_subjects(array(select s.id from social.posts s
                                         where s.deleted_at is null and s.topic is null
                                           and s.created_at > pg_catalog.now() - interval '30 days')) ps
    where ps.node_id = v_node
  ),
  eligible as (
    select s.id, s.author_id, s.created_at,
           pg_catalog.row_number() over (partition by s.author_id order by s.created_at desc, s.id desc) as nth
    from social.posts s
    where s.deleted_at is null
      and s.author_id <> v_uid
      and s.created_at > pg_catalog.now() - interval '30 days'
      and ((v_slug is not null and s.topic = v_slug) or s.id in (select sj.post_id from sj))
      and not exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = s.author_id)
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
  )
  select s.id, s.author_id, p.username, p.display_name, s.body, s.created_at,
         (select count(*) from social.likes l where l.post_id = s.id),
         (select count(*) from social.comments c where c.post_id = s.id and c.deleted_at is null),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid),
         false,
         false,
         social.post_media_json(s.id),
         s.topic, v_label,
         'In ' || v_label || ', the topic you chose'
  from eligible e
  join social.posts s on s.id = e.id
  join social.visible_members p on p.id = s.author_id
  where e.nth <= 2
  order by e.nth, pg_catalog.md5(s.author_id::text || v_day), s.created_at desc, s.id
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;
comment on function public.app_discover_topic_posts(text, integer) is 'SP-UX-003 (20270118100000): Discover Topics. Recent posts (30 days) of one topic, whatever the member''s interests: a subject id of the active taxonomy (creator_profiles on) or a legacy slug; a post belongs through its legacy topic or its creator subject. Eligibility of app_discover_content (live, not own, visible creator not followed or muted), each creator''s newest post first in a daily rotation, at most two per creator; no popularity signal. unknown_topic otherwise.';
revoke all on function public.app_discover_topic_posts(text, integer) from public, anon;
grant execute on function public.app_discover_topic_posts(text, integer) to authenticated;

-- The People grid. The members app_discover_people answers (the same visibility, search, interest narrowing and
-- limit), each with:
--   * posting_topics: what they post about, at most 3, in order: their public creator subjects (creator_profiles on,
--     subjects made public), then social.creator_topics (unless their details are hidden), then the topics of their
--     own live posts of the last 90 days. Never their personal interests (social.member_topics).
--   * statement: their public why follow, else their public bio (both null while a moderator hides their details);
--     statement_source says which. Never a private creator profile field.
--   * reason, decided here (no interest is named):
--       matches_interests  a posting topic's legacy topic is one of the member's interests;
--       shares_interests   otherwise, they chose an interest the member also chose (app_discover_people's
--                          shared_topics, public interests only);
--       new_to_explore     otherwise.
-- Ordered by reason (matches, shares, new), then app_discover_people's order; while searching, its order only.
create function public.app_discover_people_cards(p_query text default null, p_topic text default null, p_limit integer default 30)
returns table (
  id uuid, username text, display_name text, statement text, statement_source text,
  posting_topics jsonb, reason text, followed_by_me boolean, in_my_clique boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_ver bigint := taxonomy.active_version();
  v_subjects boolean := v_ver is not null and ops.feature_on('creator_profiles');
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_search boolean := nullif(pg_catalog.btrim(coalesce(p_query, '')), '') is not null;
  v_mine text[];
begin
  v_mine := array(select mt.topic from social.member_topics mt join social.topics t on t.slug = mt.topic and t.active
                  where mt.user_id = v_uid);
  return query
  with people as (
    select dp.id as member_id, dp.username as uname, dp.display_name as dname, dp.bio as pbio, dp.follow_reason as pwhy,
           dp.shared_topics as shared, dp.followed_by_me as following, dp.in_my_clique as clique, dp.ord
    -- Its post and follower counts are not read (the cards show neither).
    from public.app_discover_people(p_query, p_topic, 50)
         with ordinality as dp(id, username, display_name, identity, bio, follow_reason, topics, shared_topics, unused_a,
                               unused_b, followed_by_me, in_my_clique, ord)
  ),
  candidates as (
    -- 1. Public creator subjects.
    select pp.member_id, n.id as tid, n.label as tlabel, n.legacy_slug as tslug, 1 as prio, n.sort_order as tsort
    from people pp
    join social.creator_subjects cs on cs.user_id = pp.member_id and cs.kind = 'interest'
    join taxonomy.nodes n on n.version_id = v_ver and n.id = cs.node_id and n.kind = 'interest'
    where v_subjects
      and taxonomy.selectable_subject(v_ver, cs.node_id)
      and exists (select 1 from social.creator_profile_settings st where st.user_id = pp.member_id and st.subjects_public)
    union all
    -- 2. What they said they post about (the 17 legacy topics), named as the matching subject while subjects are on.
    select pp.member_id, coalesce(n.id, t.slug), coalesce(n.label, t.label), t.slug, 2, t.sort_order
    from people pp
    join social.creator_topics ct on ct.user_id = pp.member_id
    join social.topics t on t.slug = ct.topic and t.active
    left join social.profile_details d on d.user_id = pp.member_id
    left join taxonomy.nodes n on v_subjects and n.version_id = v_ver and n.kind = 'interest' and n.legacy_slug = t.slug
                               and n.status <> 'deprecated'
    where d.hidden_at is null
    union all
    -- 3. The topics of their own live posts of the last 90 days, most used first.
    select pp.member_id, coalesce(n.id, t.slug), coalesce(n.label, t.label), t.slug, 3, -count(*)::integer
    from people pp
    join social.posts s on s.author_id = pp.member_id and s.deleted_at is null
                       and s.created_at > pg_catalog.now() - interval '90 days'
    join social.topics t on t.slug = s.topic and t.active
    left join taxonomy.nodes n on v_subjects and n.version_id = v_ver and n.kind = 'interest' and n.legacy_slug = t.slug
                               and n.status <> 'deprecated'
    group by pp.member_id, n.id, n.label, t.slug, t.label
  ),
  firsts as (
    select distinct on (c.member_id, c.tid) c.*
    from candidates c
    order by c.member_id, c.tid, c.prio, c.tsort
  ),
  numbered as (
    select f.*, pg_catalog.row_number() over (partition by f.member_id order by f.prio, f.tsort, f.tid) as pos
    from firsts f
  ),
  posting as (
    select x.member_id,
           pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', x.tid, 'label', x.tlabel, 'legacy_slug', x.tslug) order by x.pos) as topics,
           pg_catalog.bool_or(x.tslug = any (v_mine)) as matches
    from numbered x
    where x.pos <= 3
    group by x.member_id
  ),
  cards as (
    select pp.*, coalesce(po.topics, '[]'::jsonb) as topics,
           case when coalesce(po.matches, false) then 'matches_interests'
                when coalesce(pp.shared, 0) > 0 then 'shares_interests'
                else 'new_to_explore' end as why
    from people pp
    left join posting po on po.member_id = pp.member_id
  )
  select c.member_id, c.uname, c.dname,
         case when c.pwhy is not null and c.pwhy ~ '\S' then c.pwhy
              when c.pbio is not null and c.pbio ~ '\S' then c.pbio end,
         case when c.pwhy is not null and c.pwhy ~ '\S' then 'follow_reason'
              when c.pbio is not null and c.pbio ~ '\S' then 'bio' end,
         c.topics, c.why, c.following, c.clique
  from cards c
  order by case when v_search then 0
                else pg_catalog.array_position(array['matches_interests', 'shares_interests', 'new_to_explore'], c.why) end,
           c.ord
  limit v_limit;
end;
$$;
comment on function public.app_discover_people_cards(text, text, integer) is 'SP-UX-003 (20270118100000): Discover People cards. app_discover_people''s members (same visibility, search, interest narrowing), each with at most 3 posting topics (public creator subjects, then creator topics unless details are hidden, then the topics of their live posts; never personal interests), a public statement (why follow, else bio; none while hidden) with its source, and a reason code: matches_interests (a posting topic is one of the member''s interests), shares_interests (a shared public interest, no posting topic matching), new_to_explore. No follower counts, no private creator profile fields.';
revoke all on function public.app_discover_people_cards(text, text, integer) from public, anon;
grant execute on function public.app_discover_people_cards(text, text, integer) to authenticated;
