-- SP-UX-002 migration M6: Discover affinity rules and member controls
-- (docs/sp-ux-002/discover-rules-proposal.md, on branch
-- claude/sp-ux-002-assessment). BUILT INACTIVE: the founder has not approved
-- the ranking rules yet. Everything new in the order of For you sits behind
-- the `discover_affinity` switch, created OFF. While it is off,
-- public.app_discover_feed returns exactly what 20261231500000 returns (its
-- query is kept below word for word; check 058 compares the text and
-- tests-local/490 the two functions' answers). A chosen topic (p_topic)
-- always gets that query.
--
-- One migration after 20261231600000, independent of the migrations held
-- from member Production (supabase/members-held-migrations.txt) and of the
-- other SP-UX-002 migrations in flight: it widens the switch list from
-- whatever the list is when it runs (other migrations add their own names),
-- adds 'discover_setting' to the content action log's rate-limit names, adds
-- two columns to social.profile_details, creates two server helpers and
-- three member functions, and replaces only public.app_discover_feed
-- (20261231500000; no held migration defines it). No point value, cap,
-- ledger or award path changes. The new code reads no likes (other than the
-- two display columns For you has always returned), views, opens, outside
-- shares, video sessions, sim.* or follower counts (check 058).
--
--   1. ops.feature_switches gains `discover_affinity`, OFF. Only the founder
--      changes it (public.app_founder_set_switch, reason recorded), after
--      the founder approves the rules and privacy notice v1.1 is required.
--   2. social.profile_details gains discover_personalised (default true) and
--      discover_learning_reset_at. No row means true / null. Written only by
--      the two setters below; nothing else is stored (no profile, no score).
--   3. social.discover_inferable_topics(): the allowlist of topics Discover
--      may infer from behaviour. Never Health & wellness, Faith &
--      Spirituality or Family & parenting (the conservative choice); Fitness
--      is allowed. A topic added later is not inferable until a migration
--      adds it.
--   4. social.discover_learned_topics(member): at most 3 topics the member
--      hasn't declared, each from 2 or more distinct posts (not their own)
--      they saved, commented on meaningfully or currently repost, in the last
--      30 days and after their last reset. Empty while the switch is off or
--      the member turned personalisation off.
--   5. public.app_discover_feed: switch off (or a chosen topic): 20261231500000.
--      Switch on, For you: the proposal's section 4. Declared first, then
--      affinity (at most a third of tier 1), exploration at positions 7, 14,
--      21 and 28 (floor(L / 7) places, reserved from tier 2 before a
--      creator's two places go to their tier 1 posts), at most floor(0.4 L) per topic
--      (deferred to the end, never emptying a page), posts the member saved,
--      commented on or ever reposted left out; 2 per creator, rounds, the
--      daily rotation and the repost lift as before.
--   6. public.app_discover_settings(), app_set_discover_personalised(boolean)
--      and app_reset_discover_learning(): the member's own controls, stored
--      whatever the switch (they change nothing while it is off).

-- ---------------------------------------------------------------------------
-- 1. The switch, off. The list is widened from its current definition, so
-- this migration neither needs nor removes another migration's switch.

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('discover_affinity' = any (v_list)) then
    v_list := v_list || 'discover_affinity'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('discover_affinity', false);

-- The two setters below share the hourly limit log of saves and reposts
-- (social.content_rate_check), under their own name.
alter table social.content_actions drop constraint content_actions_action_check;
alter table social.content_actions add constraint content_actions_action_check
  check (action in ('save', 'unsave', 'repost', 'unrepost', 'edit', 'discover_setting'));

-- ---------------------------------------------------------------------------
-- 2. The member's choices: two columns where their other profile settings live.

alter table social.profile_details
  add column discover_personalised boolean not null default true,
  add column discover_learning_reset_at timestamptz;
comment on column social.profile_details.discover_personalised is 'Whether Discover may also use the topics of posts the member saved, commented on or reposted (SP-UX-002 M6). Default on; no row means on. No effect while the discover_affinity switch is off. Written only by public.app_set_discover_personalised.';
comment on column social.profile_details.discover_learning_reset_at is 'When the member last reset what Discover learned (or turned personalisation back on): earlier saves, comments and reposts are ignored (SP-UX-002 M6). Written only by public.app_reset_discover_learning and public.app_set_discover_personalised.';

-- ---------------------------------------------------------------------------
-- 3. The allowlist of inferable topics (an allowlist, so a new topic is never
-- inferred by accident). Not inferable: wellness (health), faith (religion),
-- family (pregnancy, children, family status). A member may still declare them.

create function social.discover_inferable_topics()
returns text[]
language sql
immutable
security invoker
set search_path = ''
as $$
  select array['food', 'money', 'tech', 'learning', 'music', 'film', 'comedy', 'gaming', 'art', 'style', 'books',
               'fitness', 'sports', 'travel']::text[];
$$;
comment on function social.discover_inferable_topics() is 'Topics Discover may infer from a member''s saves, comments and reposts (SP-UX-002 M6). Never wellness, faith or family. Server use only.';
revoke all on function social.discover_inferable_topics() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. What Discover has learned, worked out on every read (nothing stored).

create function social.discover_learned_topics(p_member uuid)
returns text[]
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_personal boolean;
  v_reset timestamptz;
  v_since timestamptz;
  v_declared text[];
begin
  if p_member is null or not ops.feature_on('discover_affinity') then
    return '{}';
  end if;
  select d.discover_personalised, d.discover_learning_reset_at into v_personal, v_reset
  from social.profile_details d where d.user_id = p_member;
  if not coalesce(v_personal, true) then
    return '{}';
  end if;
  v_since := greatest(pg_catalog.now() - interval '30 days', coalesce(v_reset, '-infinity'::timestamptz));
  v_declared := array(select mt.topic from social.member_topics mt join social.topics t on t.slug = mt.topic and t.active
                      where mt.user_id = p_member);
  -- Saves, meaningful comments (the 20-character rule points use) and current
  -- reposts: an unsaved post, a deleted comment or an undone repost stops
  -- counting at once. Never likes, views, opens, outside shares or watch time.
  return array(
    select p.topic
    from (
      select sv.post_id, sv.saved_at as at from social.saves sv
      where sv.member_id = p_member and sv.saved_at > v_since
      union all
      select c.post_id, c.created_at from social.comments c
      where c.author_id = p_member and c.deleted_at is null and c.created_at > v_since and social.meaningful_comment(c.body)
      union all
      select r.post_id, r.created_at from social.reposts r
      where r.reposter_id = p_member and r.created_at > v_since
    ) s
    join social.posts p on p.id = s.post_id
    join social.topics t on t.slug = p.topic and t.active
    where p.deleted_at is null and p.author_id <> p_member and p.topic is not null
      and p.topic = any (social.discover_inferable_topics())
      and not (p.topic = any (v_declared))
    group by p.topic, t.sort_order
    having count(distinct s.post_id) >= 2
    order by count(distinct s.post_id) desc, max(s.at) desc, t.sort_order
    limit 3);
end;
$$;
comment on function social.discover_learned_topics(uuid) is 'At most 3 inferable topics the member hasn''t declared, each from 2 or more distinct posts (not their own) they saved, commented on meaningfully or currently repost, in the last 30 days and after their last reset; empty while the discover_affinity switch is off or the member turned personalisation off (SP-UX-002 M6). Server use only.';
revoke all on function social.discover_learned_topics(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. For you.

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
  -- While discover_affinity is off, and always for a chosen topic: the query
  -- of 20261231500000, word for word (kept at its own indentation).
  if p_topic is not null or not ops.feature_on('discover_affinity') then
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
    join social.topics tp on tp.slug = s.topic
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
         s.topic, tp.label,
         case
           when e.t = 2 then 'New on Splitpost, outside your interests: ' || tp.label
           when p_topic is not null then 'In ' || tp.label || ', the topic you chose'
           when v_has_interests then 'Because you''re interested in ' || tp.label
           else 'New in ' || tp.label || '. Choose interests to tailor this'
         end,
         e.t
  from nudged e
  join social.posts s on s.id = e.post_id
  join social.visible_members p on p.id = s.author_id
  join social.topics tp on tp.slug = s.topic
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
  -- places are taken by their tier 1 posts, so a creator who posts both in
  -- the member's topics and in others still yields exploration. Fewer tier 2
  -- posts than places: tier 1 fills the rest, as before.
  if v_floor > 0 then
    v_reserved := array(
      with c as (
        select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at, s.topic as post_topic,
               pg_catalog.row_number() over (partition by s.author_id order by s.created_at desc, s.id desc) as nth2
        from social.posts s
        join social.visible_members vm on vm.id = s.author_id
        join social.topics tp on tp.slug = s.topic
        where s.deleted_at is null
          and s.topic is not null
          and s.author_id <> v_uid
          and s.created_at > pg_catalog.now() - interval '30 days'
          and not (s.id = any (v_engaged))
          and not (s.topic = any (v_declared))
          and not (s.topic = any (v_affinity))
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
    -- The eligibility of 20261231500000 (live, with a topic, under 30 days
    -- old, not the member's own, creator visible, not followed, not muted),
    -- less the member's engaged posts.
    with candidates as (
      select s.id as post_id, s.author_id as creator_id, s.created_at as posted_at, s.topic as post_topic,
             case when s.topic = any (v_declared) then 'declared'
                  when s.topic = any (v_affinity) then 'affinity'
                  when not v_has_d then 'open'
                  else 'explore' end as src
      from social.posts s
      join social.visible_members vm on vm.id = s.author_id
      join social.topics tp on tp.slug = s.topic
      where s.deleted_at is null
        and s.topic is not null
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
         s.topic, tp.label,
         case pg.src
           when 'explore' then 'New on Splitpost, outside your interests: ' || tp.label
           when 'declared' then 'Because you''re interested in ' || tp.label
           -- Only ever returned to the member themselves.
           when 'affinity' then 'Because you''ve engaged with posts about ' || tp.label
           else 'New in ' || tp.label || '. Choose interests to tailor this'
         end,
         pg.tier
  from unnest(pg_id, pg_src, pg_tier) with ordinality as pg(post_id, src, tier, ord)
  join social.posts s on s.id = pg.post_id
  join social.visible_members p on p.id = s.author_id
  join social.topics tp on tp.slug = s.topic
  order by pg.ord;
end;
$$;
comment on function public.app_discover_feed(text, integer) is 'Progressive For you (UX-11, 20261231400000; UX-26, 20261231500000; SP-UX-002 M6, 20261231900000). While the discover_affinity switch is off, and for a chosen topic, exactly 20261231500000''s answer. While it is on, For you puts the member''s declared interests first, then up to 3 topics learned from posts they saved, commented on or reposted (never health, faith or family; at most a third of tier 1; none when the member turns personalisation off), exploration outside both at positions 7, 14, 21 and 28, at most 40% of a page per topic, and never a post they saved, commented on or reposted. At most two per creator, the daily rotation and the bounded repost lift. Never likes, views, opens, watch time, points or scores.';
revoke all on function public.app_discover_feed(text, integer) from public, anon;
grant execute on function public.app_discover_feed(text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The member's controls (own data only).

create function public.app_discover_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_personal boolean;
  v_reset timestamptz;
begin
  select d.discover_personalised, d.discover_learning_reset_at into v_personal, v_reset
  from social.profile_details d where d.user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'available', ops.feature_on('discover_affinity'),
    'personalised', coalesce(v_personal, true),
    'learning_reset_at', v_reset,
    'learned_topics', coalesce((select pg_catalog.jsonb_agg(t.label order by x.ord)
                                from unnest(social.discover_learned_topics(v_uid)) with ordinality as x(slug, ord)
                                join social.topics t on t.slug = x.slug), '[]'::jsonb));
end;
$$;
comment on function public.app_discover_settings() is 'The signed-in member''s Discover choices (SP-UX-002 M6): available (whether the discover_affinity switch is on), personalised, learning_reset_at, and learned_topics (the topic labels Discover would use now; empty while the switch or personalisation is off). Own data only; nobody else sees it.';
revoke all on function public.app_discover_settings() from public, anon;
grant execute on function public.app_discover_settings() to authenticated;

create function public.app_set_discover_personalised(p_on boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_on is null then
    raise exception 'invalid_setting' using errcode = 'P0001';
  end if;
  perform social.content_rate_check(v_uid, array['discover_setting'], 30);
  insert into social.content_actions (member_id, action) values (v_uid, 'discover_setting');
  -- Only these columns. Turning it back on also starts learning afresh, so
  -- activity while it was off is never used.
  insert into social.profile_details as d (user_id, discover_personalised) values (v_uid, p_on)
  on conflict (user_id) do update
    set discover_personalised = excluded.discover_personalised,
        discover_learning_reset_at = case when excluded.discover_personalised and not d.discover_personalised
                                          then pg_catalog.now() else d.discover_learning_reset_at end;
  return public.app_discover_settings();
end;
$$;
comment on function public.app_set_discover_personalised(boolean) is 'Turns the use of the member''s saves, comments and reposts in Discover on or off (SP-UX-002 M6); turning it back on also resets what Discover learned. 30 settings changes an hour. Own data only.';
revoke all on function public.app_set_discover_personalised(boolean) from public, anon;
grant execute on function public.app_set_discover_personalised(boolean) to authenticated;

create function public.app_reset_discover_learning()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform social.content_rate_check(v_uid, array['discover_setting'], 30);
  insert into social.content_actions (member_id, action) values (v_uid, 'discover_setting');
  insert into social.profile_details as d (user_id, discover_learning_reset_at) values (v_uid, pg_catalog.now())
  on conflict (user_id) do update set discover_learning_reset_at = pg_catalog.now();
  return public.app_discover_settings();
end;
$$;
comment on function public.app_reset_discover_learning() is 'Makes Discover ignore the member''s earlier saves, comments and reposts and start learning again (SP-UX-002 M6). Their interests, saves and reposts themselves don''t change. 30 settings changes an hour. Own data only.';
revoke all on function public.app_reset_discover_learning() from public, anon;
grant execute on function public.app_reset_discover_learning() to authenticated;
