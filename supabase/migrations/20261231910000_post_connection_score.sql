-- SP-UX-002 migration M6b: the Post Connection Score (UX-45,
-- docs/sp-ux-002/post-connection-score.md on the assessment branch, section 3
-- as approved for build on Dec 2, 2026), computed on read and shipped behind
-- the `post_connection_scores` switch, created OFF. The calculation itself
-- awaits the founder's approval before activation: while the switch is off no
-- member, the author included, gets a score from any member function.
--
-- Independent of the migrations held from member Production
-- (supabase/members-held-migrations.txt) and of the other SP-UX-002
-- migrations (20261231700000 M4, 20261231800000 M5): it creates new objects
-- only, widens the switch list from whatever list is in force, and replaces
-- nothing. It reads sim.video_sessions, sim.share_links, sim.share_opens and
-- sim.normalized_text and writes nothing in sim; no point value, cap,
-- multiplier, rule version, ledger, award or settlement is read or changed.
--
--   1. ops.feature_switches gains `post_connection_scores`, created OFF. It
--      is changed only by the founder through public.app_founder_set_switch
--      (feature, enabled, reason), recorded in ops.feature_switch_events.
--   2. Indexes: sim.video_sessions (post_id) and sim.share_links (post_id).
--   3. social.post_connection_scores(uuid[]): server only. For each live post,
--      the sum over distinct eligible members other than the author of FIXED
--      post-score weights for what they currently have on the post, once per
--      member per action: save 2, meaningful comment 3, qualified video watch
--      3, repost 5, verified external share 5. Likes, views, opens and share
--      taps count 0. Never reads sim.point_rules, the active rule version,
--      the Clique, earning caps, financial eligibility or the rewards pause.
--   4. public.app_post_connection_scores(uuid[]): the card figure. Nothing
--      while the switch is off. While it is on: another member's post only at
--      5 or more distinct contributors; the author's own post at the Post
--      Insights threshold (5 unique viewers). Never 0, never a member id.
--   5. public.app_post_connection_score_detail(uuid): the author's Post
--      Insights section (score, breakdown, unique meaningful contributors),
--      suppressed below 5 unique viewers as the rest of Post Insights; null
--      while the switch is off. Counts only, never an identity.

-- ---------------------------------------------------------------------------
-- 1. The switch, off. The list in force (whichever earlier migrations added
-- to it) plus post_connection_scores.

do $$
declare
  v_list text[];
begin
  select array_agg(m[1] order by ord) into v_list
  from pg_catalog.pg_constraint c,
       lateral pg_catalog.regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') with ordinality as x(m, ord)
  where c.conname = 'feature_switches_feature_check' and c.conrelid = 'ops.feature_switches'::regclass;
  if v_list is null or 'post_connection_scores' = any (v_list) then
    raise exception 'unexpected switch list: %', v_list;
  end if;
  execute 'alter table ops.feature_switches drop constraint feature_switches_feature_check';
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
    (select string_agg(pg_catalog.quote_literal(f), ', ' order by o) from unnest(v_list || 'post_connection_scores'::text) with ordinality u(f, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('post_connection_scores', false);

-- ---------------------------------------------------------------------------
-- 2. Indexes for reading a post's watches and share links.

create index video_sessions_by_post on sim.video_sessions (post_id);
create index share_links_by_post on sim.share_links (post_id);

-- ---------------------------------------------------------------------------
-- 3. The calculation (server only).
--
-- Contributor eligibility, from the author's side (so the figure is the same
-- for every viewer): a complete profile and active pilot access (or the
-- official account, where it exists: social.listed_members), no active
-- suspension, no block either way with the post's author, and not the author.
-- A restriction removes nothing.
--
-- Each indicator is yes or no per member, evaluated now (current state):
--   save               a row in social.saves
--   meaningful_comment at least one live comment that is meaningful
--                      (social.meaningful_comment) and not a duplicate: the
--                      same member wrote no comment with the same normalized
--                      text (sim.normalized_text) in the 7 days before it, on
--                      any post, deleted or not
--   video_watch        a session that is not 'artificial', of a video of 10 s
--                      or more, whose merged coverage reached 90 % (from the
--                      intervals, never from the outcome)
--   repost             a row in social.reposts (always on the original post)
--   verified_share     the member's share link for the post was opened by
--                      another eligible member (not the sharer, not the
--                      author) who afterwards has one of the four
--                      contributions above
create function social.post_connection_scores(p_posts uuid[])
returns table (post_id uuid, score bigint, contributors bigint, saves bigint, comments bigint, videos bigint, reposts bigint, verified_shares bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with post as (
    select s.id, s.author_id from social.posts s
    where s.id = any (coalesce(p_posts, '{}')) and s.deleted_at is null
  ),
  -- (member, post, action, at): every current contribution, before eligibility.
  raw as (
    select sv.post_id, sv.member_id, 'save'::text as action, sv.saved_at as at
    from social.saves sv join post p on p.id = sv.post_id
    union all
    select c.post_id, c.author_id, 'comment', c.created_at
    from social.comments c join post p on p.id = c.post_id
    where c.deleted_at is null
      and social.meaningful_comment(c.body)
      and not exists (select 1 from social.comments d
                      where d.author_id = c.author_id and d.id <> c.id
                        and d.created_at < c.created_at and d.created_at >= c.created_at - interval '7 days'
                        and sim.normalized_text(d.body) = sim.normalized_text(c.body))
    union all
    select vs.post_id, vs.member_id, 'video', coalesce(vs.finished_at, vs.last_report_at, vs.started_at)
    from sim.video_sessions vs join post p on p.id = vs.post_id
    where vs.outcome is distinct from 'artificial'
      and vs.duration_ms >= 10000
      and coalesce((select sum((e ->> 1)::bigint - (e ->> 0)::bigint) from pg_catalog.jsonb_array_elements(vs.covered) e), 0)
          >= pg_catalog.ceil(vs.duration_ms * 0.9)
    union all
    select r.post_id, r.reposter_id, 'repost', r.created_at
    from social.reposts r join post p on p.id = r.post_id
  ),
  -- Members eligible as contributors to a given post (author's side).
  eligible as (
    select distinct p.id as post_id, x.member_id
    from post p
    join (select x.post_id, x.member_id from raw x
          union
          select l.post_id, l.member_id from sim.share_links l join post q on q.id = l.post_id
          union
          select l.post_id, o.opener_id from sim.share_opens o join sim.share_links l on l.token = o.token join post q on q.id = l.post_id) x
      on x.post_id = p.id
    where x.member_id <> p.author_id
      and exists (select 1 from social.listed_members m where m.id = x.member_id)
      and not exists (select 1 from ops.enforcements e
                      where e.member_id = x.member_id and e.level = 'suspension'
                        and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now())
                        and not exists (select 1 from ops.enforcement_lifts f where f.enforcement_id = e.id))
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p.author_id and b.blocked_id = x.member_id)
                         or (b.blocker_id = x.member_id and b.blocked_id = p.author_id))
  ),
  counted as (
    select x.post_id, x.member_id, x.action, x.at
    from raw x join eligible g on g.post_id = x.post_id and g.member_id = x.member_id
  ),
  -- A sharer's share stands while an eligible opener (not the sharer) has a
  -- counted contribution made at or after their open.
  shared as (
    select distinct l.post_id, l.member_id
    from sim.share_links l
    join eligible g on g.post_id = l.post_id and g.member_id = l.member_id
    join sim.share_opens o on o.token = l.token and o.opener_id <> l.member_id
    where exists (select 1 from counted k where k.post_id = l.post_id and k.member_id = o.opener_id and k.at >= o.opened_at)
  ),
  per_member as (
    select k.post_id, k.member_id,
           pg_catalog.bool_or(k.action = 'save') as saved,
           pg_catalog.bool_or(k.action = 'comment') as commented,
           pg_catalog.bool_or(k.action = 'video') as watched,
           pg_catalog.bool_or(k.action = 'repost') as reposted,
           pg_catalog.bool_or(k.action = 'share') as shared
    from (select post_id, member_id, action from counted
          union all
          select post_id, member_id, 'share' from shared) k
    group by k.post_id, k.member_id
  ),
  totals as (
    select m.post_id,
           count(*) filter (where m.saved) as saves,
           count(*) filter (where m.commented) as comments,
           count(*) filter (where m.watched) as videos,
           count(*) filter (where m.reposted) as reposts,
           count(*) filter (where m.shared) as verified_shares,
           count(*) as contributors
    from per_member m
    group by m.post_id
  )
  -- The fixed Post Connection Score weights (founder decision, Dec 2, 2026):
  -- save 2, meaningful comment 3, qualified video watch 3, repost 5, verified
  -- share 5. Constants here; changing them is a separate founder decision.
  select p.id,
         coalesce(2 * t.saves + 3 * t.comments + 3 * t.videos + 5 * t.reposts + 5 * t.verified_shares, 0),
         coalesce(t.contributors, 0), coalesce(t.saves, 0), coalesce(t.comments, 0), coalesce(t.videos, 0),
         coalesce(t.reposts, 0), coalesce(t.verified_shares, 0)
  from post p left join totals t on t.post_id = p.id;
$$;
comment on function social.post_connection_scores(uuid[]) is 'The Post Connection Score of each live post (UX-45, 20261231910000): over distinct eligible members other than the author, fixed weights (save 2, meaningful comment 3, qualified video watch 3, repost 5, verified share 5) for what each currently has on the post, once per member per action; likes 0; reposts credit the original. Independent of point rules, rule versions, the Clique, caps, financial eligibility and the rewards pause. Contributors = distinct members with a counted contribution. No threshold here: callers apply it. Server use only.';
revoke all on function social.post_connection_scores(uuid[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The card figure.

create function public.app_post_connection_scores(p_posts uuid[])
returns table (post_id uuid, score bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_visible uuid[];
  v_own uuid[];
begin
  if pg_catalog.cardinality(coalesce(p_posts, '{}')) > 100 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  -- Off (the default): nothing for anyone, the author included.
  if not ops.feature_on('post_connection_scores') then
    return;
  end if;
  -- What the caller may see: the rules of app_post (visible_members reads the caller's blocks).
  select coalesce(pg_catalog.array_agg(s.id), '{}'), coalesce(pg_catalog.array_agg(s.id) filter (where s.author_id = v_uid), '{}')
    into v_visible, v_own
  from social.posts s
  join social.visible_members p on p.id = s.author_id
  where s.id = any (p_posts) and s.deleted_at is null and v_uid is not null;
  return query
  select c.post_id, c.score
  from social.post_connection_scores(v_visible) c
  where c.score > 0
    and (c.contributors >= 5
         -- The author's own post: at the Post Insights threshold of 5 unique viewers.
         or (c.post_id = any (v_own)
             and exists (select 1 from social.post_viewer_counts(v_own) n where n.post_id = c.post_id and n.viewers >= 5)));
end;
$$;
comment on function public.app_post_connection_scores(uuid[]) is 'The Post Connection Score of up to 100 posts the signed-in member may see (UX-45, 20261231910000), only while the post_connection_scores switch is on: another member''s post at 5 or more distinct contributors, the author''s own at 5 or more unique viewers. Never 0, never a member id; nothing for any other post. Not points, not a ranking signal.';
revoke all on function public.app_post_connection_scores(uuid[]) from public, anon;
grant execute on function public.app_post_connection_scores(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The author's Post Insights section.

create function public.app_post_connection_score_detail(p_post uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_c record;
begin
  -- The post's author only; anyone else (and a deleted or hidden post) is refused.
  if p_post is null or not exists (select 1 from social.posts s where s.id = p_post and s.author_id = v_uid and s.deleted_at is null) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  -- Off (the default): no section.
  if not ops.feature_on('post_connection_scores') then
    return null;
  end if;
  -- The threshold of the rest of Post Insights: 5 unique viewers.
  if coalesce((social.post_insights_detail(v_uid, p_post) ->> 'suppressed')::boolean, true) then
    return pg_catalog.jsonb_build_object('suppressed', true, 'threshold', 5, 'score', null, 'contributors', null,
      'score_per_contributor', null, 'breakdown', null);
  end if;
  select * into v_c from social.post_connection_scores(array[p_post]);
  return pg_catalog.jsonb_build_object(
    'suppressed', false, 'threshold', 5,
    'score', v_c.score,
    'contributors', v_c.contributors,
    'score_per_contributor', case when v_c.contributors > 0 then round(v_c.score::numeric / v_c.contributors, 1) end,
    'breakdown', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('type', 'save', 'count', v_c.saves, 'weight', 2, 'points', 2 * v_c.saves),
      pg_catalog.jsonb_build_object('type', 'meaningful_comment', 'count', v_c.comments, 'weight', 3, 'points', 3 * v_c.comments),
      pg_catalog.jsonb_build_object('type', 'video_watch', 'count', v_c.videos, 'weight', 3, 'points', 3 * v_c.videos),
      pg_catalog.jsonb_build_object('type', 'repost', 'count', v_c.reposts, 'weight', 5, 'points', 5 * v_c.reposts),
      pg_catalog.jsonb_build_object('type', 'verified_share', 'count', v_c.verified_shares, 'weight', 5, 'points', 5 * v_c.verified_shares)));
end;
$$;
comment on function public.app_post_connection_score_detail(uuid) is 'The author only: one live post''s Post Connection Score for Post Insights (UX-45, 20261231910000): score, unique meaningful contributors, score per contributor and the breakdown by type (count and weight), suppressed below 5 unique viewers as the rest of Post Insights; null while the post_connection_scores switch is off. Counts only, never a member id.';
revoke all on function public.app_post_connection_score_detail(uuid) from public, anon;
grant execute on function public.app_post_connection_score_detail(uuid) to authenticated;
