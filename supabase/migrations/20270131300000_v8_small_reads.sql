-- Premium redesign v8 (Staging): the small reads the v8 screens need beyond the Reactions rail (20270131200000).
-- Founder-approved v8 concepts (Dec 25, 2026). Held from member Production (supabase/members-held-migrations.txt) until
-- the founder approves its release there. No new switch: every read answers nothing unless design_v3 is on (the
-- switch of the new look), plus the switches its screen already needs. Read only: nothing is written, and nothing
-- reads or writes Connection Points, awards, ledgers, balances, shadow entries or any economics.
--
--   1. public.app_member_since(p_member) (B6, profile): the month a visible member joined (their profile's creation,
--      truncated to the month, the only precision "Member since December" needs). The member's own, or a member the
--      caller may see (social.visible_members: no block either way, active, not suspended; profile not hidden).
--   2. public.app_insights_totals(p_days) (B4, Insights): the member's OWN totals of likes, comments, saves, reactions
--      and reposts received on their own posts in the last 7, 28 or 30 days or all time (p_days null), the same totals
--      for the period before (not for all time), and the reactions received per day (America/Toronto days, as the
--      Champions periods). Others' actions only (never the member's own). These are counts of actions already shown
--      per post to the author (app_my_top_posts, the posts' own counts), never people or identities, so no people
--      minimum applies; nothing about who acted is returned.
--   3. public.app_activity_new_posts(p_before, p_limit) (B5, Activity "New posts"): new original posts by people the
--      member follows or has in their Clique, newest first, in the item shape of app_activity_feed (kind 'post', the
--      same stable key, so app_mark_activity_read marks them, and the same unread rule). A separate read so the bell,
--      its counts and app_activity_feed stay exactly as they are. Only while activity_centre and activity_feed are on.
--   4. public.app_posts_takes(p_posts, p_per_post) (B3, cards): the first takes of up to 50 posts in one call: for
--      each post, exactly the first rows public.app_post_takes answers (same rules, same columns), at most p_per_post
--      (1 to 20, default 3), with the post id.
--
-- Not here: Champions' interest label (B8). Champions rows carry no member id by the approved privacy version
-- (sim.champions_privacy_approved), so a label would change that approved board; left for the founder.
--
-- Rollback: design_v3 off (every read answers nothing). Full removal: scripts/db/staging-rollback-v8-small-reads.sql.

-- ---------------------------------------------------------------------------
-- 1. Member since.

create function public.app_member_since(p_member uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  if p_member is null or not ops.feature_on('design_v3') then
    return null;
  end if;
  return (
    select pg_catalog.date_trunc('month', pr.created_at at time zone 'UTC') at time zone 'UTC'
    from public.profiles pr
    left join social.profile_details d on d.user_id = pr.id
    where pr.id = p_member
      and (pr.id = v_uid
           or (exists (select 1 from social.visible_members v where v.id = pr.id) and d.hidden_at is null)));
end;
$$;
comment on function public.app_member_since(uuid) is 'Premium redesign v8 (20270131300000 B6, held from member Production): the month (first day, UTC) the member''s profile was created, for "Member since". The caller''s own, or a member the caller may see (social.visible_members; profile not hidden); null otherwise, and null unless design_v3 is on. Read only; no-store.';
revoke all on function public.app_member_since(uuid) from public, anon;
grant execute on function public.app_member_since(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Insights totals.

create function public.app_insights_totals(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_now timestamptz := pg_catalog.now();
  v_from timestamptz;
  v_prev timestamptz;
  v_first date;
  v_today date := (pg_catalog.now() at time zone 'America/Toronto')::date;
begin
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  if p_days is not null and p_days not in (7, 28, 30) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not ops.feature_on('design_v3') then
    return null;
  end if;
  v_from := case when p_days is null then '-infinity'::timestamptz else v_now - pg_catalog.make_interval(days => p_days) end;
  v_prev := case when p_days is null then null else v_now - pg_catalog.make_interval(days => 2 * p_days) end;
  -- The daily series: the period's days (Toronto), ending today; for all time from the first reaction received,
  -- at most the last 365 days.
  v_first := case when p_days is not null then v_today - (p_days - 1)
                  else greatest(v_today - 364, coalesce((
                    select (pg_catalog.min(r.created_at) at time zone 'America/Toronto')::date
                    from social.reactions r join social.posts s on s.id = r.post_id and s.deleted_at is null
                    where r.original_creator_id = v_uid and r.reactor_id <> v_uid), v_today)) end;
  return pg_catalog.jsonb_build_object(
    'days', p_days,
    'totals', (select pg_catalog.to_jsonb(t) from (
      select
        (select count(*) from social.likes l join social.posts s on s.id = l.post_id
         where s.author_id = v_uid and s.deleted_at is null and l.user_id <> v_uid and l.created_at >= v_from) as likes,
        (select count(*) from social.comments c join social.posts s on s.id = c.post_id
         where s.author_id = v_uid and s.deleted_at is null and c.deleted_at is null and c.author_id <> v_uid
           and c.created_at >= v_from) as comments,
        (select count(*) from social.saves x join social.posts s on s.id = x.post_id
         where s.author_id = v_uid and s.deleted_at is null and x.member_id <> v_uid and x.saved_at >= v_from) as saves,
        (select count(*) from social.reactions r join social.posts s on s.id = r.post_id and s.deleted_at is null
         where r.original_creator_id = v_uid and r.reactor_id <> v_uid and r.created_at >= v_from) as reactions,
        (select count(*) from social.reposts x join social.posts s on s.id = x.post_id
         where s.author_id = v_uid and s.deleted_at is null and x.reposter_id <> v_uid and x.created_at >= v_from) as reposts) t),
    'previous', case when p_days is null then null else (select pg_catalog.to_jsonb(t) from (
      select
        (select count(*) from social.likes l join social.posts s on s.id = l.post_id
         where s.author_id = v_uid and s.deleted_at is null and l.user_id <> v_uid
           and l.created_at >= v_prev and l.created_at < v_from) as likes,
        (select count(*) from social.comments c join social.posts s on s.id = c.post_id
         where s.author_id = v_uid and s.deleted_at is null and c.deleted_at is null and c.author_id <> v_uid
           and c.created_at >= v_prev and c.created_at < v_from) as comments,
        (select count(*) from social.saves x join social.posts s on s.id = x.post_id
         where s.author_id = v_uid and s.deleted_at is null and x.member_id <> v_uid
           and x.saved_at >= v_prev and x.saved_at < v_from) as saves,
        (select count(*) from social.reactions r join social.posts s on s.id = r.post_id and s.deleted_at is null
         where r.original_creator_id = v_uid and r.reactor_id <> v_uid
           and r.created_at >= v_prev and r.created_at < v_from) as reactions,
        (select count(*) from social.reposts x join social.posts s on s.id = x.post_id
         where s.author_id = v_uid and s.deleted_at is null and x.reposter_id <> v_uid
           and x.created_at >= v_prev and x.created_at < v_from) as reposts) t) end,
    'daily_reactions', (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('day', d.day, 'count', coalesce(c.n, 0)) order by d.day), '[]'::jsonb)
      from (select g::date as day from pg_catalog.generate_series(v_first, v_today, interval '1 day') g) d
      left join (
        select (r.created_at at time zone 'America/Toronto')::date as day, count(*) as n
        from social.reactions r join social.posts s on s.id = r.post_id and s.deleted_at is null
        where r.original_creator_id = v_uid and r.reactor_id <> v_uid
          and r.created_at >= (v_first::timestamp at time zone 'America/Toronto')
        group by 1) c on c.day = d.day),
    'time_zone', 'America/Toronto');
end;
$$;
comment on function public.app_insights_totals(integer) is 'Premium redesign v8 (20270131300000 B4, held from member Production): the member''s own totals of likes, comments, saves, reactions and reposts received from others on their live posts in the last 7, 28 or 30 days (p_days) or all time (null), the previous period''s totals (null for all time), and reactions received per America/Toronto day (the period''s days; all time: from the first reaction, at most 365 days). Counts of actions only, never who. Null unless design_v3 is on; invalid_request for another period. Read only; no-store; no economics.';
revoke all on function public.app_insights_totals(integer) from public, anon;
grant execute on function public.app_insights_totals(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Activity: new posts from people the member follows or has in their Clique.

create function public.app_activity_new_posts(p_before timestamptz default null, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_through timestamptz;
begin
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not (ops.feature_on('design_v3') and ops.feature_on('activity_centre') and ops.feature_on('activity_feed')) then
    return null;
  end if;
  select r.read_through into v_through from social.activity_read r where r.member_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'read_through', v_through,
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'key', k.key,
               'kind', 'post',
               'at', i.created_at,
               'actor', pg_catalog.jsonb_build_object('id', pr.id, 'username', pr.username, 'display_name', pr.display_name),
               'post_id', i.id,
               'comment_id', null,
               'excerpt', pg_catalog.left(i.body, 140),
               'media', social.post_media_json(i.id),
               'unread', (v_through is null or i.created_at > v_through)
                         and not exists (select 1 from social.activity_item_reads x where x.member_id = v_uid and x.item_key = k.key))
             order by i.created_at desc, i.id desc)
      from (
        select s.id, s.author_id, s.body, s.created_at
        from social.posts s
        where s.author_id in (select f.creator_id from social.follows f where f.follower_id = v_uid
                              union
                              select m.creator_id from social.clique_members m where m.fan_id = v_uid and m.removed_at is null)
          and s.author_id <> v_uid
          and s.deleted_at is null and s.hidden_at is null
          and (p_before is null or s.created_at < p_before)
          -- An original: not a take (takes have their own rail and Activity item).
          and not exists (select 1 from social.reactions r where r.post_id = s.id)
          and social.post_listable(s.id)
          -- By a member the caller may see (no block either way, active, not suspended), profile not hidden, not muted.
          and exists (select 1 from social.visible_members v where v.id = s.author_id)
          and not exists (select 1 from social.profile_details d where d.user_id = s.author_id and d.hidden_at is not null)
          and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = s.author_id)
        order by s.created_at desc, s.id desc
        limit p_limit) i
      join public.profiles pr on pr.id = i.author_id
      cross join lateral (select social.activity_item_key('post', i.created_at, i.author_id, i.id, null) as key) k), '[]'::jsonb));
end;
$$;
comment on function public.app_activity_new_posts(timestamptz, integer) is 'Premium redesign v8 (20270131300000 B5, held from member Production): Activity''s "New posts": original posts (not takes) by people the member follows or has in their Clique, never their own, newest first before p_before, at most 50 (p_limit), in the item shape of app_activity_feed (kind post, the same stable key and unread rule, so app_mark_activity_read marks them). Live, listable posts by members the caller may see (blocks either way, profile not hidden, not muted). Does not change the bell or app_activity_feed. Null unless design_v3, activity_centre and activity_feed are on. Read only; no-store.';
revoke all on function public.app_activity_new_posts(timestamptz, integer) from public, anon;
grant execute on function public.app_activity_new_posts(timestamptz, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The first takes of several posts in one call.

create function public.app_posts_takes(p_posts uuid[], p_per_post integer default 3)
returns table (
  post_id uuid,
  id uuid, author_id uuid, author_username text, author_display_name text,
  body text, created_at timestamptz, like_count bigint, comment_count bigint,
  liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  if pg_catalog.cardinality(coalesce(p_posts, '{}')) > 50 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  if p_per_post is null or p_per_post < 1 or p_per_post > 20 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if v_uid is null or not ops.feature_on('design_v3') then
    return;
  end if;
  -- Exactly app_post_takes' first page for each post (its rules, columns and order), cut to p_per_post.
  return query
  select p.post_id, t.*
  from (select distinct u as post_id from unnest(p_posts) u where u is not null) p
  cross join lateral (select * from public.app_post_takes(p.post_id, null, null) x limit p_per_post) t
  order by p.post_id, t.created_at desc, t.id desc;
end;
$$;
comment on function public.app_posts_takes(uuid[], integer) is 'Premium redesign v8 (20270131300000 B3, held from member Production): the first takes of up to 50 posts in one call: for each post, the first p_per_post (1 to 20, default 3) rows of public.app_post_takes (its rules, columns and order), with the post id. Nothing unless design_v3 is on; too_many above 50 posts. Read only; no-store.';
revoke all on function public.app_posts_takes(uuid[], integer) from public, anon;
grant execute on function public.app_posts_takes(uuid[], integer) to authenticated;
