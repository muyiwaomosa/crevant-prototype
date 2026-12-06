-- SP-ACT-001 Release 2, item R2.9: improved referral visibility
-- (docs/sp-act-001/IMPLEMENTATION-REGISTER.md). Held from member Production
-- until the founder authorizes its release (supabase/members-held-migrations.txt).
--
-- A member who shares their personal referral link can see who joined
-- through it and how many places are left on it today:
--
--   public.app_my_referral_visibility(): for the signed-in member only
--   (social.current_member(): an active membership, the required documents
--   accepted), as
--     {"has_link": true,
--      "state": "open" | "paused" | "closed" | "full" | "referrer_limit" | "no_link",
--      "places_left_today": 3,      -- the places left on this member's link today; 0 unless open; null without a link
--      "per_link_daily": 25,        -- this link's daily limit (per_referrer_daily_cap)
--      "shared_limit": false,       -- true when fewer places are left across Splitpost today than on the link
--      "joined": ["Ada", "Ben"],    -- display names, newest first, at most 100
--      "joined_count": 2}
--
-- Privacy (decided here, R2.9):
--   * only the caller's own referral registrations (ops.registrations with
--     referrer_id = the caller and kind 'referral'), never anyone else's link
--     and never founder invitations;
--   * only people who are members now and whom the caller may see:
--     social.visible_members (active membership, a complete profile, no
--     block either way, not suspended). Someone who created an account but
--     never joined has no registration and is never named; nor is a member
--     whose membership ended, who blocked the caller or whom the caller
--     blocked;
--   * display names only: no email, username, account id, join time or
--     points. Nothing from auth.users is read;
--   * the places figure is the caller's own link's, the same per-referrer
--     limit ops.registration_check applies. The overall limits (paused,
--     external access closed, total or daily capacity reached) are reported
--     only as the state word and, while open, one boolean (shared_limit);
--     the overall counts are never returned.
--
-- Read only (stable): it never creates a referral link (app_my_referral_link
-- does). Forward compatible (docs/RELEASE-GOVERNANCE.md rule 2): adds one
-- function; changes nothing that exists and stores nothing. Independent of
-- every held migration: it reads only objects of 20261130000000 (links,
-- registrations, settings), 20261129000000 (the launch gate) and
-- social.visible_members (every version has id and display_name).
-- Rollback (staging only): scripts/db/staging-rollback-referral-visibility.sql.

create function public.app_my_referral_visibility()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Signed in, an active membership, the required documents accepted.
  v_uid uuid := social.current_member();
  v_today date := (pg_catalog.now() at time zone 'America/Toronto')::date;
  s ops.registration_settings;
  l ops.registration_links;
  v_open boolean;
  v_mine_today integer;
  v_all_today integer;
  v_all integer;
  v_left integer;
  v_overall_left integer;
  v_state text;
  v_joined jsonb;
  v_joined_count integer;
begin
  select * into s from ops.registration_settings where id;

  -- Who joined through the caller's link: members the caller may see, display names only.
  select coalesce(pg_catalog.jsonb_agg(x.display_name order by x.ord), '[]'::jsonb)
  into v_joined
  from (
    select vm.display_name, pg_catalog.row_number() over (order by r.claimed_at desc, vm.display_name) as ord
    from ops.registrations r
    join social.visible_members vm on vm.id = r.user_id
    where r.referrer_id = v_uid and r.kind = 'referral' and r.user_id <> v_uid
    order by r.claimed_at desc, vm.display_name
    limit 100
  ) x;
  select count(*)::integer into v_joined_count
  from ops.registrations r
  join social.visible_members vm on vm.id = r.user_id
  where r.referrer_id = v_uid and r.kind = 'referral' and r.user_id <> v_uid;

  -- The caller's current personal link (never created here).
  select * into l from ops.registration_links x
  where x.owner_id = v_uid and x.kind = 'referral' and x.revoked_at is null
  limit 1;
  if l.id is null then
    return pg_catalog.jsonb_build_object(
      'has_link', false, 'state', 'no_link', 'places_left_today', null,
      'per_link_daily', s.per_referrer_daily_cap, 'shared_limit', false,
      'joined', v_joined, 'joined_count', v_joined_count);
  end if;

  -- The same limits as ops.registration_check, in its order.
  select count(*)::integer into v_mine_today from ops.registrations r
  where r.referrer_id = v_uid and (r.claimed_at at time zone 'America/Toronto')::date = v_today;
  v_left := greatest(s.per_referrer_daily_cap - v_mine_today, 0);
  if l.max_uses is not null then
    v_left := least(v_left, greatest(l.max_uses - l.uses, 0));
  end if;
  select m.external_access_approved into v_open from ops.member_launch_settings m where m.id;
  select count(*)::integer into v_all from ops.registrations;
  select count(*)::integer into v_all_today from ops.registrations r
  where (r.claimed_at at time zone 'America/Toronto')::date = v_today;
  v_overall_left := greatest(least(s.total_cap - v_all, s.daily_cap - v_all_today), 0);

  v_state := case
    when l.expires_at is not null and l.expires_at <= pg_catalog.now() then 'no_link'
    when s.paused then 'paused'
    when not coalesce(v_open, false) then 'closed'
    when v_overall_left = 0 then 'full'
    when v_left = 0 then 'referrer_limit'
    else 'open'
  end;

  return pg_catalog.jsonb_build_object(
    'has_link', v_state <> 'no_link',
    'state', v_state,
    'places_left_today', case when v_state = 'no_link' then null when v_state = 'open' then v_left else 0 end,
    'per_link_daily', s.per_referrer_daily_cap,
    'shared_limit', v_state = 'open' and v_overall_left < v_left,
    'joined', v_joined,
    'joined_count', v_joined_count);
end;
$$;
comment on function public.app_my_referral_visibility() is 'Members: who joined through the caller''s own referral link (display names of members the caller may see, newest first, at most 100) and the places left on it today under the per-referrer limit; overall limits only as a state word and one boolean, never counts. No email, username, id or join time (SP-ACT-001 R2.9, 20270123000000).';
revoke all on function public.app_my_referral_visibility() from public, anon;
grant execute on function public.app_my_referral_visibility() to authenticated;
