-- SP-UX-002 v1.3 — Engagement & Experience Update, stream S7 (Community Champions).
-- docs/sp-ux-002/v1.3/04-TECHNICAL-IMPACT.md §9; 06-FINAL-APPROVAL-PACK.md §3; 07-TRACEABILITY.md AC-7.3-1 to 6
-- and AC-7.3-P1 to P7 (amendment P1, immediate privacy enforcement).
--
-- Invisible: everything here is behind the community_champions switch (created OFF by 20270126000000). With it
-- off, both member functions refuse with not_available and the refresh does nothing. Release needs separate policy
-- authorization (Release 4); nothing existing is rewritten or dropped.
--
--   1. social.champion_preferences: the member's opt-in (show_in_champions, default false: no row means not shown).
--      Closed to members (row-level security on, no policy, no grant); written only by app_champions_set_show.
--   2. sim.champions_settings (launch day, fraud hold multiple and history), sim.champions_totals (period totals:
--      numbers only, never who is shown) and sim.champions_week_holds (weeks held for founder review). All closed
--      to members and visitors: every select by anon and authenticated is refused (P1, AC-7.3-P5).
--   3. sim.champions_counted_entries: the counted categories of pack §3, read only (never written):
--      confirmed Clique points (sim.loyalty_ledger base, recognized or approved), eligible confirmed Boost and
--      Boost Plus points (the loyalty bonus component, same states), approved referral points under the current
--      rules (qualified and own-audience, economy rows, not on hold) and issued feedback_recognition points (the
--      action is read when present; another stream adds it). Pending, rejected, reversed, held and earlier-rule
--      rows never count. Each counts in the Toronto period in which it was confirmed.
--   4. sim.champions_refresh: computes this week's, this month's and the all-time totals (from launch) into the
--      table; a week above a configurable multiple of the member's median week is held for founder review before
--      it appears (sim.champions_review_week). Scheduling it (nightly) is an operator step, not in this migration.
--   5. public.app_champions(period): the ONLY read path. On every call it applies, live in the same query, the
--      caller's and each row's current preference, account status (deleted, under review, restricted, live
--      account required), the exclusions and blocks in either direction; positions are computed over the rows
--      the caller may see, so no gap reveals a hidden member. Display name, position and counted points only.
--      The response is marked Cache-Control: no-store (PostgREST response.headers).
--   6. Account deletion: preference, totals and hold rows reference auth.users with on delete cascade, so the
--      existing deletion path (public.app_founder_delete_member deletes the auth.users row) removes them in the
--      deletion transaction.

-- ---------------------------------------------------------------------------
-- 1. The member's preference

create table social.champion_preferences (
  member_id          uuid primary key references auth.users (id) on delete cascade,
  show_in_champions  boolean not null default false,
  updated_at         timestamptz not null default pg_catalog.now()
);
comment on table social.champion_preferences is 'Community Champions opt-in (SP-UX-002 v1.3 S7, 20270126500000). Default not shown: no row, or false. Written only by public.app_champions_set_show; read live by public.app_champions on every call. Removed with the account (on delete cascade).';
alter table social.champion_preferences enable row level security;
revoke all on table social.champion_preferences from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Settings, totals and held weeks

create table sim.champions_settings (
  id                   boolean primary key default true check (id),
  launched_on          date,
  week_hold_multiple   numeric(6, 2) not null default 3 check (week_hold_multiple >= 1.5 and week_hold_multiple <= 100),
  week_hold_min_weeks  integer not null default 3 check (week_hold_min_weeks between 1 and 52),
  updated_by           text not null default 'migration' check (char_length(updated_by) between 1 and 100),
  updated_at           timestamptz not null default pg_catalog.now()
);
comment on table sim.champions_settings is 'Community Champions settings (20270126500000): launched_on is the Toronto day Champions launched (set by the first refresh with the switch on; all-time counts from it); a week above week_hold_multiple times the member''s median week (over at least week_hold_min_weeks earlier weeks with points) is held for founder review. Changed only by sim.champions_configure.';
insert into sim.champions_settings (id) values (true);
alter table sim.champions_settings enable row level security;
revoke all on table sim.champions_settings from public, anon, authenticated, service_role;

create table sim.champions_totals (
  period        text not null check (period in ('week', 'month', 'all')),
  period_start  date not null,
  member_id     uuid not null references auth.users (id) on delete cascade,
  points        bigint not null check (points > 0),
  computed_at   timestamptz not null default pg_catalog.now(),
  primary key (period, period_start, member_id)
);
create index champions_totals_member on sim.champions_totals (member_id);
comment on table sim.champions_totals is 'Community Champions period totals (20270126500000), written only by sim.champions_refresh. Decides only the numbers, never who is shown: public.app_champions applies the preference, account status and blocks live on every call. Members and visitors can never read it (P1). Removed with the account (on delete cascade).';
alter table sim.champions_totals enable row level security;
revoke all on table sim.champions_totals from public, anon, authenticated, service_role;

create table sim.champions_week_holds (
  member_id      uuid not null references auth.users (id) on delete cascade,
  week_start     date not null check (pg_catalog.date_part('isodow', week_start) = 1),
  points         bigint not null check (points > 0),
  median_points  numeric not null check (median_points >= 0),
  multiple       numeric(6, 2) not null,
  held_at        timestamptz not null default pg_catalog.now(),
  decision       text check (decision in ('released', 'kept_hidden')),
  decided_by     text check (decided_by is null or char_length(decided_by) between 1 and 100),
  decided_at     timestamptz,
  reason         text check (reason is null or char_length(reason) between 3 and 300),
  primary key (member_id, week_start),
  constraint champions_week_holds_decided check ((decision is null) = (decided_at is null) and (decision is null) = (decided_by is null)
                                                 and (decision is null) = (reason is null))
);
comment on table sim.champions_week_holds is 'Community Champions fraud safeguard (20270126500000): a member''s week above the configured multiple of their median week, held for founder review before it appears (in the week, month and all-time totals). Released or kept hidden only by sim.champions_review_week. Removed with the account (on delete cascade).';
alter table sim.champions_week_holds enable row level security;
revoke all on table sim.champions_week_holds from public, anon, authenticated, service_role;

-- Toronto periods: Monday to Sunday, calendar month.
create function sim.champions_week_of(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.date_trunc('week', p_at at time zone 'America/Toronto')::date;
$$;
revoke all on function sim.champions_week_of(timestamptz) from public, anon, authenticated, service_role;

create function sim.champions_month_of(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.date_trunc('month', p_at at time zone 'America/Toronto')::date;
$$;
revoke all on function sim.champions_month_of(timestamptz) from public, anon, authenticated, service_role;

-- Never counted, never shown: sample creators, Splitpost's own (official), synthetic (test) and managed accounts,
-- team accounts (founder and tester cohorts, administrators), accounts restricted or suspended, and accounts held
-- for review (an open account hold). Read live by app_champions and again by the refresh.
create function ops.champions_excluded(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_member is null
      or ops.is_sample(p_member) or ops.is_synthetic(p_member) or ops.is_managed(p_member)
      or social.is_official(p_member)
      or ops.member_standing(p_member) is not null
      or exists (select 1 from ops.member_access a where a.user_id = p_member and a.cohort in ('founder', 'tester'))
      or exists (select 1 from ops.admins x where x.user_id = p_member)
      or exists (select 1 from sim.financial_holds h
                 where h.member_id = p_member and h.scope = 'account'
                   and not exists (select 1 from sim.financial_hold_releases r where r.hold_id = h.id));
$$;
revoke all on function ops.champions_excluded(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The counted categories (pack §3), read only

create function sim.champions_counted_entries(p_since timestamptz)
returns table (member_id uuid, category text, points bigint, confirmed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.member_id, x.category, x.points, x.confirmed_at
  from (
    -- Clique points (base, 4 per qualified view) and Boost / Boost Plus (bonus), confirmed: recognized at issue, or
    -- approved after review (or restored after a reversal). Pending, rejected and reversed entries never count.
    select l.member_id, case l.component when 'base' then 'clique' else 'boost' end as category, l.points::bigint as points,
           sim.loyalty_confirmed_at(l.id) as confirmed_at
    from sim.loyalty_ledger l
    where l.reverses is null and l.points > 0
      and sim.loyalty_entry_state(l.id) in ('recognized', 'approved')
      and l.source_key not like 'loyalty:rehearsal:%'
    union all
    -- Approved referral points under the current rules (qualified and own-audience; economy rows), not on hold.
    -- Referral rows from earlier rule versions (economy false) and the retired engagement actions never count.
    -- feedback_recognition: issued recognition points, read when that action exists (another stream adds it).
    select l.member_id,
           case l.action when 'qualified_referral' then 'qualified_referral' when 'own_audience_referral' then 'own_audience_referral'
                         else 'feedback_recognition' end,
           l.points::bigint, sim.award_confirmed_at(l.id)
    from sim.points_ledger l
    where l.member_id is not null and l.reverses is null and l.points > 0
      and ((l.action in ('qualified_referral', 'own_audience_referral') and l.economy) or l.action = 'feedback_recognition')
      and coalesce((select y.status from sim.points_ledger y where y.reverses = l.id and y.status <> 'settled' order by y.id desc limit 1),
                   l.status) in ('recognized', 'approved')
      and not sim.award_held(l.id)
  ) x
  where x.confirmed_at >= p_since
    -- Under review for unusual activity: an open loyalty review signal about the member holds all their points back
    -- until it is resolved.
    and not exists (select 1 from sim.loyalty_review_signals s
                    where s.member_id = x.member_id
                      and not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id));
$$;
comment on function sim.champions_counted_entries(timestamptz) is 'Community Champions (20270126500000): every counted entry confirmed since p_since (pack §3): confirmed Clique and Boost points, approved current-rule referral points, issued feedback recognition points; with its confirmation time; none for a member with an open loyalty review signal. Reads the ledgers only; never writes, never changes redeemable or fan pool participation. Server use only.';
revoke all on function sim.champions_counted_entries(timestamptz) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The refresh (operator schedules it; nightly), founder review and settings

create function sim.champions_refresh()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set sim.champions_settings%rowtype;
  v_today date := (pg_catalog.now() at time zone 'America/Toronto')::date;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_held integer;
  v_rows integer;
begin
  if not ops.feature_on('community_champions') then
    return pg_catalog.jsonb_build_object('refreshed', false, 'reason', 'switch_off');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('splitpost:champions_refresh', 0));
  update sim.champions_settings set launched_on = v_today, updated_by = 'refresh', updated_at = pg_catalog.now()
  where id and launched_on is null;
  select * into v_set from sim.champions_settings where id;

  drop table if exists pg_temp.champions_entries;
  create temporary table champions_entries on commit drop as
  select e.member_id, e.points, e.confirmed_at, sim.champions_week_of(e.confirmed_at) as week_start
  from sim.champions_counted_entries((v_set.launched_on::timestamp) at time zone 'America/Toronto') e
  where not ops.champions_excluded(e.member_id);

  -- The fraud safeguard: a week above the multiple of the member's median week (their up to 12 earlier weeks with
  -- points, weeks kept hidden left out, at least week_hold_min_weeks of them) is held until the founder decides.
  with w as (
    select c.member_id, c.week_start, sum(c.points)::bigint as pts from pg_temp.champions_entries c group by 1, 2
  ), m as (
    select w.member_id, w.week_start, w.pts, h.n, h.med
    from w
    cross join lateral (
      select count(*) as n, pg_catalog.percentile_cont(0.5) within group (order by p.pts) as med
      from (select w2.pts from w w2
            where w2.member_id = w.member_id and w2.week_start < w.week_start
              and not exists (select 1 from sim.champions_week_holds k
                              where k.member_id = w2.member_id and k.week_start = w2.week_start and k.decision = 'kept_hidden')
            order by w2.week_start desc limit 12) p
    ) h
  )
  insert into sim.champions_week_holds (member_id, week_start, points, median_points, multiple)
  select m.member_id, m.week_start, m.pts, m.med, v_set.week_hold_multiple
  from m
  where m.n >= v_set.week_hold_min_weeks and m.pts > v_set.week_hold_multiple * m.med
  on conflict (member_id, week_start) do nothing;
  get diagnostics v_held = row_count;

  delete from pg_temp.champions_entries c
  where exists (select 1 from sim.champions_week_holds k
                where k.member_id = c.member_id and k.week_start = c.week_start and k.decision is distinct from 'released');

  -- Replace the totals: this week, this month and all time (from launch). Reversed rows have dropped out above.
  delete from sim.champions_totals;
  insert into sim.champions_totals (period, period_start, member_id, points)
  select 'week', v_week, c.member_id, sum(c.points) from pg_temp.champions_entries c where c.week_start = v_week group by c.member_id
  union all
  select 'month', v_month, c.member_id, sum(c.points) from pg_temp.champions_entries c
  where sim.champions_month_of(c.confirmed_at) = v_month group by c.member_id
  union all
  select 'all', v_set.launched_on, c.member_id, sum(c.points) from pg_temp.champions_entries c group by c.member_id;
  get diagnostics v_rows = row_count;
  return pg_catalog.jsonb_build_object('refreshed', true, 'week', v_week, 'month', v_month, 'launched_on', v_set.launched_on,
                                       'rows', v_rows, 'weeks_held', v_held);
end;
$$;
comment on function sim.champions_refresh() is 'Community Champions (20270126500000): recomputes this week''s, this month''s and the all-time totals (Toronto; from launch) from the counted entries, holding any week above the configured multiple of the member''s median week for founder review. Numbers only: who is shown is decided live by public.app_champions. Does nothing while community_champions is off. Owner only; scheduling (nightly) is an operator step.';
revoke all on function sim.champions_refresh() from public, anon, authenticated, service_role;

create function sim.champions_review_week(p_member uuid, p_week date, p_release boolean, p_actor text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_member is null or p_week is null or p_release is null
     or p_actor is null or char_length(p_actor) not between 1 and 100
     or p_reason is null or char_length(p_reason) not between 3 and 300 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update sim.champions_week_holds
  set decision = case when p_release then 'released' else 'kept_hidden' end, decided_by = p_actor, decided_at = pg_catalog.now(), reason = p_reason
  where member_id = p_member and week_start = p_week and decision is null;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;
comment on function sim.champions_review_week(uuid, date, boolean, text, text) is 'Community Champions (20270126500000): the founder''s decision on a held week (owner only, SQL Editor): released (it appears from the next refresh) or kept hidden, with the actor and a reason. Once only.';
revoke all on function sim.champions_review_week(uuid, date, boolean, text, text) from public, anon, authenticated, service_role;

create function sim.champions_configure(p_multiple numeric, p_min_weeks integer, p_actor text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_multiple is null or p_min_weeks is null or p_actor is null or char_length(p_actor) not between 1 and 100 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update sim.champions_settings
  set week_hold_multiple = p_multiple, week_hold_min_weeks = p_min_weeks, updated_by = p_actor, updated_at = pg_catalog.now()
  where id;
end;
$$;
comment on function sim.champions_configure(numeric, integer, text) is 'Community Champions (20270126500000): sets the fraud hold multiple and the minimum earlier weeks (owner only, SQL Editor), with the actor.';
revoke all on function sim.champions_configure(numeric, integer, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The member functions

create function public.app_champions(p_period text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_start date;
  v_show boolean;
  v_caller_ok boolean;
begin
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_period is null or p_period not in ('week', 'month', 'all') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- P1: never stored by a browser, proxy or the edge (PostgREST sends this header with the response).
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  v_start := case p_period
               when 'week' then sim.champions_week_of(pg_catalog.now())
               when 'month' then sim.champions_month_of(pg_catalog.now())
               else (select s.launched_on from sim.champions_settings s where s.id) end;
  -- The caller's own current choice, and whether the caller is an eligible signed-in member now.
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = v_uid), false);
  v_caller_ok := not ops.champions_excluded(v_uid);
  return (
    with visible as (
      -- Every check is read live, now: whatever the totals table holds, a row failing one is never returned.
      select t.member_id, t.points, p.display_name
      from sim.champions_totals t
      join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
      join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
      where v_caller_ok
        and t.period = p_period and t.period_start = v_start
        and ops.member_access_active(t.member_id)
        and not ops.champions_excluded(t.member_id)
        and not exists (select 1 from social.blocks b
                        where (b.blocker_id = v_uid and b.blocked_id = t.member_id)
                           or (b.blocker_id = t.member_id and b.blocked_id = v_uid))
    ), ranked as (
      -- Positions over the rows this caller may see only: a hidden member leaves no gap.
      select v.member_id, v.points, v.display_name,
             pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
      from visible v
    )
    select pg_catalog.jsonb_build_object(
      'period', p_period,
      'show_in_champions', v_show,
      'me', (select pg_catalog.jsonb_build_object('position', r.position, 'points', r.points) from ranked r where r.member_id = v_uid),
      'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('position', r.position, 'display_name', r.display_name, 'points', r.points)
                                                    order by r.position)
                        from ranked r where r.position <= 50), '[]'::jsonb))
  );
end;
$$;
comment on function public.app_champions(text) is 'Community Champions (SP-UX-002 v1.3 S7, 20270126500000), while community_champions is on: the ranking for week, month or all (Toronto; all-time from launch). The only read path to the totals (P1): on every call it applies, live, the caller''s and each row''s current preference, account status (deleted, under review, restricted; live account required), the exclusions and blocks in either direction, and numbers the positions over the rows this caller may see. Display name, position and counted points only (top 50, and the caller''s own position when shown), with the caller''s own preference. Cache-Control: no-store. not_available while off.';
revoke all on function public.app_champions(text) from public, anon;
grant execute on function public.app_champions(text) to authenticated;

create function public.app_champions_set_show(p_show boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_show is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.champion_preferences (member_id, show_in_champions, updated_at)
  values (v_uid, p_show, pg_catalog.now())
  on conflict (member_id) do update set show_in_champions = excluded.show_in_champions, updated_at = excluded.updated_at;
  return pg_catalog.jsonb_build_object('show_in_champions', p_show);
end;
$$;
comment on function public.app_champions_set_show(boolean) is 'Community Champions (20270126500000), while community_champions is on: the signed-in member''s own choice to appear (show_in_champions, default false). Takes effect on the next app_champions call (no refresh needed).';
revoke all on function public.app_champions_set_show(boolean) from public, anon;
grant execute on function public.app_champions_set_show(boolean) to authenticated;
