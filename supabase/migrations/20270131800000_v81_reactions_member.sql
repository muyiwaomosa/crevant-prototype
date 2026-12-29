-- Splitpost v8.1: the v8 Reactions rail and Top reactions for member Production (founder: "Prepare Champions" and the
-- v8.1 Home reactions, Dec 25, 2026; Production release with the Champions release, 20270131700000). Copies
-- 20270131200000 (premium redesign v8, the reactions reads) word for word, as a forward migration:
--   * 20270131200000 cannot reach member Production as it is: social.reaction_rank_counted is a language sql function,
--     validated when created, that calls ops.champions_excluded, which only the held 20270126500000 creates; and once
--     20270131700000 (which provides ops.champions_excluded on member Production) is applied there, 20270131200000 is
--     older than an applied migration, which the release workflow (supabase db push without --include-all) refuses.
--   * So this migration, newer than 20270131700000 and released with it, carries exactly 20270131200000's five functions:
--     social.reaction_visible_to, social.reaction_rank_counted, social.reaction_media_json, public.app_reactions_feed and
--     public.app_top_reactions, the same names, signatures, bodies, comments and grants (only "create function" became
--     "create or replace function"). 20270131200000 stays held; on member Production this migration supersedes it
--     (scripts/db/members-held-guard.mjs, REVIEWED_SUPERSEDING_MIGRATIONS, R5).
--
-- The same gating: both reads answer nothing (no rows) unless design_v3 AND reactions are on (no new switch); members
-- only (authenticated), SECURITY DEFINER with an empty search path, stable, Cache-Control: no-store. Nothing is stored.
-- Ranking reads likes only: nothing reads or writes Connection Points, awards, ledgers, balances, shadow entries, views
-- or any economics. Top reactions applies the Champions exclusion (ops.champions_excluded, 20270131700000) to likers and
-- reactors, as on Staging.
--
-- On Staging, and on any database where 20270131200000 ran, each function is replaced by its identical text and the
-- same comment and grants, so applying this there changes nothing (the catalog before and after is the same).
--
-- What 20270131200000 says of itself, unchanged:
--   | Premium redesign v8 (Staging): the reads behind Home's "Reactions" rail and "Top reactions" (rail and full page).
--   | Founder-approved v8 concepts (Dec 25, 2026). Held from member Production (supabase/members-held-migrations.txt) until
--   | the founder approves its release there. No new switch: both reads answer nothing unless design_v3 AND reactions are
--   | on (the switches that already gate the new look and takes).
--   |
--   | A reaction ("take") is the reacting member's own post (social.reactions, Package C 20270127100000). Its likes are the
--   | ordinary post likes (social.likes), so "likes on a reaction" are the likes of the reaction post. Nothing new is
--   | stored.
--   |
--   |   1. social.reaction_visible_to(reaction, viewer): THE eligibility rules both reads apply, as one named, documented
--   |      helper for the founder to review (rules R1 to R9 below).
--   |      social.reaction_rank_counted(member): Top reactions only: whether a member's reactions and likes count in a
--   |      ranking. Exactly the Champions exclusion (ops.champions_excluded): never founder or tester cohorts, sample,
--   |      synthetic or other managed accounts, the official account, administrators, restricted or suspended members, or
--   |      accounts held for review. The Reactions rail does NOT apply it (founder decision via coordinator, Dec 25: a
--   |      relationship feed behaves like Home, sample creators included).
--   |   2. public.app_reactions_feed(p_before_at, p_before_id, p_limit): reactions by people the member follows or has in
--   |      their Clique (never the member's own), newest first, paged on (created_at, id), 20 a page (1 to 50).
--   |   3. public.app_top_reactions(p_window, p_limit): the most-liked reactions in a window, 'today' (last 24 hours),
--   |      'week' (last 7 days) or 'all' (all time): ranked by counted likes received in the window (likes by members
--   |      social.reaction_rank_counted keeps, never the reactor's own), ties newer first, then by id; at least one
--   |      counted like; at most 20 (1 to 20). The reactor is also subject to social.reaction_rank_counted.
--   |
--   | Both: SECURITY DEFINER with an empty search path, members only (authenticated), stable, Cache-Control: no-store.
--   | Media links are NOT made here, as everywhere else: the app signs them through the post-media Edge Function by post
--   | id (photoLinks, videoLinks, videoSegmentLinks) and pictures through avatarLinks by member id.
--   |
--   | Ranking reads likes only. Nothing here reads or writes Connection Points, awards, ledgers, balances, shadow entries,
--   | views or any economics; Discover ranking stays separate from Connection Points.
--   |
--   | Indexes: none added, so nothing to build. On a Staging-sized set (1,000 reactions, 20,000 likes; the EXPLAIN check
--   | in supabase/tests-local/99995_v8_reactions_data.sql) the rail uses posts_live_by_created, follows_by_creator and the
--   | reactions primary key, and Top hash-joins the window's likes with social.reactions; each read answers in under
--   | 100 ms, also on the full local test database (about 460 members). Both reads check candidates one at a time
--   | against social.reaction_visible_to, newest or most-liked first, and stop when the page is full.
--   | The ranking exclusion runs once per distinct liker, never once per like. An index on social.likes (created_at)
--   | would only matter at far larger volumes.
--   |
--   | Rollback: the switches (design_v3 or reactions off: both reads answer nothing). Full removal:
--   | scripts/db/staging-rollback-v8-reactions.sql.

--
-- Rollback: on member Production, the switches (design_v3 or reactions off: both reads answer nothing). Database: forward
-- only there. scripts/db/rollback-v81-reactions-member.sql removes exactly these five functions from a database where
-- this migration created them (refused where 20270131200000 is recorded, so never on Staging).

create or replace function social.reaction_visible_to(p_reaction uuid, p_viewer uuid)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v record;
begin
  if p_viewer is null then
    return false;
  end if;
  -- The reaction and its original, read once by key, with the rules on their own rows (R1 to R3 and R9); then the
  -- rules on the two members and the viewer (R1's listing rule, R4 to R8), each a keyed lookup.
  select s.id as reaction, s.author_id as reactor, o.id as original, o.author_id as creator into v
  from social.reactions x
  join social.posts s on s.id = x.post_id
  join social.posts o on o.id = x.original_post_id
  where x.post_id = p_reaction
    -- R1 The reaction is live: not deleted by its author, not hidden by a moderator (hiding also sets deleted_at),
    --    and listable under visual_first (social.post_listable is always true while visual_first is off).
    and s.deleted_at is null and s.hidden_at is null
    -- R2 It is a photo or video reaction: its own photo or video, or a sequenced take with at least one recorded
    --    clip while take_sequencing is on. Text-only takes are left out.
    and (s.media_kind in ('photo', 'video')
           or (ops.feature_on('take_sequencing')
               and exists (select 1 from social.take_segments t where t.take_id = s.id and t.upload_id is not null)))
    -- R3 The original post is still live and visible: not erased (original_post_id null fails the join above), not
    --    deleted, not hidden by a moderator. A retained original of a permanent reaction does not qualify.
    and o.deleted_at is null and o.hidden_at is null
    -- R9 The reaction's recorded original creator is the original's author (attribution intact).
    and x.original_creator_id = o.author_id;
  if not found then
    return false;
  end if;
  return social.post_listable(v.reaction)
    -- R4 Both members are visible to the viewer, exactly as every member read decides (social.visible_members:
    --    a complete profile, active membership, no block either way, not suspended), with the block re-checked
    --    against p_viewer explicitly.
    and exists (select 1 from social.visible_members vm where vm.id = v.reactor)
    and exists (select 1 from social.visible_members vm where vm.id = v.creator)
    and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_viewer and b.blocked_id in (v.reactor, v.creator))
                         or (b.blocked_id = p_viewer and b.blocker_id in (v.reactor, v.creator)))
    -- R5 Neither profile is hidden by a moderator.
    and not exists (select 1 from social.profile_details d
                      where d.user_id in (v.reactor, v.creator) and d.hidden_at is not null)
    -- R6 The viewer has muted neither member (as Home leaves muted creators out).
    and not exists (select 1 from social.mutes mu
                      where mu.member_id = p_viewer and mu.creator_id in (v.reactor, v.creator))
    -- R7 Never the official account's posts (they have their own slot, as in Home).
    and not social.is_official(v.reactor)
    -- R8 Sensitive topics, exactly as Home suggestions decide them, through the same reader (ops.home_topic_labels:
    --    the creator's own topic and interest labels, accepted or confirmed, and only while ux13_home_suggestions is
    --    on, so labels reach no member surface otherwise): a high-sensitivity topic (the node or its interest) on the
    --    reaction or on its original is shown only when the viewer chose that area in My Interests with consent; and
    --    nothing carrying a topic the viewer snoozed ("Show fewer"), or any topic of a snoozed interest.
    and not exists (
        select 1
        from ops.home_topic_labels(array[v.reaction, v.original]) l
        join taxonomy.nodes n on n.version_id = taxonomy.active_version() and n.id = l.node_id and n.kind in ('topic', 'interest')
        left join taxonomy.nodes par on par.version_id = n.version_id and par.id = n.parent_id
        where ((n.sensitivity = 'high' or coalesce(par.sensitivity, '') = 'high')
             and not exists (
                 select 1
                 from social.member_interest_nodes mi
                 join taxonomy.nodes mn on mn.version_id = n.version_id and mn.id = mi.node_id and mn.kind in ('topic', 'interest')
                 where mi.member_id = p_viewer and mi.consented_at is not null
                   and (case when mn.kind = 'interest' then mn.id else mn.parent_id end)
                       = (case when n.kind = 'interest' then n.id else n.parent_id end)))
           or exists (
             select 1 from social.member_topic_snoozes z
             where z.member_id = p_viewer and z.snoozed_until > pg_catalog.now()
               and (z.node_id = n.id or z.node_id = (case when n.kind = 'topic' then n.parent_id end))));
end;
$$;
comment on function social.reaction_visible_to(uuid, uuid) is 'Premium redesign v8 (20270131200000): whether a reaction may be shown to the viewer in the Reactions rail and Top reactions. R1 live (not deleted, not moderator hidden, listable under visual_first); R2 a photo or video reaction (its own media, or a sequenced take with a clip while take_sequencing is on); R3 the original is live and visible (not erased, deleted or hidden; retained originals do not qualify); R4 both members visible to the viewer (social.visible_members: complete profile, active membership, no block either way, not suspended; blocks re-checked against the viewer); R5 neither profile moderator hidden; R6 the viewer muted neither; R7 never the official account; R8 (while ux13_home_suggestions is on, through ops.home_topic_labels, as Home suggestions) high-sensitivity creator topics only with the viewer''s consent in that area, and nothing on a topic the viewer snoozed; R9 attribution intact. Top reactions also applies social.reaction_rank_counted. Caller''s privileges (called by the owner-run reads). Read only. Server use only.';
revoke all on function social.reaction_visible_to(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function social.reaction_rank_counted(p_member uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select p_member is not null and not ops.champions_excluded(p_member);
$$;
comment on function social.reaction_rank_counted(uuid) is 'Premium redesign v8 (20270131200000): Top reactions only: whether a member''s reactions and likes count in the ranking. Exactly the Champions exclusion (ops.champions_excluded): never founder or tester cohorts, sample, synthetic or other managed accounts, the official account, administrators, restricted or suspended members, or accounts held for review. No exemption. Read only. Server use only.';
revoke all on function social.reaction_rank_counted(uuid) from public, anon, authenticated, service_role;

-- The reaction's own media, as the cards need it: kind photo or video, where it comes from (the post, or the clips of a
-- sequenced take), whether a poster frame exists, the size, and the length in whole seconds (stored video metadata;
-- the clips' total for a sequence; null for a photo or when unknown).
create or replace function social.reaction_media_json(p_reaction uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select pg_catalog.jsonb_build_object(
              'kind', m.kind, 'source', 'post', 'width', u.width, 'height', u.height,
              'has_poster', case when m.kind = 'video' then u.feed_bytes is not null else true end,
              'duration_seconds', case when m.kind = 'video' and u.duration_ms is not null
                                       then pg_catalog.round(u.duration_ms / 1000.0)::integer end)
     from social.post_media m join social.media_uploads u on u.id = m.upload_id
     where m.post_id = p_reaction
     limit 1),
    (select pg_catalog.jsonb_build_object(
              'kind', 'video', 'source', 'sequence', 'width', null, 'height', null,
              'has_poster', pg_catalog.bool_or(u.feed_bytes is not null),
              'duration_seconds', case when pg_catalog.count(t.duration_ms) > 0
                                       then pg_catalog.round(pg_catalog.sum(t.duration_ms) / 1000.0)::integer end)
     from social.take_segments t join social.media_uploads u on u.id = t.upload_id
     where t.take_id = p_reaction
     having pg_catalog.count(*) > 0));
$$;
comment on function social.reaction_media_json(uuid) is 'Premium redesign v8 (20270131200000): a reaction''s own media for cards: kind, source (post or sequence), width, height, has_poster and duration_seconds (stored video length, the clips'' total for a sequenced take, null for photos or when unknown). No path or link. Server use only.';
revoke all on function social.reaction_media_json(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The Reactions rail.

create or replace function public.app_reactions_feed(
  p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20
)
returns table (
  reaction_id uuid, created_at timestamptz, body text, reaction_media jsonb,
  reactor_id uuid, reactor_username text, reactor_display_name text,
  original_post_id uuid, original_creator_id uuid, original_creator_username text, original_creator_display_name text,
  original_media jsonb, split_with_username text,
  like_count bigint, liked_by_me boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_lim integer;
  v_ids uuid[] := '{}';
  c record;
begin
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid_cursor' using errcode = 'P0001';
  end if;
  -- No new switch: nothing unless the new look (design_v3) and takes (reactions) are both on.
  if not (ops.feature_on('design_v3') and ops.feature_on('reactions')) then
    return;
  end if;
  v_lim := least(greatest(coalesce(p_limit, 20), 1), 50);
  -- The relationship's reactions, newest first, each checked against the rules one at a time until the page is full
  -- (the rules are evaluated per candidate, never planned into the scan).
  for c in
    select s.id
    from social.posts s
    join social.reactions x on x.post_id = s.id
    where s.author_id in (select f.creator_id from social.follows f where f.follower_id = v_uid
                          union
                          select m.creator_id from social.clique_members m where m.fan_id = v_uid and m.removed_at is null)
      and s.author_id <> v_uid
      and s.deleted_at is null
      and (p_before_at is null or (s.created_at, s.id) < (p_before_at, p_before_id))
    order by s.created_at desc, s.id desc
  loop
    if social.reaction_visible_to(c.id, v_uid) then
      v_ids := v_ids || c.id;
      exit when pg_catalog.cardinality(v_ids) >= v_lim;
    end if;
  end loop;
  return query
  select s.id, s.created_at, s.body, social.reaction_media_json(s.id),
         s.author_id, rp.username, rp.display_name,
         o.id, o.author_id, op.username, op.display_name,
         social.post_media_json(o.id), op.username,
         (select pg_catalog.count(*) from social.likes l where l.post_id = s.id),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid)
  from pg_catalog.unnest(v_ids) with ordinality pg(id, n)
  join social.posts s on s.id = pg.id
  join social.reactions x on x.post_id = s.id
  join social.posts o on o.id = x.original_post_id
  -- Names from the profile (visibility is already decided by social.reaction_visible_to; joining
  -- social.visible_members could repeat a row for an account it lists twice, such as a sample creator with access).
  join public.profiles rp on rp.id = s.author_id
  join public.profiles op on op.id = o.author_id
  order by pg.n;
end;
$$;
comment on function public.app_reactions_feed(timestamptz, uuid, integer) is 'Premium redesign v8 (20270131200000): Home''s Reactions rail: photo and video reactions by people the member follows or has in their Clique (never the member''s own), newest first, paged on (created_at, reaction_id), 20 a page (1 to 50), each eligible under social.reaction_visible_to (no cohort exclusion: a relationship feed, as Home). Each row: the reaction (id, time, caption, media kind, source, poster, duration_seconds), the reactor, the original (id, creator, media) and its creator''s handle for "50/50 with", the like count and whether the member liked it. Links come from the post-media and avatar functions by id. Nothing (no rows) unless design_v3 and reactions are on. Read only; reads no points, awards or ledgers. Cache-Control: no-store.';
revoke all on function public.app_reactions_feed(timestamptz, uuid, integer) from public, anon;
grant execute on function public.app_reactions_feed(timestamptz, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Top reactions.

create or replace function public.app_top_reactions(p_window text default 'today', p_limit integer default 20)
returns table (
  rank integer, window_like_count bigint,
  reaction_id uuid, created_at timestamptz, body text, reaction_media jsonb,
  reactor_id uuid, reactor_username text, reactor_display_name text,
  original_post_id uuid, original_creator_id uuid, original_creator_username text, original_creator_display_name text,
  original_media jsonb, split_with_username text,
  like_count bigint, liked_by_me boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_since timestamptz;
  v_lim integer := least(greatest(coalesce(p_limit, 20), 1), 20);
  v_ids uuid[] := '{}';
  v_ns bigint[] := '{}';
  c record;
begin
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  if p_window is null or p_window not in ('today', 'week', 'all') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not (ops.feature_on('design_v3') and ops.feature_on('reactions')) then
    return;
  end if;
  v_since := case p_window when 'today' then pg_catalog.now() - interval '24 hours'
                           when 'week' then pg_catalog.now() - interval '7 days' end;
  -- Candidates, best first: likes received in the window by members whose likes count (social.reaction_rank_counted,
  -- decided once per liker), never the reactor's own; ties newer first, then by id. Likes only: no points, views or
  -- awards. Then each candidate in that order is kept only if its reactor counts and the viewer may see it, until the
  -- limit: the rank is the position among the kept ones.
  for c in
    with window_likes as materialized (
      select l.user_id, l.post_id
      from social.likes l
      join social.reactions x on x.post_id = l.post_id
      where v_since is null or l.created_at >= v_since
    ),
    distinct_likers as materialized (
      select distinct w0.user_id from window_likes w0
    ),
    -- Materialized apart, so the check runs once per liker, never once per like.
    likers as materialized (
      select d.user_id from distinct_likers d where social.reaction_rank_counted(d.user_id)
    )
    select w.post_id, s.author_id, s.created_at, pg_catalog.count(*) as n
    from window_likes w
    join likers k on k.user_id = w.user_id
    join social.posts s on s.id = w.post_id and s.deleted_at is null
    where w.user_id <> s.author_id
    group by w.post_id, s.author_id, s.created_at
    order by pg_catalog.count(*) desc, s.created_at desc, w.post_id desc
  loop
    if social.reaction_rank_counted(c.author_id) and social.reaction_visible_to(c.post_id, v_uid) then
      v_ids := v_ids || c.post_id;
      v_ns := v_ns || c.n;
      exit when pg_catalog.cardinality(v_ids) >= v_lim;
    end if;
  end loop;
  return query
  select r.rk::integer, r.n,
         s.id, s.created_at, s.body, social.reaction_media_json(s.id),
         s.author_id, rp.username, rp.display_name,
         o.id, o.author_id, op.username, op.display_name,
         social.post_media_json(o.id), op.username,
         (select pg_catalog.count(*) from social.likes l where l.post_id = s.id),
         exists (select 1 from social.likes l where l.post_id = s.id and l.user_id = v_uid)
  from unnest(v_ids, v_ns) with ordinality as r(post_id, n, rk)
  join social.posts s on s.id = r.post_id
  join social.reactions x on x.post_id = s.id
  join social.posts o on o.id = x.original_post_id
  -- Names from the profile (visibility is already decided by social.reaction_visible_to; joining
  -- social.visible_members could repeat a row for an account it lists twice, such as a sample creator with access).
  join public.profiles rp on rp.id = s.author_id
  join public.profiles op on op.id = o.author_id
  order by r.rk;
end;
$$;
comment on function public.app_top_reactions(text, integer) is 'Premium redesign v8 (20270131200000): Top reactions for the rail and the full page: p_window today (last 24 hours), week (last 7 days) or all (all time); ranked by likes received in the window from members whose likes count (social.reaction_rank_counted, the Champions exclusion; never the reactor''s own like), ties newer first then by id; at least one counted like; reactors also under social.reaction_rank_counted; each eligible under social.reaction_visible_to; at most 20 (1 to 20). Each row: rank, window_like_count and the fields of app_reactions_feed (like_count is every like, as cards show). invalid_request for another window. Nothing (no rows) unless design_v3 and reactions are on. Read only; ranking reads likes only, never points, awards, ledgers or views. Cache-Control: no-store.';
revoke all on function public.app_top_reactions(text, integer) from public, anon;
grant execute on function public.app_top_reactions(text, integer) to authenticated;
