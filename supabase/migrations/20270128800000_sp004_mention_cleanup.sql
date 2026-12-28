-- SP-PRODUCT-004A (Staging): recorded @mentions follow deletion, keeping moderation evidence; @mention suggestions no
-- longer reveal who keeps the caller in their Clique. Founder decision of December 16, 2026; design in
-- docs/sp-product-004/MENTIONS.md ("Deletion and evidence" and "Suggestions and Clique privacy"). Held from member
-- Production (supabase/members-held-migrations.txt) until a separate release approval.
--
--   1. ops.mention_item_held: a kept report snapshot (ops.content_reports.snapshot not null, so within its 90 days or
--      under a legal or safety hold) of the post or comment holds its mention rows as evidence of who was mentioned
--      (handles can be renamed later; the snapshot keeps only the text).
--   2. ops.mention_item_deleted: the item is gone (hard deleted) or deleted by its author or the deletion register
--      (deleted_at set without hidden_at). A moderator's hide (hidden_at, with deleted_at at the same time) is not a
--      deletion: its rows stay, and Notifications already leaves hidden content out.
--   3. ops.release_mentions: deletes an item's mention rows when it is deleted and not held. The one place rows are
--      released, used by everything below.
--   4. Triggers on social.posts and social.comments: after deleted_at goes from null to set, the item's rows are
--      released (unless held or hidden); after a restore (deleted_at back to null) an item with no rows left is recorded
--      again from its text with ops.record_mentions, dated when the item was written so the restore alerts no one anew
--      (an item whose rows were kept, hidden or held, keeps them exactly); after a hard delete (including cascades and account deletion), the rows
--      are released unless held. Rows kept as evidence are released when the evidence goes, below.
--   5. ops.purge_expired_report_data: as 20261124000000, and after it erases snapshots it releases the mention rows of
--      the posts and comments those reports named, if the item is deleted and no other kept snapshot holds it. This
--      is the only place a snapshot is erased. (Not a trigger on ops.content_reports: check 009 allows no trigger there
--      that could act on content.)
--   6. One-time cleanup: existing rows of posts and comments that are already deleted or gone, and not held, are
--      deleted now (the count is raised as a notice). Hidden items keep theirs.
--   7. public.app_mention_suggestions: as 20270127900000 (same signature, columns, grants, switch, matching, limit of 8,
--      and other visible members only once something is typed), except that the first rank is only the caller's own
--      Clique. It used to also rank first a member who keeps the caller in their Clique, which is private to that
--      member and showed through the order and the connected flag. Such a member is now ranked as anyone else (people
--      the caller follows, then the caller's followers, then other visible members) and stays findable by typing.
--
-- No new switch, and no public function added or removed (one, app_mention_suggestions, keeps its signature). Nothing
-- here reads or writes points, rewards, ledgers, eligibility, balances, switches or app_features. Mentions earn nothing.
--
-- Rollback: scripts/db/staging-rollback-sp004-mention-cleanup.sql removes the triggers and functions and restores
-- ops.purge_expired_report_data and public.app_mention_suggestions exactly as 20261124000000 and 20270127900000 wrote
-- them. Rows already released stay released (they named deleted content); new deletions then leave rows as before.

-- ---------------------------------------------------------------------------
-- 1. Held: a kept report snapshot of the item.

create function ops.mention_item_held(p_kind text, p_item uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from ops.content_reports r
                 where r.target_type = p_kind and r.target_id = p_item and r.snapshot is not null)
$$;
comment on function ops.mention_item_held(text, uuid) is 'SP-PRODUCT-004A (20270128800000): whether a kept report snapshot of the post or comment (within its retention, or under a legal or safety hold) holds its recorded mentions as moderation evidence.';
revoke all on function ops.mention_item_held(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Deleted: gone, or deleted_at set without a moderator's hide.

create function ops.mention_item_deleted(p_kind text, p_item uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
           when 'post' then not exists (select 1 from social.posts s
                                        where s.id = p_item and (s.deleted_at is null or s.hidden_at is not null))
           when 'comment' then not exists (select 1 from social.comments c
                                           where c.id = p_item and (c.deleted_at is null or c.hidden_at is not null))
           else false
         end
$$;
comment on function ops.mention_item_deleted(text, uuid) is 'SP-PRODUCT-004A (20270128800000): whether a post or comment is deleted (removed, or deleted_at set) and not merely hidden by a moderator.';
revoke all on function ops.mention_item_deleted(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Release: the one place rows go with their item.

create function ops.release_mentions(p_kind text, p_item uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer := 0;
begin
  if p_kind in ('post', 'comment') and ops.mention_item_deleted(p_kind, p_item) and not ops.mention_item_held(p_kind, p_item) then
    delete from social.mentions m where m.item_kind = p_kind and m.item_id = p_item;
    get diagnostics n = row_count;
  end if;
  return n;
end;
$$;
comment on function ops.release_mentions(text, uuid) is 'SP-PRODUCT-004A (20270128800000): deletes the recorded mentions of a deleted post or comment unless a kept report snapshot holds them; returns how many. Called only by the mention deletion triggers and the report retention purge.';
revoke all on function ops.release_mentions(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The triggers.

create function ops.mentions_follow_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text := case tg_table_name when 'posts' then 'post' else 'comment' end;
begin
  if tg_op = 'DELETE' then
    perform ops.release_mentions(v_kind, old.id);
    return null;
  end if;
  if old.deleted_at is null and new.deleted_at is not null then
    perform ops.release_mentions(v_kind, new.id);
  elsif old.deleted_at is not null and new.deleted_at is null
        and not exists (select 1 from social.mentions m where m.item_kind = v_kind and m.item_id = new.id) then
    perform ops.record_mentions(v_kind, new.id, new.author_id, new.body);
    -- Dated when the item was written, as they were, so a restore never alerts anyone anew (and an item older than
    -- 90 days stays out of Notifications).
    update social.mentions m set created_at = new.created_at
    where m.item_kind = v_kind and m.item_id = new.id and m.created_at > new.created_at;
  end if;
  return null;
end;
$$;
comment on function ops.mentions_follow_deletion() is 'SP-PRODUCT-004A (20270128800000): keeps recorded mentions in step with deletion: a deleted or removed post or comment loses its mention rows unless held by a kept report snapshot or hidden by a moderator; a restored one with no rows left is recorded again from its text.';
revoke all on function ops.mentions_follow_deletion() from public, anon, authenticated;

create trigger mentions_follow_deletion after update of deleted_at on social.posts
  for each row execute function ops.mentions_follow_deletion();
create trigger mentions_follow_deletion after update of deleted_at on social.comments
  for each row execute function ops.mentions_follow_deletion();
create trigger mentions_follow_removal after delete on social.posts
  for each row execute function ops.mentions_follow_deletion();
create trigger mentions_follow_removal after delete on social.comments
  for each row execute function ops.mentions_follow_deletion();
comment on trigger mentions_follow_deletion on social.posts is 'SP-PRODUCT-004A (20270128800000): a deleted post loses its recorded mentions unless held or hidden; a restored one is recorded again.';
comment on trigger mentions_follow_deletion on social.comments is 'SP-PRODUCT-004A (20270128800000): a deleted comment loses its recorded mentions unless held or hidden; a restored one is recorded again.';
comment on trigger mentions_follow_removal on social.posts is 'SP-PRODUCT-004A (20270128800000): a removed post loses its recorded mentions unless a kept report snapshot holds them.';
comment on trigger mentions_follow_removal on social.comments is 'SP-PRODUCT-004A (20270128800000): a removed comment loses its recorded mentions unless a kept report snapshot holds them.';

-- ---------------------------------------------------------------------------
-- 5. Retention: when a snapshot is erased, the mentions it held go if their item is deleted.

create or replace function ops.purge_expired_report_data(p_days integer default 90)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  v_kinds text[];
  v_items uuid[];
begin
  if p_days is null or p_days < 1 then
    raise exception 'purge refused: the retention period must be at least one day';
  end if;
  with purged as (
    update ops.content_reports r
    set snapshot = null, details = null, data_purged_at = pg_catalog.now()
    where r.status <> 'open' and not r.legal_hold and r.data_purged_at is null
      and r.resolved_at < pg_catalog.now() - pg_catalog.make_interval(days => p_days)
    returning r.target_type, r.target_id
  )
  select count(*)::integer,
         coalesce(pg_catalog.array_agg(p.target_type) filter (where p.target_type in ('post', 'comment')), '{}'),
         coalesce(pg_catalog.array_agg(p.target_id) filter (where p.target_type in ('post', 'comment')), '{}')
  into n, v_kinds, v_items
  from purged p;
  if n > 0 then
    insert into ops.moderation_actions (actor_label, action, note)
    values ('retention', 'retention_purge', pg_catalog.format('%s resolved report(s) older than %s days: details and snapshot erased', n, p_days));
  end if;
  -- 20270128800000: the mentions those snapshots held as evidence go too, if their item is deleted and no other kept
  -- snapshot holds them (ops.release_mentions decides).
  perform ops.release_mentions(x.kind, x.item) from unnest(v_kinds, v_items) as x(kind, item);
  return n;
end;
$$;
comment on function ops.purge_expired_report_data(integer) is 'Retention (20261124000000): erases the details and snapshot of reports resolved more than p_days ago (90 by default) unless on hold, and records the purge. SP-PRODUCT-004A (20270128800000): then releases the recorded mentions those snapshots held, where the post or comment is deleted and nothing else holds them.';

-- ---------------------------------------------------------------------------
-- 6. One-time cleanup of rows whose item is already deleted or gone.

do $$
declare
  n integer;
begin
  delete from social.mentions m
  where ops.mention_item_deleted(m.item_kind, m.item_id) and not ops.mention_item_held(m.item_kind, m.item_id);
  get diagnostics n = row_count;
  raise notice 'SP-PRODUCT-004A mention cleanup: % recorded mention(s) of deleted posts and comments removed; held and hidden items kept theirs', n;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Suggestions: the first rank is only the caller's own Clique.

create or replace function public.app_mention_suggestions(p_query text default '', p_limit integer default 8)
returns table (user_id uuid, username text, display_name text, connected boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_q text := pg_catalog.ltrim(pg_catalog.lower(pg_catalog.btrim(coalesce(p_query, ''))), '@');
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 8);
begin
  if not ops.feature_on('mentions') or v_q !~ '^[a-z0-9_ ]{0,30}$' then
    return;
  end if;
  return query
  with ranked as (
    select v.id, v.username, v.display_name,
           -- 20270128800000: only the caller's own Clique. Whether someone keeps the caller in theirs is private to them.
           case when exists (select 1 from social.clique_members c
                             where c.removed_at is null and c.fan_id = v_uid and c.creator_id = v.id) then 1
                when exists (select 1 from social.follows f where f.follower_id = v_uid and f.creator_id = v.id) then 2
                when exists (select 1 from social.follows f where f.creator_id = v_uid and f.follower_id = v.id) then 3
                else 4 end as rank
    from social.visible_members v
    where v.id <> v_uid
      and (v_q = '' or v.username like v_q || '%' or pg_catalog.lower(v.display_name) like v_q || '%'
           or pg_catalog.lower(v.display_name) like '% ' || v_q || '%')
  )
  select r.id, r.username, r.display_name, r.rank < 4
  from ranked r
  where v_q <> '' or r.rank < 4
  order by r.rank, r.username
  limit v_limit;
end;
$$;
comment on function public.app_mention_suggestions(text, integer) is 'SP-PRODUCT-004 B1 (20270127900000), SP-PRODUCT-004A (20270128800000): up to 8 members to offer while writing @, matched on handle or name: the member''s own Clique first, then people they follow, then their followers, then other visible members (only once something is typed). Never reveals who keeps the member in their Clique. Only members the caller can see. Reads only; empty while mentions is off.';
revoke all on function public.app_mention_suggestions(text, integer) from public, anon;
grant execute on function public.app_mention_suggestions(text, integer) to authenticated;
