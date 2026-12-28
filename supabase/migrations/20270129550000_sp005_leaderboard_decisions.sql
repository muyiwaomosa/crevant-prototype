-- SP-PRODUCT-005D (Staging): the founder's leaderboard (Community Champions) decisions of Dec 18, 2026, on the server.
-- Held from member Production until a separate release approval; no switch is turned on or off here. Client contract:
-- src/app/api.ts (champions, championsPeriod), src/app/champions.tsx. Assessment and record:
-- docs/sp-product-005/LEADERBOARD-PRIVACY-ASSESSMENT.md §12.
--
-- The corrected record. The header of 20270129400000 says it applied "the MOST PRIVATE choice for each open founder
-- question (Q1 to Q7)". That was not accurate: Q3 (a member who has not opted in still sees the board) and Q4 (exact
-- points for everyone) kept the existing behaviour, which is not the most private option (the most private were
-- participants-only viewing and rounded or no points). 20270129400000 is not edited (it is in an open pull request);
-- this header and the assessment (§12) carry the correction. The founder's decisions (Dec 18, 2026):
--   Q1 My Clique = the member and the opted-in creators in their own Clique only; never other members who support the
--      same creators (unchanged from 20270129400000).
--   Q2 At least 5 other eligible members for My Clique and 10 for rising (unchanged).
--   Q3 Members who accepted the approved privacy notice may view the leaderboard without opting in (unchanged), but
--      only once they accepted an approved version (Q5 below).
--   Q4 The member's own points exact; every OTHER member's points rounded to the nearest 10 CP (half up), on the
--      server, so other members' exact totals never leave the database. Positions, movement and rising still come
--      from the exact points. Changed here, in both boards.
--   Q5 One leaderboard behind one approved notice. A privacy version "newer than 1.4" is not enough (the founder
--      rejected the numeric check of 20270129400000): the caller and every listed member must have accepted EXACTLY a
--      privacy notice version the founder approved as covering the leaderboard (display name, ranking, approximate
--      points, movement, rising and My Clique). The approved list starts EMPTY everywhere, so every view answers an
--      empty board until the founder records a version. Changed here, in both boards.
--   Q6 No movement on All-time (unchanged).
--   Q7 Switch copy "Show me on the Splitpost leaderboard" (client only).
--
--   1. ops.champions_privacy_versions: the privacy notice versions the founder approved as covering the leaderboard,
--      exact strings in the policy version format, with who approved, when and why. Empty. Row level security on, no
--      privilege for public, anon, authenticated or service_role.
--   2. ops.champions_privacy_version_events: every change to that list (before and after), append-only (no update,
--      delete or truncate), closed like the list.
--   3. ops.set_champions_privacy_versions(p_actor, p_versions, p_reason): the founder, in the SQL Editor only (owner;
--      no client role may run it, and no member function calls it), sets the whole list (an empty or null list approves
--      none). A label for the actor (no email address) and a reason are required; serialized by an advisory lock;
--      versions kept keep their first approval.
--   4. sim.champions_privacy_approved(p_member): whether the member accepted (ops.policy_acceptances, document
--      privacy) a version that is exactly one of the approved versions. No version is compared as a number anywhere.
--      sim.champions_privacy_minimum and sim.champions_privacy_accepted (the numeric check) are dropped.
--   5. sim.champions_period_board (app_champions_period's board): as 20270129400000 wrote it, with the approved-version
--      check for the caller and every row (and so rising, My Clique and the previous ranking) and other members'
--      points rounded; positions over the exact points; the caller's own row and me exact.
--   6. public.app_champions (the Weekly, Monthly and All-time board of 20270126500000, the client's fallback while
--      champions_periods is off): now reads through sim.champions_board, which applies the same approved-version check
--      to the caller and every row and the same rounding; otherwise every check as 20270126500000 wrote it. ON STAGING
--      THIS EMPTIES the board community_champions shows today until the founder approves a privacy version and members
--      have accepted it.
--   7. app_champions_period's description, to name the approved-version check.
--
-- Nothing here writes a ledger, award, balance, total, preference or earning rule, or changes app_champions_set_show,
-- app_champions_period's code, the refresh or any switch. Rollback: scripts/db/staging-rollback-sp005-leaderboard-decisions.sql
-- (tested by scripts/db/rollback-sp005-leaderboard-decisions-test.sh).

-- ---------------------------------------------------------------------------
-- 1 and 2. The approved privacy versions, and their history.

create table ops.champions_privacy_versions (
  version      text primary key check (version ~ '^[1-9][0-9]{0,3}\.[0-9]{1,4}(-[a-z0-9]{1,16})?$'),
  approved_at  timestamptz not null default pg_catalog.now(),
  approved_by  text not null check (char_length(approved_by) between 1 and 100 and strpos(approved_by, '@') = 0),
  reason       text not null check (char_length(reason) between 1 and 500)
);
comment on table ops.champions_privacy_versions is 'SP-PRODUCT-005D (20270129550000, founder decision Dec 18, 2026): the exact Member Privacy Notice versions the founder approved as covering the leaderboard (display name, ranking, approximate Connection Points, movement, rising and My Clique). A member is shown in, or can read, Community Champions only after accepting exactly one of them. Empty until the founder records one; changed only through ops.set_champions_privacy_versions (recorded in ops.champions_privacy_version_events).';
alter table ops.champions_privacy_versions enable row level security;
revoke all on table ops.champions_privacy_versions from public, anon, authenticated, service_role;

create table ops.champions_privacy_version_events (
  id               bigint generated always as identity primary key,
  changed_at       timestamptz not null default pg_catalog.now(),
  changed_by       text not null,
  reason           text not null,
  before_versions  jsonb not null,
  after_versions   jsonb not null,
  db_session_user  text not null default session_user
);
comment on table ops.champions_privacy_version_events is 'SP-PRODUCT-005D (20270129550000): every change to the privacy versions approved for the leaderboard (ops.champions_privacy_versions), with who, why, before and after. Append-only.';
alter table ops.champions_privacy_version_events enable row level security;
revoke all on table ops.champions_privacy_version_events from public, anon, authenticated, service_role;
create trigger champions_privacy_version_events_no_update
before update or delete on ops.champions_privacy_version_events
for each row execute function ops.history_append_only();
create trigger champions_privacy_version_events_no_truncate
before truncate on ops.champions_privacy_version_events
for each statement execute function ops.history_append_only();

-- ---------------------------------------------------------------------------
-- 3. The founder's setter (SQL Editor only).

create function ops.set_champions_privacy_versions(p_actor text, p_versions text[], p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_new text[] := coalesce((select pg_catalog.array_agg(distinct pg_catalog.btrim(x)) from pg_catalog.unnest(p_versions) x), '{}');
begin
  if p_actor is null or char_length(pg_catalog.btrim(p_actor)) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Give a label for who is making the change (no email address).';
  end if;
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) not between 1 and 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_catalog.unnest(v_new) x where x is null or x !~ '^[1-9][0-9]{0,3}\.[0-9]{1,4}(-[a-z0-9]{1,16})?$') then
    raise exception 'invalid_version' using errcode = 'P0001', detail = 'Each version must be a privacy notice version such as 1.6-interim.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('splitpost:champions_privacy_versions'));
  v_before := coalesce((select pg_catalog.jsonb_agg(v.version order by v.version) from ops.champions_privacy_versions v), '[]'::jsonb);
  delete from ops.champions_privacy_versions v where not (v.version = any (v_new));
  insert into ops.champions_privacy_versions (version, approved_by, reason)
  select x, pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason) from pg_catalog.unnest(v_new) x
  on conflict (version) do nothing;
  v_after := coalesce((select pg_catalog.jsonb_agg(v.version order by v.version) from ops.champions_privacy_versions v), '[]'::jsonb);
  insert into ops.champions_privacy_version_events (changed_by, reason, before_versions, after_versions)
  values (pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason), v_before, v_after);
  return v_after;
end;
$$;
comment on function ops.set_champions_privacy_versions(text, text[], text) is 'SP-PRODUCT-005D (20270129550000): founder only (SQL Editor). Sets the whole list of privacy notice versions approved as covering the leaderboard (an empty or null list approves none), with a label for the actor (no email address) and a reason; recorded in ops.champions_privacy_version_events. A version kept keeps its first approval. Returns the approved versions.';
revoke all on function ops.set_champions_privacy_versions(text, text[], text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The gate: exactly an approved version, never a number.

create function sim.champions_privacy_approved(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_member is not null and exists (
    select 1 from ops.policy_acceptances a
    join ops.champions_privacy_versions v on v.version = a.version
    where a.user_id = p_member and a.document = 'privacy');
$$;
comment on function sim.champions_privacy_approved(uuid) is 'SP-PRODUCT-005D (20270129550000): whether the member accepted a privacy notice version that is exactly one of the versions the founder approved for the leaderboard (ops.champions_privacy_versions). False while none is approved. Server use only.';
revoke all on function sim.champions_privacy_approved(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The period board: the approved version, and other members' points rounded.

create or replace function sim.champions_period_board(p_uid uuid, p_period text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := case p_period when 'clique' then 'week' else p_period end;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_start date;
  v_prev_start date;
  v_prev_from timestamptz;
  v_clique_at timestamptz := v_week::timestamp at time zone 'America/Toronto';
  v_show boolean;
  v_empty jsonb;
  v_board jsonb;
begin
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false);
  v_empty := pg_catalog.jsonb_build_object('scope', p_period, 'show_in_champions', v_show, 'me', null,
                                           'rows', '[]'::jsonb, 'rising', '[]'::jsonb);
  -- The caller: an eligible member who accepted an approved privacy version; a founder, tester or sample caller sees nothing.
  if p_uid is null or ops.champions_excluded(p_uid) or not ops.member_access_active(p_uid)
     or not ops.adult_attested(p_uid) or not sim.champions_privacy_approved(p_uid) then
    return v_empty;
  end if;
  v_start := case v_kind when 'week' then v_week when 'month' then v_month
                         else (select s.launched_on from sim.champions_settings s where s.id) end;
  v_prev_start := case v_kind when 'week' then v_week - 7 when 'month' then (v_month - interval '1 month')::date end;
  v_prev_from := v_prev_start::timestamp at time zone 'America/Toronto';

  with visible as (
    -- Every check read live, now, whatever the totals hold.
    select t.member_id, t.points, p.display_name, c.updated_at as chosen_at
    from sim.champions_totals t
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where t.period = v_kind and t.period_start = v_start
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and ops.adult_attested(t.member_id)
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
      -- My Clique (Q1 option A): the caller and the creators in the caller's own Clique as it was when the week began.
      and (p_period <> 'clique' or t.member_id = p_uid
           or exists (select 1 from social.clique_members m
                      where m.fan_id = p_uid and m.creator_id = t.member_id
                        and m.added_at <= v_clique_at and (m.removed_at is null or m.removed_at > v_clique_at)))
  ), ranked as (
    -- Positions from the exact points.
    select v.*, pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  ), previous as (
    -- The previous ranking over the same members, from stored points only; a member whose choice changed after the
    -- previous period began takes no part (S7).
    select v.member_id,
           pg_catalog.row_number() over (order by x.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
    join sim.champions_previous_totals x on x.member_id = v.member_id and x.period = v_kind and x.period_start = v_prev_start
    where v_prev_start is not null and v.chosen_at <= v_prev_from
  ), moved as (
    -- Q4 (Dec 18): the caller's own points exact; every other member's rounded to the nearest 10, half up, from the exact
    -- amount (numeric rounding, so it stays right if points become fixed precision).
    select r.member_id, r.display_name,
           case when r.member_id = p_uid then r.points else pg_catalog.round(r.points / 10.0) * 10 end as points,
           r.position, (pv.position - r.position)::integer as movement
    from ranked r left join previous pv on pv.member_id = r.member_id
  ), counts as (
    select count(*) as everyone, count(*) filter (where m.member_id <> p_uid) as others from moved m
  ), rising as (
    select m.member_id, m.display_name, m.movement, m.position from moved m, counts n
    where n.everyone >= 10 and m.position <= 50 and m.movement >= 3
    order by m.movement desc, m.position
    limit 3
  )
  select case when p_period = 'clique' and (select n.others from counts n) < 5 then v_empty else
    pg_catalog.jsonb_build_object(
      'scope', p_period,
      'show_in_champions', v_show,
      'me', (select pg_catalog.jsonb_build_object('position', m.position, 'points', m.points, 'movement', m.movement)
             from moved m where m.member_id = p_uid),
      'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                 'position', m.position, 'display_name', m.display_name, 'points', m.points, 'movement', m.movement,
                                 'rising', exists (select 1 from rising x where x.member_id = m.member_id)) order by m.position)
                        from moved m where m.position <= 50), '[]'::jsonb),
      'rising', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('display_name', x.display_name, 'gained', x.movement)
                                                      order by x.movement desc, x.position)
                          from rising x), '[]'::jsonb)) end
  into v_board;
  return v_board;
end;
$$;
comment on function sim.champions_period_board(uuid, text) is 'SP-PRODUCT-005D (20270129400000; founder decisions 20270129550000): the Champions period board one caller may see now (see public.app_champions_period). Every opt-in, access, exclusion, age, approved privacy version (sim.champions_privacy_approved) and block check is read live; positions over the visible members only, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact; movement from stored previous points only. Server use only.';
revoke all on function sim.champions_period_board(uuid, text) from public, anon, authenticated, service_role;

drop function sim.champions_privacy_accepted(uuid, integer);
drop function sim.champions_privacy_minimum();

-- ---------------------------------------------------------------------------
-- 6. The Weekly, Monthly and All-time board of 20270126500000, behind the same gate and rounding.

-- The board one caller may see now. Owner only: called by public.app_champions after its switch and argument checks.
create function sim.champions_board(p_uid uuid, p_period text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with caller as (
    -- The caller's own current choice, and whether the caller is an eligible signed-in member now who accepted an
    -- approved privacy version.
    select coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false) as show,
           not ops.champions_excluded(p_uid) and sim.champions_privacy_approved(p_uid) as ok,
           case p_period
             when 'week' then sim.champions_week_of(pg_catalog.now())
             when 'month' then sim.champions_month_of(pg_catalog.now())
             else (select s.launched_on from sim.champions_settings s where s.id) end as start
  ), visible as (
    -- Every check is read live, now: whatever the totals table holds, a row failing one is never returned.
    select t.member_id, t.points, p.display_name
    from caller k
    join sim.champions_totals t on t.period = p_period and t.period_start = k.start
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where k.ok
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
  ), ranked as (
    -- Positions over the rows this caller may see only, from the exact points: a hidden member leaves no gap. The
    -- caller's own points exact; every other member's rounded to the nearest 10, half up (Q4, Dec 18).
    select v.member_id, v.display_name,
           case when v.member_id = p_uid then v.points else pg_catalog.round(v.points / 10.0) * 10 end as points,
           pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  )
  select pg_catalog.jsonb_build_object(
    'period', p_period,
    'show_in_champions', (select k.show from caller k),
    'me', (select pg_catalog.jsonb_build_object('position', r.position, 'points', r.points) from ranked r where r.member_id = p_uid),
    'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('position', r.position, 'display_name', r.display_name, 'points', r.points)
                                                  order by r.position)
                      from ranked r where r.position <= 50), '[]'::jsonb));
$$;
comment on function sim.champions_board(uuid, text) is 'SP-PRODUCT-005D (20270129550000): the Weekly, Monthly or All-time Community Champions board one caller may see now (see public.app_champions). Every opt-in, access, exclusion, approved privacy version (sim.champions_privacy_approved) and block check is read live; positions over the visible rows only, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact. Server use only.';
revoke all on function sim.champions_board(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.app_champions(p_period text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_period is null or p_period not in ('week', 'month', 'all') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- P1: never stored by a browser, proxy or the edge (PostgREST sends this header with the response).
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  return sim.champions_board(v_uid, p_period);
end;
$$;
comment on function public.app_champions(text) is 'Community Champions (SP-UX-002 v1.3 S7, 20270126500000; founder decisions Dec 18, 20270129550000), while community_champions is on: the ranking for week, month or all (Toronto; all-time from launch). The only read path to the totals (P1), through sim.champions_board: on every call it applies, live, the caller''s and each row''s current preference, account status (deleted, under review, restricted; live account required), the exclusions, blocks in either direction and an accepted approved privacy version (empty while none is approved), and numbers the positions over the rows this caller may see, from the exact points. Display name, position and points only (top 50, and the caller''s own position when shown), other members'' points rounded to the nearest 10 and the caller''s own exact, with the caller''s own preference. Cache-Control: no-store. not_available while off.';
revoke all on function public.app_champions(text) from public, anon;
grant execute on function public.app_champions(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. The period board's description.

comment on function public.app_champions_period(text) is 'SP-PRODUCT-005D (20270129400000; founder decisions 20270129550000), while community_champions and champions_periods are on: the Champions board for week, month, all or clique, with movement and rising members. Exactly scope, show_in_champions, me {position, points, movement} and rows {position, display_name, points, movement, rising} (top 50) and rising {display_name, gained} (places). Every check live on every read; founder, sample and test accounts never shown and an excluded caller gets an empty board; My Clique is the caller and the creators in their own Clique (at least 5 others, else empty); empty unless the caller, and each listed member, accepted a privacy version the founder approved for the leaderboard (ops.champions_privacy_versions; none at first); other members'' points rounded to the nearest 10, the caller''s own exact, positions from the exact points. Cache-Control: no-store. not_available while off.';
