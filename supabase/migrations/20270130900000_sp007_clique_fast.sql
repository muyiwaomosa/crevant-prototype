-- SP-PRODUCT-007 (Dec 23, 2026): the Clique strip with visual first on, fast (founder: a Production blocker; targets
-- under 500 ms, p95 under 1 s on representative data). STAGING ONLY until the founder approves member Production; held
-- from member Production (supabase/members-held-migrations.txt).
--
-- With visual_first on, every listing called social.post_listable(id) once per post read. The helper reads other tables,
-- so it cannot be inlined, and the strip walks each followed creator's posts looking for up to 10 unseen listable ones:
-- 2.5 to 3.1 s for a fan following 1,000 creators over 150,000 posts. This migration stores the answer on the post:
--
--   1. social.posts.listable (not null, default true; a constant default adds no rewrite), with the same rule as
--      social.post_listable without the switch (social.post_listable_rule): false only for a standalone text post (no
--      photo or video, not a take, not the official account's) and for a take on one.
--   2. Kept by triggers: a new post or a change of its media or author (social.posts_listable_set, before), a take's row
--      (social.reactions_listable_set, after insert: a take's post is written just before its row), and the official
--      account (social.official_listable_set, after any change: its posts and the takes on them). Reactions are never
--      deleted. Updating the flag fires no other trigger (they all name other columns).
--   3. Backfilled once, then indexed: posts_listable_by_author (author_id, created_at desc) where live and listable.
--   4. public.app_unseen_creators reads s.listable directly while visual_first is on (so the partial index serves it);
--      while it is off it runs exactly the query 20270130500000 wrote.
--
-- Nothing is deleted or hidden that was not already: the flag only answers what visual first already decided, and only
-- while the switch is on. No member function is added or changes its arguments or results; no points, ledger or
-- view is read or written. Rollback: scripts/db/staging-rollback-sp007-clique-fast.sql.

-- 1. The flag and its rule.
alter table social.posts add column listable boolean not null default true;
comment on column social.posts.listable is 'SP-PRODUCT-007 (20270130900000): false for a standalone text post (no photo or video, not a take, not the official account''s) and for a take on one; kept by triggers (social.posts_listable_set, social.reactions_listable_set, social.official_listable_set). Read by the Clique strip (app_unseen_creators) only while visual_first is on; social.post_listable, which the other listings read, is unchanged.';

create function social.post_listable_rule(p_post uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from social.posts s
    where s.id = p_post
      and (s.media_kind is not null
           -- The founder's Official posts are not member posts (D4).
           or exists (select 1 from social.official_account oa where oa.user_id = s.author_id)
           -- A take, unless the post it reacts to is a standalone text post (D2).
           or exists (select 1 from social.reactions x
                      left join social.posts o on o.id = x.original_post_id
                      where x.post_id = s.id
                        and (o.id is null or o.media_kind is not null
                             or exists (select 1 from social.reactions y where y.post_id = o.id)
                             or exists (select 1 from social.official_account ob where ob.user_id = o.author_id)))))
$$;
comment on function social.post_listable_rule(uuid) is 'SP-PRODUCT-007 (20270130900000): the visual first rule for one post, without the switch (the stored social.posts.listable). Never changes anything. Caller''s privileges; not callable by members.';
revoke all on function social.post_listable_rule(uuid) from public, anon, authenticated, service_role;

-- 2. Kept by triggers.
create function social.posts_listable_set()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.listable := new.media_kind is not null
                  or exists (select 1 from social.official_account oa where oa.user_id = new.author_id);
  -- A post that already has its take row (only on an update): the full rule.
  if not new.listable and tg_op = 'UPDATE' and exists (select 1 from social.reactions x where x.post_id = new.id) then
    new.listable := social.post_listable_rule(new.id);
  end if;
  return new;
end;
$$;
comment on function social.posts_listable_set() is 'SP-PRODUCT-007 (20270130900000): sets social.posts.listable for a new post or a change of its media or author. Trigger only.';
revoke all on function social.posts_listable_set() from public, anon, authenticated, service_role;
create trigger posts_listable before insert or update of media_kind, author_id on social.posts
  for each row execute function social.posts_listable_set();

create function social.reactions_listable_set()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update social.posts s set listable = social.post_listable_rule(s.id)
  where s.id = new.post_id and s.listable is distinct from social.post_listable_rule(s.id);
  return null;
end;
$$;
comment on function social.reactions_listable_set() is 'SP-PRODUCT-007 (20270130900000): settles social.posts.listable for a take once its row is written. Trigger only.';
revoke all on function social.reactions_listable_set() from public, anon, authenticated, service_role;
create trigger reactions_listable after insert on social.reactions
  for each row execute function social.reactions_listable_set();

create function social.official_listable_set()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The official account changes very rarely: its posts and the takes on them, recomputed.
  update social.posts s set listable = social.post_listable_rule(s.id)
  where (s.author_id in (select oa.user_id from social.official_account oa) or s.author_id = any (pg_catalog.array_remove(array[old.user_id, new.user_id], null))
         or s.id in (select x.post_id from social.reactions x join social.posts o on o.id = x.original_post_id
                     where o.author_id = any (pg_catalog.array_remove(array[old.user_id, new.user_id], null))))
    and s.listable is distinct from social.post_listable_rule(s.id);
  return null;
end;
$$;
comment on function social.official_listable_set() is 'SP-PRODUCT-007 (20270130900000): recomputes social.posts.listable for the official account''s posts and the takes on them when the account changes. Trigger only.';
revoke all on function social.official_listable_set() from public, anon, authenticated, service_role;
create trigger official_listable after insert or update or delete on social.official_account
  for each row execute function social.official_listable_set();

-- 3. Backfill, then the index.
update social.posts s set listable = false where not social.post_listable_rule(s.id);
create index posts_listable_by_author on social.posts (author_id, created_at desc) where deleted_at is null and listable;

-- 4. The Clique strip.
create or replace function public.app_unseen_creators()
returns table (
  id uuid, username text, display_name text, in_my_clique boolean,
  unseen_count integer, latest_unseen_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  -- SP-PRODUCT-007 (20270130900000): with visual_first on, the stored flag and its partial index
  -- (posts_listable_by_author) instead of one social.post_listable call per post; off, exactly as 20270130500000.
  if ops.feature_on('visual_first') then
    return query
    select p.id, p.username, p.display_name, (m.fan_id is not null), u.n::integer, u.latest
    from social.follows f
    join social.visible_members p on p.id = f.creator_id
    left join social.clique_members m on m.fan_id = v_uid and m.creator_id = f.creator_id and m.removed_at is null
    cross join lateral (
      -- At most 10 per creator: enough to show 9+, and it bounds the work.
      select count(*) as n, max(x.created_at) as latest
      from (
        select s.created_at
        from social.posts s
        where s.author_id = f.creator_id and s.deleted_at is null and s.listable and s.created_at >= f.followed_at
          and not exists (select 1 from social.post_views v where v.viewer_id = v_uid and v.post_id = s.id)
        order by s.created_at desc
        limit 10
      ) x
    ) u
    where f.follower_id = v_uid and u.n > 0
      and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = f.creator_id)
    order by (m.fan_id is null), u.latest desc, p.id;
    return;
  end if;
  return query
  select p.id, p.username, p.display_name, (m.fan_id is not null), u.n::integer, u.latest
  from social.follows f
  join social.visible_members p on p.id = f.creator_id
  left join social.clique_members m on m.fan_id = v_uid and m.creator_id = f.creator_id and m.removed_at is null
  cross join lateral (
    -- At most 10 per creator: enough to show 9+, and it bounds the work.
    select count(*) as n, max(x.created_at) as latest
    from (
      select s.created_at
      from social.posts s
      where s.author_id = f.creator_id and s.deleted_at is null and ((select not ops.feature_on('visual_first')) or social.post_listable(s.id)) and s.created_at >= f.followed_at
        and not exists (select 1 from social.post_views v where v.viewer_id = v_uid and v.post_id = s.id)
      order by s.created_at desc
      limit 10
    ) x
  ) u
  where f.follower_id = v_uid and u.n > 0
    and not exists (select 1 from social.mutes mu where mu.member_id = v_uid and mu.creator_id = f.creator_id)
  order by (m.fan_id is null), u.latest desc, p.id;
end;
$$;
