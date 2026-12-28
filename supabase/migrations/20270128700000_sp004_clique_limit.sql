-- SP-PRODUCT-004 (founder decision, December 15, 2026): My Clique holds at most 25 creators again. Following stays
-- unlimited. My Clique is the creators a member intentionally prioritizes and supports.
--
-- History: 20261120000000 enforced 25 in social.clique_members_guard (clique_full) and added app_clique_replace;
-- 20261201000000 (CON-02) dropped the cap and kept everything else. This brings the cap back in the same guard, with
-- one difference: it never touches a membership that already exists.
--
--   * A new membership (an insert) is refused with clique_full when the member already has 25 open ones. Updates are
--     never checked against the cap, so closing a membership, or anything else the existing code does to an open
--     row, works whatever the count.
--   * A replacement is always allowed: app_clique_replace (unchanged since 20261122000000) closes one membership as
--     'replaced' and opens one in the same transaction, so the count never grows. The guard recognizes it by that
--     closing row, stamped with this transaction's time, for the same member, and lets each such row open exactly one
--     new membership. That is how a member who already has
--     more than 25 can still swap one creator for another without being forced to remove anyone.
--   * No relationship is removed or changed: members above 25 keep every membership; they can't add more until they
--     are below 25. Follows, points, ledgers and reward history are untouched.
--   * The follow requirement, the per-member lock (in add, remove, replace and unfollow) and the rate limits
--     ('clique', and 'clique_replace' counting two) are unchanged.
--   * Earning eligibility is unchanged: the loyalty engine's own limits (sim.loyalty_configs.max_earning_creators and
--     replacement_cooldown_hours, read by sim.loyalty_slot) still decide who earns and when. A replaced creator's
--     slot still cools for the configured time, so a newly swapped-in creator can wait before earning.
--   * public.app_clique_limit() answers the limit (25) to signed-in members, so the app shows "12 of 25 in your Clique"
--     only where this migration exists; elsewhere it shows no limit, as before.
--
-- Rollback: scripts/db/staging-rollback-sp004-clique-limit.sql (puts back the 20261201000000 guard and drops
-- the two functions; no data to undo).

create function social.clique_limit()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 25
$$;
comment on function social.clique_limit() is 'The most open Clique memberships a member can have (20270128700000): 25. Following has no limit.';
revoke all on function social.clique_limit() from public, anon, authenticated;

create or replace function social.clique_members_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.removed_at is null then
    if not exists (select 1 from social.follows f where f.follower_id = new.fan_id and f.creator_id = new.creator_id) then
      raise exception 'not_following' using errcode = 'P0001', detail = 'A Clique can only include creators you follow.';
    end if;
    -- 20270128700000: at most 25 for a new membership. A replacement never grows the count and is always allowed:
    -- each membership closed as 'replaced' for this member in this same transaction allows exactly one new one (so
    -- one replacement can never open two). Existing rows are never checked.
    if tg_op = 'INSERT'
       and (select count(*) from social.clique_members c
            where c.fan_id = new.fan_id and c.removed_at is null) >= social.clique_limit()
       and (select count(*) from social.clique_members c
            where c.fan_id = new.fan_id and c.removal_reason = 'replaced' and c.removed_at = pg_catalog.now())
           <= (select count(*) from social.clique_members c
               where c.fan_id = new.fan_id and c.added_at = pg_catalog.now()) then
      raise exception 'clique_full' using errcode = 'P0001', detail = 'A Clique holds at most 25 creators.';
    end if;
  end if;
  return new;
end;
$$;
comment on function social.clique_members_guard() is 'A Clique membership needs a current follow, and a new one is refused when the member already has 25 open (20270128700000); a one-for-one replacement is always allowed and existing memberships are never removed. Changes stay rate limited.';

create function public.app_clique_limit()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member(); -- members only (no_pilot_access otherwise), like every member function
begin
  return social.clique_limit();
end;
$$;
comment on function public.app_clique_limit() is 'The My Clique limit (25), for the app to show "n of 25". Following has no limit.';
revoke all on function public.app_clique_limit() from public, anon;
grant execute on function public.app_clique_limit() to authenticated;

comment on table social.clique_members is 'Clique history: one row per membership, closed (never deleted or overwritten) when it ends, as removed, unfollowed, replaced or blocked. A new membership needs fewer than 25 open rows (20270128700000); members who had more before then keep them.';
